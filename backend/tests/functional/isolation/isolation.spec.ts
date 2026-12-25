import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import router from '@adonisjs/core/services/router'
import db from '@adonisjs/lucid/services/db'
import env from '#start/env'

/**
 * One household holds one row of every kind of data, each marked `SECRET`. A
 * member of another household then tries every route: nothing marked may come
 * back, and nothing of the first household may change.
 */
const MARK = 'SECRET'
const now = new Date()
const later = new Date(now.getTime() + 24 * 3_600_000)

async function signUp(client: ApiClient, email: string, name = 'Test') {
  const response = await client
    .post('/api/auth/sign-up/email')
    .json({ email, password: 'correct-horse-battery-staple', name })
  const cookie = response.headers()['set-cookie']
  if (!cookie) throw new Error('set-cookie header missing')
  return { cookie, userId: response.body().user.id as string }
}

async function createHousehold(client: ApiClient, cookie: string, name: string) {
  const response = await client.post('/api/households').headers({ cookie }).json({ name })
  return response.body().household as { id: string; inviteCode: string }
}

async function fillHousehold(householdId: string, userId: string) {
  const owned = { household_id: householdId }
  const photo = `scan/${householdId}/${MARK}/0`
  const storage = await app.container.make('shared.storage')
  await storage.save(photo, Buffer.from(MARK), 'image/jpeg')

  await db.table('receipt').insert({
    id: 'a_receipt',
    ...owned,
    store_name: MARK,
    total_amount: 1,
    image_key: photo,
    items_count: 1,
  })
  await db.table('product').insert({
    id: 'a_product',
    ...owned,
    receipt_id: 'a_receipt',
    name: MARK,
    quantity: 1,
    initial_quantity: 1,
    unit: 'pièce',
    location: 'fridge',
    category: MARK,
    image_key: photo,
    expires_at: later,
  })
  await db.table('product_outcome').insert({
    id: 'a_outcome',
    ...owned,
    product_id: 'gone',
    kind: 'consumed',
    product_name: MARK,
    category: MARK,
    location: 'fridge',
    amount: 1,
    unit: 'pièce',
    occurred_at: now,
  })
  await db.table('recipe').insert({
    id: 'a_recipe',
    ...owned,
    title: MARK,
    source: 'user',
    instructions: MARK,
    created_by: userId,
  })
  await db
    .table('recipe_ingredient')
    .insert({ id: 'a_ingredient', recipe_id: 'a_recipe', label: MARK })
  await db.table('shopping_item').insert({
    id: 'a_item',
    ...owned,
    name: MARK,
    quantity: 1,
    unit: 'pièce',
    checked: true,
    source: 'manual',
  })
  await db
    .table('shopping_routine_preference')
    .insert({ ...owned, name: MARK.toLowerCase(), mode: 'pinned' })
  for (const [id, status] of [
    ['a_job', 'failed'],
    ['a_hidden_job', 'failed'],
    [`a_draft_job_${MARK}`, 'succeeded'],
  ]) {
    await db.table('ai_job').insert({
      id,
      ...owned,
      created_by: userId,
      kind: 'receipt_scan',
      status,
      input: { imageKeys: [photo], prompt: MARK },
      progress: { total: 1, done: 0, failed: [0] },
      error_type: 'extraction_failed',
      finished_at: now,
      dismissed_at: id === 'a_hidden_job' ? now : null,
    })
  }
  await db.table('scan_draft').insert({
    id: 'a_draft',
    ...owned,
    job_id: `a_draft_job_${MARK}`,
    kind: 'receipt',
    payload: { storeName: MARK, scannedAt: now, totalAmount: 1, items: [] },
    image_keys: JSON.stringify([photo]),
    status: 'pending',
    expires_at: later,
  })
  const encryption = await app.container.make('shared.encryption')
  await db.table('home_assistant_link').insert({
    id: 'a_link',
    ...owned,
    instance_url: `http://${MARK.toLowerCase()}.example.com`,
    encrypted_token: encryption.encrypt(MARK),
    todo_entity_id: `todo.${MARK}`,
  })
  await db.table('expiry_reminder_setting').insert({ ...owned, days: 7, enabled: true })
  await db
    .table('ai_provider_setting')
    .insert({ id: 'a_provider', ...owned, active_provider: 'gemini' })
  await db.table('ai_usage').insert({ ...owned, period: now.toISOString().slice(0, 7), count: 4 })
  await db
    .table('push_token')
    .insert({ id: 'a_push', user_id: userId, token: `token-${MARK}`, platform: 'ios' })
  await db.table('web_push_subscription').insert({
    id: 'a_web_push',
    user_id: userId,
    endpoint: `https://fcm.googleapis.com/${MARK}`,
    p256dh: 'x',
    auth: 'x',
  })
}

