---
target: Accordéon Planifier les courses
total_score: 28
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 0
target_identity: "file:/Users/floriaaan/dev/fridge-ai/mobile/src/presentation/recipe/recipe-shopping-plan.tsx"
target_fingerprint: "sha256:124e0ee74ca4993a4e4156b883e87cea237e0b6bc3297e7b6adfcc5fadf997b9"
target_path: /Users/floriaaan/dev/fridge-ai/mobile/src/presentation/recipe/recipe-shopping-plan.tsx
timestamp: 2026-12-07T12-43-04Z
slug: sentation-recipe-recipe-shopping-plan-tsx-66989842
---
⚠️ DEGRADED: single-context (préférence exprimée dans la conversation)

## Audit natif sur source — 15/20

Accessibilité 3/4, performance 3/4, apparence 3/4, conventions natives 3/4, adaptivité 3/4. Rôles et états explicites, zone tactile de 48 pt sur les lignes et champs de 44 pt. Le résultat et la mise à jour des quantités ne sont pas explicitement annoncés à VoiceOver. L’accordéon reste monté une fois ouvert. Grands caractères, clavier et focus restent à contrôler sur appareil.

## Critique — 28/40

État 2, langage 3, contrôle 3, cohérence 3, prévention 2, reconnaissance 3, efficacité 3, sobriété 3, récupération 3, aide 3. Le bouton brun raccordé à la surface papier et l’édition à la demande rendent le parcours lisible. Le rythme du foyer reste invisible quand une autre personne modifie la liste.

- **P2 — Rendre visible la mise à jour du plan.** À la réouverture, les quantités peuvent changer pendant le rafraîchissement et le bouton est désactivé sans libellé de progression. Indiquer l’actualisation, puis signaler les lignes recalculées. Prévoir une annonce VoiceOver via le mécanisme de retour existant.
- **P2 — Conserver le surplus demandé explicitement.** Une édition de 300 à 500 g disparaît entièrement si 300 g sont ajoutés ailleurs, car le besoin recalculé ne produit plus de ligne. Dans ce cas, le brouillon devrait encore proposer les 200 g restants ou demander confirmation avant d’écarter ce surplus.

Un foyer qui travaille à deux a besoin de comprendre les changements de quantité. Un utilisateur VoiceOver doit pouvoir savoir que l’ajout est terminé. Avec un texte agrandi, vérifier la largeur des quantités et la position des champs au-dessus du clavier.

Le détecteur renvoie zéro signal sur le TSX. Évaluation statique, sans capture du rendu natif.
