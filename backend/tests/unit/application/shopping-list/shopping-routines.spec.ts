import { test } from '@japa/runner'
import { SetShoppingRoutine } from '#application/shopping-list/shopping-routines.use-case'
import { ShoppingItem } from '#domain/shopping-list/shopping-item.entity'
import { ShoppingItemSource } from '#domain/shopping-list/shopping-item-source.vo'
import { Quantity } from '#domain/fridge/quantity.vo'
import { FakeShoppingItemRepository, FIXED_CLOCK } from './fakes.js'

test('routine preferences use the household checked line and a normalized product name', async ({
  assert,
}) => {
  const repository = new FakeShoppingItemRepository()
  const stock = Quantity.create(1, 'kg')
  const source = ShoppingItemSource.create('manual')
  if (!stock.ok || !source.ok) throw new Error('invalid test fixture')
  const item = ShoppingItem.create({
    id: 'item',
    householdId: 'home',
    name: 'Riz Basmati',
    quantity: stock.value,
    source: source.value,
    createdAt: FIXED_CLOCK.now(),
  })
  const writes: unknown[] = []
  const useCase = new SetShoppingRoutine(
    {
      list: async () => [],
      save: async (...args) => {
        writes.push(args)
      },
    },
    repository,
    FIXED_CLOCK,
  )

  await repository.save(item)
  const unchecked = await useCase.execute({ householdId: 'home', itemId: item.id, action: 'pin' })
  assert.isFalse(unchecked.ok)
  item.toggle(FIXED_CLOCK.now())
  await repository.save(item)
  const otherHousehold = await useCase.execute({
    householdId: 'other',
    itemId: item.id,
    action: 'pin',
  })
  assert.isFalse(otherHousehold.ok)
  const pinned = await useCase.execute({ householdId: 'home', itemId: item.id, action: 'pin' })
  assert.isTrue(pinned.ok)
  assert.deepEqual(writes, [['home', 'riz basmati', { mode: 'pinned', dismissedUntil: null }]])
})
