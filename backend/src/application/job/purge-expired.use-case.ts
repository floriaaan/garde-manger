import type { UseCase } from '#application/shared/use-case'
import type { ScanDraftRepository } from '#domain/job/interfaces/scan-draft-repository.interface'
import type { JobRepository } from '#domain/job/interfaces/job-repository.interface'
import type { ReceiptRepository } from '#domain/receipt/interfaces/receipt-repository.interface'
import type { StorageService } from '#domain/shared/interfaces/storage.interface'
import type { Clock } from '#domain/shared/clock.interface'
import { deleteUnusedPhotos } from './delete-unused-photos.js'

const JOB_RETENTION_MS = 30 * 24 * 3_600_000

export interface PurgeExpiredOutput {
  drafts: number
  jobs: number
  photos: number
}

/**
 * Expired/discarded drafts, then long-finished jobs, each with its photos —
 * a failed scan keeps them until then, so it can be retried. Imported receipts
 * keep theirs. Photos go first: a purge cut short is picked up by the next one.
 */
export class PurgeExpired implements UseCase<void, PurgeExpiredOutput> {
  constructor(
    private readonly drafts: ScanDraftRepository,
    private readonly jobs: JobRepository,
    private readonly receipts: ReceiptRepository,
    private readonly storage: StorageService,
    private readonly clock: Clock,
  ) {}

  async execute(): Promise<PurgeExpiredOutput> {
    const now = this.clock.now()
    const drafts = await this.drafts.listPurgeable(now)
    const jobs = await this.jobs.listFinishedBefore(new Date(now.getTime() - JOB_RETENTION_MS))
    let photos = 0
    let purgedDrafts = 0
    for (const draft of drafts) {
      // Someone importing it right now keeps its photos; the next purge removes the row.
      if (draft.status === 'pending' && !(await this.drafts.discard(draft.id))) continue
      purgedDrafts++
      photos += await deleteUnusedPhotos(draft.imageKeys, this.receipts, this.storage)
      await this.drafts.delete(draft.id)
    }
    for (const job of jobs) {
      photos += await deleteUnusedPhotos(job.input.imageKeys ?? [], this.receipts, this.storage)
      await this.jobs.delete(job.id)
    }
    return { drafts: purgedDrafts, jobs: jobs.length, photos }
  }
}
