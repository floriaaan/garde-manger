import type { FridgeScanDraft, FridgeScanDraftItem } from './fridge-scan-draft.js'
import type { LocationValue } from './location.vo.js'
import { extractJsonBlock, readQuantity, readShelfLife } from '../shared/ai-answer.js'
// Reused as-is rather than duplicated under `domain/fridge` — same parse
// failure, same "AI response was not usable" meaning, whether it's a
// receipt or a fridge photo. Renaming them into generic errors here would
// just be churn for no behavioural difference.
import { ReceiptExtractionParseError } from '#domain/receipt/receipt-extraction.errors'

interface RawFridgeScanDraft {
  items?: unknown
}

const VALID_LOCATIONS: readonly LocationValue[] = ['fridge', 'freezer', 'pantry']

/** `null` for a line the member could not import anyway: no name, no usable quantity. */
function parseItem(item: unknown): FridgeScanDraftItem | null {
  if (typeof item !== 'object' || item === null) return null
  const record = item as Record<string, unknown>
  const measured = readQuantity(record.quantity, record.unit)
  if (typeof record.name !== 'string' || record.name.trim().length === 0 || !measured) return null
  return {
    name: record.name.trim(),
    ...measured,
    category: typeof record.category === 'string' ? record.category : null,
    // An unrecognized location degrades to "fridge" rather than failing the
    // whole photo — the field is editable in review either way, and it's
    // the majority case regardless.
    location: VALID_LOCATIONS.includes(record.location as LocationValue)
      ? (record.location as LocationValue)
      : 'fridge',
    expiresInDays: readShelfLife(record.expiresInDays),
  }
}

/**
 * Turns a vision model's raw text response into a validated
 * `FridgeScanDraft` — shared by all three `FridgeScanExtractionPort`
 * adapters, mirrors `receipt-draft-parser.ts`.
 */
export function parseFridgeScanDraftJson(text: string): FridgeScanDraft {
  let raw: RawFridgeScanDraft | null
  try {
    raw = JSON.parse(extractJsonBlock(text))
  } catch {
    throw new ReceiptExtractionParseError('AI response was not valid JSON')
  }

  if (!Array.isArray(raw?.items)) {
    throw new ReceiptExtractionParseError('AI response is missing required fridge-scan fields')
  }
  const items = raw.items.map(parseItem).filter((item) => item !== null)
  if (items.length === 0 && raw.items.length > 0) {
    throw new ReceiptExtractionParseError('AI response has no usable fridge-scan line')
  }

  return { items }
}
