import { useHouseholdDomainQuery } from '../shared/use-household-domain-query.js'
import { defineMutation } from '../shared/define-mutation.js'
import type { ShoppingRoutineAction } from '../../domain/shopping-list/shopping-routines.js'

export const shoppingRoutinesKey = ['shopping-routines']

export function useShoppingRoutinesQuery(householdId: string) {
  return useHouseholdDomainQuery([...shoppingRoutinesKey, householdId], (connector) =>
    connector.getShoppingRoutinePreferences(),
  )
}

export const useSetShoppingRoutineMutation = defineMutation(
  (connector, input: { itemId: string; action: ShoppingRoutineAction }) => connector.setShoppingRoutinePreference(input),
)
