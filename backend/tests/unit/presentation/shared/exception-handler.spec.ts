import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import { HttpExceptionHandler } from '#presentation/shared/exception-handler'

class ProductionHandler extends HttpExceptionHandler {
  protected override debug = false
}

async function render(error: Error) {
  const sent: { status?: number; body?: unknown } = {}
  const response = {
    status(code: number) {
      sent.status = code
      return this
    },
    send(body: unknown) {
      sent.body = body
    },
  }
  await new ProductionHandler().renderErrorAsJSON(error as never, { response } as HttpContext)
  return sent
}

test.group('HttpExceptionHandler', () => {
  test('a server failure never tells the client what broke', async ({ assert }) => {
    const leaky = 'select * from "user" where email = \'a@b.fr\' - connect ECONNREFUSED db:5432'
    for (const error of [
      new Error(leaky),
      Object.assign(new Error(leaky), { status: 503, code: 'E_DB' }),
    ]) {
      const { status, body } = await render(error)
      assert.isAtLeast(status ?? 0, 500)
      assert.deepEqual(body, {
        error: { type: 'internal_error', message: 'Une erreur est survenue sur le serveur.' },
      })
    }
  })

  test('a deliberate refusal keeps its code and message', async ({ assert }) => {
    const refusal = Object.assign(new Error('Sign in first.'), {
      status: 401,
      code: 'unauthenticated',
    })
    assert.deepEqual(await render(refusal), {
      status: 401,
      body: { error: { type: 'unauthenticated', message: 'Sign in first.' } },
    })
  })
})
