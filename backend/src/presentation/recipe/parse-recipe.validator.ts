import vine from '@vinejs/vine'

/** Text branch of `POST /api/recipes/parse`; the audio branch is a multipart `audio` file. */
export const parseRecipeTextValidator = vine.compile(
  vine.object({
    text: vine.string().maxLength(10_000).optional(),
    language: vine.enum(['fr', 'en'] as const).optional(),
  }),
)

export const RECIPE_AUDIO_RULES = { extnames: ['m4a', 'mp4', 'aac', 'webm', 'wav'], size: '10mb' }

export const RECIPE_AUDIO_CONTENT_TYPES: Record<string, string> = {
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  webm: 'audio/webm',
  wav: 'audio/wav',
}
