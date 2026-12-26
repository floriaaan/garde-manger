import { test } from '@japa/runner'
import { ImportProducts } from '#application/fridge/import-products.use-case'
import type { ScanImport } from '#domain/job/interfaces/scan-import-repository.interface'
import { FIXED_CLOCK, SEQUENTIAL_IDS } from './fakes.js'

function fakeImports(draftIsPending = true) {
  const saved: ScanImport[] = []
  return {
    saved,
    save: async (scanImport: ScanImport) => {
      if (draftIsPending) saved.push(scanImport)
      return draftIsPending
    },
  }
}

test.group('ImportProducts', () => {
  test('creates a product per item with no receipt and no price', async ({ assert }) => {
    const imports = fakeImports()
    const useCase = new ImportProducts(imports, SEQUENTIAL_IDS('p'), FIXED_CLOCK)

    const result = await useCase.execute({
      householdId: 'h_1',
      items: [
        {
          name: 'Yaourts',
          quantity: 4,
          unit: 'pièce',
          category: 'Laitier',
          location: 'fridge',
          expiresAt: null,
        },
        {
          name: 'Épinards',
          quantity: 1,
          unit: 'pièce',
          category: null,
          location: 'freezer',
          expiresAt: null,
        },
      ],
    })

    assert.isTrue(result.ok)
    if (!result.ok) return
    assert.lengthOf(result.value.products, 2)
    for (const product of result.value.products) {
      assert.isNull(product.receiptId)
      assert.isNull(product.price)
      assert.equal(product.householdId, 'h_1')
    }
    assert.equal(result.value.products[1]?.category, 'Non catégorisé')
    assert.lengthOf(imports.saved[0]?.products ?? [], 2)
  })

  test('fails validation on an invalid location without writing anything', async ({ assert }) => {
    const imports = fakeImports()
    const useCase = new ImportProducts(imports, SEQUENTIAL_IDS('p'), FIXED_CLOCK)

    const result = await useCase.execute({
      householdId: 'h_1',
      items: [
        {
          name: 'X',
          quantity: 1,
          unit: 'pièce',
          category: null,
          location: 'garage',
          expiresAt: null,
        },
      ],
    })

    assert.isFalse(result.ok)
    assert.lengthOf(imports.saved, 0)
  })

  test('refuses a draft someone already imported', async ({ assert }) => {
    const useCase = new ImportProducts(fakeImports(false), SEQUENTIAL_IDS('p'), FIXED_CLOCK)
    const result = await useCase.execute({ householdId: 'h_1', draftId: 'd_1', items: [] })
    assert.isFalse(result.ok)
    if (!result.ok) assert.equal(result.error, 'draft_not_found')
  })
})
