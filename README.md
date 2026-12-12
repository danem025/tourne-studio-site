Site statique du CMS Tourne Studio.

Tests : `node tests/batch-intake.test.mjs` (lecture des ZIP et des lots dans le navigateur) et `node tests/couts-onglets.test.mjs` (calculs de la page Coûts), `node tests/wiki.test.mjs` (affichage du Wiki), `node tests/projets.test.mjs` (page Projets).

Le Wiki (menu « Wiki ») n'est pas écrit ici : son texte vit dans `docs/wiki/SERVICES.md` du dépôt du moteur et il est republié automatiquement à chaque fusion.

La page Projets (menu « Projets ») non plus : les fiches vivent dans `docs/projects/*.md` du dépôt du moteur, avec les PR fusionnées de chaque chantier, et arrivent avec le Wiki (RPC `tourne_wiki_get`, champ `projects`).
