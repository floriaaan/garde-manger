import { test } from '@japa/runner'
import { PurgeExpired } from '#application/job/purge-expired.use-case'
import { DismissJob } from '#application/job/dismiss-job.use-case'
import { DeleteHousehold } from '#application/identity/delete-household.use-case'
import { Job } from '#domain/job/job.aggregate'
import { Receipt } from '#domain/receipt/receipt.entity'
import type { JobRepository } from '#domain/job/interfaces/job-repository.interface'
import type { ScanDraftRepository } from '#domain/job/interfaces/scan-draft-repository.interface'
import type { ReceiptRepository } from '#domain/receipt/interfaces/receipt-repository.interface'
import type { HouseholdRepository } from '#domain/identity/interfaces/household-repository.interface'
import type { SubscriptionPort } from '#domain/settings/interfaces/subscription-port.interface'
import type { BillingPort } from '#domain/settings/interfaces/billing-port.interface'
import type { ScanDraft } from '#domain/job/scan-draft'

const now = new Date('2026-10-30T10:00:00Z')
const clock = { now: () => now }

function setup(usedByReceipts: string[] = []) {
  const deleted: string[] = []
  const storage = {
    save: async () => {},
    read: async () => null,
    delete: async (key: string) => {
      deleted.push(key)
    },
    deleteFolder: async (folder: string) => {
      deleted.push(`${folder}/*`)
    },
  }
  const receipts = {
    findUsedImageKeys: async (keys: string[]) =>
      new Set(keys.filter((key) => usedByReceipts.includes(key))),
  } as unknown as ReceiptRepository
  return { deleted, storage, receipts }
}

function failedJob(imageKeys: string[]) {
  const job = Job.create({
    id: 'j_1',
    householdId: 'h_1',
    createdBy: 'u_1',
    kind: 'receipt_scan',
    input: { imageKeys },
    total: 1,
    traceparent: null,
    now,
  })
  job.fail('provider_rejected', now)
  return job
}

const importedDraft = (imageKeys: string[]) =>
  ({ id: 'd_1', status: 'imported', imageKeys }) as unknown as ScanDraft

test.group('Scan photos nobody can see any more', () => {
  test('the purge removes the photos of old failed scans, never one a receipt shows', async ({
    assert,
  }) => {
    const { deleted, storage, receipts } = setup(['on-a-receipt', 'draft-on-a-receipt'])
    const jobs = {
      listFinishedBefore: async () => [failedJob(['failed', 'on-a-receipt'])],
      delete: async () => {},
    } as unknown as JobRepository
    const drafts = {
      listPurgeable: async () => [importedDraft(['draft-on-a-receipt', 'leftover'])],
      delete: async () => {},
    } as unknown as ScanDraftRepository

    const purged = await new PurgeExpired(drafts, jobs, receipts, storage, clock).execute()

    assert.deepEqual(deleted, ['leftover', 'failed'])
    assert.deepEqual(purged, { drafts: 1, jobs: 1, photos: 2 })
  })

  test('the purge leaves alone an expired draft someone is importing', async ({ assert }) => {
    const { deleted, storage, receipts } = setup()
    const expired = { id: 'd_1', status: 'pending', imageKeys: ['photo'] } as unknown as ScanDraft
    const removed: string[] = []
    const purge = (claimed: boolean) => {
      const drafts = {
        listPurgeable: async () => [expired],
        discard: async () => claimed,
        delete: async (id: string) => void removed.push(id),
      } as unknown as ScanDraftRepository
      const jobs = { listFinishedBefore: async () => [] } as unknown as JobRepository
      return new PurgeExpired(drafts, jobs, receipts, storage, clock).execute()
    }

    assert.deepEqual(await purge(false), { drafts: 0, jobs: 0, photos: 0 })
    assert.deepEqual([...deleted, ...removed], [])
    assert.deepEqual(await purge(true), { drafts: 1, jobs: 0, photos: 1 })
    assert.deepEqual([...deleted, ...removed], ['photo', 'd_1'])
  })

  test('hiding a failed scan keeps its photos, deleting it removes them', async ({ assert }) => {
    const { deleted, storage, receipts } = setup(['on-a-receipt'])
    const job = failedJob(['failed', 'on-a-receipt'])
    const removed: string[] = []
    const jobs = {
      findById: async () => job,
      save: async () => {},
      delete: async (id: string) => {
        removed.push(id)
      },
    } as unknown as JobRepository
    const drafts = {} as unknown as ScanDraftRepository
    const dismiss = new DismissJob(jobs, drafts, receipts, storage, clock)

    await dismiss.execute({ householdId: 'h_1', jobId: 'j_1' })
    assert.lengthOf(deleted, 0)

    await dismiss.execute({ householdId: 'h_1', jobId: 'j_1' })
    assert.deepEqual(deleted, ['failed'])
    assert.deepEqual(removed, ['j_1'])
  })

  test('a deleted household leaves no photo, and a storage failure does not block it', async ({
    assert,
  }) => {
    const { deleted, storage } = setup()
    const receipt = Receipt.create({
      id: 'r_1',
      householdId: 'h_1',
      storeName: 'X',
      scannedAt: now,
      totalAmount: 1,
      itemsCount: 0,
      imageKey: 'elsewhere/r_1',
      createdAt: now,
    })
    const receipts = { findByHousehold: async () => [receipt] } as unknown as ReceiptRepository
    let households = 1
    const repository = {
      findByUserId: async () => ({ id: 'h_1', ownerId: 'u_1' }),
      delete: async () => {
        households = 0
      },
    } as unknown as HouseholdRepository
    const reported: unknown[] = []
    const householdsAtCancel: number[] = []
    const remove = (broken = false) =>
      new DeleteHousehold(
        repository,
        receipts,
        broken
          ? {
              ...storage,
              deleteFolder: async () => {
                throw new Error('disk')
              },
            }
          : storage,
        { revokeForHousehold: async () => ['sub_1'] } as unknown as SubscriptionPort,
        {
          cancelSubscription: async () => {
            householdsAtCancel.push(households)
          },
        } as unknown as BillingPort,
        clock,
        (_error, attributes) => reported.push(attributes),
      ).execute({ userId: 'u_1' })

    const removed = await remove()
    assert.isTrue(removed.ok)
    assert.equal(households, 0)
    assert.deepEqual(deleted, ['elsewhere/r_1', 'scan/h_1/*'])
    assert.lengthOf(reported, 0)
    assert.deepEqual(householdsAtCancel, [1], 'cancelled while the household still exists')

    const withBrokenDisk = await remove(true)
    assert.isTrue(withBrokenDisk.ok)
    assert.deepEqual(reported, [
      { 'error.code': 'household_photos_not_deleted', householdId: 'h_1' },
    ])
  })
})
