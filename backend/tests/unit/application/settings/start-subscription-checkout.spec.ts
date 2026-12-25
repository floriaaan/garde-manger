import { test } from '@japa/runner'
import { StartSubscriptionCheckout } from '#application/settings/start-subscription-checkout.use-case'
import type { BillingPort } from '#domain/settings/interfaces/billing-port.interface'
import type { HouseholdSubscription } from '#domain/settings/interfaces/subscription-port.interface'
import type { SubscriptionPort } from '#domain/settings/interfaces/subscription-port.interface'
import type { HouseholdRepository } from '#domain/identity/interfaces/household-repository.interface'

const lapsed: HouseholdSubscription = {
  payerUserId: 'first-payer',
  stripeCustomerId: 'cus_first',
  stripeSubscriptionId: 'sub_first',
  expiresAt: new Date('2026-01-01T00:00:00Z'),
  cancelAtPeriodEnd: false,
}

function setup(existing: HouseholdSubscription | null, active = false) {
  const checkouts: Parameters<BillingPort['createCheckoutUrl']>[0][] = []
  const billing = {
    createCheckoutUrl: async (params: (typeof checkouts)[number]) => {
      checkouts.push(params)
      return 'https://checkout.example.com'
    },
  } as unknown as BillingPort
  const subscriptions = {
    hasActiveSubscription: async () => active,
    find: async () => existing,
  } as unknown as SubscriptionPort
  const households = {
    findByUserId: async () => ({ id: 'h1' }),
  } as unknown as HouseholdRepository
  return { checkouts, useCase: new StartSubscriptionCheckout(billing, subscriptions, households) }
}

test.group('StartSubscriptionCheckout', () => {
  for (const { who, existing, userId, customerId } of [
    { who: 'a returning payer', existing: lapsed, userId: 'first-payer', customerId: 'cus_first' },
    { who: 'another member', existing: lapsed, userId: 'second-payer', customerId: null },
    { who: 'a first payer', existing: null, userId: 'first-payer', customerId: null },
  ]) {
    test(`${who} checks out with customer ${customerId}`, async ({ assert }) => {
      const { checkouts, useCase } = setup(existing)
      const result = await useCase.execute({ userId })
      assert.isTrue(result.ok)
      assert.deepEqual(checkouts, [{ householdId: 'h1', payerUserId: userId, customerId }])
    })
  }

  test('a subscribed household is not sold a second plan', async ({ assert }) => {
    const { checkouts, useCase } = setup(lapsed, true)
    assert.deepEqual(await useCase.execute({ userId: 'second-payer' }), {
      ok: false,
      error: 'already_subscribed',
    })
    assert.lengthOf(checkouts, 0)
  })
})
