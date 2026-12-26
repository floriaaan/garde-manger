import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConnectorProvider } from '../../application/shared/connector-context.js'
import { FakeFridgeConnector } from '../../infrastructure/fake/fake-fridge-connector.js'
import { ThemeProvider } from '../shared/theme-provider.js'
import { RecipeDetailScreen } from './recipe-detail-screen.js'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: jest.fn(),
}))

async function renderRecipe(recipeId: string, connector = new FakeFridgeConnector()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ConnectorProvider connector={connector}>
          <RecipeDetailScreen recipeId={recipeId} />
        </ConnectorProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  )
  return connector
}

test('shows the recipe with its numbered steps', async () => {
  await renderRecipe('fake-recipe-1')

  await waitFor(() => expect(screen.getByText('Poêlée poulet-épinards')).toBeTruthy())
  expect(screen.getByText('Faire revenir le poulet coupé en dés 8 min.')).toBeTruthy()
  expect(screen.getByText('20 min')).toBeTruthy()
})

test('separates what the foyer already owns from what it has to buy', async () => {
  // No AI latency: this test wants the generated recipe's shape, not the wait.
  const connector = new FakeFridgeConnector({ aiLatencyMs: 0 })
  // A generated recipe is the case where the backend links ingredients to
  // real products; the seeded fixtures carry none.
  const enqueued = await connector.enqueueRecipeGeneration(undefined)
  if (!enqueued.ok) throw new Error('enqueue failed')
  await waitFor(async () => {
    const jobs = await connector.getJobs()
    expect(jobs.find((j) => j.id === enqueued.value.id)?.status).toBe('succeeded')
  })
  const [generated] = await connector.getRecipes()
  await renderRecipe(generated.id, connector)

  await waitFor(() => expect(screen.getByTestId('recipe-owned')).toBeTruthy())
  expect(screen.queryByTestId('recipe-missing')).toBeNull()
  expect(screen.getByText('Tous les ingrédients semblent disponibles. Vérifie les quantités.')).toBeTruthy()
})

test('the split agrees with the count the list card printed, on a recipe the backend never linked', async () => {
  // `fake-recipe-1` carries `productId: null` on all three ingredients — the
  // shape every AI-generated recipe has in production. Splitting on that field
  // put all three under "À prévoir" while the list card said "2 sur 3 chez
  // toi", so the app offered to buy back the spinach it had just said you own.
  const connector = new FakeFridgeConnector()
  await renderRecipe('fake-recipe-1', connector)

  await waitFor(() => expect(screen.getByTestId('recipe-owned')).toBeTruthy())
  expect(screen.getByText('Estimé d’après les noms de tes produits.')).toBeTruthy()
  expect(screen.getByTestId('recipe-missing')).toBeTruthy()
})

test('only the ingredients the foyer lacks are pushed onto the shopping list', async () => {
  const connector = new FakeFridgeConnector()
  // The shopping list fixture already names some of these, so the assertion is
  // on what this tap *adds*, not on what the list ends up holding.
  const before = (await connector.getShoppingItems()).length
  await renderRecipe('fake-recipe-1', connector)

  await waitFor(() => expect(screen.getByTestId('recipe-owned')).toBeTruthy())

  await fireEvent.press(screen.getByTestId('recipe-add-missing'))
  await screen.findByText('Courses à ajouter')
  expect(await connector.getShoppingItems()).toHaveLength(before)
  const add = await screen.findByRole('button', { name: 'Ajouter à la liste' })
  await waitFor(() => expect(add).toBeEnabled())
  await fireEvent.press(add)

  await waitFor(async () => {
    const items = await connector.getShoppingItems()
    // One ingredient added — the chicken. The spinach and the rice are in the
    // garde-manger and must not be bought again.
    expect(items.length).toBe(before + 1)
    expect(items[items.length - 1].name).toBe('Filet de poulet')
  })
})

