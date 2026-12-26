import { test } from '@japa/runner'
import { parseReceiptDraftJson } from '#domain/receipt/receipt-draft-parser'
import { ReceiptExtractionParseError } from '#domain/receipt/receipt-extraction.errors'

const VALID_JSON = JSON.stringify({
  storeName: 'Carrefour',
  scannedAt: '2026-08-26T18:00:00Z',
  totalAmount: 4.8,
  items: [
    { name: 'Lait 1L', quantity: 2, unit: 'piece', category: 'Produits laitiers', price: 2.4 },
  ],
})

test.group('parseReceiptDraftJson', () => {
  test('parses a well-formed AI response', ({ assert }) => {
    const draft = parseReceiptDraftJson(VALID_JSON)
    assert.equal(draft.storeName, 'Carrefour')
    assert.equal(draft.totalAmount, 4.8)
    assert.lengthOf(draft.items, 1)
    assert.equal(draft.items[0]?.name, 'Lait 1L')
  })

  test('strips a ```json fenced code block some models wrap the response in', ({ assert }) => {
    const draft = parseReceiptDraftJson(`Voici le résultat:\n\`\`\`json\n${VALID_JSON}\n\`\`\``)
    assert.equal(draft.storeName, 'Carrefour')
  })

  test('throws ReceiptExtractionParseError on invalid JSON', ({ assert }) => {
    assert.throws(() => parseReceiptDraftJson('not json'), ReceiptExtractionParseError)
  })

  test('throws ReceiptExtractionParseError when required fields are missing', ({ assert }) => {
    assert.throws(
      () => parseReceiptDraftJson(JSON.stringify({ storeName: 'X' })),
      ReceiptExtractionParseError,
    )
  })

  test('throws ReceiptExtractionParseError when an item is missing required fields', ({
    assert,
  }) => {
    const badItem = JSON.stringify({
      storeName: 'X',
      scannedAt: '2026-08-26T18:00:00Z',
      totalAmount: 1,
      items: [{ name: 'X' }],
    })
    assert.throws(() => parseReceiptDraftJson(badItem), ReceiptExtractionParseError)
  })

  test('carries the model’s expiresInDays estimate onto the item', ({ assert }) => {
    const withEstimate = JSON.stringify({
      storeName: 'Carrefour',
      scannedAt: '2026-08-26T18:00:00Z',
      totalAmount: 2.4,
      items: [
        {
          name: 'Yaourt nature',
          quantity: 1,
          unit: 'piece',
          category: 'Produits laitiers',
          price: 2.4,
          expiresInDays: 7,
        },
      ],
    })
    const draft = parseReceiptDraftJson(withEstimate)
    assert.equal(draft.items[0]?.expiresInDays, 7)
  })

  test('defaults expiresInDays to null when the model gives none, or a nonsensical one', ({
    assert,
  }) => {
    const noEstimate = JSON.stringify({
      storeName: 'Carrefour',
      scannedAt: '2026-08-26T18:00:00Z',
      totalAmount: 1,
      items: [{ name: 'Riz', quantity: 1, unit: 'piece', category: null, price: null }],
    })
    assert.isNull(parseReceiptDraftJson(noEstimate).items[0]?.expiresInDays)

    // A negative day count is a hallucination, not a value to trust onto a
    // household's fridge — the item still parses, just without the guess.
    const negativeEstimate = JSON.stringify({
      storeName: 'Carrefour',
      scannedAt: '2026-08-26T18:00:00Z',
      totalAmount: 1,
      items: [
        { name: 'Riz', quantity: 1, unit: 'piece', category: null, price: null, expiresInDays: -3 },
      ],
    })
    assert.isNull(parseReceiptDraftJson(negativeEstimate).items[0]?.expiresInDays)
  })

  const receipt = (fields: object) =>
    JSON.stringify({
      storeName: 'X',
      scannedAt: '2026-08-26',
      totalAmount: 5,
      items: [],
      ...fields,
    })
  const line = { name: 'Tomates', quantity: 1, unit: 'pièce', price: 2 }
  const now = new Date('2026-09-20T10:00:00Z')

  test('reads the purchase date, or falls back to the day of the scan', ({ assert }) => {
    for (const [printed, expected] of [
      ['2026-08-26', '2026-08-26'],
      ['05/08/2026', '2026-08-05'],
      ['illisible', '2026-09-20'],
      ['2062-08-26', '2026-09-20'],
      [null, '2026-09-20'],
    ]) {
      const { scannedAt } = parseReceiptDraftJson(receipt({ scannedAt: printed }), now)
      assert.equal(scannedAt.toISOString().slice(0, 10), expected)
    }
  })

  test('adds up the lines when the total is missing', ({ assert }) => {
    const items = [
      { ...line, price: 2.1 },
      { ...line, price: '1,20 €' },
    ]
    assert.equal(parseReceiptDraftJson(receipt({ totalAmount: null, items }), now).totalAmount, 3.3)
  })

  test('drops an unusable line instead of losing the receipt', ({ assert }) => {
    const items = [line, { name: 'X' }, { ...line, name: ' ' }, { ...line, quantity: -1 }, null]
    assert.deepEqual(
      parseReceiptDraftJson(receipt({ items }), now).items.map((item) => item.name),
      ['Tomates'],
    )
  })

  test('every quantity and price it returns can be imported', ({ assert }) => {
    const items = [
      { ...line, quantity: 0.456, unit: 'kg' },
      { ...line, quantity: 1.5, unit: 'L' },
      { ...line, quantity: 0.3, unit: 'pièce' },
      { ...line, price: 0 },
      { ...line, price: -0.5 },
    ]
    assert.deepEqual(
      parseReceiptDraftJson(receipt({ items }), now).items.map((i) => [
        i.quantity,
        i.unit,
        i.price,
      ]),
      [
        [456, 'g', 2],
        [1500, 'ml', 2],
        [1, 'pièce', 2],
        [1, 'pièce', null],
        [1, 'pièce', null],
      ],
    )
  })
})
