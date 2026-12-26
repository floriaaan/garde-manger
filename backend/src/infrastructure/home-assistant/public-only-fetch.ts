import { lookup as dnsLookup } from 'node:dns'
import type { LookupAddress, LookupOptions } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'

export class HostNotAllowedError extends Error {}

export interface OutgoingRequest {
  method: string
  headers: Record<string, string>
  body?: string
  signal: AbortSignal
}

type Resolve = (
  hostname: string,
  options: { all: true },
  callback: (error: Error | null, addresses: LookupAddress[]) => void,
) => void

const NON_PUBLIC = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  NON_PUBLIC.addSubnet(network, prefix, 'ipv4')

// Everything outside 2000::/3 is local, reserved or an IPv4 address in disguise;
// 2002::/16 and 2001::/32 (6to4, Teredo) embed one too.
const PUBLIC_IPV6 = new BlockList()
PUBLIC_IPV6.addSubnet('2000::', 3, 'ipv6')
const TUNNELED_IPV6 = new BlockList()
TUNNELED_IPV6.addSubnet('2002::', 16, 'ipv6')
TUNNELED_IPV6.addSubnet('2001::', 32, 'ipv6')

export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !NON_PUBLIC.check(address, 'ipv4')
  return PUBLIC_IPV6.check(address, 'ipv6') && !TUNNELED_IPV6.check(address, 'ipv6')
}

/** The IP address a URL names directly, brackets removed; `null` for a host name. */
export function literalAddress(url: URL): string | null {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  return isIP(host) ? host : null
}

/**
 * Requests that can only reach the public internet. The check runs on the address
 * the socket is about to use, not on an earlier resolution: a name that changes its
 * answer between the two gains nothing.
 */
export function createPublicOnlyFetch(
  isExempt: (url: URL) => boolean,
  maxResponseBytes: number,
  resolve: Resolve = dnsLookup,
) {
  function publicLookup(
    hostname: string,
    options: LookupOptions,
    callback: (error: Error | null, address: string | LookupAddress[], family?: number) => void,
  ): void {
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      const [first] = addresses ?? []
      if (error || !first) return callback(error ?? new Error('no address'), [])
      if (!addresses.every(({ address }) => isPublicAddress(address))) {
        return callback(new HostNotAllowedError(), [])
      }
      if (options.all) callback(null, addresses)
      else callback(null, first.address, first.family)
    })
  }

  return async (target: string, request: OutgoingRequest): Promise<Response> => {
    const url = new URL(target)
    const exempt = isExempt(url)
    const literal = literalAddress(url)
    if (!exempt && literal && !isPublicAddress(literal)) throw new HostNotAllowedError()

    return new Promise((done, fail) => {
      const outgoing = (url.protocol === 'https:' ? https : http).request(
        url,
        {
          method: request.method,
          headers: { 'user-agent': 'garde-manger', ...request.headers },
          signal: request.signal,
          // A pooled socket would skip the lookup, hence the check.
          agent: false,
          ...(exempt ? {} : { lookup: publicLookup as never }),
        },
        (incoming) => {
          const chunks: Buffer[] = []
          let size = 0
          incoming.on('data', (chunk: Buffer) => {
            size += chunk.length
            if (size > maxResponseBytes) incoming.destroy(new Error('response too large'))
            else chunks.push(chunk)
          })
          incoming.on('error', fail)
          incoming.on('end', () => {
            const status = incoming.statusCode ?? 502
            const bodyless = status === 204 || status === 205 || status === 304
            // `Response` refuses a status outside 200–599. Thrown from this listener,
            // that would reach nobody and stop the whole server.
            try {
              done(new Response(bodyless ? null : Buffer.concat(chunks), { status }))
            } catch (error) {
              fail(error)
            }
          })
        },
      )
      outgoing.on('error', fail)
      // A protocol switch (101) ends the connection with no answer and no error.
      outgoing.on('close', () => fail(new Error('closed without an answer')))
      outgoing.end(request.body)
    })
  }
}
