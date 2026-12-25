import env from '#start/env'
import logger from '@adonisjs/core/services/logger'
import type { BillingPort } from '#domain/settings/interfaces/billing-port.interface'

const STRIPE_API = 'https://api.stripe.com/v1'

/**
 * Talks to Stripe over plain `fetch` (form-encoded, as its API expects) — three
 * endpoints do not justify the SDK. Only ever used when `INSTANCE_MODE=hosted`.
 */
export class StripeBillingAdapter implements BillingPort {
  async createCheckoutUrl(params: {
    householdId: string
    payerUserId: string
    customerId: string | null
  }): Promise<string> {
    const returnUrl = this.returnUrl()
    const metadata = { household_id: params.householdId, payer_user_id: params.payerUserId }
    const body = new URLSearchParams({
      mode: 'subscription',
      'line_items[0][price]': env.get('STRIPE_PRICE_ID', ''),
      'line_items[0][quantity]': '1',
      client_reference_id: params.householdId,
      success_url: returnUrl,
      cancel_url: returnUrl,
      // Copied onto the subscription itself so every `customer.subscription.*`
      // event carries the household without a lookup (cf. `HandleStripeWebhook`).
      'subscription_data[metadata][household_id]': metadata.household_id,
      'subscription_data[metadata][payer_user_id]': metadata.payer_user_id,
    })
    if (params.customerId) body.set('customer', params.customerId)
    const session = await this.post('/checkout/sessions', body)
    return session.url
  }

  async createPortalUrl(customerId: string): Promise<string> {
    const session = await this.post(
      '/billing_portal/sessions',
      new URLSearchParams({ customer: customerId, return_url: this.returnUrl() }),
    )
    return session.url
  }

  async cancelSubscription(subscriptionId: string): Promise<void> {
    const startedAt = performance.now()
    try {
      const response = await fetch(
        `${STRIPE_API}/subscriptions/${encodeURIComponent(subscriptionId)}`,
        {
          method: 'DELETE',
          headers: this.headers(),
        },
      )
      // 404: it was already stopped, there is nothing left to charge.
      if (!response.ok && response.status !== 404) {
        throw Object.assign(new Error(`Stripe ${response.status}`), { status: response.status })
      }
      logger.info(
        {
          'app.operation': 'stripe.cancel_subscription',
          'event.outcome': 'success',
          'http.response.status_code': response.status,
          subscriptionId,
          durationMs: Math.round(performance.now() - startedAt),
        },
        'stripe.cancel_subscription_completed',
      )
    } catch (error) {
      // Someone keeps being charged for nothing until this is cancelled by hand in Stripe.
      logger.error(
        {
          'app.operation': 'stripe.cancel_subscription',
          'event.outcome': 'failure',
          'http.response.status_code': (error as { status?: number }).status,
          err: error,
          subscriptionId,
          durationMs: Math.round(performance.now() - startedAt),
        },
        'stripe.cancel_subscription_failed',
      )
    }
  }

  private returnUrl(): string {
    return env.get('STRIPE_RETURN_URL', `${env.get('APP_URL')}/api/settings/subscription/return`)
  }

  private headers() {
    return { authorization: `Bearer ${env.get('STRIPE_SECRET_KEY', '')}` }
  }

  private async post(path: string, body: URLSearchParams): Promise<{ url: string }> {
    const response = await fetch(`${STRIPE_API}${path}`, {
      method: 'POST',
      headers: { ...this.headers(), 'content-type': 'application/x-www-form-urlencoded' },
      body,
    })
    // Never the response body: Stripe quotes the customer's details in it. Its request
    // id finds the full error in the Stripe dashboard.
    if (!response.ok) {
      logger.error(
        {
          'app.operation': `stripe ${path}`,
          'event.outcome': 'failure',
          'http.response.status_code': response.status,
          stripeRequestId: response.headers.get('request-id'),
        },
        'stripe request failed',
      )
      throw new Error(`Stripe ${path} failed: ${response.status}`)
    }
    return (await response.json()) as { url: string }
  }
}
