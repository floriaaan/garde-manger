import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from '@japa/runner'
import { AiProviderCallError } from '#domain/settings/ai-provider-call.error'
import { GEMINI_MODEL } from '#infrastructure/settings/gemini-model'
import { GeminiReceiptExtractionAdapter } from '#infrastructure/settings/gemini-receipt-extraction.adapter'

const photo = { buffer: Buffer.from('photo'), contentType: 'image/png' }

/** A local stand-in for Google's API: the real SDK runs, nothing leaves the machine. */
async function withGemini(
  answer: { status: number; body: unknown },
  run: (requests: { url: string; body: Record<string, any> }[]) => Promise<void>,
) {
  const requests: { url: string; body: Record<string, any> }[] = []
  const server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => (raw += chunk))
    request.on('end', () => {
      requests.push({ url: request.url ?? '', body: JSON.parse(raw) })
      response.writeHead(answer.status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(answer.body))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const previous = process.env.GOOGLE_GEMINI_BASE_URL
  process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    await run(requests)
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_GEMINI_BASE_URL
    else process.env.GOOGLE_GEMINI_BASE_URL = previous
    await new Promise((resolve) => server.close(resolve))
  }
}

test.group('Gemini adapters', () => {
  test('call the maintained model and ask for JSON', async ({ assert }) => {
    const receipt = { storeName: 'Épicerie', scannedAt: '2026-09-20', totalAmount: 2, items: [] }
    const body = { candidates: [{ content: { parts: [{ text: JSON.stringify(receipt) }] } }] }
    await withGemini({ status: 200, body }, async (requests) => {
      const draft = await new GeminiReceiptExtractionAdapter('fictional').extract(photo)
      assert.equal(draft.storeName, 'Épicerie')
      assert.include(requests[0]!.url, `models/${GEMINI_MODEL}:generateContent`)
      assert.equal(requests[0]!.body.generationConfig.responseMimeType, 'application/json')
    })
  })

  for (const [status, reason] of [
    [400, 'provider_rejected'],
    [403, 'provider_rejected'],
    [404, 'provider_rejected'],
    [429, 'provider_busy'],
    [503, 'provider_busy'],
  ] as const) {
    test(`a ${status} answer reads as ${reason}`, async ({ assert }) => {
      const body = { error: { code: status, message: 'fictional', status: 'X' } }
      await withGemini({ status, body }, async () => {
        const failure = await new GeminiReceiptExtractionAdapter('fictional')
          .extract(photo)
          .catch((error: unknown) => error)
        assert.instanceOf(failure, AiProviderCallError)
        assert.equal((failure as AiProviderCallError).reason, reason)
      })
    })
  }
})
