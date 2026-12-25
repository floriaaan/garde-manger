/**
 * Reading a model's answer: tolerant on what the member can correct in review,
 * strict on what would make a wrong or unusable line. Shared by the receipt,
 * fridge and recipe parsers.
 */

/** Models sometimes wrap JSON in a ```json fenced block despite instructions — strip it. */
export function extractJsonBlock(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  return fenced?.[1] ? fenced[1].trim() : text.trim()
}

/** A number, or the text form a receipt prints it in ("2,40", "2.40 €"). */
export function readNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(-?\d+(?:[.,]\d+)?)\s*(?:€|eur)?$/i)
  return match?.[1] ? Number(match[1].replace(',', '.')) : null
}

const FINER_UNITS: readonly { names: RegExp; unit: string }[] = [
  { names: /^(kg|kgs|kilos?|kilogrammes?|kilograms?)$/i, unit: 'g' },
  { names: /^(l|litres?|liters?)$/i, unit: 'ml' },
]

/**
 * Stock quantities are whole numbers (`quantity.vo.ts`), scales are not: 0.456 kg
 * becomes 456 g rather than a line the member cannot import. Anything else rounds,
 * never below one.
 */
export function readQuantity(
  amount: unknown,
  unit: unknown,
): { quantity: number; unit: string } | null {
  const value = readNumber(amount)
  if (value === null || value <= 0 || typeof unit !== 'string') return null
  const label = unit.trim() || 'pièce'
  if (Number.isInteger(value)) return { quantity: value, unit: label }
  const finer = FINER_UNITS.find(({ names }) => names.test(label))
  if (finer) return { quantity: Math.max(1, Math.round(value * 1000)), unit: finer.unit }
  return { quantity: Math.max(1, Math.round(value)), unit: label }
}

const MAX_SHELF_LIFE_DAYS = 3650

/**
 * A negative or absurd day count is a hallucination: trusting it would write a
 * wrong expiry no one asked to approve, so the item renders with an empty date.
 */
export function readShelfLife(value: unknown): number | null {
  const days = readNumber(value)
  return days !== null && days >= 0 && days <= MAX_SHELF_LIFE_DAYS ? Math.round(days) : null
}
