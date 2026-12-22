/** Domain-owned so the application layer can catch them — mirrors `recipe-generation.errors.ts`. */
export class RecipeTextParsingUnavailableError extends Error {
  constructor(public readonly provider: string) {
    super(`Recipe text parsing provider "${provider}" has no credentials configured.`)
  }
}

/** The model answered nothing usable (invalid JSON, empty skeleton, refusal). */
export class RecipeTextParsingFailedError extends Error {}

/** Audio sent while neither the active provider nor a transcription service handles it. */
export class AudioDictationUnavailableError extends Error {
  constructor(public readonly provider: string) {
    super(`Provider "${provider}" cannot transcribe audio and no transcription service is configured.`)
  }
}

/** Nothing was said (blank or silent recording) — refused before spending a model call. */
export class EmptyRecipeDictationError extends Error {}
