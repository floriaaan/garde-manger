import env from '#start/env'
import type { HostPolicy } from '#domain/home-assistant/interfaces/host-policy.interface'
import type { InstanceUrl } from '#domain/home-assistant/instance-url.vo'
import { isPublicAddress, literalAddress } from './public-only-fetch.js'

/**
 * Cf. design §7. `HOME_ASSISTANT_ALLOWED_HOSTS` means two things:
 * - self-hosted: the only hosts reachable; empty = all, so existing deployments
 *   and `task setup` need no new value;
 * - hosted, where members are strangers to the server's own network: public hosts
 *   are reachable, and the list names the private ones the operator opens. Host
 *   names are checked when connecting (`public-only-fetch.ts`).
 */
export class EnvHostPolicy implements HostPolicy {
  get publicOnly(): boolean {
    return env.get('INSTANCE_MODE', 'self-hosted') === 'hosted'
  }

  isAllowed(url: InstanceUrl): boolean {
    const parsed = new URL(url.value)
    if (this.isListed(parsed)) return true
    if (!this.publicOnly) return this.listedHosts().length === 0

    const address = literalAddress(parsed)
    return address === null || isPublicAddress(address)
  }

  isListed(url: URL): boolean {
    const allowed = this.listedHosts()
    return allowed.includes(url.hostname) || (url.port !== '' && allowed.includes(url.host))
  }

  private listedHosts(): string[] {
    return env
      .get('HOME_ASSISTANT_ALLOWED_HOSTS', '')
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  }
}
