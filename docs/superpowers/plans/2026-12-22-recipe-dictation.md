# Dictée de recette assistée par IA — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Créer des recettes manuellement sur mobile, et les pré-remplir à partir d'un message vocal ou d'un texte collé, analysés par l'IA en brouillon éditable.

**Architecture:** Nouveau port domaine `RecipeTextParsingPort` résolu par `ai-provider-registry.ts` (quota inclus), exposé par un use case synchrone `ParseRecipeDraft` et `POST /api/recipes/parse` qui ne persiste rien. Le mobile ajoute un éditeur de recette qui enregistre via le `POST /api/recipes` existant (`source: 'user'`) et un enregistreur façon message vocal.

**Tech Stack:** AdonisJS 6 + Lucid + Japa (backend), Expo 58 / React Native + expo-router + `expo-audio` (mobile).

**Spec:** `docs/superpowers/specs/2026-12-22-recipe-dictation-design.md`

## Global Constraints

- Suivre `docs/clean-architecture.md` : domaine indépendant, sélection d'infra dans les providers, contrôleurs résolvent les use cases par binding (jamais `new`).
- Logs structurés obligatoires sur chaque opération (durée, issue, mode `text|audio`, fournisseur, IDs) ; **jamais** le texte dicté, la transcription ni l'audio.
- L'IA transcrit fidèlement : n'ajoute ni ingrédient, ni quantité, ni étape ; ignore hésitations/onomatopées ; quantité non dite → `quantity: null`, `uncertain: true`.
- Rien n'est sauvegardé sans action explicite ; la recette sauvegardée passe par `SaveRecipe` avec `source: 'user'`.
- `recipe_ingredient.quantity` reste INTEGER (arrondi existant).
- Audio : m4a (AAC), durée max 5 min, taille max 10 MB.
- Politique AGENTS.md : tests écrits ; exécution seulement sur demande explicite (les étapes « Run » ci-dessous sont à lancer uniquement si l'utilisateur l'a autorisé).
- UI : look « message vocal » dans le design system garde-manger (tokens/typo existants), pas de copie d'une messagerie précise.

## Review Focus

