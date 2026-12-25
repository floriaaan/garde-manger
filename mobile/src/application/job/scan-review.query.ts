import { useState } from 'react'
import { isJobActive } from '../../domain/job/job.js'
import type { Job, ScanDraft } from '../../domain/job/job.js'
import { useJobQuery } from './jobs.query.js'
import { useScanDraftQuery } from './scan-drafts.query.js'

/** Consecutive polls without the job before giving up: about ten seconds, longer than a network blip. */
const MAX_MISSES = 5

export interface ScanReview {
  job: Job | null
  draftId: string | undefined
  draft: ScanDraft | null
  /** Nothing left to wait for: the draft was imported, discarded or purged, or the server stayed out of reach. */
  unavailable: boolean
  retry: () => void
}

/**
 * What a review screen is waiting for, and whether the wait can still end. The
 * connector answers "nothing" both for a spent draft and for a failed request,
 * so `unavailable` covers the two and always comes with a way to look again.
 */
export function useScanReview(jobId: string | undefined, draftIdParam: string | undefined): ScanReview {
  const [answers, setAnswers] = useState({ lastAt: 0, misses: 0 })
  const { misses } = answers
  const jobQuery = useJobQuery(jobId, { pollWhileMissing: misses < MAX_MISSES })
  const job = jobQuery.data ?? null
  const draftId = draftIdParam ?? job?.result?.draftId
  const draftQuery = useScanDraftQuery(draftId)
  const draft = draftQuery.data ?? null

  const jobMissing = Boolean(jobId) && jobQuery.isSuccess && !job
  // Adjusted while rendering, once per answer from the server.
  if (answers.lastAt !== jobQuery.dataUpdatedAt) {
    setAnswers({ lastAt: jobQuery.dataUpdatedAt, misses: jobMissing ? misses + 1 : 0 })
  }

  const waitingForJob = job ? isJobActive(job) : Boolean(jobId) && misses < MAX_MISSES
  const draftSettled = draftQuery.isFetched && !draftQuery.isFetching
  const failed = job?.status === 'failed'
  const unavailable =
    !draft && !failed && (draftId ? draftSettled && !(job && isJobActive(job)) : Boolean(jobId) && !waitingForJob)

  function retry() {
    setAnswers({ lastAt: jobQuery.dataUpdatedAt, misses: 0 })
    if (jobId) void jobQuery.refetch()
    if (draftId) void draftQuery.refetch()
  }

  return { job, draftId, draft, unavailable, retry }
}
