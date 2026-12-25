import { createServer } from 'node:http'
import { createServer as createSocketServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { test } from '@japa/runner'
import { createPublicOnlyFetch } from '#infrastructure/home-assistant/public-only-fetch'
import { HttpHomeAssistantClient } from '#infrastructure/home-assistant/http-home-assistant.client'

const MAX_BYTES = 1000
const resolvesTo = (...addresses: string[]) =>
  ((_host: string, _options: unknown, callback: Function) =>
    callback(
      null,
      addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
    )) as never

/** A server on the loopback interface: what a member must not be able to reach. */
async function withLocalServer(run: (port: number, hits: () => string[]) => Promise<void>) {
  const hits: string[] = []
  const server = createServer((request, response) => {
    hits.push(`${request.method} ${request.url} ${request.headers.authorization}`)
    if (request.url === '/moved/api/') response.writeHead(302, { location: '/elsewhere' })
    response.end(request.url === '/large/api/' ? 'x'.repeat(MAX_BYTES + 1) : '{}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await run((server.address() as AddressInfo).port, () => hits)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test.group('Public-only requests', () => {
  test('a name resolving to a private address never gets a request', async ({ assert }) => {
    await withLocalServer(async (port, hits) => {
      for (const addresses of [['127.0.0.1'], ['93.184.216.34', '127.0.0.1'], ['::1']]) {
        const send = createPublicOnlyFetch(() => false, MAX_BYTES, resolvesTo(...addresses))
        const client = new HttpHomeAssistantClient(send)
        const result = await client.ping({
          instanceUrl: `http://ha.example.com:${port}`,
          token: 'tok',
        })
        assert.deepEqual(result, { ok: false, error: 'host_not_allowed' })
      }
      assert.deepEqual(hits(), [])
    })
  })

  test('a private address written in the URL is refused too', async ({ assert }) => {
    await withLocalServer(async (port, hits) => {
      const client = new HttpHomeAssistantClient(createPublicOnlyFetch(() => false, MAX_BYTES))
      const result = await client.ping({ instanceUrl: `http://127.0.0.1:${port}`, token: 'tok' })
      assert.deepEqual(result, { ok: false, error: 'host_not_allowed' })
      assert.deepEqual(hits(), [])
    })
  })

  test('a host the operator listed is reached, without following redirects', async ({ assert }) => {
    await withLocalServer(async (port, hits) => {
      const client = new HttpHomeAssistantClient(createPublicOnlyFetch(() => true, MAX_BYTES))
      const ping = async (path: string) => {
        const instanceUrl = `http://127.0.0.1:${port}${path}`
        const result = await client.ping({ instanceUrl, token: 'tok' })
        return result.ok
      }

      assert.isTrue(await ping(''))
      assert.isFalse(await ping('/moved'))
      assert.isFalse(await ping('/large'))
      assert.deepEqual(hits(), [
        'GET /api/ Bearer tok',
        'GET /moved/api/ Bearer tok',
        'GET /large/api/ Bearer tok',
      ])
    })
  })

  test('an answer no server should give is a failed request, not a crash', async ({ assert }) => {
    for (const answer of [
      'HTTP/1.1 999 X\r\ncontent-length: 0\r\n\r\n',
      'HTTP/1.1 600 X\r\ncontent-length: 2\r\n\r\n{}',
      'HTTP/1.1 101 X\r\nupgrade: x\r\nconnection: upgrade\r\n\r\n',
      'HTTP/1.1 200 OK\r\ncontent-length: 50\r\n\r\n{}',
      'nonsense\r\n\r\n',
      '',
    ]) {
      const server = createSocketServer((socket) => {
        socket.on('error', () => {})
        socket.once('data', () => socket.end(answer))
      })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const { port } = server.address() as AddressInfo
      const client = new HttpHomeAssistantClient(createPublicOnlyFetch(() => true, MAX_BYTES))
      const result = await client.ping({ instanceUrl: `http://127.0.0.1:${port}`, token: 'tok' })
      server.close()
      assert.isFalse(result.ok, JSON.stringify(answer))
    }
  })
})
