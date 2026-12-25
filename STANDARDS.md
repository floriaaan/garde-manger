# Standards de Garde-manger

Ce que le projet doit toujours respecter, et comment le vérifier. Validés le
25/12/2026. Un changement qui en fait reculer un ne se garde pas sans décision
explicite.

## Qualité

| | Standard | Comment vérifier |
|---|---|---|
| Q1 | Les vérifications automatiques sont au vert | `task check` |
| Q2 | La suite mobile complète compte au moins 687 tests réussis, sans nouvel échec | `cd mobile && npx jest --ci` (mesurée, pas exigée par la CI) |
| Q3 | L'application web s'affiche | `pnpm exec expo export --platform web` dans `mobile/`, puis `node scripts/check-web-export.mjs dist`, puis ouvrir la page |
| Q4 | Un scan aboutit, ou échoue en disant pourquoi ; le modèle d'IA est encore maintenu | tests `job` du backend ; modèle par défaut déclaré à un seul endroit |
| Q5 | Une sauvegarde existe et sa restauration a été essayée | `scripts/backup.sh`, puis `scripts/restore.sh` sur une copie |

## Sécurité

| | Standard | Comment vérifier |
|---|---|---|
| S1 | Aucun secret dans le dépôt ni son historique | recherche de clés dans `git log -p` |
| S2 | Un foyer n'accède jamais aux données d'un autre, testé pour chaque type de donnée | `backend/tests/functional/isolation` ; une nouvelle route avec identifiant doit y être déclarée |
| S3 | Aucune faille connue élevée ou critique dans les dépendances | `pnpm audit` |
| S4 | Une erreur du serveur ne montre aucun détail technique | tests du traitement des erreurs |
| S5 | Aucun service exposé avec un mot de passe par défaut | ports publiés dans `compose.yml` |

## Performance

| | Standard | Limite |
|---|---|---|
| P1 | 95 % des lectures de l'API répondent vite, avec 1 000 foyers | 17 ms sur la machine de mesure |
| P2 | Poids de l'application web à la première visite | 2,5 Mo |
| P3 | Poids de la page d'accueil du site, sans la ralentir | 500 Ko |
| P4 | Les constructions ne ralentissent pas | serveur 12,5 s, site 4 s, application web 52 s |

Une durée ne se compare qu'à une autre prise sur la même machine : refaire la
mesure avant et après le changement.
