import type { HttpContext } from '@adonisjs/core/http'
import vine from '@vinejs/vine'
import {
  ListShoppingRoutines,
  SetShoppingRoutine,
} from '#application/shopping-list/shopping-routines.use-case'
import { requireAuthenticatedUser } from '#presentation/shared/auth-context'
import { resolveBinding } from '#presentation/shared/resolve-binding'
import { serializeError } from '#presentation/shared/error-serializer'
import { traceAction } from '#presentation/shared/trace-action'

const validator = vine.compile(
  vine.object({
    action: vine.enum(['pin', 'mute', 'reset', 'dismiss'] as const),
  }),
)

export default class ShoppingRoutineController {
  async index(ctx: HttpContext) {
    requireAuthenticatedUser(ctx)
    return traceAction(
      ctx,
      'shopping_list',
      ListShoppingRoutines,
      async () => {
        const useCase = await resolveBinding(ctx, 'shoppingList.listRoutines')
        ctx.response.json({ preferences: await useCase.execute({ householdId: ctx.household.id }) })
      },
      { action: 'shopping_list.get_routines' },
    )
  }

  async update(ctx: HttpContext) {
    requireAuthenticatedUser(ctx)
    return traceAction(
      ctx,
      'shopping_list',
      SetShoppingRoutine,
      async () => {
        const { action } = await ctx.request.validateUsing(validator)
        const useCase = await resolveBinding(ctx, 'shoppingList.setRoutine')
        const result = await useCase.execute({
          householdId: ctx.household.id,
          itemId: ctx.params.id,
          action,
        })
        if (result.ok) ctx.response.noContent()
        else {
          const { status, body } = serializeError(result.error)
          ctx.response.status(status).json(body)
        }
        return result
      },
      { action: 'shopping_list.set_routine', isError: (result) => !result.ok },
    )
  }
}
