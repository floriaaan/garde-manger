import type { RecipeAudioInput } from './recipe-text-parsing-port.interface.js'

/** Speech-to-text only — used when the active AI provider cannot take audio. */
export interface TranscriptionPort {
  transcribe(audio: RecipeAudioInput): Promise<string>
}
