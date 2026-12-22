import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { __setRecipeTextParsingOverrideForTests } from '#infrastructure/settings/ai-provider-registry'
import type { RecipeTextParsingPort } from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import type { ParsedRecipeDraft } from '#domain/recipe/parsed-recipe-draft'
import { RecipeTextParsingFailedError } from '#domain/recipe/recipe-text-parsing.errors'

const draft: ParsedRecipeDraft = {
  title: 'Crêpes',
  servings: 4,
  ingredients: [
    { label: 'Farine', quantity: 250, unit: 'g', uncertain: false },
    { label: 'Sel', quantity: null, unit: null, uncertain: true },
  ],
  steps: ['Mélanger.', 'Cuire.'],
}

function fakePort(overrides: Partial<RecipeTextParsingPort> = {}): RecipeTextParsingPort {
  return {
    supportsAudio: true,
    async parseText() {
      return draft
    },
    async parseAudio() {
      return draft
    },
    ...overrides,
  }
}

async function signUpWithHousehold(client: import('@japa/api-client').ApiClient, email: string) {
  const signUp = await client
    .post('/api/auth/sign-up/email')
    .json({ email, password: 'correct-horse-battery-staple', name: 'Test' })
  const cookie = signUp.headers()['set-cookie']
  if (!cookie) throw new Error('set-cookie header missing')
  await client.post('/api/households').headers({ cookie }).json({ name: 'Foyer dictée' })
  return cookie
}

test.group('recipe: parse dictated or pasted recipe', (group) => {
  group.each.setup(async () => {
    await db.beginGlobalTransaction()
    return () => db.rollbackGlobalTransaction()
  })
  group.each.teardown(() => __setRecipeTextParsingOverrideForTests(null))

  test('text returns a draft and persists nothing', async ({ client, assert }) => {
    __setRecipeTextParsingOverrideForTests(fakePort())
    const cookie = await signUpWithHousehold(client, 'parse-text@example.com')

    const response = await client
      .post('/api/recipes/parse')
      .headers({ cookie })
      .json({ text: 'Des crêpes pour 4 : 250 g de farine, du sel.' })
    response.assertStatus(200)
    assert.deepEqual(response.body().draft, draft)

    const list = await client.get('/api/recipes').headers({ cookie })
    assert.lengthOf(list.body().recipes, 0)
  })

  test('blank text is refused', async ({ client }) => {
    __setRecipeTextParsingOverrideForTests(fakePort())
    const cookie = await signUpWithHousehold(client, 'parse-blank@example.com')
    const response = await client.post('/api/recipes/parse').headers({ cookie }).json({ text: '   ' })
    response.assertStatus(422)
    response.assertBodyContains({ error: { type: 'empty_recipe_text' } })
  })

  test('audio returns a draft when the provider supports it', async ({ client, assert }) => {
    __setRecipeTextParsingOverrideForTests(fakePort())
    const cookie = await signUpWithHousehold(client, 'parse-audio@example.com')
    const response = await client
      .post('/api/recipes/parse')
      .headers({ cookie })
      .file('audio', Buffer.from('fake-audio'), { filename: 'recipe.m4a' })
    response.assertStatus(200)
    assert.equal(response.body().draft.title, 'Crêpes')
  })

  test('audio is refused when the provider cannot transcribe', async ({ client }) => {
    __setRecipeTextParsingOverrideForTests(fakePort({ supportsAudio: false }))
    const cookie = await signUpWithHousehold(client, 'parse-no-audio@example.com')
    const response = await client
      .post('/api/recipes/parse')
      .headers({ cookie })
      .file('audio', Buffer.from('fake-audio'), { filename: 'recipe.m4a' })
    response.assertStatus(422)
    response.assertBodyContains({ error: { type: 'audio_dictation_unavailable' } })
  })

  test('an unusable model answer is a 502', async ({ client }) => {
    __setRecipeTextParsingOverrideForTests(
      fakePort({
        async parseText() {
          throw new RecipeTextParsingFailedError('no content')
        },
      }),
    )
    const cookie = await signUpWithHousehold(client, 'parse-failed@example.com')
    const response = await client.post('/api/recipes/parse').headers({ cookie }).json({ text: 'bla' })
    response.assertStatus(502)
    response.assertBodyContains({ error: { type: 'recipe_parsing_failed' } })
  })

  test('ai settings expose the audio dictation capability', async ({ client, assert }) => {
    const cookie = await signUpWithHousehold(client, 'parse-capability@example.com')
    const response = await client.get('/api/settings/ai').headers({ cookie })
    response.assertStatus(200)
    assert.isBoolean(response.body().capabilities.audioDictation)
  })
})
