import type { UseCase } from '#application/shared/use-case'
import type { HomeAssistantLinkRepository } from '#domain/home-assistant/interfaces/home-assistant-link-repository.interface'
import type { ShoppingItemRepository } from '#domain/shopping-list/interfaces/shopping-item-repository.interface'
import type {
  HomeAssistantClient,
  HomeAssistantConnection,
} from '#domain/home-assistant/interfaces/home-assistant-client.interface'
import type { HostPolicy } from '#domain/home-assistant/interfaces/host-policy.interface'
import type { IdGenerator } from '#domain/shared/id-generator.interface'
import type { Clock } from '#domain/shared/clock.interface'
import type { TodoItem } from '#domain/home-assistant/todo-item'
import { ShoppingItem } from '#domain/shopping-list/shopping-item.entity'
import { Quantity } from '#domain/fridge/quantity.vo'
import { ShoppingItemSource } from '#domain/shopping-list/shopping-item-source.vo'
import { Result } from '#domain/shared/result'
import type { Result as ResultType } from '#domain/shared/result'

export interface SyncShoppingListInput {
  householdId: string
}

export interface SyncShoppingListSummary {
  synced: boolean
}

/**
 * The reconcile (design §4). Home Assistant's `todo` items carry no
 * timestamp, so "dirty" is `item.haSyncedAt === null || item.updatedAt >
 * item.haSyncedAt` — never a comparison against anything on the HA side.
 *
 * Four passes, in order, because each depends on the previous one's result:
 * 1. items whose uid is already known — the ordinary push/pull/two_way rules
 * 2. adopt a uid by matching name, for local items that don't have one yet
 * 3. local items still without a uid after (2): push a brand-new HA item
 * 4. HA items nobody local claimed: import, unless direction is `push`
 */
export class SyncShoppingList implements UseCase<
  SyncShoppingListInput,
  ResultType<SyncShoppingListSummary, string>
