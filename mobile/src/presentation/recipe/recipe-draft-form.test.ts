import { canSave, EMPTY_FORM, fromParsedDraft, isFormEmpty, toSaveRecipeInput } from './recipe-draft-form.js'

const draft = {
  title: 'Crêpes',
  servings: 4,
  ingredients: [
    { label: 'Farine', quantity: 250, unit: 'g', uncertain: false },
    { label: 'Sel', quantity: null, unit: null, uncertain: true },
  ],
  steps: ['Mélanger.', 'Cuire.'],
}

test('fromParsedDraft keeps uncertain flags and leaves unknown quantities blank', () => {
  const form = fromParsedDraft(draft)
  expect(form.title).toBe('Crêpes')
  expect(form.servings).toBe('4')
  expect(form.ingredients.map((i) => [i.label, i.quantity, i.uncertain])).toEqual([
    ['Farine', '250', false],
    ['Sel', '', true],
  ])
})

test('toSaveRecipeInput numbers the steps and drops unlabeled ingredients', () => {
  const form = fromParsedDraft(draft)
  form.ingredients.push({ key: 'x', label: '  ', quantity: '3', unit: '', uncertain: false })
  form.steps.push('   ')
  const input = toSaveRecipeInput(form)
  expect(input.instructions).toBe('1. Mélanger.\n2. Cuire.')
  expect(input.ingredients).toEqual([
    { label: 'Farine', quantity: 250, unit: 'g', productId: null },
    { label: 'Sel', quantity: null, unit: null, productId: null },
  ])
  expect(input.servings).toBe(4)
})

test('an empty form is empty and cannot be saved', () => {
  expect(isFormEmpty(EMPTY_FORM())).toBe(true)
  expect(canSave(EMPTY_FORM())).toBe(false)
})

test('a form with an uncertain quantity can still be saved', () => {
  expect(canSave(fromParsedDraft(draft))).toBe(true)
})
