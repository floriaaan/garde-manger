import db from '@adonisjs/lucid/services/db'
import type {
  ShoppingRoutinePreference,
  ShoppingRoutineRepository,
} from '#domain/shopping-list/interfaces/shopping-routine-repository.interface'

export class LucidShoppingRoutineRepository implements ShoppingRoutineRepository {
  async list(householdId: string): Promise<ShoppingRoutinePreference[]> {
    const rows = await db.from('shopping_routine_preference').where('household_id', householdId)
    return rows.map((row) => ({
      name: row.name,
      mode: row.mode,
      dismissedUntil: row.dismissed_until === null ? null : Number(row.dismissed_until),
    }))
  }

  async save(
    householdId: string,
    name: string,
    patch: Partial<Omit<ShoppingRoutinePreference, 'name'>>,
  ) {
    const fields = {
      ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
      ...(patch.dismissedUntil !== undefined ? { dismissed_until: patch.dismissedUntil } : {}),
    }
    await db
      .table('shopping_routine_preference')
      .insert({ household_id: householdId, name, ...fields })
      .onConflict(['household_id', 'name'])
      .merge(fields)
  }
}