const TABLES = [
  'receipt',
  'product',
  'product_outcome',
  'recipe',
  'recipe_cook',
  'shopping_item',
  'shopping_routine_preference',
  'ai_job',
  'scan_draft',
  'home_assistant_link',
  'expiry_reminder_setting',
  'ai_provider_setting',
  'ai_usage',
  'household_member',
]

async function snapshot(householdId: string, userId: string) {
  const rows: Record<string, unknown> = {}
  for (const table of TABLES) rows[table] = await db.from(table).where('household_id', householdId)
  rows.household = await db.from('household').where('id', householdId)
  for (const table of ['push_token', 'web_push_subscription'])
    rows[table] = await db.from(table).where('user_id', userId)
  return JSON.stringify(rows)
}

type Method = 'get' | 'post' | 'patch' | 'delete' | 'put'
const products = [{ name: 'Lait', quantity: 1, unit: 'pièce', location: 'fridge' }]

/** Every route that names a record: a stranger gets the same 404 as for one that never existed. */
const BY_ID: [Method, string, string, object?][] = [
  ['get', '/api/products/:id', 'a_product'],
  ['patch', '/api/products/:id', 'a_product', { name: 'Volé' }],
  ['delete', '/api/products/:id', 'a_product'],
  ['get', '/api/products/:id/image', 'a_product'],
  ['post', '/api/products/:id/outcomes', 'a_product', { kind: 'consumed' }],
  ['get', '/api/receipts/:id', 'a_receipt'],
  ['get', '/api/receipts/:id/image', 'a_receipt'],
  ['get', '/api/recipes/:id', 'a_recipe'],
  ['delete', '/api/recipes/:id', 'a_recipe'],
  ['patch', '/api/recipes/:id/state', 'a_recipe', { isArchived: true }],
  ['post', '/api/recipes/:id/cooked', 'a_recipe', { productIds: ['a_product'] }],
  ['patch', '/api/shopping-items/:id', 'a_item', { name: 'Volé' }],
  ['delete', '/api/shopping-items/:id', 'a_item'],
  ['patch', '/api/shopping-routines/:id', 'a_item', { action: 'mute' }],
  ['get', '/api/jobs/:id', 'a_job'],
  ['delete', '/api/jobs/:id', 'a_job'],
  ['post', '/api/jobs/:id/retry', 'a_job'],
  ['post', '/api/jobs/:id/restore', 'a_hidden_job'],
  ['get', '/api/scan-drafts/:id', 'a_draft'],
  ['delete', '/api/scan-drafts/:id', 'a_draft'],
  ['delete', '/api/households/members/:userId', 'OWNER'],
]

const LISTS = [
  '/api/products',
  '/api/products/expiring-soon',
  '/api/products/outcomes/stats',
  '/api/receipts',
  '/api/recipes',
  '/api/shopping-items',
  '/api/shopping-routines',
  '/api/jobs',
  '/api/scan-drafts',
  '/api/settings/home-assistant',
  '/api/households/mine',
]

