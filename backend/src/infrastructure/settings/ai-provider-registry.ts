import env from '#start/env'
import { GeminiReceiptExtractionAdapter } from './gemini-receipt-extraction.adapter.js'
import { OpenAiReceiptExtractionAdapter } from './openai-receipt-extraction.adapter.js'
import { OllamaReceiptExtractionAdapter } from './ollama-receipt-extraction.adapter.js'
import { GeminiRecipeGenerationAdapter } from './gemini-recipe-generation.adapter.js'
import { OpenAiRecipeGenerationAdapter } from './openai-recipe-generation.adapter.js'
import { OllamaRecipeGenerationAdapter } from './ollama-recipe-generation.adapter.js'
import { GeminiFridgeScanExtractionAdapter } from './gemini-fridge-scan-extraction.adapter.js'
import { OpenAiFridgeScanExtractionAdapter } from './openai-fridge-scan-extraction.adapter.js'
import { OllamaFridgeScanExtractionAdapter } from './ollama-fridge-scan-extraction.adapter.js'
import { GeminiRecipeTextParsingAdapter } from './gemini-recipe-text-parsing.adapter.js'
import { OpenAiRecipeTextParsingAdapter } from './openai-recipe-text-parsing.adapter.js'
import { OllamaRecipeTextParsingAdapter } from './ollama-recipe-text-parsing.adapter.js'
import { OpenAiCompatibleTranscriptionAdapter } from './openai-compatible-transcription.adapter.js'
import { TranscribingRecipeTextParsingAdapter } from './transcribing-recipe-text-parsing.adapter.js'
import type { RecipeTextParsingPort } from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import { RecipeTextParsingUnavailableError } from '#domain/recipe/recipe-text-parsing.errors'
import type { AiSettingsProvider } from '#domain/settings/interfaces/ai-settings-provider.interface'
import type { AiQuotaPort } from '#domain/settings/interfaces/ai-quota-port.interface'
import type { ReceiptExtractionPort } from '#domain/receipt/interfaces/receipt-extraction-port.interface'
import type { RecipeGenerationPort } from '#domain/recipe/interfaces/recipe-generation-port.interface'
import type { FridgeScanExtractionPort } from '#domain/fridge/interfaces/fridge-scan-extraction-port.interface'
import type { AiProvider } from '#domain/settings/ai-provider.vo'
import type { Clock } from '#domain/shared/clock.interface'
import { AiQuotaExceededError } from '#domain/settings/ai-quota-exceeded.error'
import { ReceiptExtractionUnavailableError } from '#domain/receipt/receipt-extraction.errors'
import { RecipeGenerationUnavailableError } from '#domain/recipe/recipe-generation.errors'

/**
 * Cheap DB read on every call (via `settings.resolveEffective()`), no adapter
 * rebuild unless the household's `activeProvider` changed — same hot-reload
 * mechanism `arr` uses for `getAuthInstance`
 * (`~/dev/arr/backend/src/infrastructure/auth/better-auth/instance.ts:163-181`).
 *
 * The cache is keyed by provider, not by household: adapters are built from
 * env credentials alone and hold no per-foyer state, so two foyers on the
 * same provider share one raw instance. Quota is enforced and recorded one
 * layer up (`wrap`), around the cached instance, since it *is* per-household.
 */
function createResolver<T>(
  build: (provider: AiProvider) => T,
  unavailable: (provider: AiProvider) => Error,
  wrap: (adapter: T, onSuccess: () => Promise<void>) => T,
) {
  const cache = new Map<AiProvider, T>()
  let testOverride: T | null = null

  return {
    /**
     * Test-only seam — when set, `resolve` short-circuits to it instead of
     * resolving env/DB-backed settings and constructing a real SDK client.
     * Never call this outside a test; the exported names are prefixed `__`
     * specifically to stand out at call sites.
     */
    setOverrideForTests(port: T | null): void {
      testOverride = port
      cache.clear()
    },

    async resolve(
      settings: AiSettingsProvider,
      quota: AiQuotaPort,
      clock: Clock,
      householdId: string | null,
      usageAlreadyRecorded = false,
    ): Promise<T> {
      if (testOverride) return testOverride

      const effective = await settings.resolveEffective(householdId)
      const provider = effective.activeProvider

      if (!effective.availableProviders.includes(provider)) throw unavailable(provider)

      // Quota lapses can outlive the provider choice — refused here rather
      // than letting the adapter spend the operator's key on a call that
      // will never be billed back.
      const { access } = effective
      if (
        !usageAlreadyRecorded &&
        access.plan !== 'self-hosted' &&
        access.limit !== null &&
        access.used >= access.limit
      ) {
        throw new AiQuotaExceededError(access.limit)
      }

      const cached = cache.get(provider) ?? build(provider)
      cache.set(provider, cached)

      // Remaining photos/retries belong to the scan whose first success was already charged.
      if (usageAlreadyRecorded || access.plan === 'self-hosted' || !householdId) return cached
      return wrap(cached, () => quota.record(householdId, clock.now()))
    },
  }
}

const receiptExtraction = createResolver<ReceiptExtractionPort>(
  (provider) => {
    switch (provider) {
      case 'gemini':
        return new GeminiReceiptExtractionAdapter(env.get('GEMINI_API_KEY', ''))
      case 'openai':
        return new OpenAiReceiptExtractionAdapter(env.get('OPENAI_API_KEY', ''))
      case 'ollama':
        return new OllamaReceiptExtractionAdapter(
          env.get('OLLAMA_BASE_URL', 'http://localhost:11434'),
          env.get('OLLAMA_VISION_MODEL', ''),
        )
    }
  },
  (provider) => new ReceiptExtractionUnavailableError(provider),
  (adapter, onSuccess) => ({
    async extract(image, language) {
      const draft = await adapter.extract(image, language)
      await onSuccess()
      return draft
    },
  }),
)