> {
  constructor(
    private readonly links: HomeAssistantLinkRepository,
    private readonly items: ShoppingItemRepository,
    private readonly client: HomeAssistantClient,
    private readonly idGenerator: IdGenerator,
    private readonly clock: Clock,
    private readonly hostPolicy: HostPolicy,
  ) {}

  async execute(
    input: SyncShoppingListInput,
  ): Promise<ResultType<SyncShoppingListSummary, string>> {
    const link = await this.links.find(input.householdId)
    if (!link || !link.enabled || !link.todoEntityId) {
      return Result.ok({ synced: false })
    }

    const entityId = link.todoEntityId
    const connection: HomeAssistantConnection = {
      instanceUrl: link.instanceUrl.value,
      token: link.token,
    }
    const now = this.clock.now()

    // A link saved before the policy changed must not outlive it.
    if (!this.hostPolicy.isAllowed(link.instanceUrl)) {
      link.recordFailure('host_not_allowed', now)
      await this.links.save(link)
      return Result.err('host_not_allowed')
    }

    const haItemsResult = await this.client.listItems(connection, entityId)
    if (!haItemsResult.ok) {
      link.recordFailure(haItemsResult.error, now)
      await this.links.save(link)
      return Result.err(haItemsResult.error)
    }

    const haById = new Map(haItemsResult.value.map((item) => [item.uid, item]))
    const claimed = new Set<string>()
    const localItems = await this.items.findByHousehold(input.householdId)

    try {
      await this.reconcileKnownUids(
        connection,
        entityId,
        link.direction.value,
        localItems,
        haById,
        claimed,
        now,
      )
      await this.adoptUidsByName(haItemsResult.value, localItems, claimed, now)

      if (link.direction.value !== 'pull') {
        for (const item of localItems) {
          if (item.haUid) continue // already known, or just adopted above
          await this.push(connection, entityId, item)
        }
      }

      if (link.direction.value !== 'push') {
        for (const haItem of haItemsResult.value) {
          if (claimed.has(haItem.uid)) continue
          await this.importFromHomeAssistant(input.householdId, haItem, now)
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      link.recordFailure(message, now)
      await this.links.save(link)
      return Result.err(message)
    }

    link.recordSync(now)
    await this.links.save(link)
    return Result.ok({ synced: true })
  }

  private async reconcileKnownUids(
    connection: HomeAssistantConnection,
    entityId: string,
    direction: 'push' | 'pull' | 'two_way',
    localItems: ShoppingItem[],
    haById: Map<string, TodoItem>,
    claimed: Set<string>,
    now: Date,
  ): Promise<void> {
    for (const item of localItems) {
      const uid = item.haUid
      if (!uid) continue
      const haItem = haById.get(uid)

      if (!haItem) {
        if (direction === 'push') {
          // uid is dead — calling push() here would call update_item against
          // it and fail. Just clear it; pass 2 may re-adopt it by name, and
          // pass 3 re-adds it to HA if not.
          await this.saveSynced(item, () => item.markSynced(null, now))
        } else {
          await this.items.delete(item.id)
        }
        continue
      }

      claimed.add(uid)
      const dirty = item.haSyncedAt === null || item.updatedAt > item.haSyncedAt

      if (direction === 'push' || (direction === 'two_way' && dirty)) {
        await this.push(connection, entityId, item)
        await this.saveSynced(item, () => item.markSynced(uid, now))
      } else {
        await this.saveSynced(item, () => this.adopt(item, haItem, now))
      }
    }
  }

  private async adoptUidsByName(
    haItems: TodoItem[],
    localItems: ShoppingItem[],
    claimed: Set<string>,
    now: Date,
  ): Promise<void> {
    const unclaimedHaItems = haItems.filter((h) => !claimed.has(h.uid))
    for (const item of localItems) {
      if (item.haUid) continue
      const match = unclaimedHaItems.find(
        (h) => !claimed.has(h.uid) && normalizeName(h.summary) === normalizeName(item.name),
      )
      if (!match) continue
      claimed.add(match.uid)
      // Same name, but perhaps ticked here since: still to be sent, not overwritten.
      const syncedAt = sameContent(item, match) ? now : null
      await this.saveSynced(item, () => item.markSynced(match.uid, syncedAt))
    }
  }

  /** The calls to Home Assistant take time: an edit made meanwhile must survive. */
  private async saveSynced(item: ShoppingItem, change: () => void): Promise<void> {
    const readAt = item.updatedAt
    change()
    await this.items.saveSynced(item, readAt)
  }

  private async importFromHomeAssistant(
    householdId: string,
    haItem: TodoItem,
    now: Date,
  ): Promise<void> {
    const sourceResult = ShoppingItemSource.create('manual')
    if (!sourceResult.ok)
      throw new Error('unreachable: "manual" is always a valid shopping item source')

    const created = ShoppingItem.create({
      id: this.idGenerator.next(),
      householdId,
      name: haItem.summary,
      quantity: parseQuantity(haItem.description) ?? defaultQuantity(),
      source: sourceResult.value,
      createdAt: now,
    })
    if (haItem.status === 'completed') created.toggle(now)
    created.markSynced(haItem.uid, now)
    await this.items.save(created)
  }

  private async push(
    connection: HomeAssistantConnection,
    entityId: string,
    item: ShoppingItem,
  ): Promise<void> {
    const patch = {
      summary: item.name,
      description: formatQuantity(item.quantity),
      status: item.checked ? ('completed' as const) : ('needs_action' as const),
    }
    if (item.haUid) {
      const result = await this.client.updateItem(connection, entityId, item.haUid, patch)
      if (!result.ok) throw new Error(result.error)
    } else {
      const result = await this.client.addItem(connection, entityId, {
        summary: patch.summary,
        description: patch.description,
      })
      if (!result.ok) throw new Error(result.error)
    }
  }

  private adopt(item: ShoppingItem, haItem: TodoItem, now: Date): void {
    // Unchanged there: rewriting it would look like an edit to the app.
    if (item.name === haItem.summary && sameContent(item, haItem)) {
      item.markSynced(haItem.uid, now)
      return
    }
    item.adoptFromHomeAssistant(
      {
        name: haItem.summary,
        checked: haItem.status === 'completed',
        // Several lists store no description: keep the quantity known here.
        quantity: parseQuantity(haItem.description) ?? item.quantity,
      },
      haItem.uid,
      now,
    )
  }
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function formatQuantity(quantity: Quantity): string {
  return `${quantity.amount} ${quantity.unit}`
}

/** Whether both sides agree, names apart. A description that holds no quantity says nothing. */
function sameContent(item: ShoppingItem, haItem: TodoItem): boolean {
  const quantity = parseQuantity(haItem.description)
  return (
    item.checked === (haItem.status === 'completed') &&
    (quantity === null || formatQuantity(quantity) === formatQuantity(item.quantity))
  )
}

/** `description` is Home Assistant's free-text field — best-effort parse of
 * "<amount> <unit>"; anything else (or no description at all) is `null`. */
function parseQuantity(description: string | null): Quantity | null {
  const match = description?.trim().match(/^(\d+)\s+(.+)$/)
  const amount = match?.[1]
  const unit = match?.[2]
  if (amount !== undefined && unit !== undefined) {
    const parsed = Quantity.create(Number(amount), unit)
    if (parsed.ok) return parsed.value
  }
  return null
}

/** For an item written in Home Assistant without a quantity (design §4). */
function defaultQuantity(): Quantity {
  const fallback = Quantity.create(1, 'pièce')
  if (!fallback.ok) throw new Error('unreachable: default quantity is always valid')
  return fallback.value
}
