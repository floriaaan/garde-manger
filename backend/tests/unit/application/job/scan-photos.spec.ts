import { test } from '@japa/runner'
import { RunJob } from '#application/job/run-job.use-case'
import type { RunJobDeps } from '#application/job/run-job.use-case'
import { Job } from '#domain/job/job.aggregate'
import type { ScanDraft } from '#domain/job/scan-draft'
import type { FridgeScanDraft } from '#domain/fridge/fridge-scan-draft'
import { AiProviderCallError } from '#domain/settings/ai-provider-call.error'
import { AiQuotaExceededError } from '#domain/settings/ai-quota-exceeded.error'
import { ReceiptExtractionParseError } from '#domain/receipt/receipt-extraction.errors'

const now = new Date('2026-12-20T10:00:00Z')
const refused = () => new AiProviderCallError('gemini', 'provider_rejected')
const busy = () => new AiProviderCallError('gemini', 'provider_busy')

/** Every photo holds one product named after it. `answers` are the photos' failures, in order. */
function scanOf(
  photos: string[],
  failures: Record<string, (Error | null)[]>,
  onRead: () => void = () => {},
) {
  const job = Job.create({
    id: 'j1',
    householdId: 'h1',
    createdBy: 'u1',
    kind: 'fridge_scan',
    input: { imageKeys: photos },
    total: photos.length,
    traceparent: null,
    now,
  })
  let draft: ScanDraft | null = null
  const read: string[] = []
  const deps = {
    jobs: {
      save: async () => {},
      saveWithDraft: async (_job: Job, saved: ScanDraft) => {
        draft = saved
      },
    },
    drafts: { findById: async () => draft },
    storage: { read: async (key: string) => ({ buffer: Buffer.from(key), contentType: 'x' }) },
    idGenerator: { next: () => 'd1' },
    clock: { now: () => now },
    resolveFridgeScanExtraction: async () => ({
      extract: async (photo: Buffer) => {
        const name = photo.toString()
        read.push(name)
        onRead()
        const failure = failures[name]?.shift()
        if (failure) throw failure
        const location = 'fridge' as const
        return {
          items: [
            { name, quantity: 1, unit: 'pièce', category: null, location, expiresInDays: null },
          ],
        }
      },
    }),
    reportFailure: () => {},
    unitTimeoutMs: 1_000,
    draftTtlHours: 48,
  } as unknown as RunJobDeps
  return {
    read,
    lockedAt: () => job.lockedAt,
    state: () => ({ status: job.status, ...job.progress }),
    products: () => (draft?.payload as FridgeScanDraft | undefined)?.items.map((i) => i.name),
    /** The queue hands the job out again: one more attempt. */
    run: async () => {
      const { props } = job as unknown as { props: { attempts: number } }
      props.attempts++
      await new RunJob(deps).execute(job)
    },
    retry: () => job.requeue(now),
  }
}

test.group('RunJob: every photo is read or reported', () => {
  test('a refused photo does not stop the ones after it', async ({ assert }) => {
    for (const refusedPhoto of ['a', 'b']) {
      const scan = scanOf(['a', 'b', 'c'], { [refusedPhoto]: [refused()] })
      await scan.run()
      const others = ['a', 'b', 'c'].filter((photo) => photo !== refusedPhoto)
      assert.deepEqual(scan.products(), others)
      const failed = [['a', 'b'].indexOf(refusedPhoto)]
      assert.deepEqual(scan.state(), { status: 'succeeded', total: 3, done: 2, failed })
    }
  })

  test('a busy provider costs neither the photos already read nor another reading', async ({
    assert,
  }) => {
    const scan = scanOf(['a', 'b', 'c'], { c: [busy()] })
    await scan.run()
    assert.deepEqual(scan.state(), { status: 'succeeded', total: 3, done: 2, failed: [2] })
    assert.deepEqual(scan.products(), ['a', 'b'])
    scan.retry()
    await scan.run()
    assert.deepEqual(scan.products(), ['a', 'b', 'c'])
    assert.deepEqual(scan.read, ['a', 'b', 'c', 'c'])
  })

  test('a scan with one photo worth retrying is retried, whatever the others got', async ({
    assert,
  }) => {
    const scan = scanOf(['a', 'b'], { a: [new Error('hiccup')], b: [refused()] })
    await scan.run()
    assert.equal(scan.state().status, 'queued')

    const unreadable = new ReceiptExtractionParseError('bad')
    const mixed = scanOf(['a', 'b'], { a: [unreadable], b: [refused()] })
    await mixed.run()
    assert.equal(mixed.state().status, 'queued')
  })

  test('the queue knows the scan is alive after each photo', async ({ assert }) => {
    const leases: (Date | null)[] = []
    const scan = scanOf(['a', 'b'], {}, () => leases.push(scan.lockedAt()))
    await scan.run()
    assert.deepEqual(leases, [null, now])
  })

  test('photos left unread by a spent quota are reported, and a retry reads them', async ({
    assert,
  }) => {
    const scan = scanOf(['a', 'b', 'c'], { b: [new AiQuotaExceededError(5)] })
    await scan.run()
    assert.deepEqual(scan.state(), { status: 'succeeded', total: 3, done: 1, failed: [1, 2] })
    scan.retry()
    await scan.run()
    assert.deepEqual(scan.state(), { status: 'succeeded', total: 3, done: 3, failed: [] })
    assert.deepEqual(scan.products(), ['a', 'b', 'c'])
  })

  test('an interrupted retry keeps the photo it had read, without paying for it twice', async ({
    assert,
  }) => {
    for (const interruption of [busy(), new Error('database hiccup')]) {
      const scan = scanOf(['a', 'b', 'c'], { b: [refused()], c: [refused(), interruption] })
      await scan.run()
      scan.retry()
      await scan.run()
      assert.deepEqual(scan.state(), { status: 'queued', total: 3, done: 2, failed: [2] })
      await scan.run()
      assert.deepEqual(scan.products(), ['a', 'b', 'c'])
      assert.deepEqual(scan.state(), { status: 'succeeded', total: 3, done: 3, failed: [] })
      assert.deepEqual(scan.read, ['a', 'b', 'c', 'b', 'c', 'c'])
    }
  })
})
