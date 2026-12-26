import { errorStatus } from '#domain/shared/log-diagnostic'
import { AiProviderCallError } from '#domain/settings/ai-provider-call.error'

/** Refusals that the same request will always get again: bad key, unknown model, rejected input. */
const REJECTED = new Set([400, 401, 403, 404, 413, 422])

/** No status means the provider was never reached: as temporary as a 429 or a 5xx. */
export function toAiProviderCallError(provider: string, error: unknown): AiProviderCallError {
  const status = errorStatus(error)
  const reason =
    status !== undefined && REJECTED.has(status) ? 'provider_rejected' : 'provider_busy'
  return new AiProviderCallError(provider, reason, { cause: error })
}
