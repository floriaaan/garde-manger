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
}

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
    { extnames: rules.extnames, size: '10mb' },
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
  await ctx.request.multipart?.process()

  const usable = ctx.request
    .files(rules.field)
    .slice(0, rules.maxFiles)
    .filter((file) => file.isValid && file.meta?.buffer)
  return {
    images: usable.map((file) => ({
      buffer: file.meta.buffer as Buffer,
      contentType: CONTENT_TYPES[file.extname ?? 'jpg'] ?? 'image/jpeg',
    })),
    received,
  }
}
