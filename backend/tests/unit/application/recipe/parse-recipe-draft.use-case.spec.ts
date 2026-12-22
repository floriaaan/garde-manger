import { test } from '@japa/runner'
import { ParseRecipeDraft } from '#application/recipe/parse-recipe-draft.use-case'
import { AiQuotaExceededError } from '#domain/settings/ai-quota-exceeded.error'
import {
  EmptyRecipeDictationError,
  RecipeTextParsingUnavailableError,
} from '#domain/recipe/recipe-text-parsing.errors'
import type { RecipeTextParsingPort } from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'

function failingPort(error: Error): RecipeTextParsingPort {
  return {
    supportsAudio: true,
    async parseText() {
      throw error
    },
    async parseAudio() {
      throw error
    },
  }
}

test.group('ParseRecipeDraft', () => {
  test('a spent quota is reported like other AI calls', async ({ assert }) => {
    const useCase = new ParseRecipeDraft(async () => {
      throw new AiQuotaExceededError(5)
    })
    const result = await useCase.execute({ householdId: 'h_1', text: 'crêpes' })
    assert.deepEqual(result, { ok: false, error: 'ai_quota_exceeded' } as never)
  })

  test('an unconfigured provider is reported, not thrown', async ({ assert }) => {
    const useCase = new ParseRecipeDraft(async () => {
      throw new RecipeTextParsingUnavailableError('ollama')
    })
    const result = await useCase.execute({ householdId: 'h_1', text: 'crêpes' })
    assert.deepEqual(result, { ok: false, error: 'provider_not_configured' } as never)
  })

  test('empty input never reaches the provider', async ({ assert }) => {
    let resolved = false
    const useCase = new ParseRecipeDraft(async () => {
      resolved = true
      throw new Error('unreachable')
    })
    const result = await useCase.execute({ householdId: 'h_1', text: '  ' })
    assert.deepEqual(result, { ok: false, error: 'empty_recipe_text' } as never)
    assert.isFalse(resolved)
  })

  test('a provider SDK or network failure is a retryable 502, not a 500', async ({ assert }) => {
    const useCase = new ParseRecipeDraft(async () => failingPort(new Error('ECONNRESET')))
    const result = await useCase.execute({ householdId: 'h_1', text: 'crêpes' })
    assert.deepEqual(result, { ok: false, error: 'recipe_parsing_failed' } as never)
  })

  test('a silent recording is reported as empty', async ({ assert }) => {
    const useCase = new ParseRecipeDraft(async () => failingPort(new EmptyRecipeDictationError('empty')))
    const result = await useCase.execute({
      householdId: 'h_1',
      audio: { buffer: Buffer.from('x'), mimeType: 'audio/mp4' },
    })
    assert.deepEqual(result, { ok: false, error: 'empty_recipe_text' } as never)
  })
})
