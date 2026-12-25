import { GoogleGenAI } from '@google/genai'
import type { Part } from '@google/genai'
import { GEMINI_MODEL } from './gemini-model.js'
import { logAiAdapterFailure } from './log-ai-adapter-failure.js'
import { toAiProviderCallError } from './to-ai-provider-call-error.js'

/** One Gemini call, constrained to answer JSON. Returns the raw text; each feature owns its parser. */
export async function generateWithGemini(
  apiKey: string,
  feature: string,
  parts: Part[],
  signal?: AbortSignal,
): Promise<string> {
  const client = new GoogleGenAI({ apiKey })
  try {
    const response = await client.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ role: 'user', parts }],
      config: { responseMimeType: 'application/json', abortSignal: signal },
    })
    return response.text ?? ''
  } catch (error) {
    logAiAdapterFailure(feature, 'gemini', error)
    throw toAiProviderCallError('gemini', error)
  }
}
