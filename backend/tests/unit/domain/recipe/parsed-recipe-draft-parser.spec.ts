import { test } from '@japa/runner'
import { parseParsedRecipeDraftJson } from '#domain/recipe/parsed-recipe-draft-parser'
import { RecipeTextParsingFailedError } from '#domain/recipe/recipe-text-parsing.errors'

const valid = {
  title: 'Crêpes',
  servings: 4,
  ingredients: [
    { label: 'Farine', quantity: 250, unit: 'g', uncertain: false },
    { label: 'Sel', quantity: null, unit: null, uncertain: true },
  ],
  steps: ['Mélanger.', 'Cuire.'],
}

test.group('parseParsedRecipeDraftJson', () => {
  test('keeps a valid draft as-is', ({ assert }) => {
    assert.deepEqual(parseParsedRecipeDraftJson(JSON.stringify(valid)), valid)
  })

  test('strips a fenced json block', ({ assert }) => {
    const result = parseParsedRecipeDraftJson('```json\n' + JSON.stringify(valid) + '\n```')
    assert.equal(result.title, 'Crêpes')
  })

  test('a non-numeric or negative quantity becomes null and uncertain', ({ assert }) => {
    const result = parseParsedRecipeDraftJson(
      JSON.stringify({
        ...valid,
        ingredients: [
          { label: 'Oeufs', quantity: 'deux', unit: null, uncertain: false },
          { label: 'Lait', quantity: -1, unit: 'ml', uncertain: false },
        ],
      }),
    )
    assert.deepEqual(result.ingredients, [
      { label: 'Oeufs', quantity: null, unit: null, uncertain: true },
      { label: 'Lait', quantity: null, unit: 'ml', uncertain: true },
    ])
  })

  test('a null quantity is always uncertain, whatever the model said', ({ assert }) => {
    const result = parseParsedRecipeDraftJson(
      JSON.stringify({ ...valid, ingredients: [{ label: 'Sel', quantity: null, uncertain: false }] }),
    )
    assert.isTrue(result.ingredients[0]?.uncertain)
  })

  test('invalid servings become null', ({ assert }) => {
    assert.isNull(parseParsedRecipeDraftJson(JSON.stringify({ ...valid, servings: 0 })).servings)
    assert.isNull(parseParsedRecipeDraftJson(JSON.stringify({ ...valid, servings: 'quatre' })).servings)
  })

  test('drops ingredients without label and blank steps', ({ assert }) => {
    const result = parseParsedRecipeDraftJson(
      JSON.stringify({
        ...valid,
        ingredients: [{ quantity: 2 }, { label: '  ', quantity: 1 }, valid.ingredients[0]],
        steps: ['  Mélanger.  ', '', '   ', 3],
      }),
    )
    assert.lengthOf(result.ingredients, 1)
    assert.deepEqual(result.steps, ['Mélanger.'])
  })

  test('throws when nothing usable is left', ({ assert }) => {
    assert.throws(
      () => parseParsedRecipeDraftJson(JSON.stringify({ title: '', servings: null, ingredients: [], steps: [] })),
      RecipeTextParsingFailedError as never,
    )
    assert.throws(() => parseParsedRecipeDraftJson('pas du json'), RecipeTextParsingFailedError as never)
    assert.throws(() => parseParsedRecipeDraftJson('[]'), RecipeTextParsingFailedError as never)
  })
})
