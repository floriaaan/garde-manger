---
target: Accordéon Planifier les courses
total_score: 31
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 0
target_identity: "file:/Users/floriaaan/dev/fridge-ai/mobile/src/presentation/recipe/recipe-shopping-plan.tsx"
target_fingerprint: "sha256:2df70daa73de8b786a48088ab850f370ddab3f2c87f2a4cbf0eb825983ddd86b"
target_path: /Users/floriaaan/dev/fridge-ai/mobile/src/presentation/recipe/recipe-shopping-plan.tsx
timestamp: 2026-12-07T13-01-34Z
slug: sentation-recipe-recipe-shopping-plan-tsx-66989842
---
Method: dual-agent (A: planner_critique_again · B: planner_audit_again)

## Critique UX — 31/40

État 3, usage réel 4, contrôle 3, cohérence 3, prévention 2, reconnaissance 4, efficacité 3, sobriété 3, récupération 3, aide 3. Les erreurs sont repérables une fois les lignes repliées, le recalcul nomme les articles et le sélecteur conserve un verbe. Une personne pressée peut encore manquer la distinction entre une ligne supprimée parce que couverte et une quantité réduite.

- P2 — Déduire le stock une seule fois quand plusieurs ingrédients sont renommés vers le même substitut. Deux lignes de tofu de 300 g et un stock de 100 g doivent laisser 500 g à acheter. Le calcul déduit actuellement les 100 g sur chaque ligne.
- P2 — Distinguer une mutation suspendue hors ligne de l’ajout actif. Le bouton Ajout… avec indicateur fonctionne en ligne. En présence de suggestions en cache, la mutation peut rester suspendue et bloquer les autres boutons.

## Audit natif — 16/20

Accessibilité 3, performance 3, apparence 4, conventions natives 3, adaptivité 3. Champs à 48 dp sur Android, défilement adapté au clavier, consultation en lecture seule après échec de mise à jour. Ajouter les états hors ligne et erreur de lecture à l’annonce VoiceOver. Le coût des rescans des substitutions reste à mesurer sur appareil.

Le détecteur TSX a renvoyé []. Audit et critique sur code, sans nouveau rendu natif ni tests.
