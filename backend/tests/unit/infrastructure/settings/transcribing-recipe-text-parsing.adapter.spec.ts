import { test } from '@japa/runner'
import { TranscribingRecipeTextParsingAdapter } from '#infrastructure/settings/transcribing-recipe-text-parsing.adapter'
import { withOptionalTranscription } from '#infrastructure/settings/ai-provider-registry'
import type { RecipeTextParsingPort } from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import type { ParsedRecipeDraft } from '#domain/recipe/parsed-recipe-draft'
import { EmptyRecipeDictationError } from '#domain/recipe/recipe-text-parsing.errors'

const draft: ParsedRecipeDraft = { title: 'Soupe', servings: 2, ingredients: [], steps: ['Mixer.'] }

function textOnly(calls: string[]): RecipeTextParsingPort {
  return {
    supportsAudio: false,
    async parseText({ text }) {
      calls.push(text)
      return draft
    },
    async parseAudio() {
      throw new Error('no audio')
    },
  }
}

test.group('TranscribingRecipeTextParsingAdapter', () => {
  test('supports audio by transcribing then parsing the transcript', async ({ assert }) => {
    const calls: string[] = []
    const audioSeen: string[] = []
    const adapter = new TranscribingRecipeTextParsingAdapter(textOnly(calls), {
      async transcribe({ mimeType }) {
        audioSeen.push(mimeType)
        return 'deux carottes, mixer'
      },
    })

    assert.isTrue(adapter.supportsAudio)
    const result = await adapter.parseAudio({ buffer: Buffer.from('x'), mimeType: 'audio/mp4', language: 'fr' })
    assert.deepEqual(result, draft)
    assert.deepEqual(audioSeen, ['audio/mp4'])
    assert.deepEqual(calls, ['deux carottes, mixer'])
  })

  test('delegates text unchanged', async ({ assert }) => {
    const calls: string[] = []
    const adapter = new TranscribingRecipeTextParsingAdapter(textOnly(calls), {
      async transcribe() {
        throw new Error('must not be called')
      },
    })
    await adapter.parseText({ text: 'coller' })
    assert.deepEqual(calls, ['coller'])
  })

  test('withOptionalTranscription leaves audio-capable adapters untouched', ({ assert }) => {
    const capable: RecipeTextParsingPort = { ...textOnly([]), supportsAudio: true }
    assert.strictEqual(withOptionalTranscription(capable), capable)
  })

  test('an empty transcript is refused before any model call', async ({ assert }) => {
    const calls: string[] = []
    const adapter = new TranscribingRecipeTextParsingAdapter(textOnly(calls), {
      async transcribe() {
        return '   '
      },
    })
    await assert.rejects(
      () => adapter.parseAudio({ buffer: Buffer.from('x'), mimeType: 'audio/mp4' }),
      EmptyRecipeDictationError as never,
    )
    assert.deepEqual(calls, [])
  })
})