test.each([
  { edited: '250', addedElsewhere: 100, remaining: 150 },
  { edited: '500', addedElsewhere: 300, remaining: 200 },
  { edited: '500', addedElsewhere: 400, remaining: 100, revised: '120' },
])('reopening a plan deducts $addedElsewhere g from an edited quantity of $edited', async ({
  edited, addedElsewhere, remaining, revised,
}) => {
  const connector = await renderRecipe('fake-recipe-1')
  const accordion = await screen.findByTestId('recipe-add-missing')
  await fireEvent.press(accordion)
  await fireEvent.press(await screen.findByRole('button', { name: 'Modifier Filet de poulet, 300 g' }))
  await fireEvent.changeText(screen.getByLabelText('Quantité · Filet de poulet'), edited)
  await fireEvent.press(accordion)

  const added = await connector.createShoppingItem({
    name: 'Filet de poulet',
    quantity: { amount: addedElsewhere, unit: 'g' },
    source: 'manual',
  })
  expect(added.ok).toBe(true)

  await fireEvent.press(accordion)
  await screen.findByRole('button', { name: `Modifier Filet de poulet, ${remaining} g` })
  expect(screen.getByText('Quantités mises à jour : Filet de poulet.')).toBeTruthy()
  if (revised) {
    await fireEvent.changeText(screen.getByLabelText('Quantité · Filet de poulet'), revised)
    await screen.findByRole('button', { name: `Modifier Filet de poulet, ${revised} g` })
  }
  const add = screen.getByRole('button', { name: 'Ajouter à la liste' })
  await waitFor(() => expect(add).toBeEnabled())
  await fireEvent.press(add)

  await waitFor(async () => {
    const items = await connector.getShoppingItems()
    expect(items.filter((item) => item.name === 'Filet de poulet')).toMatchObject([
      { quantity: { amount: revised ? addedElsewhere + Number(revised) : Number(edited), unit: 'g' } },
    ])
  })
})

test('a renamed ingredient follows the replacement when shopping changes', async () => {
  const connector = await renderRecipe('fake-recipe-1')
  const accordion = await screen.findByTestId('recipe-add-missing')
  await fireEvent.press(accordion)
  await fireEvent.press(await screen.findByRole('button', { name: 'Modifier Filet de poulet, 300 g' }))
  await fireEvent.changeText(screen.getByLabelText('Nom de l’ingrédient'), 'Tofu')
  await fireEvent.press(accordion)

  for (const [name, amount] of [['Filet de poulet', 300], ['Tofu', 100]] as const) {
    const result = await connector.createShoppingItem({ name, quantity: { amount, unit: 'g' }, source: 'manual' })
    expect(result.ok).toBe(true)
  }

  await fireEvent.press(accordion)
  await screen.findByRole('button', { name: 'Modifier Tofu, 200 g' })
  expect(screen.queryByRole('button', { name: /Modifier Filet de poulet/ })).toBeNull()
})

