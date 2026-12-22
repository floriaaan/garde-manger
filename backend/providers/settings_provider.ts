import type { StartSubscriptionCheckout } from '#application/settings/start-subscription-checkout.use-case'
import type { OpenBillingPortal } from '#application/settings/open-billing-portal.use-case'
import type { HandleStripeWebhook } from '#application/settings/handle-stripe-webhook.use-case'
import type { GetEffectiveAiSettings } from '#application/settings/get-effective-ai-settings.use-case'
import type { SetActiveAiProvider } from '#application/settings/set-active-ai-provider.use-case'
import type { RevokePayerSubscriptions } from '#application/settings/revoke-payer-subscriptions.use-case'
import type { WebhookSignatureVerifier } from '#domain/settings/interfaces/webhook-signature-verifier.interface'
import type { ApplicationService } from '@adonisjs/core/types'
import type { AiProviderSettingsRepository } from '#domain/settings/interfaces/ai-provider-settings-repository.interface'
import type { AiSettingsProvider } from '#domain/settings/interfaces/ai-settings-provider.interface'
import type { SubscriptionPort } from '#domain/settings/interfaces/subscription-port.interface'
import type {
  AppleStorePort,
  AppleSubscriptionRepository,
} from '#domain/settings/interfaces/apple-subscription-port.interface'
import type { BillingPort } from '#domain/settings/interfaces/billing-port.interface'
import type { AiQuotaPort } from '#domain/settings/interfaces/ai-quota-port.interface'
import type { RecipeTextParsingPort } from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import type { ReceiptExtractionPort } from '#domain/receipt/interfaces/receipt-extraction-port.interface'
import type { RecipeGenerationPort } from '#domain/recipe/interfaces/recipe-generation-port.interface'
import type { FridgeScanExtractionPort } from '#domain/fridge/interfaces/fridge-scan-extraction-port.interface'

export default class SettingsProvider {
  constructor(protected app: ApplicationService) {}