test.group('isolation: what a household can reach of another one', (group) => {
  group.each.setup(async () => {
    await db.beginGlobalTransaction()
  })
  group.each.teardown(() => db.rollbackGlobalTransaction())

  test('every route that names a record is tried below', ({ assert }) => {
    const declared = Object.values(router.toJSON())
      .flat()
      .filter((route) => route.pattern.startsWith('/api/') && /:(id|userId)/.test(route.pattern))
      .flatMap((route) =>
        route.methods
          .filter((method) => method !== 'HEAD')
          .map((method) => `${method.toLowerCase()} ${route.pattern}`),
      )
    assert.sameMembers(
      declared,
      BY_ID.map(([method, pattern]) => `${method} ${pattern}`),
    )
  })

  test('a stranger reads nothing and changes nothing', async ({ client, assert }) => {
    const owner = await signUp(client, 'isolation-owner@example.com', MARK)
    const household = await createHousehold(client, owner.cookie, MARK)
    await fillHousehold(household.id, owner.userId)
    const stranger = await signUp(client, 'isolation-stranger@example.com')
    await createHousehold(client, stranger.cookie, 'Voisins')
    const before = await snapshot(household.id, owner.userId)

    for (const path of LISTS) {
      const own = await client.get(path).headers({ cookie: owner.cookie })
      own.assertStatus(200)
      const foreign = await client.get(path).headers({ cookie: stranger.cookie })
      foreign.assertStatus(200)
      assert.notInclude(foreign.text().toUpperCase(), MARK, path)
      if (path !== '/api/products/outcomes/stats')
        assert.include(own.text().toUpperCase(), MARK, `${path}: the owner must see the data`)
      else assert.notDeepEqual(own.body(), foreign.body())
    }

    const reminder = (cookie: string) =>
      client.get('/api/settings/expiry-reminders').headers({ cookie })
    const ownReminder = await reminder(owner.cookie)
    ownReminder.assertBodyContains({ days: 7 })
    const foreignReminder = await reminder(stranger.cookie)
    assert.notInclude(foreignReminder.text(), '7')

    for (const [method, pattern, id, body] of BY_ID) {
      const path = pattern.replace(/:\w+/, id === 'OWNER' ? owner.userId : id)
      const request = client[method](path).headers({ cookie: stranger.cookie })
      const response = await (body ? request.json(body as never) : request)
      assert.equal(response.status(), 404, `${method} ${pattern}`)
      assert.notInclude(response.text(), MARK, `${method} ${pattern}`)
    }

    // Routes that name a record in their body, or act on "my" settings.
    const spent = await client
      .post('/api/receipts/import')
      .headers({ cookie: stranger.cookie })
      .json({
        draftId: 'a_draft',
        storeName: 'X',
        scannedAt: now.toISOString(),
        totalAmount: 1,
        items: products,
      })
    spent.assertStatus(404)
    const replaced = await client
      .post('/api/shopping-items')
      .headers({ cookie: stranger.cookie })
      .json({
        name: 'Lait',
        quantity: { amount: 9, unit: 'pièce' },
        source: 'manual',
        onDuplicate: 'replace',
        existingItemId: 'a_item',
      })
    assert.notInclude(replaced.text(), MARK)
    const settings: [Method, string, object][] = [
      ['delete', '/api/settings/home-assistant', {}],
      ['patch', '/api/settings/expiry-reminders', { days: 2, enabled: false }],
      ['patch', '/api/settings/ai', { provider: 'openai' }],
      ['delete', '/api/push-tokens', { token: `token-${MARK}` }],
      ['delete', '/api/web-push/subscriptions', { endpoint: `https://fcm.googleapis.com/${MARK}` }],
      ['patch', '/api/households/mine', { name: 'Voisins 2' }],
      ['post', '/api/households/invite-code/regenerate', {}],
    ]
    for (const [method, path, body] of settings) {
      await client[method](path)
        .headers({ cookie: stranger.cookie })
        .json(body as never)
    }

    assert.equal(await snapshot(household.id, owner.userId), before)
    const photo = await client
      .get('/api/receipts/a_receipt/image')
      .headers({ cookie: owner.cookie })
    photo.assertStatus(200)
  })

  test('the hosted AI plan and its payer stay with their household', async ({ client, assert }) => {
    const saved = ['INSTANCE_MODE', 'STRIPE_SECRET_KEY', 'STRIPE_PRICE_ID'] as const
    const previous = saved.map((key) => env.get(key))
    const billing = await app.container.make('settings.billing')
    const originalPortal = billing.createPortalUrl
    billing.createPortalUrl = async (customerId) => `https://portal.example.com/${customerId}`
    env.set('INSTANCE_MODE', 'hosted')
    env.set('STRIPE_SECRET_KEY', 'fake')
    env.set('STRIPE_PRICE_ID', 'fake')
    try {
      const payer = await signUp(client, 'isolation-payer@example.com')
      const household = await createHousehold(client, payer.cookie, 'Abonnés')
      const member = await signUp(client, 'isolation-member@example.com')
      await client
        .post('/api/households/join')
        .headers({ cookie: member.cookie })
        .json({ inviteCode: household.inviteCode })
      const stranger = await signUp(client, 'isolation-free@example.com')
      await createHousehold(client, stranger.cookie, 'Voisins')
      await db.table('household_subscription').insert({
        household_id: household.id,
        payer_user_id: payer.userId,
        stripe_customer_id: `cus_${MARK}`,
        stripe_subscription_id: `sub_${MARK}`,
        expires_at: later,
      })
      await db
        .table('ai_usage')
        .insert({ household_id: household.id, period: now.toISOString().slice(0, 7), count: 4 })

      const portal = (cookie: string) =>
        client.post('/api/settings/subscription/portal').headers({ cookie })
      const opened = await portal(payer.cookie)
      opened.assertStatus(200)
      for (const other of [member, stranger]) {
        const refused = await portal(other.cookie)
        refused.assertStatus(404)
        assert.notInclude(refused.text(), MARK)
      }

      const plan = async (cookie: string) => {
        const response = await client.get('/api/settings/ai').headers({ cookie })
        assert.notInclude(response.text(), MARK)
        return response.text()
      }
      assert.include(await plan(member.cookie), '"used":4')
      assert.include(await plan(stranger.cookie), '"used":0')
    } finally {
      billing.createPortalUrl = originalPortal
      for (const [index, key] of saved.entries()) env.set(key, (previous[index] ?? '') as never)
    }
  })
})
