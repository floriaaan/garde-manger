import type { ShoppingItem } from '../shopping-item.entity.js'

export interface ShoppingItemRepository {
  /** Production adapters serialize create, update and delete decisions within a foyer. */
  withHouseholdLock?<T>(
    householdId: string,
    action: (items: ShoppingItemRepository) => Promise<T>,
  ): Promise<T>
  findById(id: string): Promise<ShoppingItem | null>
  findByHousehold(householdId: string): Promise<ShoppingItem[]>
  save(item: ShoppingItem): Promise<void>
  /** Atomic update only; never inserts a deleted row. */
  saveIfUnchanged(entity: ShoppingItem, updatedAt: Date): Promise<boolean>
  /** Writes a Home Assistant sync result, bookmark included, unless someone edited
   * or deleted the item since `readAt`: their change wins, the next sync sends it. */
  saveSynced(entity: ShoppingItem, readAt: Date): Promise<boolean>
  delete(id: string): Promise<void>
  /** Resets `ha_uid`/`ha_synced_at` to null for every item in the household —
   * used by `UnlinkHomeAssistant` (Task 12) so a stale uid never survives a
   * "Délier" and gets mis-adopted if the foyer reconnects later. */
  clearHomeAssistantSync(householdId: string): Promise<void>
}
