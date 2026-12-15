---
target: Accordéon Planifier les courses
total_score: 29
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 0
target_identity: "file:/Users/floriaaan/dev/fridge-ai/mobile/src/presentation/recipe/recipe-shopping-plan.tsx"
target_fingerprint: "sha256:d5779abccb070f1af4abdccced0122b789e52929f1b46066e3bcbc84b6e55767"
target_path: /Users/floriaaan/dev/fridge-ai/mobile/src/presentation/recipe/recipe-shopping-plan.tsx
timestamp: 2026-12-07T12-49-17Z
slug: sentation-recipe-recipe-shopping-plan-tsx-66989842
---
Method: dual-agent (A: ux_critique · B: native_audit)

## Critique UX — 29/40

État 3/4, usage réel 4/4, contrôle 3/4, cohérence 3/4, prévention 2/4, reconnaissance 3/4, efficacité 3/4, sobriété 3/4, récupération 2/4, aide 3/4.

Le bouton brun, les lignes papier et l’édition à la demande rendent le parcours spécifique à Garde-manger. Un cuisinier pressé risque de manquer une quantité recalculée, VoiceOver ne précise pas l’article concerné, et un premier utilisateur peut prendre le décompte des recettes sélectionnées pour du texte statique.

- P2 — Identifier la ligne invalide quand son éditeur est replié. Le message global laisse l’utilisateur chercher le champ qui bloque l’ajout.
- P2 — Identifier les quantités recalculées et les lignes devenues inutiles quand un membre du foyer modifie les courses.
- P3 — Garder un verbe dans le sélecteur de recettes une fois une sélection effectuée.

## Audit natif — 15/20

Accessibilité 3/4, performance 3/4, apparence 4/4, conventions natives 3/4, adaptation 2/4. Expliciter le chargement suspendu hors ligne et conserver une consultation en lecture seule quand une actualisation échoue avec des données en cache. Vérifier les cibles de 44 pt sur Android, le clavier et le texte agrandi sur appareil.

Le détecteur TSX a renvoyé zéro signal. Analyse statique, sans capture du rendu actuel.
