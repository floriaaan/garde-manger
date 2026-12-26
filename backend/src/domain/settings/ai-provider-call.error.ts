/** Why a configured provider did not answer: worth another try, or refused for good. */
export type AiProviderFailureReason = 'provider_busy' | 'provider_rejected'

/**
 * The provider was reached, or should have been, and the call failed. Domain-owned
 * like the extraction errors, so use cases can name the cause without knowing
 * which SDK raised it.
 */
export class AiProviderCallError extends Error {
  constructor(
    public readonly provider: string,
    public readonly reason: AiProviderFailureReason,
    options?: { cause?: unknown },
  ) {
    super(`AI provider "${provider}" failed: ${reason}.`, options)
  }
}
