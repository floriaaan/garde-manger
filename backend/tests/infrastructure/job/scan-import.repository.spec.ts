import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { LucidScanImportRepository } from '#infrastructure/database/job/scan-import.repository'
import { LucidJobRepository } from '#infrastructure/database/job/job.repository'
import { LucidScanDraftRepository } from '#infrastructure/database/job/scan-draft.repository'
import { DiscardScanDraft } from '#application/job/discard-scan-draft.use-case'
import { ImportReceipt } from '#application/receipt/import-receipt.use-case'
import { Job } from '#domain/job/job.aggregate'

const now = new Date('2026-09-20T10:00:00Z')
const draft = {
  id: 'd_import',
  householdId: 'h_import',
  jobId: 'j_import',
  kind: 'receipt' as const,
  payload: { storeName: 'X', scannedAt: now, totalAmount: 1, items: [] },
  imageKeys: ['scan/x'],
  status: 'pending' as const,
  expiresAt: new Date('2036-09-20T10:00:00Z'),
  createdAt: now,
}
const item = {
  name: 'Lait',
  quantity: 1,
  unit: 'pièce',
  category: null,
  price: null,
  location: 'fridge',
  expiresAt: null,
}

function doneJob() {
  const job = Job.create({
    id: 'j_import',
    householdId: 'h_import',
    createdBy: 'u_import',
    kind: 'receipt_scan',
    input: {},
    total: 1,
    traceparent: null,
    now,
  })
  job.succeed({ draftId: draft.id }, now)
  return job
}

function importWith(ids: string[]) {
  const useCase = new ImportReceipt(
    new LucidScanImportRepository(),
    { next: () => ids.shift() ?? 'none' },
    { now: () => now },
  )
  return useCase.execute({
    householdId: 'h_import',
    storeName: 'X',
    scannedAt: now,
    totalAmount: 1,
    imageKey: 'scan/x',
    draftId: draft.id,
    items: [item, item],
  })
}

async function count(table: string) {
  const rows = await db.from(table).where('household_id', 'h_import')
  return rows.length
}

// No global transaction here: concurrent imports need a connection each.
test.group('LucidScanImportRepository', (group) => {
  const clean = async () => {
    await db.from('household').where('id', 'h_import').delete()
    await db.from('user').where('id', 'u_import').delete()
  }
  group.each.setup(async () => {
    await clean()
    await db.table('user').insert({
      id: 'u_import',
      name: 'U',
      email: 'import@example.com',
      email_verified: false,
      created_at: now,
      updated_at: now,
    })
    await db.table('household').insert({
      id: 'h_import',
      name: 'H',
      owner_id: 'u_import',
      invite_code: 'IMPORT01',
      created_at: now,
      updated_at: now,
    })
    await new LucidJobRepository().saveWithDraft(doneJob(), draft)
    return clean
  })

  test('two imports of one draft at the same time fill the fridge once', async ({ assert }) => {
    const results = await Promise.all([
      importWith(['r_1', 'p_1', 'p_2']),
      importWith(['r_2', 'p_3', 'p_4']),
    ])
    assert.sameMembers(
      results.map((result) => (result.ok ? 'imported' : result.error)),
      ['imported', 'draft_not_found'],
    )
    assert.equal(await count('receipt'), 1)
    assert.equal(await count('product'), 2)
  })

  test('an import cut short leaves nothing behind, and can be sent again', async ({ assert }) => {
    // Any identifier Postgres refuses stands for a failure halfway through the products.
    await assert.rejects(() => importWith(['r_1', 'p_1', '\u0000']))
    assert.equal(await count('receipt'), 0)
    assert.equal(await count('product'), 0)

    const again = await importWith(['r_2', 'p_3', 'p_4'])
    assert.isTrue(again.ok)
  })

  test('a draft imported while someone discards it keeps the photo of its receipt', async ({
    assert,
  }) => {
    const deleted: string[] = []
    // The import lands between the moment the draft is read and the moment it is discarded.
    class ImportedMeanwhile extends LucidScanDraftRepository {
      override async findById(id: string) {
        const found = await super.findById(id)
        await importWith(['r_1', 'p_1', 'p_2'])
        return found
      }
    }
    const storage = { delete: async (key: string) => void deleted.push(key) } as never
    const discarded = await new DiscardScanDraft(new ImportedMeanwhile(), storage).execute({
      householdId: 'h_import',
      draftId: draft.id,
    })
    assert.isFalse(discarded.ok)
    assert.deepEqual(deleted, [])
    assert.equal(await count('receipt'), 1)
  })

  test('a draft discarded during a retry does not come back', async ({ assert }) => {
    const storage = { delete: async () => {} } as never
    const discarded = await new DiscardScanDraft(new LucidScanDraftRepository(), storage).execute({
      householdId: 'h_import',
      draftId: draft.id,
    })
    assert.isTrue(discarded.ok)
    await new LucidJobRepository().saveWithDraft(doneJob(), draft)
    assert.lengthOf(await new LucidScanDraftRepository().listPending('h_import'), 0)
  })

  test('a discarded draft can no longer be imported', async ({ assert }) => {
    const drafts = new LucidScanDraftRepository()
    assert.isTrue(await drafts.discard(draft.id))
    assert.isFalse(await drafts.discard(draft.id))
    const result = await importWith(['r_1', 'p_1', 'p_2'])
    assert.isFalse(result.ok)
    assert.equal(await count('receipt'), 0)
  })

  test('a scan that ends after the import does not bring the draft back', async ({ assert }) => {
    await importWith(['r_1', 'p_1', 'p_2'])
    await new LucidJobRepository().saveWithDraft(doneJob(), draft)
    const row = await db.from('scan_draft').where('id', draft.id).firstOrFail()
    assert.equal(row.status, 'imported')
  })
})
