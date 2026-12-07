---
target: Accordéon Planifier les courses
total_score: 33
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 0
target_identity: "file:/Users/floriaaan/dev/fridge-ai/mobile/src/presentation/recipe/recipe-shopping-plan.tsx"
target_fingerprint: "sha256:77afac626dc5d60946512c21a01b9663a3ecf971ca353b35c6b73487f069663b"
target_path: /Users/floriaaan/dev/fridge-ai/mobile/src/presentation/recipe/recipe-shopping-plan.tsx
timestamp: 2026-12-07T13-07-34Z
slug: sentation-recipe-recipe-shopping-plan-tsx-66989842
---
Method: dual-agent (A: rebased_ux · B: rebased_audit)

## Critique UX — 33/40

État 4, usage réel 4, contrôle 3, cohérence 3, prévention 2, reconnaissance 4, efficacité 3, sobriété 3, récupération 4, aide 3. Le panneau raccordé au bouton brun, les lignes papier et l’édition à la demande restent cohérents. Les substitutions identiques partagent la couverture, Suggestions explique l’attente hors ligne, et VoiceOver annonce les erreurs de lecture. Un foyer qui modifie plusieurs lignes rencontre encore des incohérences dans le calcul et les nouvelles tentatives.

- P2 — Partager la couverture entre ingrédients d’origine et substitutions. Pour 300 g de tofu et 300 g de poulet remplacé par du tofu, 100 g déjà prévus doivent laisser 500 g à acheter. Le plan propose 400 g.
- P2 — Réserver les quantités ajoutées lors d’une réussite partielle. Pour deux substitutions de 300 g et 100 g déjà prévus, l’ajout de la première ligne suivi d’un échec de la seconde peut masquer les 300 g à réessayer.
- P2 — Expliciter l’attente de connexion pendant la validation du plan. Si le réseau se coupe lors de l’ajout, la mutation peut être suspendue avec le seul état occupé.

## Audit natif — 16/20

Accessibilité 3/4, performance 3/4, apparence 4/4, conventions natives 3/4, adaptation 3/4. Détecteur TSX sans signal. Analyse statique sur le checkout rebasé. Focus, clavier et texte agrandi non vérifiés sur appareil.
