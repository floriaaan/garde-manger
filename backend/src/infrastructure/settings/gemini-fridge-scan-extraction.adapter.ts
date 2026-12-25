import type { AiLanguage } from '#domain/shared/ai-language'
import type { FridgeScanExtractionPort } from '#domain/fridge/interfaces/fridge-scan-extraction-port.interface'
import type { FridgeScanDraft } from '#domain/fridge/fridge-scan-draft'
import { parseFridgeScanDraftJson } from '#domain/fridge/fridge-scan-draft-parser'
import { ReceiptExtractionUnavailableError } from '#domain/receipt/receipt-extraction.errors'
import { buildFridgeScanExtractionPrompt } from '#domain/fridge/fridge-scan-extraction-prompt'
import { generateWithGemini } from './generate-with-gemini.js'
import { logAiAdapterFailure } from './log-ai-adapter-failure.js'

export class GeminiFridgeScanExtractionAdapter implements FridgeScanExtractionPort {
  constructor(private readonly apiKey: string) {}

  async extract(
    image: Buffer,
    language: AiLanguage = 'fr',
    signal?: AbortSignal,
  ): Promise<FridgeScanDraft> {
    if (!this.apiKey) throw new ReceiptExtractionUnavailableError('gemini')

    const text = await generateWithGemini(
      this.apiKey,
      'fridge-scan-extraction',
      [
        { text: buildFridgeScanExtractionPrompt(language) },
        { inlineData: { mimeType: 'image/jpeg', data: image.toString('base64') } },
      ],
      signal,
    )

    try {
      return parseFridgeScanDraftJson(text)
    } catch (error) {
      logAiAdapterFailure('fridge-scan-extraction', 'gemini', error, text.slice(0, 500))
      throw error
    }
  }
}
