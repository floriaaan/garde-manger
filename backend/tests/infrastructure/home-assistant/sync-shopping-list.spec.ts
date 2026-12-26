import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { SyncShoppingList } from '#application/home-assistant/sync-shopping-list.use-case'
import { HomeAssistantLink } from '#domain/home-assistant/home-assistant-link.aggregate'
import { InstanceUrl } from '#domain/home-assistant/instance-url.vo'
import { SyncDirection } from '#domain/home-assistant/sync-direction.vo'
import type { TodoItem } from '#domain/home-assistant/todo-item'
import { Quantity } from '#domain/fridge/quantity.vo'
import { ShoppingItem } from '#domain/shopping-list/shopping-item.entity'
import { ShoppingItemSource } from '#domain/shopping-list/shopping-item-source.vo'
import { LucidShoppingItemRepository } from '#infrastructure/database/shopping-list/shopping-item.repository'
import {
  FakeHomeAssistantLinkRepository,
  FakeHostPolicy,
  RecordingHomeAssistantClient,
} from '#tests/unit/application/home-assistant/fakes'

const HOUSEHOLD = 'h_ha_sync'

// The fakes keep whatever date they are given: only the real table shows whether
// the sync mistakes its own writes for someone's edits.
test.group('SyncShoppingList on the real table', (group) => {
  group.each.setup(async () => {
    await db.beginGlobalTransaction()
    const dates = { created_at: new Date(), updated_at: new Date() }
    await db.table('user').insert({
      id: 'u_ha_sync',
      name: 'U',
      email: 'ha-sync@example.com',
      email_verified: false,
      ...dates,
    })
    await db.table('household').insert({
      id: HOUSEHOLD,
      name: 'H',
      owner_id: 'u_ha_sync',
      invite_code: 'HASYNC01',
      ...dates,
    })
    const quantity = Quantity.create(1, 'kg')
    const source = ShoppingItemSource.create('manual')
    if (!quantity.ok || !source.ok) throw new Error('bad fixture')
    const item = ShoppingItem.create({
      id: 's_ha_sync',
      householdId: HOUSEHOLD,
      name: 'Farine',
      quantity: quantity.value,
      source: source.value,
      createdAt: new Date(Date.now() - 60_000),
    })
    item.markSynced('ha-1', new Date(Date.now() - 30_000))
    await new LucidShoppingItemRepository().save(item)
  })
  group.each.teardown(() => db.rollbackGlobalTransaction())

  const stored = async () => {
    const item = await new LucidShoppingItemRepository().findById('s_ha_sync')
    return { name: item?.name, checked: item?.checked }
  }

  async function setup(status: TodoItem['status'], onUpdate = async () => {}) {
    const links = new FakeHomeAssistantLinkRepository()
    const url = InstanceUrl.create('http://homeassistant.local:8123')
    const direction = SyncDirection.create('two_way')
    if (!url.ok || !direction.ok) throw new Error('bad fixture')
    const link = HomeAssistantLink.create({
      id: 'link-1',
      householdId: HOUSEHOLD,
      instanceUrl: url.value,
      token: 'tok',
      createdAt: new Date(),
    })
    link.bindList('todo.courses', 'Courses', new Date())
    link.changeDirection(direction.value, new Date())
    await links.save(link)

    const list: TodoItem[] = [{ uid: 'ha-1', summary: 'Farine', description: '1 kg', status }]
    class Client extends RecordingHomeAssistantClient {
      override async updateItem(...args: unknown[]) {
        await onUpdate()
        return super.updateItem(...args)
      }
    }
    const client = new Client(list)
    const items = new LucidShoppingItemRepository()
    const useCase = new SyncShoppingList(
      links,
      items,
      client,
      { next: () => 'unused' },
      { now: () => new Date() },
      new FakeHostPolicy(),
    )
    return { list, client, sync: () => useCase.execute({ householdId: HOUSEHOLD }) }
  }

  test('an item ticked in Home Assistant is ticked here, sync after sync', async ({ assert }) => {
    const { list, client, sync } = await setup('needs_action')
    await sync()
    list[0]!.status = 'completed'
    await sync()
    assert.include(await stored(), { checked: true })
    list[0]!.status = 'needs_action'
    await sync()
    assert.include(await stored(), { checked: false })
    assert.isFalse(client.calls.some((call) => call.method === 'updateItem'))
  })

  test('an edit made here is sent once, and one made during the sync survives', async ({
    assert,
  }) => {
    const items = new LucidShoppingItemRepository()
    const edit = async (name: string) => {
      const item = (await items.findById('s_ha_sync'))!
      const readAt = item.updatedAt
      item.update({ name }, new Date(Math.max(Date.now(), readAt.getTime() + 1)))
      assert.isTrue(await items.saveIfUnchanged(item, readAt))
    }
    let meanwhile: string | null = 'Farine complète'
    const { list, client, sync } = await setup('needs_action', async () => {
      if (meanwhile) await edit(meanwhile)
      meanwhile = null
    })
    const sent = () => client.calls.filter((call) => call.method === 'updateItem').length

    await edit('Farine de blé')
    await sync()
    assert.include(await stored(), { name: 'Farine complète' })
    await sync()
    assert.equal(sent(), 2)
    list[0]!.summary = 'Farine complète'
    await sync()
    assert.equal(sent(), 2)
    assert.include(await stored(), { name: 'Farine complète' })
  })
})
