import type { UseCase } from '#application/shared/use-case'
import type { HouseholdRepository } from '#domain/identity/interfaces/household-repository.interface'
import type { ReceiptRepository } from '#domain/receipt/interfaces/receipt-repository.interface'
import type { StorageService } from '#domain/shared/interfaces/storage.interface'
import type { SubscriptionPort } from '#domain/settings/interfaces/subscription-port.interface'
import type { BillingPort } from '#domain/settings/interfaces/billing-port.interface'
import type { Clock } from '#domain/shared/clock.interface'
import { householdScanFolder } from '#domain/job/scan-photo'
import { Result } from '#domain/shared/result'
import type { Result as ResultType } from '#domain/shared/result'

export interface DeleteHouseholdInput {
  userId: string
}

export type DeleteHouseholdError = 'no_household' | 'not_owner'

export class DeleteHousehold implements UseCase<
  DeleteHouseholdInput,
  ResultType<void, DeleteHouseholdError>
> {
  constructor(
    private readonly households: HouseholdRepository,
    private readonly receipts: ReceiptRepository,
    private readonly storage: StorageService,
    private readonly subscriptions: SubscriptionPort,
    private readonly billing: BillingPort,
    private readonly clock: Clock,
    /** The household is gone by then: a file left behind is ours to clean, not the member's problem. */
    private readonly reportFailure: (error: unknown, attributes: Record<string, unknown>) => void,
  ) {}

  async execute(input: DeleteHouseholdInput): Promise<ResultType<void, DeleteHouseholdError>> {
    const household = await this.households.findByUserId(input.userId)
    if (!household) return Result.err('no_household')
    if (household.ownerId !== input.userId) return Result.err('not_owner')

    // The payer may be any member, and the row naming the subscription goes with the household.
    const subscriptionIds = await this.subscriptions.revokeForHousehold(
      household.id,
      this.clock.now(),
    )
    await Promise.all(subscriptionIds.map((id) => this.billing.cancelSubscription(id)))

    const receipts = await this.receipts.findByHousehold(household.id)
    await this.households.delete(household.id)

    try {
      for (const { imageKey } of receipts) if (imageKey) await this.storage.delete(imageKey)
      await this.storage.deleteFolder(householdScanFolder(household.id))
    } catch (error) {
      this.reportFailure(error, {
        'error.code': 'household_photos_not_deleted',
        householdId: household.id,
      })
    }
    return Result.ok(undefined)
  }
}