  register() {
    this.app.container.bind('settings.startSubscriptionCheckout', async (resolver) => {
      const { StartSubscriptionCheckout } =
        await import('#application/settings/start-subscription-checkout.use-case')
      return new StartSubscriptionCheckout(
        await resolver.make('settings.billing'),
        await resolver.make('settings.subscriptions'),
        await resolver.make('identity.households'),
      )
    })

    this.app.container.bind('settings.openBillingPortal', async (resolver) => {
      const { OpenBillingPortal } =
        await import('#application/settings/open-billing-portal.use-case')
      return new OpenBillingPortal(
        await resolver.make('settings.billing'),
        await resolver.make('settings.stripeSubscriptions'),
        await resolver.make('identity.households'),
      )
    })

    this.app.container.bind('settings.handleStripeWebhook', async (resolver) => {
      const { HandleStripeWebhook } =
        await import('#application/settings/handle-stripe-webhook.use-case')
      return new HandleStripeWebhook(
        await resolver.make('settings.stripeSubscriptions'),
        await resolver.make('identity.households'),
        await resolver.make('shared.clock'),
      )
    })

    this.app.container.bind('settings.getEffectiveAiSettings', async (resolver) => {
      const { GetEffectiveAiSettings } =
        await import('#application/settings/get-effective-ai-settings.use-case')
      return new GetEffectiveAiSettings(await resolver.make('settings.aiSettingsProvider'))
    })

    this.app.container.bind('settings.setActiveAiProvider', async (resolver) => {
      const { SetActiveAiProvider } =
        await import('#application/settings/set-active-ai-provider.use-case')
      return new SetActiveAiProvider(
        await resolver.make('settings.aiProviderSettingsRepository'),
        await resolver.make('settings.aiSettingsProvider'),
        await resolver.make('identity.households'),
        await resolver.make('shared.idGenerator'),
        await resolver.make('shared.clock'),
      )
    })

    this.app.container.bind('settings.revokePayerSubscriptions', async (resolver) => {
      const { RevokePayerSubscriptions } =
        await import('#application/settings/revoke-payer-subscriptions.use-case')
      return new RevokePayerSubscriptions(
        await resolver.make('settings.subscriptions'),
        await resolver.make('settings.billing'),
        await resolver.make('shared.clock'),
      )
    })

    this.app.container.bind('settings.stripeSignatureVerifier', async (resolver) => {
      const { StripeSignatureVerifier } =
        await import('#infrastructure/settings/stripe-signature-verifier')
      const clock = await resolver.make('shared.clock')
      return new StripeSignatureVerifier(clock)
    })

    this.app.container.singleton('settings.aiProviderSettingsRepository', async () => {
      const { LucidAiProviderSettingsRepository } =
        await import('#infrastructure/database/settings/ai-provider-settings.repository')
      return new LucidAiProviderSettingsRepository()
    })

    this.app.container.singleton('settings.appleStore', async () => {
      const { createAppleStore } = await import('#infrastructure/settings/apple-store.adapter')
      return createAppleStore()
    })

    this.app.container.singleton('settings.appleSubscriptions', async () => {
      const { LucidAppleSubscriptionRepository } =
        await import('#infrastructure/settings/lucid-apple-subscription.repository')
      return new LucidAppleSubscriptionRepository()
    })

    this.app.container.singleton('settings.stripeSubscriptions', async () => {
      const { LucidSubscriptionAdapter } =
        await import('#infrastructure/settings/lucid-subscription.adapter')
      return new LucidSubscriptionAdapter()
    })

    this.app.container.singleton('settings.subscriptions', async () => {
      const { CombinedSubscriptionAdapter } =
        await import('#infrastructure/settings/combined-subscription.adapter')
      return new CombinedSubscriptionAdapter(
        await this.app.container.make('settings.stripeSubscriptions'),
        await this.app.container.make('settings.appleSubscriptions'),
        await this.app.container.make('shared.clock'),
      )
    })

    this.app.container.singleton('settings.billing', async () => {
      const { StripeBillingAdapter } =
        await import('#infrastructure/settings/stripe-billing.adapter')
      return new StripeBillingAdapter()
    })

    this.app.container.singleton('settings.aiQuota', async () => {
      const { LucidAiQuotaAdapter } =
        await import('#infrastructure/settings/lucid-ai-quota.adapter')
      return new LucidAiQuotaAdapter()
    })

    this.app.container.singleton('settings.aiSettingsProvider', async () => {
      const { EnvAiSettingsProvider } =
        await import('#infrastructure/settings/env-ai-settings-provider')
      const repository = await this.app.container.make('settings.aiProviderSettingsRepository')
      const subscriptions = await this.app.container.make('settings.subscriptions')
      const quota = await this.app.container.make('settings.aiQuota')
      const clock = await this.app.container.make('shared.clock')
      return new EnvAiSettingsProvider(repository, subscriptions, quota, clock)
    })

    this.app.container.singleton('settings.resolveReceiptExtractionPort', async () => {
      const { resolveReceiptExtractionAdapter } =
        await import('#infrastructure/settings/ai-provider-registry')
      const aiSettingsProvider = await this.app.container.make('settings.aiSettingsProvider')
      const quota = await this.app.container.make('settings.aiQuota')
      const clock = await this.app.container.make('shared.clock')
      return (householdId: string | null) =>
        resolveReceiptExtractionAdapter(aiSettingsProvider, quota, clock, householdId)
    })

    this.app.container.singleton('settings.resolveRecipeTextParsingPort', async () => {
      const { resolveRecipeTextParsingAdapter } =
        await import('#infrastructure/settings/ai-provider-registry')
      const aiSettingsProvider = await this.app.container.make('settings.aiSettingsProvider')
      const quota = await this.app.container.make('settings.aiQuota')
      const clock = await this.app.container.make('shared.clock')
      return (householdId: string | null) =>
        resolveRecipeTextParsingAdapter(aiSettingsProvider, quota, clock, householdId)
    })

    this.app.container.singleton('settings.resolveRecipeGenerationPort', async () => {
      const { resolveRecipeGenerationAdapter } =
        await import('#infrastructure/settings/ai-provider-registry')
      const aiSettingsProvider = await this.app.container.make('settings.aiSettingsProvider')
      const quota = await this.app.container.make('settings.aiQuota')
      const clock = await this.app.container.make('shared.clock')
      return (householdId: string | null) =>
        resolveRecipeGenerationAdapter(aiSettingsProvider, quota, clock, householdId)
    })

    this.app.container.singleton('settings.resolveFridgeScanExtractionPort', async () => {
      const { resolveFridgeScanExtractionAdapter } =
        await import('#infrastructure/settings/ai-provider-registry')
      const aiSettingsProvider = await this.app.container.make('settings.aiSettingsProvider')
      const quota = await this.app.container.make('settings.aiQuota')
      const clock = await this.app.container.make('shared.clock')
      return (householdId: string | null, usageAlreadyRecorded = false) =>
        resolveFridgeScanExtractionAdapter(
          aiSettingsProvider,
          quota,
          clock,
          householdId,
          usageAlreadyRecorded,
        )
    })
  }
}

declare module '@adonisjs/core/types' {
  interface ContainerBindings {
    'settings.startSubscriptionCheckout': StartSubscriptionCheckout
    'settings.openBillingPortal': OpenBillingPortal
    'settings.handleStripeWebhook': HandleStripeWebhook
    'settings.getEffectiveAiSettings': GetEffectiveAiSettings
    'settings.setActiveAiProvider': SetActiveAiProvider
    'settings.revokePayerSubscriptions': RevokePayerSubscriptions
    'settings.stripeSignatureVerifier': WebhookSignatureVerifier
    'settings.aiProviderSettingsRepository': AiProviderSettingsRepository
    'settings.aiSettingsProvider': AiSettingsProvider
    'settings.subscriptions': SubscriptionPort
    'settings.stripeSubscriptions': SubscriptionPort
    'settings.appleStore': AppleStorePort | null
    'settings.appleSubscriptions': AppleSubscriptionRepository
    'settings.billing': BillingPort
    'settings.aiQuota': AiQuotaPort
    'settings.resolveReceiptExtractionPort': (
      householdId: string | null,
    ) => Promise<ReceiptExtractionPort>
    'settings.resolveRecipeTextParsingPort': (
      householdId: string | null,
    ) => Promise<RecipeTextParsingPort>
    'settings.resolveRecipeGenerationPort': (
      householdId: string | null,
    ) => Promise<RecipeGenerationPort>
    'settings.resolveFridgeScanExtractionPort': (
      householdId: string | null,
      usageAlreadyRecorded?: boolean,
    ) => Promise<FridgeScanExtractionPort>
  }
}
