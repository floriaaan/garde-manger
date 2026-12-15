import type { ShoppingItemRepository } from '#domain/shopping-list/interfaces/shopping-item-repository.interface'
import type {
  ShoppingRoutineAction,
  ShoppingRoutineRepository,
} from '#domain/shopping-list/interfaces/shopping-routine-repository.interface'
import type { Clock } from '#domain/shared/clock.interface'
import { Result } from '#domain/shared/result'
import { normalizeShoppingItemName } from '#domain/shopping-list/shopping-item-merge'

export class ListShoppingRoutines {
  constructor(private readonly routines: ShoppingRoutineRepository) {}

  execute(input: { householdId: string }) {
    return this.routines.list(input.householdId)
  }
}

export class SetShoppingRoutine {
  constructor(
    private readonly routines: ShoppingRoutineRepository,
    private readonly items: ShoppingItemRepository,
    private readonly clock: Clock,
  ) {}

  async execute(input: { householdId: string; itemId: string; action: ShoppingRoutineAction }) {
    const item = await this.items.findById(input.itemId)
    if (!item || item.householdId !== input.householdId || !item.checked)
      return Result.err('shopping_item_not_found' as const)
    const name = normalizeShoppingItemName(item.name)
    if (input.action === 'dismiss') {
      await this.routines.save(input.householdId, name, {
        dismissedUntil: this.clock.now().getTime() + 7 * 86_400_000,
      })
    } else {
      const mode = { pin: 'pinned', mute: 'muted', reset: null } as const
      await this.routines.save(input.householdId, name, {
        mode: mode[input.action],
        dismissedUntil: null,
      })
    }
    return Result.ok(undefined)
  }
}
