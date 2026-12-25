import type { AiLanguage } from '#domain/shared/ai-language'
import type {
  ReceiptExtractionPort,
  ReceiptFile,
} from '#domain/receipt/interfaces/receipt-extraction-port.interface'
import type { ReceiptDraft } from '#domain/receipt/receipt-draft'
import { parseReceiptDraftJson } from '#domain/receipt/receipt-draft-parser'
import { ReceiptExtractionUnavailableError } from '#domain/receipt/receipt-extraction.errors'
import { buildReceiptExtractionPrompt } from '#domain/receipt/receipt-extraction-prompt'
import { generateWithGemini } from './generate-with-gemini.js'
import { logAiAdapterFailure } from './log-ai-adapter-failure.js'

export class GeminiReceiptExtractionAdapter implements ReceiptExtractionPort {
  constructor(private readonly apiKey: string) {}

  async extract(
    { buffer, contentType }: ReceiptFile,
    language: AiLanguage = 'fr',
    signal?: AbortSignal,
  ): Promise<ReceiptDraft> {
    if (!this.apiKey) throw new ReceiptExtractionUnavailableError('gemini')

    const text = await generateWithGemini(
      this.apiKey,
      'receipt-extraction',
      [
        { text: buildReceiptExtractionPrompt(language) },
        // Gemini reads a PDF the same way it reads a photo — no separate
        // API, just the real mime type instead of a hardcoded JPEG one.
        { inlineData: { mimeType: contentType, data: buffer.toString('base64') } },
      ],
      signal,
    )

    try {
      return parseReceiptDraftJson(text)
    } catch (error) {
      logAiAdapterFailure('receipt-extraction', 'gemini', error, text.slice(0, 500))
      throw error
    }
  }
}
