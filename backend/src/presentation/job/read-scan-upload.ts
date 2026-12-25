import type { HttpContext } from '@adonisjs/core/http'

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
}

export interface ScanUploadRules {
  field: string
  extnames: string[]
  maxFiles: number
}

export interface ScanUpload {
  images: { buffer: Buffer; contentType: string }[]
  received: number
  /** Why the upload as a whole is refused; `null` when every photo is usable. */
  refusal: 'photo_too_large' | 'photo_unsupported' | 'extraction_failed' | null
}

const MAX_PHOTO_SIZE = '10mb'

// Every photo the route accepts at its largest, plus the multipart envelope. A
// reverse proxy in front has its own limit, which must be at least this one.
const maxUploadSize = (rules: ScanUploadRules) => `${rules.maxFiles * 10 + 2}mb`

/**
 * Reads the photos of a scan straight into memory, which is where the job needs
 * them: nothing touches the disk, so nothing has to be cleaned up. The body parser
 * leaves multipart bodies alone (`config/bodyparser.ts`), so this only runs once
 * the route has checked who is asking.
 */
export async function readScanUpload(
  ctx: HttpContext,
  rules: ScanUploadRules,
): Promise<ScanUpload> {
  let received = 0
  ctx.request.multipart?.onFile(
    rules.field,
    { extnames: rules.extnames, size: MAX_PHOTO_SIZE },
    async (part, report) => {
      received += 1
      const keep = received <= rules.maxFiles
      const chunks: Buffer[] = []
      for await (const chunk of part as AsyncIterable<Buffer>) {
        await report(chunk)
        if (keep) chunks.push(chunk)
      }
      return { buffer: Buffer.concat(chunks) }
    },
  )
  try {
    await ctx.request.multipart?.process({ limit: maxUploadSize(rules) })
  } catch (error) {
    if ((error as { code?: string }).code !== 'E_REQUEST_ENTITY_TOO_LARGE') throw error
    return { images: [], received, refusal: 'photo_too_large' }
  }

  const files = ctx.request.files(rules.field)
  const problems = new Set(files.flatMap((file) => file.errors.map(({ type }) => type)))
  const usable = files.slice(0, rules.maxFiles).filter((file) => file.isValid && file.meta?.buffer)
  return {
    images: usable.map((file) => ({
      buffer: file.meta.buffer as Buffer,
      contentType: CONTENT_TYPES[file.extname ?? 'jpg'] ?? 'image/jpeg',
    })),
    received,
    refusal: problems.has('size')
      ? 'photo_too_large'
      : problems.has('extname')
        ? 'photo_unsupported'
        : usable.length === 0 || usable.length !== received
          ? 'extraction_failed'
          : null,
  }
}
