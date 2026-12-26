import type { ReceiptDraft, ReceiptDraftItem } from './receipt-draft.js'
import { ReceiptExtractionParseError } from './receipt-extraction.errors.js'
import { extractJsonBlock, readNumber, readQuantity, readShelfLife } from '../shared/ai-answer.js'

interface RawReceiptDraft {
  storeName?: unknown
  scannedAt?: unknown
  totalAmount?: unknown
  items?: unknown
}

const DAY_MS = 86_400_000

/** `null` for a line the member could not import anyway: no name, no usable quantity. */
function parseItem(item: unknown): ReceiptDraftItem | null {
  if (typeof item !== 'object' || item === null) return null
  const record = item as Record<string, unknown>
  const measured = readQuantity(record.quantity, record.unit)
  if (typeof record.name !== 'string' || record.name.trim().length === 0 || !measured) return null
  const price = readNumber(record.price)
  return {
    name: record.name.trim(),
    ...measured,
    category: typeof record.category === 'string' ? record.category : null,
    // A free or discounted line has no price worth keeping: imports only accept a positive one.
    price: price !== null && price > 0 ? price : null,
    expiresInDays: readShelfLife(record.expiresInDays),
  }
}

/** The purchase date as printed, or the day of the scan when it is unreadable or in the future. */
function parsePurchaseDate(value: unknown, now: Date): Date {
  if (typeof value !== 'string') return now
  // `new Date('05/08/2026')` reads the American month first.
  const french = value.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/)
  const date = french
    ? new Date(Date.UTC(Number(french[3]), Number(french[2]) - 1, Number(french[1])))
    : new Date(value)
  const time = date.getTime()
  return Number.isNaN(time) || time > now.getTime() + DAY_MS ? now : date
}

function parseTotal(value: unknown, items: ReceiptDraftItem[]): number {
  const printed = readNumber(value)
  if (printed !== null && printed > 0) return printed
  const cents = items.reduce((sum, item) => sum + Math.round((item.price ?? 0) * 100), 0)
  return cents / 100
}

/**
 * Turns a vision model's raw text response into a validated `ReceiptDraft`
 * — shared by all three `ReceiptExtractionPort` adapters (Task 9), so the
 * extraction prompt's contract is validated in exactly one place.
 *
 * Everything here is reviewed by the member before it is imported, so one
 * unreadable field must not cost them the whole receipt. Only an answer with
 * nothing usable in it is a failure.
 */
export function parseReceiptDraftJson(text: string, now: Date = new Date()): ReceiptDraft {
  let raw: RawReceiptDraft | null
  try {
    raw = JSON.parse(extractJsonBlock(text))
  } catch {
    throw new ReceiptExtractionParseError('AI response was not valid JSON')
  }

  if (!Array.isArray(raw?.items)) {
    throw new ReceiptExtractionParseError('AI response is missing required receipt fields')
  }
  const items = raw.items.map(parseItem).filter((item) => item !== null)
  if (items.length === 0 && raw.items.length > 0) {
    throw new ReceiptExtractionParseError('AI response has no usable receipt line')
  }

  return {
    storeName: typeof raw.storeName === 'string' ? raw.storeName.trim().slice(0, 120) : '',
    scannedAt: parsePurchaseDate(raw.scannedAt, now),
    totalAmount: parseTotal(raw.totalAmount, items),
    items,
  }
}
