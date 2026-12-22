# Dictée de recette assistée par IA (#77) — conception

## Intention

À terme, garde-manger proposera une bibliothèque de recettes communautaire : les
utilisateurs créeront des recettes que d'autres refont. Dicter une recette est
plus simple que la taper. Ce ticket livre la **création** de recettes (manuelle
et assistée) ; la publication communautaire viendra ensuite.

## Objectifs

- Créer une recette manuellement depuis le mobile (n'existe pas aujourd'hui :
  `POST /api/recipes` accepte `source: 'user'` mais aucun écran ne l'appelle).
- Dicter (enregistrement audio) ou coller un texte libre → brouillon structuré :
  titre, portions, ingrédients (libellé, quantité, unité), étapes.
- Le brouillon s'ouvre dans l'éditeur manuel, éditable ; rien n'est sauvegardé
  sans action explicite de l'utilisateur.
- Les quantités absentes ou incertaines sont signalées, jamais inventées.
- La recette sauvegardée utilise le même modèle et le même endpoint que la
  création manuelle.

## Non-objectifs

- Visibilité / partage / modération communautaire.
- Lier automatiquement les ingrédients à des produits du frigo (`productId`
  reste `null` ; possible plus tard).
- Édition de recettes existantes (sauf si trivial avec le même éditeur — au choix
  du développeur).

## Anti-objectifs

- Une recette sauvegardée sans relecture.
- Une IA qui « complète » la recette (ingrédients, quantités ou étapes non dits).
- Les hésitations orales (« euh », reprises, onomatopées) dans le résultat.

## Contraintes

- Clean architecture (`docs/clean-architecture.md`) : port domaine, adaptateurs
  en infrastructure, sélection dans les providers, logs structurés obligatoires
  (sans jamais logger le texte dicté ni l'audio).
- Quotas IA : chaque analyse consomme le quota comme les autres appels IA.
- `recipe_ingredient.quantity` est un INTEGER : on le garde tel quel dans ce
  ticket (arrondi existant). Les fractions ne sont pas gérées ici.

## Approches envisagées

1. **Endpoint synchrone `POST /api/recipes/parse` + port dédié — choisi.** Flux
   direct dicter → corriger → enregistrer ; prompt strict de transcription.
   Risque : latence de 10–30 s avec un modèle local.
2. Job asynchrone (comme la génération) : robuste, mais casse le flux d'édition.
3. Réutiliser `RecipeGenerationPort` : peu de code, mais pensé pour inventer des
   recettes — contraire à l'exigence de fidélité.

Pour l'audio sans support du fournisseur (Ollama), décidé : **les deux**
— (a) masquer le micro quand l'audio n'est pas disponible, texte seul ;
(b) un service de transcription optionnel configurable (compatible API
OpenAI, ex. Whisper auto-hébergé) — implémentation minimale.

## Conception décidée

### Modèle
- Ajouter `servings: number | null` à `Recipe` (migration, aggregate, mapper,
  DTO, validateur, `SaveRecipe`, type mobile). Nullable : les recettes IA
  existantes n'en ont pas.

### Backend
- Domaine : `RecipeTextParsingPort` avec
  `parseText({ text, language })` et `parseAudio({ audio, mimeType, language })`
  → `ParsedRecipeDraft` = titre, portions, ingrédients
  `{ label, quantity|null, unit|null, uncertain: boolean }`, étapes (string).
  Prompt dédié : transcrire fidèlement, ignorer les hésitations, `null` +
  `uncertain` quand la quantité n'est pas énoncée clairement, ne rien ajouter.
  Parseur de brouillon défensif comme `recipe-draft-parser.ts`.
- Adaptateurs :
  - OpenAI : audio → `gpt-4o-transcribe` puis structuration texte.
  - Gemini : audio en entrée directe, un seul appel.
  - Ollama : texte seulement.
  - Transcription optionnelle (`TRANSCRIPTION_URL`, `TRANSCRIPTION_API_KEY`,
    `TRANSCRIPTION_MODEL`, API compatible OpenAI `/audio/transcriptions`) :
    si configurée et que le fournisseur actif ne gère pas l'audio, on
    transcrit avec elle puis on structure via `parseText`.
- Use case `ParseRecipeDraft` : vérifie le quota, appelle le port, log
  structuré (durée, mode texte/audio, fournisseur, issue ; pas de contenu).
- `POST /api/recipes/parse` : JSON `{ text }` ou audio (même mécanisme d'upload
  que les tickets de caisse), limites de taille/durée. Ne persiste rien.
- Settings IA exposés : ajouter `capabilities.audioDictation: boolean`.

### Mobile
- Nouvel écran éditeur de recette (création manuelle), point d'entrée depuis la
  liste de recettes. Champs : titre, portions, ingrédients (ajout/suppression),
  étapes, temps de préparation, description, tags facultatifs.
- Bandeau « Dicter / coller une recette » en haut de l'éditeur :
  micro (`expo-audio`, masqué si `audioDictation` faux) ou champ texte ;
  l'analyse pré-remplit l'éditeur.
  **UX audio façon message vocal** (décidé) : maintenir/appuyer sur le micro,
  minuteur qui défile, forme d'onde ou niveau animé pendant l'enregistrement,
  glisser/bouton pour annuler, relâcher/valider pour envoyer, puis état
  « analyse en cours ». Rendu dans le design system garde-manger (tokens,
  typographie, couleurs existants), pas une copie d'une messagerie précise. Ingrédients `uncertain` ou sans quantité
  mis en évidence (« quantité à préciser »), sans bloquer la sauvegarde.
- Sauvegarde : nouvelle méthode connecteur `saveRecipe` → `POST /api/recipes`
  avec `source: 'user'` (même si dicté : c'est l'utilisateur qui l'a validé).
- Télémétrie mobile via le port existant.

## Laissé au développeur

- Format/compression audio et limite de durée exacte (proposition : m4a, 5 min).
- Ergonomie précise de l'éditeur, dans le design system existant.
- Libellés, i18n FR/EN suivant les conventions existantes.
- Tests (écrits, non exécutés automatiquement).
