import { GoogleGenAI, type Part } from '@google/genai'
import type { AiLanguage } from '#domain/shared/ai-language'
import type {
  RecipeAudioInput,
  RecipeTextParsingPort,
} from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import type { ParsedRecipeDraft } from '#domain/recipe/parsed-recipe-draft'
import { buildRecipeTextParsingPrompt } from '#domain/recipe/recipe-text-parsing-prompt'
import { parseParsedRecipeDraftJson } from '#domain/recipe/parsed-recipe-draft-parser'
import { RecipeTextParsingUnavailableError } from '#domain/recipe/recipe-text-parsing.errors'
import { logAiAdapterFailure } from './log-ai-adapter-failure.js'

const FEATURE = 'recipe-text-parsing'

/** Gemini takes audio natively: transcription and structuring in one call. */
export class GeminiRecipeTextParsingAdapter implements RecipeTextParsingPort {
  readonly supportsAudio = true

  constructor(private readonly apiKey: string) {}

  parseText({ text, language }: { text: string; language?: AiLanguage }): Promise<ParsedRecipeDraft> {
    return this.run([{ text }], language)
  }

  parseAudio({
    buffer,
    mimeType,
    language,
  }: RecipeAudioInput & { language?: AiLanguage }): Promise<ParsedRecipeDraft> {
    return this.run([{ inlineData: { mimeType, data: buffer.toString('base64') } }], language)
  }

  private async run(content: Part[], language?: AiLanguage): Promise<ParsedRecipeDraft> {
    if (!this.apiKey) throw new RecipeTextParsingUnavailableError('gemini')

    const client = new GoogleGenAI({ apiKey: this.apiKey })
    let answer: string
    try {
      const response = await client.models.generateContent({
        model: 'gemini-2.5-flash',
        config: {
          systemInstruction: buildRecipeTextParsingPrompt(language),
          responseMimeType: 'application/json',
        },
        contents: [{ role: 'user', parts: content }],
      })
      answer = response.text ?? ''
    } catch (error) {
      logAiAdapterFailure(FEATURE, 'gemini', error)
      throw error
    }

    try {
      return parseParsedRecipeDraftJson(answer)
    } catch (error) {
      logAiAdapterFailure(FEATURE, 'gemini', error, `answer length ${answer.length}`)
      throw error
    }
  }
}
