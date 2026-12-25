import type { Job } from '../job.aggregate.js'
import type { ScanDraft } from '../scan-draft.js'

export interface JobRepository {
  save(job: Job): Promise<void>
  /** Job and draft commit together — never a finished job without a readable draft. */
  saveWithDraft(job: Job, draft: ScanDraft): Promise<void>
  findById(id: string): Promise<Job | null>
  /** Active jobs, plus finished ones since `since`; dismissed ones included, flagged by `dismissedAt`. */
  listForHousehold(householdId: string, since: Date): Promise<Job[]>
  /** Atomically claims one runnable job (one running job per household). `null` = nothing to do. */
  claimNext(now: Date): Promise<Job | null>
  /**
   * Jobs whose worker died mid-flight go back to the queue, or fail once their
   * attempts are spent: one that takes the process down must not do it forever.
   */
  releaseExpiredLeases(before: Date, now: Date): Promise<{ requeued: number; failed: number }>
  delete(id: string): Promise<void>
  countQueued(): Promise<number>
  deleteFinishedBefore(before: Date): Promise<number>
}