test('two substitutions share the quantity already on the shopping list', async () => {
  const connector = new FakeFridgeConnector()
  const recipe = await connector.getRecipe('fake-recipe-1')
  if (!recipe) throw new Error('Missing test recipe')
  jest.spyOn(connector, 'getRecipe').mockResolvedValue({
    ...recipe,
    ingredients: ['Protéine A', 'Protéine B'].map((label) => ({
      id: label, label, quantity: 300, unit: 'g', productId: null,
    })),
  })
  const existing = await connector.createShoppingItem({
    name: 'Tofu', quantity: { amount: 100, unit: 'g' }, source: 'manual',
  })
  expect(existing.ok).toBe(true)
  await renderRecipe(recipe.id, connector)

  await fireEvent.press(await screen.findByTestId('recipe-add-missing'))
  for (const name of ['Protéine A', 'Protéine B']) {
    await fireEvent.press(await screen.findByRole('button', { name: `Modifier ${name}, 300 g` }))
    await fireEvent.changeText(screen.getByLabelText('Nom de l’ingrédient'), 'Tofu')
  }
  expect(screen.getByRole('button', { name: 'Modifier Tofu, 200 g' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Modifier Tofu, 300 g' })).toBeTruthy()
})

test('a substitution uses only the coverage left after original ingredients', async () => {
  const connector = new FakeFridgeConnector()
  const recipe = await connector.getRecipe('fake-recipe-1')
  if (!recipe) throw new Error('Missing test recipe')
  jest.spyOn(connector, 'getRecipe').mockResolvedValue({
    ...recipe,
    ingredients: ['Tofu', 'Protéine A'].map((label) => ({
      id: label, label, quantity: 300, unit: 'g', productId: null,
    })),
  })
  await connector.createShoppingItem({ name: 'Tofu', quantity: { amount: 100, unit: 'g' }, source: 'manual' })
  await renderRecipe(recipe.id, connector)

  await fireEvent.press(await screen.findByTestId('recipe-add-missing'))
  await fireEvent.press(await screen.findByRole('button', { name: 'Modifier Protéine A, 300 g' }))
  await fireEvent.changeText(screen.getByLabelText('Nom de l’ingrédient'), 'Tofu')

  expect(screen.getByRole('button', { name: 'Modifier Tofu, 200 g' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Modifier Tofu, 300 g' })).toBeTruthy()
})

test.each([
  { original: 'Protéine A', renamed: ['Protéine A', 'Protéine B'], failsFirst: false, remaining: 300 },
  { original: 'Tofu', renamed: ['Protéine B'], failsFirst: true, remaining: 200 },
])('a successful substitution preserves the $remaining g remaining after a partial failure', async ({
  original, renamed, failsFirst, remaining,
}) => {
  const connector = new FakeFridgeConnector()
  const recipe = await connector.getRecipe('fake-recipe-1')
  if (!recipe) throw new Error('Missing test recipe')
  jest.spyOn(connector, 'getRecipe').mockResolvedValue({
    ...recipe,
    ingredients: [original, 'Protéine B'].map((label) => ({
      id: label, label, quantity: 300, unit: 'g', productId: null,
    })),
  })
  await connector.createShoppingItem({ name: 'Tofu', quantity: { amount: 100, unit: 'g' }, source: 'manual' })
  const create = connector.createShoppingItem.bind(connector)
  const createSpy = jest.spyOn(connector, 'createShoppingItem')
  const failure = { ok: false, error: { type: 'temporary_error', message: 'Temporary error' } } as const
  if (failsFirst) createSpy.mockResolvedValueOnce(failure).mockImplementationOnce(create)
  else createSpy.mockImplementationOnce(create).mockResolvedValueOnce(failure)
  await renderRecipe(recipe.id, connector)

  await fireEvent.press(await screen.findByTestId('recipe-add-missing'))
  for (const name of renamed) {
    await fireEvent.press(await screen.findByRole('button', { name: `Modifier ${name}, 300 g` }))
    await fireEvent.changeText(screen.getByLabelText('Nom de l’ingrédient'), 'Tofu')
  }
  const add = await screen.findByRole('button', { name: 'Ajouter à la liste' })
  await waitFor(() => expect(add).toBeEnabled())
  await fireEvent.press(add)
  await screen.findByText('Certains articles restent à ajouter. Réessaie.')
  const retry = screen.getByRole('button', { name: 'Ajouter à la liste' })
  await waitFor(() => expect(retry).toBeEnabled())
  expect(screen.getByRole('button', { name: `Modifier Tofu, ${remaining} g` })).toBeTruthy()
  await fireEvent.press(retry)

  await waitFor(async () => {
    const items = await connector.getShoppingItems()
    expect(items.filter((item) => item.name === 'Tofu')).toMatchObject([{ quantity: { amount: 600, unit: 'g' } }])
  })
})

test('a changed shopping list requires a fresh confirmation before writing the plan', async () => {
  const connector = await renderRecipe('fake-recipe-1')
  await fireEvent.press(await screen.findByTestId('recipe-add-missing'))
  const add = await screen.findByRole('button', { name: 'Ajouter à la liste' })
  await waitFor(() => expect(add).toBeEnabled())
  const existing = await connector.createShoppingItem({
    name: 'Filet de poulet', quantity: { amount: 100, unit: 'g' }, source: 'manual',
  })
  expect(existing.ok).toBe(true)
  const createSpy = jest.spyOn(connector, 'createShoppingItem')

  await fireEvent.press(add)
  await screen.findByRole('button', { name: 'Modifier Filet de poulet, 200 g' })
  expect(createSpy).not.toHaveBeenCalled()

  const confirm = screen.getByRole('button', { name: 'Ajouter à la liste' })
  await waitFor(() => expect(confirm).toBeEnabled())
  await fireEvent.press(confirm)
  await waitFor(() => expect(createSpy).toHaveBeenCalledWith(
    expect.objectContaining({ quantity: { amount: 200, unit: 'g' } }),
  ))
})

test('a recipe can be dropped from the screen where you decide you are done with it', async () => {
  const connector = new FakeFridgeConnector()
  await renderRecipe('fake-recipe-1', connector)

  await waitFor(() => expect(screen.getByTestId('recipe-detail-actions')).toBeTruthy())

  await fireEvent.press(screen.getByTestId('recipe-detail-actions'))

  // Same sheet, same consequence named, as the list's own entrance.
  await waitFor(() => expect(screen.getByTestId('recipe-delete-action')).toBeTruthy())
  await fireEvent.press(screen.getByTestId('recipe-delete-action'))
  await waitFor(() => expect(screen.getByText('Supprimer « Poêlée poulet-épinards » ?')).toBeTruthy())
  expect(screen.getByText('Elle disparaît aussi pour les autres membres du foyer, et c’est définitif.')).toBeTruthy()

  await fireEvent.press(screen.getByTestId('recipe-detail-delete-confirm'))

  await waitFor(async () => {
    const remaining = await connector.getRecipes()
    expect(remaining.map((r) => r.id)).not.toContain('fake-recipe-1')
  })
})

test('cooking a recipe takes its products out of the garde-manger and is counted', async () => {
  const connector = new FakeFridgeConnector()
  const before = (await connector.getProducts()).length
  await renderRecipe('fake-recipe-1', connector)

  await waitFor(() => expect(screen.getByTestId('recipe-cooked')).toBeTruthy())
  // The button says what it will take, before the sheet is opened.
  expect(screen.getByText('2 produits sortiront du garde-manger')).toBeTruthy()

  await fireEvent.press(screen.getByTestId('recipe-cooked'))
  await waitFor(() =>
    expect(screen.getByText('Tu as cuisiné « Poêlée poulet-épinards » ?')).toBeTruthy(),
  )
  await fireEvent.press(screen.getByTestId('recipe-cooked-confirm'))

  await waitFor(async () => {
    // The whole point: the épinards and the riz are gone, so the dashboard's
    // expiry counts fall for the right reason and "Ce soir" stops recommending
    // the same dish for the same product tomorrow.
    const products = await connector.getProducts()
    expect(products.length).toBe(before - 2)
    expect(products.map((p) => p.name)).not.toContain('Épinards frais')
  })

  const cooked = await connector.getRecipe('fake-recipe-1')
  expect(cooked?.cookCount).toBe(1)
})

test('the recipe says who put it in the foyer library', async () => {
  await renderRecipe('fake-recipe-2')

  // fake-recipe-2 is Camille's and has been made twice — what the foyer did
  // with it outranks who typed it in.
  await waitFor(() => expect(screen.getByText(/Cuisinée 2 fois · Camille/)).toBeTruthy())
})

test('an unknown recipe says so instead of rendering a blank screen', async () => {
  await renderRecipe('nope')

  await waitFor(() => expect(screen.getByText('Recette introuvable.')).toBeTruthy())
})
