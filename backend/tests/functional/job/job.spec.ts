import { readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { insertOrReplaceDraft } from '#infrastructure/database/job/scan-draft.repository'

// Minimal valid 1x1 PNG — uploads are validated on real content, not the extension.
const fakePngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=',
  'base64',
)

async function signUpWithHousehold(client: import('@japa/api-client').ApiClient, email: string) {
  const signUp = await client
    .post('/api/auth/sign-up/email')
    .json({ email, password: 'correct-horse-battery-staple', name: 'Test' })
  const cookie = signUp.headers()['set-cookie']
  if (!cookie) throw new Error('set-cookie header missing')
  await client.post('/api/households').headers({ cookie }).json({ name: 'Foyer jobs' })
  return cookie
}

async function enqueueReceipt(client: import('@japa/api-client').ApiClient, cookie: string) {
  return client
    .post('/api/jobs/receipt-scan')
    .headers({ cookie })
    .file('image', fakePngBytes, { filename: 'ticket.png' })
}

test.group('job: enqueue, read, retry, dismiss, drafts', (group) => {
  group.each.setup(async () => {
    await db.beginGlobalTransaction()
  })
  group.each.teardown(() => db.rollbackGlobalTransaction())

  test('enqueueing a receipt scan answers 202 with a queued job', async ({ client, assert }) => {
    const cookie = await signUpWithHousehold(client, 'job-enqueue@example.com')
    const response = await enqueueReceipt(client, cookie)
    response.assertStatus(202)
    response.assertBodyContains({
      job: { kind: 'receipt_scan', status: 'queued', progress: { total: 1, done: 0 } },
    })
    const stored = await db.from('ai_job').where('id', response.body().job.id).firstOrFail()
    assert.equal(stored.input.language, 'fr')
    const list = await client.get('/api/jobs').headers({ cookie })
    assert.lengthOf(list.body().jobs, 1)
  })

  for (const kind of ['receipt-scan', 'fridge-scan', 'recipe-generation'] as const) {
    test(`${kind} validates and persists the requested language`, async ({ client, assert }) => {
      const cookie = await signUpWithHousehold(client, `job-language-${kind}@example.com`)
      for (const language of ['en', 'fr'] as const) {
        const request = client.post(`/api/jobs/${kind}`).headers({ cookie })
        if (kind === 'recipe-generation') request.json({ language, prompt: 'Avec du lait' })
        else {
          request
            .fields({ language })
            .file(kind === 'receipt-scan' ? 'image' : 'images', fakePngBytes, {
              filename: 'scan.png',
            })
        }
        const response = await request
        response.assertStatus(202)
        const row = await db.from('ai_job').where('id', response.body().job.id).firstOrFail()
        assert.equal(row.input.language, language)
      }
    })

    test(`${kind} rejects an unsupported language before enqueueing`, async ({
      client,
      assert,
    }) => {
      const cookie = await signUpWithHousehold(client, `job-invalid-language-${kind}@example.com`)
      const request = client.post(`/api/jobs/${kind}`).headers({ cookie })
      if (kind === 'recipe-generation') request.json({ language: 'de' })
      else {
        request
          .fields({ language: 'de' })
          .file(kind === 'receipt-scan' ? 'image' : 'images', fakePngBytes, {
            filename: 'scan.png',
          })
      }
      const response = await request
      response.assertStatus(422)
      const list = await client.get('/api/jobs').headers({ cookie })
      assert.lengthOf(list.body().jobs, 0)
    })
  }

  test('enqueueing without a file answers 422 and creates no job', async ({ client, assert }) => {
    const cookie = await signUpWithHousehold(client, 'job-nofile@example.com')
    const response = await client.post('/api/jobs/receipt-scan').headers({ cookie })
    response.assertStatus(422)
    const list = await client.get('/api/jobs').headers({ cookie })
    assert.lengthOf(list.body().jobs, 0)
  })

  test('an upload reaches storage intact and leaves nothing in the temp folder', async ({
    client,
    assert,
  }) => {
    const cookie = await signUpWithHousehold(client, 'job-tmp@example.com')
    const before = await readdir(tmpdir())
    const anonymous = await client
      .post('/api/jobs/receipt-scan')
      .file('image', fakePngBytes, { filename: 'ticket.png' })
    const accepted = await enqueueReceipt(client, cookie)
    assert.deepEqual(await readdir(tmpdir()), before)

    anonymous.assertStatus(401)
    accepted.assertStatus(202)
    const row = await db.from('ai_job').where('id', accepted.body().job.id).firstOrFail()
    const storage = await app.container.make('shared.storage')
    const stored = await storage.read(row.input.imageKeys[0])
    assert.isTrue(stored?.buffer.equals(fakePngBytes))
    assert.equal(stored?.contentType, 'image/png')
  })

  test('five photos of nearly 10 MB each go through, a heavier upload is cut', async ({
    client,
    assert,
  }) => {
    const cookie = await signUpWithHousehold(client, 'job-heavy@example.com')
    const heavy = Buffer.concat([fakePngBytes, Buffer.alloc(9.9 * 1024 * 1024)])
    const send = (count: number) => {
      const request = client.post('/api/jobs/fridge-scan').headers({ cookie })
      for (let i = 0; i < count; i++) request.file('images', heavy, { filename: 'photo.png' })
      return request
    }
    const accepted = await send(5)
    accepted.assertStatus(202)
    assert.equal(accepted.body().job.progress.total, 5)
    const refused = await send(6)
    refused.assertStatus(413)
    refused.assertBodyContains({ error: { type: 'photo_too_large' } })
  })

  test('too many, too large or disguised photos are refused as a whole', async ({
    client,
    assert,
  }) => {
    const cookie = await signUpWithHousehold(client, 'job-refused@example.com')
    const tooLarge = Buffer.concat([fakePngBytes, Buffer.alloc(10 * 1024 * 1024 + 1)])
    const cases = [
      {
        photos: Array.from({ length: 6 }, () => fakePngBytes),
        status: 422,
        type: 'extraction_failed',
      },
      { photos: [fakePngBytes, tooLarge], status: 413, type: 'photo_too_large' },
      {
        photos: [fakePngBytes, Buffer.from('just some text, whatever its name says')],
        status: 422,
        type: 'photo_unsupported',
      },
    ]
    for (const { photos, status, type } of cases) {
      const request = client.post('/api/jobs/fridge-scan').headers({ cookie })
      for (const photo of photos) request.file('images', photo, { filename: 'photo.png' })
      const response = await request
      response.assertStatus(status)
      response.assertBodyContains({ error: { type } })
    }
    const list = await client.get('/api/jobs').headers({ cookie })
    assert.lengthOf(list.body().jobs, 0)
  })

  test('a job of another household reads as not found', async ({ client }) => {
    const owner = await signUpWithHousehold(client, 'job-owner@example.com')
    const other = await signUpWithHousehold(client, 'job-other@example.com')
    const created = await enqueueReceipt(client, owner)
    const id = created.body().job.id

    const res1 = await client.get(`/api/jobs/${id}`).headers({ cookie: other })
    res1.assertStatus(404)
    const res2 = await client.post(`/api/jobs/${id}/retry`).headers({ cookie: other })
    res2.assertStatus(404)
    const res3 = await client.delete(`/api/jobs/${id}`).headers({ cookie: other })
    res3.assertStatus(404)
  })

  test('a queued job cannot be retried, and dismissing it removes it', async ({
    client,
    assert,
  }) => {
    const cookie = await signUpWithHousehold(client, 'job-dismiss@example.com')
    const queued = await enqueueReceipt(client, cookie)
    const id = queued.body().job.id

    const res4 = await client.post(`/api/jobs/${id}/retry`).headers({ cookie })
    res4.assertStatus(409)
    const res5 = await client.delete(`/api/jobs/${id}`).headers({ cookie })
    res5.assertStatus(204)
    assert.isNull(await db.from('ai_job').where('id', id).first())
  })

  test('dismissing a finished job hides it, dismissing it again deletes it', async ({
    client,
    assert,
  }) => {
    const cookie = await signUpWithHousehold(client, 'job-dismiss-twice@example.com')
    const enqueued = await enqueueReceipt(client, cookie)
    const id = enqueued.body().job.id
    await db.from('ai_job').where('id', id).update({ status: 'failed', finished_at: new Date() })

    await client.delete(`/api/jobs/${id}`).headers({ cookie })
    const hiddenResponse = await client.get('/api/jobs').headers({ cookie })
    const hidden = hiddenResponse.body().jobs
    assert.lengthOf(hidden, 1)
    assert.isNotNull(hidden[0].dismissedAt)

    const restored = await client.post(`/api/jobs/${id}/restore`).headers({ cookie })
    restored.assertStatus(204)
    const backResponse = await client.get('/api/jobs').headers({ cookie })
    const back = backResponse.body().jobs
    assert.isNull(back[0].dismissedAt)

    await client.delete(`/api/jobs/${id}`).headers({ cookie })
    await client.delete(`/api/jobs/${id}`).headers({ cookie })
    assert.isNull(await db.from('ai_job').where('id', id).first())
  })

  test('import with an unknown draftId answers 404', async ({ client }) => {
    const cookie = await signUpWithHousehold(client, 'job-draft-404@example.com')
    const response = await client
      .post('/api/receipts/import')
      .headers({ cookie })
      .json({
        draftId: 'nope',
        storeName: 'Carrefour',
        scannedAt: '2026-08-26T18:00:00Z',
        totalAmount: 4.8,
        items: [{ name: 'Lait', quantity: 1, unit: 'piece', location: 'fridge' }],
      })
    response.assertStatus(404)
  })

  test('importing a receipt from its draft keeps the photo and spends the draft', async ({
    client,
    assert,
  }) => {
    const cookie = await signUpWithHousehold(client, 'job-draft-import@example.com')
    const queuedJob = await enqueueReceipt(client, cookie)
    const jobId = queuedJob.body().job.id
    const job = await db.from('ai_job').where('id', jobId).firstOrFail()
    const now = new Date()
    await insertOrReplaceDraft({
      id: 'draft-1',
      householdId: job.household_id,
      jobId,
      kind: 'receipt',
      payload: { storeName: 'Carrefour', scannedAt: now, totalAmount: 4.8, items: [] },
      imageKeys: ['scan/x/y/0'],
      status: 'pending',
      expiresAt: new Date(now.getTime() + 3_600_000),
      createdAt: now,
    })

    const drafts = await client.get('/api/scan-drafts').headers({ cookie })
    assert.lengthOf(drafts.body().drafts, 1)

    const response = await client
      .post('/api/receipts/import')
      .headers({ cookie })
      .json({
        draftId: 'draft-1',
        storeName: 'Carrefour',
        scannedAt: now.toISOString(),
        totalAmount: 4.8,
        items: [{ name: 'Lait', quantity: 1, unit: 'piece', location: 'fridge' }],
      })
    response.assertStatus(201)
    response.assertBodyContains({ receipt: { imageKey: 'scan/x/y/0' } })

    const after = await client.get('/api/scan-drafts').headers({ cookie })
    assert.lengthOf(after.body().drafts, 0)

    // Missing photos can no longer be added to a scan once it is in the fridge.
    await db
      .from('ai_job')
      .where('id', jobId)
      .update({
        status: 'succeeded',
        result: { draftId: 'draft-1' },
        progress: { total: 2, done: 1, failed: [1] },
      })
    const retry = await client.post(`/api/jobs/${jobId}/retry`).headers({ cookie })
    retry.assertStatus(409)
  })
})

test.group('push tokens', (group) => {
  group.each.setup(async () => {
    await db.beginGlobalTransaction()
  })
  group.each.teardown(() => db.rollbackGlobalTransaction())

  test('registers a token, re-registering is idempotent, unregistering removes it', async ({
    client,
    assert,
  }) => {
    const cookie = await signUpWithHousehold(client, 'push-token@example.com')
    const token = 'ExponentPushToken[abc]'
    const body = { token, platform: 'ios' }

    const registered = await client.post('/api/push-tokens').headers({ cookie }).json(body)
    registered.assertStatus(204)
    const again = await client.post('/api/push-tokens').headers({ cookie }).json(body)
    again.assertStatus(204)
    assert.lengthOf(await db.from('push_token').where('token', token), 1)

    const removed = await client.delete('/api/push-tokens').headers({ cookie }).json({ token })
    removed.assertStatus(204)
    assert.lengthOf(await db.from('push_token').where('token', token), 0)
  })

  test('rejects an unknown platform', async ({ client }) => {
    const cookie = await signUpWithHousehold(client, 'push-bad@example.com')
    const response = await client
      .post('/api/push-tokens')
      .headers({ cookie })
      .json({ token: 'x', platform: 'web' })
    response.assertStatus(422)
  })
})