- Texte vide / uniquement des hésitations → 422 `EMPTY_RECIPE_TEXT` (texte vide, Task 4) ou 502 `RECIPE_PARSING_FAILED` (rien d'exploitable, Task 2/4), jamais un brouillon vide silencieux.
- Réponse IA mal formée (JSON invalide, champs manquants, quantité négative/texte) → parseur défensif, ingrédient gardé avec `quantity: null, uncertain: true` (test Task 2).
- Audio envoyé alors que ni le fournisseur ni la transcription ne gèrent l'audio → 422 `AUDIO_DICTATION_UNAVAILABLE` (test Task 4).
- Quota épuisé → même erreur/HTTP que la génération de recettes (test Task 4).
- Utilisateur quitte l'éditeur avec un brouillon non sauvegardé → confirmation avant abandon (test Task 7).

---

### Task 1: Champ `servings` sur `Recipe`

**Files:**
- Create: `backend/database/migrations/1792500000003_add_recipe_servings.ts`
- Modify: `backend/src/domain/recipe/recipe.aggregate.ts`, `backend/src/infrastructure/database/recipe/recipe.lucid.ts`, `recipe.mapper.ts`, `backend/src/presentation/recipe/recipe.dto.ts`, `recipe.validator.ts`, `backend/src/application/recipe/save-recipe.use-case.ts`, `mobile/src/domain/recipe/recipe.ts`
- Test: `backend/tests/unit/domain/recipe/recipe.aggregate.spec.ts`, `backend/tests/functional/recipe/recipe.spec.ts`

**Interfaces:**
- Produces: `Recipe.servings: number | null` (entier ≥ 1) ; `SaveRecipeInput.servings?: number | null` ; DTO/mobile `servings: number | null`.

- [ ] **Step 1: Tests** — aggregate : `servings` absent → `null` ; `servings: 4` conservé. Fonctionnel : `POST /api/recipes` avec `servings: 4, source: 'user'` → 201 et `recipe.servings === 4` ; `servings: 0` → 422.
- [ ] **Step 2: Run** `cd backend && node ace test --files tests/unit/domain/recipe/recipe.aggregate.spec.ts` → FAIL.
- [ ] **Step 3: Implémenter** — migration `alterTable('recipe')` ajoute `servings integer null` (down : drop). Propager dans aggregate, lucid model, mapper, DTO, validateur VineJS (`number().min(1).max(100).optional().nullable()`), `SaveRecipe` (arrondi comme `preparationTime`), type mobile.
- [ ] **Step 4: Run** les deux fichiers de test → PASS.
- [ ] **Step 5: Commit** `feat(recipe): add servings to recipe model`

### Task 2: Domaine — brouillon parsé, prompt, parseur, port

**Files:**
- Create: `backend/src/domain/recipe/parsed-recipe-draft.ts`, `recipe-text-parsing-prompt.ts`, `parsed-recipe-draft-parser.ts`, `recipe-text-parsing.errors.ts`, `interfaces/recipe-text-parsing-port.interface.ts`
- Test: `backend/tests/unit/domain/recipe/parsed-recipe-draft-parser.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  interface ParsedRecipeIngredient { label: string; quantity: number | null; unit: string | null; uncertain: boolean }
  interface ParsedRecipeDraft { title: string; servings: number | null; ingredients: ParsedRecipeIngredient[]; steps: string[] }
  interface RecipeAudioInput { buffer: Buffer; mimeType: string }
  interface RecipeTextParsingPort {
    readonly supportsAudio: boolean
    parseText(input: { text: string; language?: AiLanguage }): Promise<ParsedRecipeDraft>
    parseAudio(input: RecipeAudioInput & { language?: AiLanguage }): Promise<ParsedRecipeDraft>
  }
  function buildRecipeTextParsingPrompt(language?: AiLanguage): string   // system prompt
  function parseParsedRecipeDraft(raw: unknown): ParsedRecipeDraft         // throws RecipeTextParsingFailedError
  class RecipeTextParsingFailedError, AudioDictationUnavailableError, EmptyRecipeTextError
  ```
  Le JSON attendu de l'IA a exactement la forme `ParsedRecipeDraft`.

- [ ] **Step 1: Tests parseur** — JSON valide → identique ; `quantity: "deux"` ou `-1` → `null` + `uncertain: true` ; `quantity` null → `uncertain: true` forcé ; `servings: 0`/texte → `null` ; ingrédient sans `label` → écarté ; titre vide et aucun ingrédient ni étape → throw `RecipeTextParsingFailedError` ; `steps` trims et vides retirés.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implémenter** sur le modèle de `recipe-draft-parser.ts`. Le prompt (FR/EN selon `language`, comme `recipe-generation-prompt.ts`) impose les règles de la section Global Constraints et la sortie JSON seule.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(recipe): add recipe text parsing domain`

### Task 3: Adaptateurs IA + transcription optionnelle + registre

**Files:**
- Create: `backend/src/infrastructure/settings/openai-recipe-text-parsing.adapter.ts`, `gemini-recipe-text-parsing.adapter.ts`, `ollama-recipe-text-parsing.adapter.ts`, `openai-compatible-transcription.adapter.ts`, `transcribing-recipe-text-parsing.adapter.ts`
- Create: `backend/src/domain/recipe/interfaces/transcription-port.interface.ts`
- Modify: `backend/src/infrastructure/settings/ai-provider-registry.ts`, `backend/start/env.ts`, `.env.example`
- Test: `backend/tests/unit/infrastructure/settings/transcribing-recipe-text-parsing.adapter.spec.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces: `interface TranscriptionPort { transcribe(audio: RecipeAudioInput): Promise<string> }` ; `resolveRecipeTextParsingAdapter(settings, quota, clock, householdId): Promise<RecipeTextParsingPort>` + `setRecipeTextParsingOverrideForTests(port)`.

- [ ] **Step 1: Tests décorateur** `TranscribingRecipeTextParsingAdapter(inner, transcription)` : `supportsAudio === true` ; `parseAudio` appelle `transcription.transcribe` puis `inner.parseText` avec la transcription ; `parseText` délègue tel quel. Sans transcription configurée et `inner.supportsAudio === false`, le registre renvoie `inner` brut (`supportsAudio false`).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implémenter**
  - OpenAI : `parseText` via chat `gpt-4o-mini` `response_format: json_object` ; `parseAudio` = `POST /v1/audio/transcriptions` modèle `gpt-4o-transcribe` puis `parseText`. `supportsAudio = true`.
  - Gemini : `gemini-2.5-flash`, audio en `inlineData` base64 + prompt, sortie JSON. `supportsAudio = true`.
  - Ollama : texte via `OLLAMA_TEXT_MODEL` ; `supportsAudio = false`, `parseAudio` throw `AudioDictationUnavailableError`.
  - `OpenAiCompatibleTranscriptionAdapter` : `POST ${TRANSCRIPTION_URL}/audio/transcriptions` (multipart `file`, `model=${TRANSCRIPTION_MODEL}`, bearer `TRANSCRIPTION_API_KEY` si défini). Env optionnelles, ajoutées à `start/env.ts` et `.env.example` avec commentaire.
  - Registre : `createResolver` comme `recipeGeneration` ; si l'adaptateur résolu n'a pas l'audio et `TRANSCRIPTION_URL` est défini → l'envelopper dans le décorateur. Échecs loggés via `log-ai-adapter-failure.ts`. Réutiliser `fetch-with-retry.ts`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(recipe): add recipe text parsing adapters and optional transcription`

### Task 4: Use case, endpoint, capacité exposée

**Files:**
- Create: `backend/src/application/recipe/parse-recipe-draft.use-case.ts`, `backend/src/presentation/recipe/parse-recipe.validator.ts`
- Modify: `backend/providers/recipe_provider.ts`, `backend/src/presentation/recipe/recipe.controller.ts`, `recipe.routes.ts`, `backend/src/domain/settings/effective-ai-settings.ts`, `backend/src/infrastructure/settings/env-ai-settings-provider.ts`, `backend/src/presentation/settings/*` (DTO), `backend/src/presentation/shared/error-serializer.ts`
- Test: `backend/tests/functional/recipe/recipe-parse.spec.ts`

**Interfaces:**
- Consumes: Task 2/3.
- Produces: `POST /api/recipes/parse` — JSON `{ text: string }` (1–10 000 car.) **ou** multipart `audio` (m4a/mp4/aac, ≤ 10 MB) → `200 { draft: ParsedRecipeDraft }`. Erreurs : `EMPTY_RECIPE_TEXT` 422, `AUDIO_DICTATION_UNAVAILABLE` 422, `RECIPE_PARSING_FAILED` 502, quota = code existant de la génération. Binding `recipe.parseRecipeDraft`. `EffectiveAiSettings.capabilities: { audioDictation: boolean }` (vrai si fournisseur actif ∈ {openai, gemini} ou `TRANSCRIPTION_URL` défini).

- [ ] **Step 1: Tests fonctionnels** (override du port via `setRecipeTextParsingOverrideForTests`) : texte → 200 brouillon, **aucune** ligne `recipe` créée ; texte `"  "` → 422 `EMPTY_RECIPE_TEXT` ; audio + port `supportsAudio false` → 422 `AUDIO_DICTATION_UNAVAILABLE` ; port qui throw `RecipeTextParsingFailedError` → 502 ; quota épuisé → même statut/code que `POST /api/jobs/recipe-generation` ; `GET /api/settings/ai` contient `capabilities.audioDictation`.
- [ ] **Step 2: Run** `node ace test --files tests/functional/recipe/recipe-parse.spec.ts` → FAIL.
- [ ] **Step 3: Implémenter** `ParseRecipeDraft.execute({ householdId, userId, text?, audio?, language? }): Promise<Result<ParsedRecipeDraft, ParseRecipeError>>` ; route déclarée avant `/recipes/:id` ; upload via `ctx.request.file('audio', …)` comme dans `job.controller.ts`. Log de complétion/refus/échec avec `mode`, `provider`, `durationMs`, `ingredientCount`, `uncertainCount`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(recipe): expose recipe draft parsing endpoint`

### Task 5: Connecteur mobile

**Files:**
- Modify: `mobile/src/domain/interfaces/fridge-connector.ts`, `mobile/src/infrastructure/http/http-fridge-connector.ts`, implémentation mock/in-memory existante du connecteur, `mobile/src/domain/settings/ai-settings.ts`
- Create: `mobile/src/domain/recipe/parsed-recipe-draft.ts`
- Test: test existant du connecteur HTTP (même dossier) ou nouveau `http-fridge-connector.recipe.test.ts`

**Interfaces:**
- Produces: `saveRecipe(input: SaveRecipeInput): Promise<Result<Recipe, ApiError>>` (`POST /api/recipes`, action `recipe.save_recipe`, force `source: 'user'`) ; `parseRecipeText(text: string): Promise<Result<ParsedRecipeDraft, ApiError>>` (action `recipe.parse_text`) ; `parseRecipeAudio(uri: string): Promise<Result<ParsedRecipeDraft, ApiError>>` (multipart, action `recipe.parse_audio`) ; `AiSettings.capabilities.audioDictation: boolean`.

- [ ] **Step 1: Tests** — chaque méthode appelle la bonne URL/méthode et mappe `ok`/`err` ; `saveRecipe` envoie `source: 'user'`.
- [ ] **Step 2: Run** `cd mobile && pnpm jest src/infrastructure/http` → FAIL.
- [ ] **Step 3: Implémenter** selon les patterns `apiFetch` existants.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(mobile): add recipe save and parse connector methods`

### Task 6: Enregistreur façon message vocal

**Files:**
- Modify: `mobile/package.json` (ajout `expo-audio`, via `npx expo install expo-audio` — sur accord utilisateur), `mobile/app.json`/config (permission micro FR/EN)
- Create: `mobile/src/presentation/recipe/voice-recorder.tsx`, `mobile/src/presentation/recipe/use-voice-recording.ts`
- Test: `mobile/src/presentation/recipe/voice-recorder.test.tsx`

**Interfaces:**
- Produces: `<VoiceRecorder onRecorded={(uri: string) => void} disabled?: boolean />` ; `useVoiceRecording(): { state: 'idle'|'recording'|'denied'; elapsedMs: number; levels: number[]; start(): Promise<void>; stop(): Promise<string | null>; cancel(): Promise<void> }`.

- [ ] **Step 1: Tests** (expo-audio mocké) : appui long sur le micro → état `recording` et minuteur affiché `0:00` ; relâcher → `onRecorded(uri)` ; glisser vers la gauche au-delà du seuil (ou bouton corbeille) → annulé, pas d'appel ; arrêt auto à 5:00 → `onRecorded` ; permission refusée → message + pas d'enregistrement.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implémenter** — pilule pleine largeur : point rouge pulsant, minuteur `m:ss`, barres de niveau (metering expo-audio, ~30 barres), indice « ‹ glisser pour annuler » ; bouton micro rond qui grossit en appui ; haptique au début/à la fin. Couleurs/rayons/typo depuis le thème garde-manger existant. Respect de `reduceMotion`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(mobile): add voice-message style recorder`

### Task 7: Éditeur de recette + dictée/collage

**Files:**
- Create: `mobile/src/presentation/recipe/recipe-editor-screen.tsx`, `mobile/src/presentation/recipe/recipe-draft-form.ts` (état + mapping pur), `mobile/src/app/(tabs)/recipes/new.tsx`
- Modify: `mobile/src/presentation/recipe/recipe-list-screen.tsx` (point d'entrée « Nouvelle recette »), `mobile/src/app/(tabs)/recipes/_layout.tsx`, fichiers i18n FR/EN existants
- Test: `mobile/src/presentation/recipe/recipe-editor-screen.test.tsx`, `recipe-draft-form.test.ts`

**Interfaces:**
- Consumes: Task 5 (`saveRecipe`, `parseRecipeText`, `parseRecipeAudio`, `capabilities`), Task 6 (`VoiceRecorder`).
- Produces: `fromParsedDraft(draft: ParsedRecipeDraft): RecipeFormState` ; `toSaveRecipeInput(form: RecipeFormState): SaveRecipeInput` (étapes jointes en `instructions` numérotées `1. …\n2. …`, `productId: null`).

- [ ] **Step 1: Tests** — `fromParsedDraft` conserve `uncertain` ; `toSaveRecipeInput` joint les étapes et vide les ingrédients sans libellé ; écran : création manuelle sans IA puis Enregistrer → `saveRecipe` appelé une fois ; dictée → champs pré-remplis, **aucun** `saveRecipe` avant appui sur Enregistrer ; ingrédient `uncertain` affiche « Quantité à préciser » et la sauvegarde reste possible ; `audioDictation: false` → micro absent, champ « Coller une recette » présent ; retour arrière avec modifications → confirmation ; titre vide → Enregistrer désactivé.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implémenter** — en haut, carte « Dicter ou coller une recette » (VoiceRecorder + lien « coller du texte » ouvrant un champ multiligne + bouton Analyser) ; état « Analyse en cours… » ; si le formulaire est déjà rempli, confirmer avant écrasement. Puis champs titre, portions (stepper), temps, ingrédients (lignes libellé/quantité/unité, ajout/suppression, surlignage des incertains), étapes (liste ordonnée éditable), description, tags. Après sauvegarde → navigation vers `/recipes/[id]`. Télémétrie via le port existant.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(mobile): add recipe editor with dictation`

### Task 8: Docs

**Files:** Modify: `CHANGELOG.md`, `README.md` / `README.fr.md` (section IA : variables `TRANSCRIPTION_*`, audio non dispo avec Ollama seul).

- [ ] **Step 1:** Mettre à jour la doc.
- [ ] **Step 2: Commit** `docs: document recipe dictation and optional transcription`
