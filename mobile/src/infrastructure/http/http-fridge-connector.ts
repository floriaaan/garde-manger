import type { ShoppingRoutineAction, ShoppingRoutinePreference } from '../../domain/shopping-list/shopping-routines.js'
import { errorCode, errorStatus } from '../../domain/shared/log-diagnostic.js'
import { getLocale } from '../../i18n/index.js'
import { Linking, Platform } from 'react-native'
import { File } from 'expo-file-system'
import { queryClient } from '../../application/shared/query-client.js'
import { ANDROID_OAUTH_CALLBACK, readAndroidOAuthReturn } from '../../application/identity/android-oauth-return.js'
import { authClient } from '../auth/auth-client.js'
import { beginSignIn, sessionInvalidationGuard } from '../auth/sign-in-lifecycle.js'
import { apiFetch, apiFetchMultipart } from './http-client.js'
import { telemetry } from '../telemetry/telemetry.js'
import { Result } from '../../domain/shared/result.js'
import type { FridgeConnector } from '../../domain/interfaces/fridge-connector.js'
import type { Session } from '../../domain/identity/session.js'
import type { Household } from '../../domain/identity/household.js'
import type { AuthMethod } from '../../domain/identity/auth-method.js'
import type { LinkedAccount } from '../../domain/identity/linked-account.js'
import type { ApiError } from '../../domain/shared/api-error.js'
import type { ShoppingItem, CreateShoppingItemInput, UpdateShoppingItemInput } from '../../domain/shopping-list/shopping-item.js'
import type { Recipe } from '../../domain/recipe/recipe.js'
import type { ParsedRecipeDraft, SaveRecipeInput } from '../../domain/recipe/parsed-recipe-draft.js'
import type { Product, CreateProductInput, UpdateProductInput } from '../../domain/fridge/product.js'
import type { RecordProductOutcomeInput, RecordedProductOutcome } from '../../domain/fridge/product-outcome.js'
import type { ProductOutcomeStats } from '../../domain/fridge/product-outcome-stats.js'
import type { LocationValue } from '../../domain/fridge/location.js'
import type { ProductLookupResult } from '../../domain/fridge/product-lookup-result.js'
import type { Receipt, ImportReceiptInput } from '../../domain/receipt/receipt.js'
import type { ImportProductsItemInput } from '../../domain/fridge/fridge-scan-draft.js'
import type { AppleSubscriptionConfig } from '../../domain/settings/apple-purchases.js'
import type { AiSettings, AiProvider } from '../../domain/settings/ai-settings.js'
import type { ReminderDays, ReminderSettings, ReminderSettingsUpdate, WebPushSubscription } from '../../domain/settings/reminder-settings.js'
import type {
  HaLink,
  HaTodoEntity,
  SaveHaConnectionInput,
  DiscoverHaEntitiesInput,
  BindHaListInput,
} from '../../domain/home-assistant/ha-link.js'
import type { Job, ScanDraft } from '../../domain/job/job.js'
import type { InstanceInfo } from '../../domain/instance/instance-info.js'

function toSession(
  data: { user: { id: string; email: string; name: string; image?: string | null } } | null | undefined,
): Session | null {
  if (!data?.user || typeof data.user.id !== 'string' || !data.user.id
    || typeof data.user.email !== 'string' || typeof data.user.name !== 'string') return null
  return {
    user: {
      id: data.user.id,
      email: data.user.email,
      name: data.user.name,
      image: data.user.image ?? null,
    },
  }
}

/** Auth failures emit only safe structured diagnostics, including in development. */
function reportFailure(operation: string, error: unknown): void {
  telemetry.recordError(`${operation} failed`, { error, attributes: { 'app.operation': operation } })
}

/**
 * Shared by `enqueueReceiptScan` and `enqueueFridgeScan` — same `file://`/`blob:`
 * URI-to-`FormData`-part dance either way, see the comment this used to
 * carry alone in the receipt enqueue below.
 */
async function appendImagePart(
  formData: FormData,
  imageUri: string,
  filename: string,
  field = 'image',
): Promise<void> {
  // The old RN `{ uri, name, type }` shim is dead: since Expo SDK 53,
  // `expo/fetch` replaces both `fetch` and `FormData.prototype.append`
  // globally (native included, not just web — see
  // `expo/src/winter/runtime.native.ts` and `FormData.ts`), and its
  // WinterCG-style `FormData` only accepts a string or a real
  // Blob/File-like part with a `.bytes()`/Blob interface. Appending the
  // shim object now throws "Unsupported FormDataPart implementation" —
  // silently, with the request never leaving the device, no matter the
  // platform.
  if (Platform.OS === 'web') {
    // `imageUri` here is a `blob:`/`data:` URL the picker/camera already
    // produced in-memory — re-fetching it just hands back the same bytes
    // as a real Blob. `expo-file-system`'s `File` (below) is native-only.
    const blob = await (await fetch(imageUri)).blob()
    formData.append(field, blob, filename)
  } else {
    // `File` implements the `Blob` interface, so it's exactly the kind of
    // part `expo/fetch`'s `FormData` expects — reading a local `file://`
    // URI into a real Blob without a manual `fetch`+`.blob()` round-trip,
    // which isn't guaranteed to work against `file://` on the new fetch.
    formData.append(field, new File(imageUri), filename)
  }
}

const SESSION_TIMEOUT_MS = 5000

export class HttpFridgeConnector implements FridgeConnector {
  /** Raw `fetch`, not `apiFetch`: `url` is a candidate server, not necessarily the one currently configured — this must never read `getServerUrl()`. */
  async getInstanceInfo(url: string): Promise<InstanceInfo | null> {
    try {
      const response = await fetch(`${url.replace(/\/+$/, '')}/api/public/instance`)
      if (!response.ok) return null
      const body = await response.json()
      if (body?.mode !== 'hosted' && body?.mode !== 'self-hosted') return null
      return body as InstanceInfo
    } catch (error) {
      reportFailure('instance.get_instance_info', error)
      return null
    }
  }

