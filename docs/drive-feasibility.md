# Faisabilité des intégrations Drive

État au 5 décembre 2026. Vérification rapide des sources publiques des enseignes.

## Carrefour Drive — #73

[Carrefour Agent Connect](https://www.carrefour.com/fr/news/2026/carrefour-pionnier-du-commerce-agentique-en-europe-accompagne-le-lancement-en-france-de) est une piste partenaire officielle. Carrefour annonce la recherche de produits, le choix du magasin et la préparation du panier. Le client valide le paiement sur Carrefour. L’[intégration ChatGPT](https://www.carrefour.com/fr/news/2026/carrefour-devient-le-premier-retailer-europeen-proposer-de-faire-ses-courses-sur-chatgpt) confirme qu’un partenaire peut présenter des disponibilités et préparer un panier.

Les annonces consultées ne précisent ni la procédure d’accès pour Garde-manger, ni le mode d’autorisation des comptes, ni le contrat technique pour écrire dans un panier. Avant de développer un connecteur direct, obtenir la documentation et un environnement de test, puis vérifier les prix et les stocks pour un magasin donné, les substitutions et le comportement des écritures répétées.

**Décision pour la 1.2** — export de la liste à acheter et ouverture du site officiel. Agent Connect est la piste à reprendre si Carrefour confirme un accès partenaire.

## E.Leclerc Drive — #74

La [FAQ E.Leclerc](https://faq.e.leclerc/hc/fr/articles/26988303348625-Comment-faire-vos-courses-dans-un-Drive) décrit le parcours officiel. Le client choisit son Drive, se connecte avec son compte E.Leclerc, cherche ses produits dans le catalogue et les ajoute au panier. Le choix du Drive précède la consultation du catalogue. Les conditions de disponibilité, de prix et de substitution restent à vérifier dans tout contrat partenaire éventuel.

La recherche n’a établi aucun accès documenté pour une application tierce aux comptes clients, au catalogue du Drive ou aux écritures panier.

**Décision pour la 1.2** — export de la liste à acheter et ouverture du site officiel.

## Parcours assisté — #72 et #75

La liste exportée conserve les noms, quantités et unités des lignes à acheter. Le foyer choisit son magasin et vérifie lui-même les correspondances, stocks et conditionnements sur le site de l’enseigne. Les connecteurs déclarent leurs capacités au client. Les liens officiels d’Auchan Drive, Intermarché Drive et Courses U sont également proposés. Les actions Copier et Ouvrir sont indépendantes et peuvent être répétées sans créer de lignes à distance. Toutes les lignes restent dans Garde-manger.

Une intégration avec écriture devra retourner les résultats par ligne, faire valider les correspondances approximatives et donner au connecteur une clé d’idempotence stable pour les nouvelles tentatives. Chaque enseigne gérera l’autorisation client dans son adaptateur.

## Crédits visuels

Les logos des enseignes appartiennent à leurs titulaires respectifs. Garde-manger est indépendant des enseignes.

- [Logo Carrefour](https://en.wikipedia.org/wiki/File:Carrefour_Groupe.svg)
- [Logo E.Leclerc](https://commons.wikimedia.org/wiki/File:Logo_E.Leclerc_Sans_le_texte.svg)
- [Logo Auchan](https://en.wikipedia.org/wiki/File:Logo_Auchan.svg)
- [Logo Intermarché](https://commons.wikimedia.org/wiki/File:Intermarch%C3%A9_logo_2009_classic.svg)
- [Emblème Courses U](https://apps.apple.com/fr/app/courses-u-magasin-en-ligne/id557548411), extrait du visuel de l’application.
