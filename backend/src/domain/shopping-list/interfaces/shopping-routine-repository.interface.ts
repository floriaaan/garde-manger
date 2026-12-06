export interface ShoppingRoutinePreference {
  name: string
  mode: 'pinned' | 'muted' | null
  dismissedUntil: number | null
}

export type ShoppingRoutineAction = 'pin' | 'mute' | 'reset' | 'dismiss'

export interface ShoppingRoutineRepository {
  list(householdId: string): Promise<ShoppingRoutinePreference[]>
  save(
    householdId: string,
    name: string,
    patch: Partial<Omit<ShoppingRoutinePreference, 'name'>>,
  ): Promise<void>
}