  async getSession(): Promise<Session | null> {
    const canClearSession = sessionInvalidationGuard()
    // A bounded check must not turn a temporary outage into a sign-out.
    // Rejecting preserves TanStack's last session; null is authoritative absence.
    const span = telemetry.startClientSpan('identity.get_session', { 'app.operation': 'identity.get_session' })
    let requestId: string | undefined
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), SESSION_TIMEOUT_MS)
    try {
      const { data, error } = await authClient.getSession({ fetchOptions: {
        signal: controller.signal,
        onResponse({ response }) { requestId = response.headers.get('x-request-id') ?? undefined },
        headers: { 'x-client-platform': Platform.OS, ...(span ? { traceparent: span.traceparent } : {}) },
      } })
      if (error && !controller.signal.aborted && errorStatus(error) === 401) {
        span?.end({ attributes: { request_id: requestId, 'event.outcome': 'session_invalid' } })
        if (canClearSession()) authClient.signOut().catch(() => {})
        return null
      }
      if (error) throw error
      const session = toSession(data)
      // Only an explicit null response confirms absence. Malformed responses
      // must leave credentials intact, just like transport failures.
      if (!session && data !== null) throw new Error('Invalid session response')
      span?.end({ attributes: { request_id: requestId, 'event.outcome': session ? 'session_valid' : 'session_absent' } })
      if (!session && canClearSession()) authClient.signOut().catch(() => {})
      return session
    } catch (error) {
      const diagnostic = controller.signal.aborted
        ? { name: 'TimeoutError', code: 'session_timeout', message: 'Session request timed out', cause: error }
        : error
      span?.end({ error: diagnostic, attributes: { request_id: requestId, 'event.outcome': 'session_revalidation_failed' } })
      telemetry.recordError('identity.get_session failed', {
        error: diagnostic, ...(span ? { span } : {}),
        attributes: {
          'app.operation': 'identity.get_session',
          'error.code': controller.signal.aborted ? 'session_timeout' : errorStatus(error) ? `session_http_${errorStatus(error)}` : 'session_fetch_failed',
          request_id: requestId,
        },
      })
      throw new Error('Impossible de vérifier la session. Réessaie lorsque la connexion revient.')
    } finally {
      clearTimeout(timer)
    }
  }

  async getAuthMethods(): Promise<AuthMethod[]> {
    const result = await apiFetch<{ methods: AuthMethod[] }>('/api/auth/methods', undefined, {
      action: 'identity.get_auth_methods',
    })
    // apiFetch already recorded transport/HTTP failures; do not log the same failure again.
    if (!result.ok) throw new Error(result.error.message)
    return result.value.methods
  }

  async signInEmail(email: string, password: string): Promise<Result<Session, ApiError>> {
    try {
      const { error } = await authClient.signIn.email({ email, password })
      if (error) {
        return Result.err({ type: error.code ?? 'sign_in_failed', message: error.message ?? 'Connexion impossible.' })
      }
      const session = await this.getSession()
      if (!session) return Result.err({ type: 'sign_in_failed', message: 'Connexion impossible.' })
      return Result.ok(session)
    } catch (error) {
      reportFailure('identity.sign_in_email', error)
      return Result.err({ type: 'sign_in_failed', message: 'Connexion impossible.' })
    }
  }

  async signUpEmail(email: string, password: string, name: string): Promise<Result<Session, ApiError>> {
    try {
      const { error } = await authClient.signUp.email({ email, password, name })
      if (error) {
        return Result.err({ type: error.code ?? 'sign_up_failed', message: error.message ?? 'Inscription impossible.' })
      }
      const session = await this.getSession()
      if (!session) return Result.err({ type: 'sign_up_failed', message: 'Inscription impossible.' })
      return Result.ok(session)
    } catch (error) {
      reportFailure('identity.sign_up_email', error)
      return Result.err({ type: 'sign_up_failed', message: 'Inscription impossible.' })
    }
  }

  async requestPasswordReset(email: string): Promise<Result<void, ApiError>> {
    try {
      const redirectTo = Platform.OS === 'web'
        ? `${window.location.origin}/reset-password`
        : 'gardemanger://reset-password'
      const { error } = await authClient.requestPasswordReset({ email, redirectTo })
      return error
        ? Result.err({ type: error.code ?? 'reset_request_failed', message: error.message ?? 'Envoi du lien impossible.' })
        : Result.ok(undefined)
    } catch (error) {
      reportFailure('identity.request_password_reset', error)
      return Result.err({ type: 'reset_request_failed', message: 'Envoi du lien impossible. Réessaie.' })
    }
  }

  async resetPassword(token: string, newPassword: string): Promise<Result<void, ApiError>> {
    try {
      const { error } = await authClient.resetPassword({ token, newPassword })
      return error
        ? Result.err({ type: error.code ?? 'reset_failed', message: error.message ?? 'Ce lien ne fonctionne plus.' })
        : Result.ok(undefined)
    } catch (error) {
      reportFailure('identity.reset_password', error)
      return Result.err({ type: 'reset_failed', message: 'Réinitialisation impossible. Réessaie.' })
    }
  }

  async signInSocial(provider: 'pocketid' | 'google'): Promise<Result<Session | null, ApiError>> {
    const android = Platform.OS === 'android'
    let callback: ReturnType<typeof readAndroidOAuthReturn> = null
    let stage = 'request'
    const operation = `identity.sign_in_social.${provider}`
    const span = telemetry.startClientSpan(operation, { 'app.operation': operation })
    let requestId: string | undefined
    const progress = (step: string, outcome: 'started' | 'completed' | 'success') => {
      telemetry.recordEvent(`${operation}.${step}`, outcome, {
        ...(span ? { span } : {}),
        attributes: { request_id: requestId },
      })
    }
    const failure = (type: string, message: string): Result<Session | null, ApiError> => {
      span?.end({ error: { code: type }, attributes: { request_id: requestId, 'event.outcome': type === 'oauth_cancelled' ? 'cancelled' : 'failure' } })
      telemetry.recordError('identity.sign_in_social failed', {
        ...(span ? { span } : {}),
        attributes: { 'app.operation': `${operation}.${stage}`, 'error.code': type, ...(requestId ? { request_id: requestId } : {}) },
        level: type === 'oauth_cancelled' ? 'info' : 'error',
      })
      return Result.err({ type, message })
    }
    const finishSignIn = android ? beginSignIn() : undefined
    let subscription: ReturnType<typeof Linking.addEventListener> | undefined
    try {
      progress('request', 'started')
      if (android) subscription = Linking.addEventListener('url', ({ url }) => {
        const result = readAndroidOAuthReturn(url)
        if (result) {
          callback = result
          progress('callback', 'completed')
        }
      })
      // Expo turns the native path into a deep link. On web a relative path
      // would redirect to the API host. Preserve the initiating frontend route
      // through the full-page web redirect (e.g. account deletion).
      const { error } = await authClient.signIn.social({
        provider,
        callbackURL: Platform.OS === 'web' ? `${window.location.origin}${window.location.pathname || '/'}${window.location.search || ''}` : android ? ANDROID_OAUTH_CALLBACK : '/',
        ...(android ? {
          errorCallbackURL: ANDROID_OAUTH_CALLBACK,
          fetchOptions: {
            headers: { 'x-client-platform': Platform.OS, ...(span ? { traceparent: span.traceparent } : {}) },
            onResponse({ response }: { response: Response }) {
              requestId = response.headers.get('x-request-id') ?? undefined
              progress('request', 'completed')
            },
          },
        } : {}),
      })
      if (error) {
        return failure(errorCode(error, 'sign_in_failed'), 'Connexion impossible. Réessaie ou choisis une autre méthode.')
      }
      // On web, better-auth starts a full-page OAuth redirect. The session
      // only exists after the callback reloads the app.
      if (Platform.OS === 'web') {
        progress('redirect', 'started')
        span?.end({ attributes: { 'event.outcome': 'redirect_started' } })
        return Result.ok(null)
      }
      progress('browser', 'completed')
      stage = 'callback'
      if (android) {
        // The Expo plugin resolves without an error on browser cancellation
        // and on an OAuth callback without a cookie. Observe Android's URL
        // event before opening the browser, but let the plugin own storage.
        const returned = callback as ReturnType<typeof readAndroidOAuthReturn>
        if (!returned || returned.error === 'access_denied') {
          return failure('oauth_cancelled', 'Connexion annulée. Tu peux réessayer.')
        }
        if (returned.error) {
          return failure(returned.error, returned.error === 'account_not_linked'
            ? 'Ce compte Google n’est pas lié à ton compte Garde-manger. Connecte-toi avec ta méthode habituelle, puis associe Google depuis ton compte.'
            : 'La connexion n’a pas abouti. Réessaie ou choisis une autre méthode.')
        }
        if (!returned.hasCookie) return failure('oauth_cookie_missing', 'La connexion n’a pas créé de session. Réessaie ou choisis une autre méthode.')
      }
      stage = 'session'
      progress('session', 'started')
      const session = await this.getSession()
      if (!session) return failure('oauth_session_missing', 'La session n’a pas pu être restaurée. Réessaie ou choisis une autre méthode.')
      if (android) {
        // A foreground request started before persistence must not overwrite
        // this verified session with its stale signed-out response.
        await queryClient.cancelQueries({ queryKey: ['session'] })
        queryClient.setQueryData(['session'], session)
      }
      progress('session', 'success')
      span?.end({ attributes: { request_id: requestId, 'event.outcome': 'success' } })
      return Result.ok(session)
    } catch {
      return failure(`oauth_${stage}_failed`, stage === 'session'
        ? 'Impossible de vérifier la session. Vérifie ta connexion et réessaie.'
        : 'Connexion impossible. Vérifie ta connexion et réessaie.')
    } finally {
      subscription?.remove()
      finishSignIn?.()
    }
  }

  async signInApple(identityToken: string): Promise<Result<Session, ApiError>> {
    const finishSignIn = beginSignIn()
    try {
      const { error } = await authClient.signIn.social({ provider: 'apple', idToken: { token: identityToken } })
      if (error) {
        reportFailure('identity.sign_in_apple', error)
        return Result.err({ type: error.code ?? 'apple_sign_in_failed', message: error.message ?? 'Connexion Apple impossible.' })
      }
      const session = await this.getSession()
      if (session) {
        await queryClient.cancelQueries({ queryKey: ['session'] })
        queryClient.setQueryData(['session'], session)
      }
      if (!session) reportFailure('identity.sign_in_apple', { code: 'apple_session_missing' })
      return session ? Result.ok(session) : Result.err({ type: 'apple_sign_in_failed', message: 'Connexion Apple impossible.' })
    } catch (error) {
      reportFailure('identity.sign_in_apple', error)
      return Result.err({ type: 'apple_sign_in_failed', message: 'Connexion Apple impossible.' })
    } finally {
      finishSignIn()
    }
  }

  async signInPasskey(): Promise<Result<Session, ApiError>> {
    try {
      const { error } = await authClient.signIn.passkey()
      if (error) return Result.err({ type: 'code' in error ? error.code : 'passkey_sign_in_failed', message: error.message ?? 'Connexion par clé d’accès impossible.' })
      const session = await this.getSession()
      return session ? Result.ok(session) : Result.err({ type: 'passkey_sign_in_failed', message: 'Connexion par clé d’accès impossible.' })
    } catch (error) {
      reportFailure('identity.sign_in_passkey', error)
      return Result.err({ type: 'passkey_sign_in_failed', message: 'Connexion par clé d’accès impossible.' })
    }
  }

  async addPasskey(): Promise<Result<void, ApiError>> {
    try {
      const { error } = await authClient.passkey.addPasskey()
      return error
        ? Result.err({ type: 'code' in error ? error.code : 'passkey_registration_failed', message: error.message ?? 'Création de la clé d’accès impossible.' })
        : Result.ok(undefined)
    } catch (error) {
      reportFailure('identity.add_passkey', error)
      return Result.err({ type: 'passkey_registration_failed', message: 'Création de la clé d’accès impossible.' })
    }
  }

  async linkSocial(provider: 'pocketid' | 'google'): Promise<Result<void, ApiError>> {
    try {
      const { error } = await authClient.linkSocial({ provider, callbackURL: Platform.OS === 'web' ? `${window.location.origin}/` : '/' })
      if (error) {
        return Result.err({ type: error.code ?? 'link_failed', message: error.message ?? 'Connexion impossible.' })
      }
      return Result.ok(undefined)
    } catch (error) {
      reportFailure('identity.link_social', error)
      return Result.err({ type: 'link_failed', message: 'Connexion impossible.' })
    }
  }

  async linkApple(identityToken: string): Promise<Result<void, ApiError>> {
    try {
      const { error } = await authClient.linkSocial({ provider: 'apple', idToken: { token: identityToken } })
      return error
        ? Result.err({ type: error.code ?? 'apple_link_failed', message: error.message ?? 'Association Apple impossible.' })
        : Result.ok(undefined)
    } catch (error) {
      reportFailure('identity.link_apple', error)
      return Result.err({ type: 'apple_link_failed', message: 'Association Apple impossible.' })
    }
  }

  /** Explicit sign-out always clears local account state, even if the server cannot be reached. */
  async signOut(): Promise<void> {
    try {
      await authClient.signOut()
    } catch (error) {
      reportFailure('identity.sign_out', error)
    } finally {
      // Explicit sign-out wins over in-flight reads, including when offline.
      await queryClient.cancelQueries()
      queryClient.clear()
      queryClient.setQueryData(['session'], null)
    }
  }

  /**
   * `null` means the server said this account has no foyer. A failed read
   * **throws**, so TanStack marks the query `isError` rather than `data: null`.
   *
   * It used to answer `null` for both, and that conflation is now load-bearing
   * in the wrong direction: `(tabs)/_layout` reads this query to decide
   * whether to send someone to the onboarding, so a dropped connection in a
   * kitchen on one bar of signal would have told an existing member their
   * foyer was gone and offered them a form to create a second one. The Foyer
   * screen's own `isError` branch — three states, written precisely so a
   * failed read is not reported as "tu n'appartiens à aucun foyer" — could
   * never fire either, for the same reason.
   */
  async getHousehold(): Promise<Household | null> {
    const result = await apiFetch<{ household: Household | null }>('/api/households/mine', undefined, {
      action: 'identity.get_household',
    })
    if (!result.ok) throw new Error(result.error.message)
    return result.value.household
  }

  async createHousehold(name: string): Promise<Result<Household, ApiError>> {
    const result = await apiFetch<{ household: Household }>(
      '/api/households',
      { method: 'POST', body: JSON.stringify({ name }) },
      { action: 'identity.create_household' },
    )
    return result.ok ? Result.ok(result.value.household) : Result.err(result.error)
  }

  async joinHousehold(inviteCode: string): Promise<Result<Household, ApiError>> {
    const result = await apiFetch<{ household: Household }>(
      '/api/households/join',
      { method: 'POST', body: JSON.stringify({ inviteCode }) },
      { action: 'identity.join_household' },
    )
    return result.ok ? Result.ok(result.value.household) : Result.err(result.error)
  }

  async renameHousehold(name: string): Promise<Result<Household, ApiError>> {
    const result = await apiFetch<{ household: Household }>(
      '/api/households/mine',
      { method: 'PATCH', body: JSON.stringify({ name }) },
      { action: 'identity.rename_household' },
    )
    return result.ok ? Result.ok(result.value.household) : Result.err(result.error)
  }

  async regenerateInviteCode(): Promise<Result<string, ApiError>> {
    const result = await apiFetch<{ inviteCode: string }>(
      '/api/households/invite-code/regenerate',
      { method: 'POST' },
      { action: 'identity.regenerate_invite_code' },
    )
    return result.ok ? Result.ok(result.value.inviteCode) : Result.err(result.error)
  }

  async removeHouseholdMember(userId: string): Promise<Result<void, ApiError>> {
    const result = await apiFetch<void>(
      `/api/households/members/${userId}`,
      { method: 'DELETE' },
      { action: 'identity.remove_household_member', attributes: { 'entity.id': userId } },
    )
    return result.ok ? Result.ok(undefined) : Result.err(result.error)
  }

  async leaveHousehold(): Promise<Result<void, ApiError>> {
    const result = await apiFetch<void>(
      '/api/households/leave',
      { method: 'POST' },
      { action: 'identity.leave_household' },
    )
    return result.ok ? Result.ok(undefined) : Result.err(result.error)
  }

  async transferHouseholdOwnership(newOwnerId: string): Promise<Result<void, ApiError>> {
    const result = await apiFetch<void>(
      '/api/households/transfer-ownership',
      { method: 'POST', body: JSON.stringify({ newOwnerId }) },
      { action: 'identity.transfer_household_ownership', attributes: { 'entity.id': newOwnerId } },
    )
    return result.ok ? Result.ok(undefined) : Result.err(result.error)
  }

  async updateAccountName(name: string): Promise<Result<void, ApiError>> {
    try {
      const { error } = await authClient.updateUser({ name })
      if (error) {
        return Result.err({ type: error.code ?? 'update_failed', message: error.message ?? 'Mise à jour impossible.' })
      }
      return Result.ok(undefined)
    } catch (error) {
      reportFailure('identity.update_account_name', error)
      return Result.err({ type: 'update_failed', message: 'Mise à jour impossible.' })
    }
  }

  async changeAccountPassword(currentPassword: string, newPassword: string): Promise<Result<void, ApiError>> {
    try {
      const { error } = await authClient.changePassword({ currentPassword, newPassword })
      if (error) {
        return Result.err({ type: error.code ?? 'change_password_failed', message: error.message ?? 'Changement de mot de passe impossible.' })
      }
      return Result.ok(undefined)
    } catch (error) {
      reportFailure('identity.change_account_password', error)
      return Result.err({ type: 'change_password_failed', message: 'Changement de mot de passe impossible.' })
    }
  }

  async getLinkedAccounts(): Promise<LinkedAccount[]> {
    try {
      const [{ data, error }, passkeys] = await Promise.all([
        authClient.listAccounts(),
        // Passkeys live in their own table (`passkey`), separate from
        // credential/OAuth accounts (`account`) — better-auth exposes them
        // through a dedicated endpoint rather than `listAccounts`.
        authClient.passkey.listUserPasskeys().catch(() => ({ data: [] })),
      ])
      if (error || !data) return []
      const accounts: LinkedAccount[] = data.map((account) => ({
        provider: account.providerId === 'pocketid' || account.providerId === 'google' || account.providerId === 'apple' ? account.providerId : 'password',
        createdAt: new Date(account.createdAt).toISOString(),
      }))
      if ((passkeys.data ?? []).length > 0) {
        // One row per *provider*, not per credential — the account screen
        // lists login methods, not every individual passkey a user registered.
        accounts.push({ provider: 'passkey', createdAt: new Date(passkeys.data![0].createdAt).toISOString() })
      }
      return accounts
    } catch (error) {
      reportFailure('identity.get_linked_accounts', error)
      return []
    }
  }

  async deleteAccount(password?: string): Promise<Result<void, ApiError>> {
    try {
      const { error } = await authClient.deleteUser(password ? { password } : {})
      if (error) {
        return Result.err({ type: error.code ?? 'delete_account_failed', message: error.message ?? 'Suppression du compte impossible.' })
      }
      return Result.ok(undefined)
    } catch (error) {
      reportFailure('identity.delete_account', error)
      return Result.err({ type: 'delete_account_failed', message: 'Suppression du compte impossible.' })
    }
  }

  async getShoppingRoutinePreferences(): Promise<ShoppingRoutinePreference[]> {
    const result = await apiFetch<{ preferences: ShoppingRoutinePreference[] }>('/api/shopping-routines', undefined, {
      action: 'shopping_list.get_routines',
    })
    if (!result.ok) throw new Error(result.error.message)
    return result.value.preferences
  }

  async setShoppingRoutinePreference({ itemId, action }: { itemId: string; action: ShoppingRoutineAction }) {
    return apiFetch<void>(
      `/api/shopping-routines/${encodeURIComponent(itemId)}`,
      { method: 'PATCH', body: JSON.stringify({ action }) },
      { action: 'shopping_list.set_routine', attributes: { 'entity.id': itemId } },
    )
  }

  async getShoppingItems(): Promise<ShoppingItem[]> {
    const result = await apiFetch<{ items: ShoppingItem[] }>('/api/shopping-items', undefined, {
      action: 'shopping_list.get_items',
    })
    // A failed read must retain the existing local-first cache, not replace it with an empty list.
    if (!result.ok) throw new Error(result.error.message)
    return result.value.items
  }

  async createShoppingItem(input: CreateShoppingItemInput): Promise<Result<ShoppingItem, ApiError>> {
    const result = await apiFetch<{ item: ShoppingItem }>(
      '/api/shopping-items',
      { method: 'POST', body: JSON.stringify(input) },
      { action: 'shopping_list.create_item' },
    )
    return result.ok ? Result.ok(result.value.item) : Result.err(result.error)
  }

  async updateShoppingItem(itemId: string, patch: UpdateShoppingItemInput): Promise<Result<ShoppingItem, ApiError>> {
    const result = await apiFetch<{ item: ShoppingItem }>(
      `/api/shopping-items/${itemId}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      { action: 'shopping_list.update_item', attributes: { 'entity.id': itemId } },
    )
    return result.ok ? Result.ok(result.value.item) : Result.err(result.error)
  }

  async deleteShoppingItem(itemId: string): Promise<Result<void, ApiError>> {
    const result = await apiFetch<void>(
      `/api/shopping-items/${itemId}`,
      { method: 'DELETE' },
      { action: 'shopping_list.delete_item', attributes: { 'entity.id': itemId } },
    )
    return result.ok ? Result.ok(undefined) : Result.err(result.error)
  }

  async getRecipes(): Promise<Recipe[]> {
    const result = await apiFetch<{ recipes: Recipe[] }>('/api/recipes', undefined, { action: 'recipe.get_recipes' })
    return result.ok ? result.value.recipes : []
  }

  async getRecipe(recipeId: string): Promise<Recipe | null> {
    const result = await apiFetch<{ recipe: Recipe }>(`/api/recipes/${recipeId}`, undefined, {
      action: 'recipe.get_recipe',
      attributes: { 'entity.id': recipeId },
    })
    return result.ok ? result.value.recipe : null
  }

  async enqueueRecipeGeneration(prompt?: string): Promise<Result<Job, ApiError>> {
    const result = await apiFetch<{ job: Job }>(
      '/api/jobs/recipe-generation',
      { method: 'POST', body: JSON.stringify({ prompt, language: getLocale() }) },
      { action: 'job.enqueue_recipe_generation' },
    )
    return result.ok ? Result.ok(result.value.job) : Result.err(result.error)
  }

  async cookRecipe(recipeId: string, productIds: string[]): Promise<Result<Recipe, ApiError>> {
    const result = await apiFetch<{ recipe: Recipe }>(
      `/api/recipes/${recipeId}/cooked`,
      { method: 'POST', body: JSON.stringify({ productIds }) },
      { action: 'recipe.cook_recipe', attributes: { 'entity.id': recipeId } },
    )
    return result.ok ? Result.ok(result.value.recipe) : Result.err(result.error)
  }

  async updateRecipeState(recipeId: string, state: { isArchived?: boolean; isFavorite?: boolean }): Promise<Result<Recipe, ApiError>> {
    const result = await apiFetch<{ recipe: Recipe }>(`/api/recipes/${recipeId}/state`,
      { method: 'PATCH', body: JSON.stringify(state) },
      { action: 'recipe.update_state', attributes: { 'entity.id': recipeId } })
    return result.ok ? Result.ok(result.value.recipe) : Result.err(result.error)
  }

  async deleteRecipe(recipeId: string): Promise<Result<void, ApiError>> {
    const result = await apiFetch<void>(
      `/api/recipes/${recipeId}`,
      { method: 'DELETE' },
      { action: 'recipe.delete_recipe', attributes: { 'entity.id': recipeId } },
    )
    return result.ok ? Result.ok(undefined) : Result.err(result.error)
  }

  async saveRecipe(input: SaveRecipeInput): Promise<Result<Recipe, ApiError>> {
    const result = await apiFetch<{ recipe: Recipe }>(
      '/api/recipes',
      { method: 'POST', body: JSON.stringify({ ...input, source: 'user' }) },
      { action: 'recipe.save_recipe' },
    )
    return result.ok ? Result.ok(result.value.recipe) : Result.err(result.error)
  }

  async parseRecipeText(text: string): Promise<Result<ParsedRecipeDraft, ApiError>> {
    const result = await apiFetch<{ draft: ParsedRecipeDraft }>(
      '/api/recipes/parse',
      { method: 'POST', body: JSON.stringify({ text, language: getLocale() }) },
      { action: 'recipe.parse_draft', attributes: { 'recipe.parse_mode': 'text' } },
    )
    return result.ok ? Result.ok(result.value.draft) : Result.err(result.error)
  }

  async parseRecipeAudio(audioUri: string): Promise<Result<ParsedRecipeDraft, ApiError>> {
    const formData = new FormData()
    formData.append('language', getLocale())
    await appendImagePart(formData, audioUri, 'recipe.m4a', 'audio')
    const result = await apiFetchMultipart<{ draft: ParsedRecipeDraft }>('/api/recipes/parse', formData, {
      action: 'recipe.parse_draft',
      attributes: { 'recipe.parse_mode': 'audio' },
    })
    return result.ok ? Result.ok(result.value.draft) : Result.err(result.error)
  }

  async getProducts(params?: { location?: LocationValue; expiringWithinDays?: number }): Promise<Product[]> {
    const query = new URLSearchParams()
    if (params?.location) query.set('location', params.location)
    if (params?.expiringWithinDays) query.set('expiringWithinDays', String(params.expiringWithinDays))
    const qs = query.toString()
    const result = await apiFetch<{ products: Product[] }>(`/api/products${qs ? `?${qs}` : ''}`, undefined, {
      action: 'fridge.get_products',
    })
    if (!result.ok) throw new Error(result.error.message)
    return result.value.products
  }

  async getProduct(productId: string): Promise<Product | null> {
    const result = await apiFetch<{ product: Product }>(`/api/products/${productId}`, undefined, {
      action: 'fridge.get_product',
      attributes: { 'entity.id': productId },
    })
    if (!result.ok && result.error.type === 'product_not_found') return null
    if (!result.ok) throw new Error(result.error.message)
    return result.value.product
  }

  async createProduct(input: CreateProductInput): Promise<Result<Product, ApiError>> {
    const result = await apiFetch<{ product: Product }>(
      '/api/products',
      { method: 'POST', body: JSON.stringify(input) },
      { action: 'fridge.create_product' },
    )
    return result.ok ? Result.ok(result.value.product) : Result.err(result.error)
  }

  async updateProduct(productId: string, patch: UpdateProductInput): Promise<Result<Product, ApiError>> {
    const result = await apiFetch<{ product: Product }>(
      `/api/products/${productId}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      { action: 'fridge.update_product', attributes: { 'entity.id': productId } },
    )
    return result.ok ? Result.ok(result.value.product) : Result.err(result.error)
  }

  async deleteProduct(productId: string): Promise<Result<void, ApiError>> {
    const result = await apiFetch<void>(
      `/api/products/${productId}`,
      { method: 'DELETE' },
      { action: 'fridge.delete_product', attributes: { 'entity.id': productId } },
    )
    return result.ok ? Result.ok(undefined) : Result.err(result.error)
  }

  async recordProductOutcome(
    productId: string,
    input: RecordProductOutcomeInput,
  ): Promise<Result<RecordedProductOutcome, ApiError>> {
    const result = await apiFetch<RecordedProductOutcome>(
      `/api/products/${productId}/outcomes`,
      { method: 'POST', body: JSON.stringify(input) },
      { action: 'fridge.record_product_outcome', attributes: { 'entity.id': productId } },
    )
    return result.ok ? Result.ok(result.value) : Result.err(result.error)
  }

  async getProductOutcomeStats(days?: number): Promise<ProductOutcomeStats> {
    const qs = days ? `?days=${days}` : ''
    const result = await apiFetch<{ stats: ProductOutcomeStats }>(`/api/products/outcomes/stats${qs}`, undefined, {
      action: 'fridge.get_product_outcome_stats',
    })
    if (!result.ok) throw new Error(result.error.message)
    return result.value.stats
  }

  async getExpiringSoonProducts(days?: number): Promise<Product[]> {
    const qs = days ? `?days=${days}` : ''
    const result = await apiFetch<{ products: Product[] }>(`/api/products/expiring-soon${qs}`, undefined, {
      action: 'fridge.get_expiring_soon_products',
    })
    return result.ok ? result.value.products : []
  }

  /**
   * `null` means the barcode is real but OpenFoodFacts has nothing for it —
   * a legitimate outcome the form turns into "remplis les champs à la main".
   * A failed request **throws**, same convention as `getHousehold`: it must
   * not collapse into that same `null`, or a dropped connection reads as
   * "this product doesn't exist" instead of "we couldn't check".
   */
  async lookupProductByBarcode(barcode: string): Promise<ProductLookupResult | null> {
    const result = await apiFetch<{ result: ProductLookupResult | null }>(
      `/api/products/lookup?barcode=${encodeURIComponent(barcode)}`,
      undefined,
      { action: 'fridge.lookup_product' },
    )
    if (!result.ok) throw new Error(result.error.message)
    return result.value.result
  }

  async enqueueReceiptScan(imageUri: string): Promise<Result<Job, ApiError>> {
    const formData = new FormData()
    formData.append('language', getLocale())
    // A hardcoded ".jpg" here used to route every PDF import through the
    // backend's extname-based content-type sniff as a JPEG — a receipt
    // scanned as a PDF has to keep its extension to be read as one.
    const filename = imageUri.toLowerCase().endsWith('.pdf') ? 'receipt.pdf' : 'receipt.jpg'
    await appendImagePart(formData, imageUri, filename)
    const result = await apiFetchMultipart<{ job: Job }>('/api/jobs/receipt-scan', formData, {
      action: 'job.enqueue_receipt_scan',
    })
    return result.ok ? Result.ok(result.value.job) : Result.err(result.error)
  }

  async enqueueFridgeScan(imageUris: string[]): Promise<Result<Job, ApiError>> {
    const formData = new FormData()
    formData.append('language', getLocale())
    for (const [index, uri] of imageUris.entries()) {
      await appendImagePart(formData, uri, `fridge-${index}.jpg`, 'images')
    }
    const result = await apiFetchMultipart<{ job: Job }>('/api/jobs/fridge-scan', formData, {
      action: 'job.enqueue_fridge_scan',
    })
    return result.ok ? Result.ok(result.value.job) : Result.err(result.error)
  }

  async importProducts(items: ImportProductsItemInput[], draftId?: string): Promise<Result<{ products: Product[] }, ApiError>> {
    const result = await apiFetch<{ products: Product[] }>(
      '/api/products/import',
      { method: 'POST', body: JSON.stringify({ items, draftId }) },
      { action: 'fridge.import' },
    )
    return result.ok ? Result.ok(result.value) : Result.err(result.error)
  }

  async importReceipt(input: ImportReceiptInput): Promise<Result<{ receipt: Receipt; products: Product[] }, ApiError>> {
    const result = await apiFetch<{ receipt: Receipt; products: Product[] }>(
      '/api/receipts/import',
      { method: 'POST', body: JSON.stringify(input) },
      { action: 'receipt.import' },
    )
    return result.ok ? Result.ok(result.value) : Result.err(result.error)
  }

  async getJobs(): Promise<Job[]> {
    const result = await apiFetch<{ jobs: Job[] }>('/api/jobs', undefined, { action: 'job.get_jobs' })
    return result.ok ? result.value.jobs : []
  }

  async getJob(jobId: string): Promise<Job | null> {
    const result = await apiFetch<{ job: Job }>(`/api/jobs/${jobId}`, undefined, {
      action: 'job.get_job',
      attributes: { 'entity.id': jobId },
    })
    return result.ok ? result.value.job : null
  }

  async retryJob(jobId: string): Promise<Result<Job, ApiError>> {
    const result = await apiFetch<{ job: Job }>(
      `/api/jobs/${jobId}/retry`,
      { method: 'POST' },
      { action: 'job.retry', attributes: { 'entity.id': jobId } },
    )
    return result.ok ? Result.ok(result.value.job) : Result.err(result.error)
  }

  async dismissJob(jobId: string): Promise<Result<void, ApiError>> {
    return apiFetch<void>(
      `/api/jobs/${jobId}`,
      { method: 'DELETE' },
      { action: 'job.dismiss', attributes: { 'entity.id': jobId } },
    )
  }

  async restoreJob(jobId: string): Promise<Result<void, ApiError>> {
    return apiFetch<void>(
      `/api/jobs/${jobId}/restore`,
      { method: 'POST' },
      { action: 'job.restore', attributes: { 'entity.id': jobId } },
    )
  }

  async registerPushToken(token: string, platform: 'ios' | 'android'): Promise<Result<void, ApiError>> {
    return apiFetch<void>(
      '/api/push-tokens',
      { method: 'POST', body: JSON.stringify({ token, platform }) },
      { action: 'push.register' },
    )
  }

  async unregisterPushToken(token: string): Promise<Result<void, ApiError>> {
    return apiFetch<void>(
      '/api/push-tokens',
      { method: 'DELETE', body: JSON.stringify({ token }) },
      { action: 'push.unregister' },
    )
  }

  async getWebPushPublicKey(): Promise<string | null> {
    const result = await apiFetch<{ publicKey: string | null }>('/api/web-push/config', undefined,
      { action: 'push.get_web_config' })
    return result.ok ? result.value.publicKey : null
  }

  async registerWebPush(subscription: WebPushSubscription): Promise<Result<void, ApiError>> {
    return apiFetch<void>('/api/web-push/subscriptions',
      { method: 'POST', body: JSON.stringify(subscription) }, { action: 'push.register_web' })
  }

  async unregisterWebPush(endpoint: string): Promise<Result<void, ApiError>> {
    return apiFetch<void>('/api/web-push/subscriptions',
      { method: 'DELETE', body: JSON.stringify({ endpoint }) }, { action: 'push.unregister_web' })
  }

  async getReminderSettings(): Promise<ReminderSettings | null> {
    const result = await apiFetch<ReminderSettings>('/api/settings/expiry-reminders', undefined,
      { action: 'push.get_reminder_settings' })
    return result.ok ? result.value : null
  }

  async setReminderDays(days: ReminderDays): Promise<Result<ReminderSettings, ApiError>> {
    return this.setReminderSettings({ days })
  }

  async setReminderSettings(update: ReminderSettingsUpdate): Promise<Result<ReminderSettings, ApiError>> {
    return apiFetch<ReminderSettings>('/api/settings/expiry-reminders',
      { method: 'PATCH', body: JSON.stringify(update) }, { action: 'push.set_reminder_settings' })
  }

  async getScanDrafts(): Promise<ScanDraft[]> {
    const result = await apiFetch<{ drafts: ScanDraft[] }>('/api/scan-drafts', undefined, {
      action: 'job.get_scan_drafts',
    })
    return result.ok ? result.value.drafts : []
  }

  async getScanDraft(draftId: string): Promise<ScanDraft | null> {
    const result = await apiFetch<{ draft: ScanDraft }>(`/api/scan-drafts/${draftId}`, undefined, {
      action: 'job.get_scan_draft',
      attributes: { 'entity.id': draftId },
    })
    return result.ok ? result.value.draft : null
  }

  async discardScanDraft(draftId: string): Promise<Result<void, ApiError>> {
    return apiFetch<void>(
      `/api/scan-drafts/${draftId}`,
      { method: 'DELETE' },
      { action: 'job.discard_scan_draft', attributes: { 'entity.id': draftId } },
    )
  }

  async getReceipts(): Promise<Receipt[]> {
    const result = await apiFetch<{ receipts: Receipt[] }>('/api/receipts', undefined, {
      action: 'receipt.get_receipts',
    })
    return result.ok ? result.value.receipts : []
  }

  async getReceipt(receiptId: string): Promise<{ receipt: Receipt; products: Product[] } | null> {
    const result = await apiFetch<{ receipt: Receipt; products: Product[] }>(`/api/receipts/${receiptId}`, undefined, {
      action: 'receipt.get_receipt',
      attributes: { 'entity.id': receiptId },
    })
    return result.ok ? result.value : null
  }

  async getAiSettings(): Promise<AiSettings | null> {
    const result = await apiFetch<AiSettings>('/api/settings/ai', undefined, { action: 'settings.get_ai_settings' })
    return result.ok ? result.value : null
  }

  async setActiveAiProvider(provider: AiProvider): Promise<Result<AiSettings, ApiError>> {
    const result = await apiFetch<AiSettings>(
      '/api/settings/ai',
      { method: 'PATCH', body: JSON.stringify({ provider }) },
      { action: 'settings.set_active_ai_provider' },
    )
    return result.ok ? Result.ok(result.value) : Result.err(result.error)
  }

  getAppleSubscription(): Promise<Result<AppleSubscriptionConfig, ApiError>> {
    return apiFetch('/api/settings/subscription/apple', undefined, { action: 'settings.get_apple_subscription' })
  }

  syncAppleSubscription(signedTransaction: string): Promise<Result<{ active: boolean }, ApiError>> {
    return apiFetch('/api/settings/subscription/apple', { method: 'POST', body: JSON.stringify({ signedTransaction }) }, { action: 'settings.sync_apple_subscription' })
  }

  async startSubscriptionCheckout(): Promise<Result<{ url: string }, ApiError>> {
    const result = await apiFetch<{ url: string }>(
      '/api/settings/subscription/checkout',
      { method: 'POST' },
      { action: 'settings.start_checkout' },
    )
    return result.ok ? Result.ok(result.value) : Result.err(result.error)
  }

  async openBillingPortal(): Promise<Result<{ url: string }, ApiError>> {
    const result = await apiFetch<{ url: string }>(
      '/api/settings/subscription/portal',
      { method: 'POST' },
      { action: 'settings.open_billing_portal' },
    )
    return result.ok ? Result.ok(result.value) : Result.err(result.error)
  }

  async getHaLink(): Promise<HaLink | null> {
    const result = await apiFetch<HaLink>('/api/settings/home-assistant', undefined, {
      action: 'home_assistant.get_link',
    })
    if (__DEV__) {
      // `JSON.stringify`, not the object itself: RN's console truncates a
      // nested array of objects (Vine's `details`) to `[Object]`, which is
      // exactly the part worth reading when the error is `validation_failed`.
      console.log('[home_assistant.get_link]', result.ok ? { configured: result.value.configured } : JSON.stringify({ error: result.error }))
    }
    return result.ok ? result.value : null
  }

  async saveHaConnection(input: SaveHaConnectionInput): Promise<Result<HaLink, ApiError>> {
    // Never the token, per the same rule the backend client follows.
    if (__DEV__) console.log('[home_assistant.save_connection] connecting', { instanceUrl: input.instanceUrl })
    const result = await apiFetch<HaLink>(
      '/api/settings/home-assistant',
      { method: 'PUT', body: JSON.stringify(input) },
      { action: 'home_assistant.save_connection' },
    )
    if (__DEV__) {
      console.log('[home_assistant.save_connection]', result.ok ? 'connected' : JSON.stringify({ error: result.error }))
    }
    return result.ok ? Result.ok(result.value) : Result.err(result.error)
  }

  async discoverHaTodoEntities(input: DiscoverHaEntitiesInput): Promise<Result<HaTodoEntity[], ApiError>> {
    if (__DEV__) console.log('[home_assistant.discover] connecting', { instanceUrl: input.instanceUrl })
    const result = await apiFetch<{ entities: HaTodoEntity[] }>(
      '/api/settings/home-assistant/discover',
      { method: 'POST', body: JSON.stringify(input) },
      { action: 'home_assistant.discover' },
    )
    if (__DEV__) {
      console.log('[home_assistant.discover]', result.ok ? { entities: result.value.entities.length } : JSON.stringify({ error: result.error }))
    }
    return result.ok ? Result.ok(result.value.entities) : Result.err(result.error)
  }

  async bindHaList(input: BindHaListInput): Promise<Result<HaLink, ApiError>> {
    const result = await apiFetch<HaLink>(
      '/api/settings/home-assistant',
      { method: 'PATCH', body: JSON.stringify(input) },
      { action: 'home_assistant.bind_list' },
    )
    if (__DEV__) console.log('[home_assistant.bind_list]', result.ok ? { entity: input.todoEntityId } : JSON.stringify({ error: result.error }))
    return result.ok ? Result.ok(result.value) : Result.err(result.error)
  }

  async unlinkHa(): Promise<Result<void, ApiError>> {
    const result = await apiFetch<void>(
      '/api/settings/home-assistant',
      { method: 'DELETE' },
      { action: 'home_assistant.unlink' },
    )
    if (__DEV__) console.log('[home_assistant.unlink]', result.ok ? 'ok' : { error: result.error })
    return result.ok ? Result.ok(undefined) : Result.err(result.error)
  }

  async syncShoppingListWithHa(): Promise<Result<{ synced: boolean }, ApiError>> {
    const result = await apiFetch<{ synced: boolean }>(
      '/api/shopping-items/sync',
      { method: 'POST' },
      { action: 'home_assistant.sync_shopping_list' },
    )
    return result.ok ? Result.ok(result.value) : Result.err(result.error)
  }
}
