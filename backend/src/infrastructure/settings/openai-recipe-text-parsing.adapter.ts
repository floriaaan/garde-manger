import OpenAI, { toFile } from 'openai'
import type { AiLanguage } from '#domain/shared/ai-language'
import type {
  RecipeAudioInput,
  RecipeTextParsingPort,
} from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import type { ParsedRecipeDraft } from '#domain/recipe/parsed-recipe-draft'
import { buildRecipeTextParsingPrompt } from '#domain/recipe/recipe-text-parsing-prompt'
import { parseParsedRecipeDraftJson } from '#domain/recipe/parsed-recipe-draft-parser'
import {
  EmptyRecipeDictationError,
  RecipeTextParsingUnavailableError,
} from '#domain/recipe/recipe-text-parsing.errors'
import { logAiAdapterFailure } from './log-ai-adapter-failure.js'

const FEATURE = 'recipe-text-parsing'

/**
 * Failure logs never carry the model's answer: it is the user's own recipe,
 * personal free text the logging policy forbids — only its length.
 */
export class OpenAiRecipeTextParsingAdapter implements RecipeTextParsingPort {
  readonly supportsAudio = true

  constructor(private readonly apiKey: string) {}

  async parseText({ text, language }: { text: string; language?: AiLanguage }): Promise<ParsedRecipeDraft> {
    const client = this.client()
    let answer: string
    try {
      const response = await client.chat.completions.create({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: buildRecipeTextParsingPrompt(language) },
          { role: 'user', content: text },
        ],
      })
      answer = response.choices[0]?.message.content ?? ''
    } catch (error) {
      logAiAdapterFailure(FEATURE, 'openai', error)
      throw error
    }

    try {
      return parseParsedRecipeDraftJson(answer)
    } catch (error) {
      logAiAdapterFailure(FEATURE, 'openai', error, `answer length ${answer.length}`)
      throw error
    }
  }

  async parseAudio({
    buffer,
    mimeType,
    language,
  }: RecipeAudioInput & { language?: AiLanguage }): Promise<ParsedRecipeDraft> {
    const client = this.client()
    let transcript: string
    try {
      const result = await client.audio.transcriptions.create({
        model: 'gpt-4o-transcribe',
        file: await toFile(buffer, 'recipe.m4a', { type: mimeType }),
      })
      transcript = result.text
    } catch (error) {
      logAiAdapterFailure(FEATURE, 'openai', error, 'transcription')
      throw error
    }
    if (!transcript.trim()) throw new EmptyRecipeDictationError('empty transcript')
    return this.parseText({ text: transcript, language })
  }

  private client(): OpenAI {
    if (!this.apiKey) throw new RecipeTextParsingUnavailableError('openai')
    return new OpenAI({ apiKey: this.apiKey })
  }
}
