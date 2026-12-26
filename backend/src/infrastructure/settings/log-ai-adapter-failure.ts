import logger from '@adonisjs/core/services/logger'

/**
 * Every AI-provider adapter's only source of truth for *why* a call failed
 * — shared across receipt extraction, fridge scan and recipe generation (all have
 * the same three-provider shape: Gemini/OpenAI/Ollama, each catching its own
 * errors). The use-case one layer up converts anything an adapter throws into
 * a short cause for the client; without a log at the point of failure, the
 * actual one left no trace anywhere.
 *
 * The answer itself is never logged — it is the content of someone's receipt or
 * fridge. Its shape is enough to tell a cut answer from prose from a wrong JSON.
 */
export function logAiAdapterFailure(
  feature: string,
  provider: string,
  error: unknown,
  detail: { answer?: string; status?: number; url?: string } = {},
): void {
  logger.warn(
    {
      feature,
      provider,
      'event.outcome': 'failure',
      err: error,
      ...(detail.answer === undefined ? {} : { answer: answerShape(detail.answer) }),
      ...(detail.status === undefined ? {} : { 'http.response.status_code': detail.status }),
      ...(detail.url && URL.canParse(detail.url) ? { host: new URL(detail.url).host } : {}),
    },
    `${feature} failed`,
  )
}

export function answerShape(answer: string) {
  const text = answer.trim()
  let validJson = true
  try {
    JSON.parse(text)
  } catch {
    validJson = false
  }
  return {
    length: text.length,
    startsLikeJson: /^(```(json)?\s*)?[[{]/.test(text),
    endsLikeJson: /[\]}](\s*```)?$/.test(text),
    validJson,
  }
}