const recipeGeneration = createResolver<RecipeGenerationPort>(
  (provider) => {
    switch (provider) {
      case 'gemini':
        return new GeminiRecipeGenerationAdapter(env.get('GEMINI_API_KEY', ''))
      case 'openai':
        return new OpenAiRecipeGenerationAdapter(env.get('OPENAI_API_KEY', ''))
      case 'ollama':
        return new OllamaRecipeGenerationAdapter(
          env.get('OLLAMA_BASE_URL', 'http://localhost:11434'),
          env.get('OLLAMA_TEXT_MODEL', ''),
        )
    }
  },
  (provider) => new RecipeGenerationUnavailableError(provider),
  (adapter, onSuccess) => ({
    async generate(context) {
      const drafts = await adapter.generate(context)
      await onSuccess()
      return drafts
    },
  }),
)

const fridgeScanExtraction = createResolver<FridgeScanExtractionPort>(
  (provider) => {
    switch (provider) {
      case 'gemini':
        return new GeminiFridgeScanExtractionAdapter(env.get('GEMINI_API_KEY', ''))
      case 'openai':
        return new OpenAiFridgeScanExtractionAdapter(env.get('OPENAI_API_KEY', ''))
      case 'ollama':
        return new OllamaFridgeScanExtractionAdapter(
          env.get('OLLAMA_BASE_URL', 'http://localhost:11434'),
          env.get('OLLAMA_VISION_MODEL', ''),
        )
    }
  },
  // Fridge scan is a vision call like the receipt one, and shares its errors.
  (provider) => new ReceiptExtractionUnavailableError(provider),
  (adapter, onSuccess) => ({
    async extract(image, language) {
      const draft = await adapter.extract(image, language)
      await onSuccess()
      return draft
    },
  }),
)

/**
 * Wraps a text-only adapter with the optional transcription service when one
 * is configured, so `supportsAudio` reflects what this instance can really do.
 */
export function withOptionalTranscription(adapter: RecipeTextParsingPort): RecipeTextParsingPort {
  const url = env.get('TRANSCRIPTION_URL', '')
  if (adapter.supportsAudio || !url) return adapter
  return new TranscribingRecipeTextParsingAdapter(
    adapter,
    new OpenAiCompatibleTranscriptionAdapter(
      url,
      env.get('TRANSCRIPTION_MODEL', 'whisper-1'),
      env.get('TRANSCRIPTION_API_KEY', ''),
    ),
  )
}

const recipeTextParsing = createResolver<RecipeTextParsingPort>(
  (provider) => {
    switch (provider) {
      case 'gemini':
        return new GeminiRecipeTextParsingAdapter(env.get('GEMINI_API_KEY', ''))
      case 'openai':
        return new OpenAiRecipeTextParsingAdapter(env.get('OPENAI_API_KEY', ''))
      case 'ollama':
        return withOptionalTranscription(
          new OllamaRecipeTextParsingAdapter(
            env.get('OLLAMA_BASE_URL', 'http://localhost:11434'),
            env.get('OLLAMA_TEXT_MODEL', ''),
          ),
        )
    }
  },
  (provider) => new RecipeTextParsingUnavailableError(provider),
  (adapter, onSuccess) => ({
    supportsAudio: adapter.supportsAudio,
    async parseText(input) {
      const draft = await adapter.parseText(input)
      await onSuccess()
      return draft
    },
    async parseAudio(input) {
      const draft = await adapter.parseAudio(input)
      await onSuccess()
      return draft
    },
  }),
)

/** Whether recipe dictation by audio works with this provider on this instance. */
export function providerSupportsAudioDictation(provider: AiProvider): boolean {
  return provider !== 'ollama' || env.get('TRANSCRIPTION_URL', '') !== ''
}

export function __setRecipeTextParsingOverrideForTests(port: RecipeTextParsingPort | null): void {
  recipeTextParsing.setOverrideForTests(port)
}

export function resolveRecipeTextParsingAdapter(
  settings: AiSettingsProvider,
  quota: AiQuotaPort,
  clock: Clock,
  householdId: string | null,
): Promise<RecipeTextParsingPort> {
  return recipeTextParsing.resolve(settings, quota, clock, householdId)
}

export function __setReceiptExtractionOverrideForTests(port: ReceiptExtractionPort | null): void {
  receiptExtraction.setOverrideForTests(port)
}

export function __setRecipeGenerationOverrideForTests(port: RecipeGenerationPort | null): void {
  recipeGeneration.setOverrideForTests(port)
}

export function __setFridgeScanExtractionOverrideForTests(
  port: FridgeScanExtractionPort | null,
): void {
  fridgeScanExtraction.setOverrideForTests(port)
}

export function resolveReceiptExtractionAdapter(
  settings: AiSettingsProvider,
  quota: AiQuotaPort,
  clock: Clock,
  householdId: string | null,
): Promise<ReceiptExtractionPort> {
  return receiptExtraction.resolve(settings, quota, clock, householdId)
}

export function resolveRecipeGenerationAdapter(
  settings: AiSettingsProvider,
  quota: AiQuotaPort,
  clock: Clock,
  householdId: string | null,
): Promise<RecipeGenerationPort> {
  return recipeGeneration.resolve(settings, quota, clock, householdId)
}

export function resolveFridgeScanExtractionAdapter(
  settings: AiSettingsProvider,
  quota: AiQuotaPort,
  clock: Clock,
  householdId: string | null,
  usageAlreadyRecorded = false,
): Promise<FridgeScanExtractionPort> {
  return fridgeScanExtraction.resolve(settings, quota, clock, householdId, usageAlreadyRecorded)
}
