Site statique du CMS Tourne Studio.

Tests : `node tests/batch-intake.test.mjs` (lecture des ZIP et des lots dans le navigateur) et `node tests/couts-onglets.test.mjs` (calculs de la page Coûts), `node tests/wiki.test.mjs` (affichage du Wiki), `node tests/projets.test.mjs` (fiches des chantiers), `node tests/service.test.mjs` (services audio et vidéo, page Services), `node tests/clients.test.mjs` (choix du dépôt, page Clients, page d'un client), `node tests/accueil.test.mjs` (liste « À traiter » de l'Accueil, filtres des Livres), `node tests/lecture.test.mjs` (app d'écoute), `node tests/effets.test.mjs` (page Effets), `node tests/styles-film.test.mjs` (page Styles de film), `node tests/prix.test.mjs` (prix par page, demandes par livre, compte des pages d’un PDF).

Le Wiki (menu « Wiki ») n'est pas écrit ici : son texte vit dans `docs/wiki/SERVICES.md` du dépôt du moteur et il est republié automatiquement à chaque fusion.

La page Services (menu « Services », ex-« Projets ») non plus : les fiches vivent dans `docs/projects/*.md` du dépôt du moteur, avec les PR fusionnées de chaque chantier, et arrivent avec le Wiki (RPC `tourne_wiki_get`, champ `projects`).

Deux services sur un même livre : **Livre audio** et **Livre animé** (vidéo). Le choix Tout / Audio / Vidéo en haut de chaque
page (`service.js`, retenu dans le navigateur, `?service=` dans l'adresse) filtre Vue d'ensemble, Livres, Journal, Coûts et
Services. Les productions de chaque livre viennent du RPC `tourne_productions` ; la fiche livre a un onglet par production
(`tourne_production_detail`) ; le Journal lit `tourne_journal`. Si la base n'a pas encore ces RPC, les pages se replient sur
l'affichage précédent.

Clients (menu « Clients », `clients.js`) : une fiche par éditeur (statut, contact, notes, choix par défaut, livres, coût) et
son lien privé `client.html?k=<jeton>` (copier, remplacer, couper). La page d'un client (`client.html`, `client.js`) n'a
pas d'identifiant : elle parle à la base en anonyme, seulement par les RPC `portal_*` qui exigent le jeton. Le client y
dépose ses PDF ou un ZIP, choisit les services (livre audio, livre animé ou les deux), leurs réglages et le genre, puis suit
ses livres et corrige leur genre. Les choix et leurs explications sont dans `offres.js`, partagé avec la fenêtre
« Ajouter des livres » du Studio. Base : migration `20261219180000_client_spaces.sql` du moteur.

Navigation (refonte du 2026-12-19) : menu en trois groupes (Au quotidien : Accueil, Livres, Clients, Styles de film ; Suivi du moteur :
File de traitement, Journal ; Pilotage : Coûts, Prix, Services et chantiers, Wiki), bouton « Ajouter des livres » toujours en haut
du menu, menu repliable sur téléphone. L'Accueil commence par « À traiter » (`accueil.js`, calculs purs) ; les Livres ont
une recherche et des filtres (état, client) ; Clients = liste à gauche, fiche à onglets à droite (`?client=…&onglet=…`).
Les styles de la refonte sont à la fin de `styles.css`, chargé après `couts-suivi.css` pour l'emporter. Rien en dessous de
12 px. Aucune donnée ni RPC nouveaux.

Marque blanche : la fiche client a un bloc « Marque de l’éditeur » (`blocMarque` dans `clients.js` : logo dans le seau public
`tourne-brands`, nom affiché, deux couleurs). La page du client (`client.html`) et le lecteur public `ecoute/` (pour un livre
de cet éditeur, ouvert avec `?book=`) prennent son logo et ses couleurs ; la bibliothèque n'y montre alors que ses livres
(RPC `public_book_brand`). Base : migration `20261219190000_client_branding.sql` du moteur.

App d'écoute (`lecture/`, https://danem025.github.io/tourne-studio-site/lecture/) : l'app installée sur le téléphone de Dany,
reprise de l'ancien site ChatGPT le 2026-12-25. Site statique sans serveur : `catalog.json` contient 3 livres intégrés, les
autres viennent du flux public `catalog-additions.json`. Après tout changement, lancer `node lecture/preparer.mjs` : il met
la version à jour, sinon les téléphones gardent l'ancienne app en mémoire. Pour changer le nom affiché :
`node lecture/preparer.mjs "Nouveau nom"`. Les images et sons des 3 livres ne se modifient pas ici.

Effets (menu « Effets », `effets.js`) : la bibliothèque d'effets du Livre animé, en grille de vignettes qui s'animent au
survol, avec filtres par catégorie, recherche, une fiche par effet et par scène (bouton « Copier l'écriture » : la forme
que lit le validateur d'équation du moteur), et un exemple d'équation rendu (`effets/apercus/demo-equation.*`). Le catalogue n'est pas écrit ici : c'est
`engine/video_effects/catalogue.json` du moteur (le fichier que lit le rendu), publié avec le Wiki (champ `effects`).
Les aperçus `effets/apercus/<id>-v<version>.jpg|mp4` sont produits par `python3 -m engine.video_effects.previews` du
moteur (option `--studio`) ; images « A Beautiful Day », Book Dash, CC BY 4.0.

Demandes (`demande.js`) : l'onglet « Livre audio » ou « Livre animé » d'un livre qui n'en a pas propose les réglages du dépôt et un
bouton « Demander » (RPC `tourne_request_production`). Une demande de vidéo ne démarre rien : elle reste « Demandé » jusqu'à ce que
l'agent vidéo (`video-agent.js`, s'il est présent) soit lancé à la main. Base : migration `20261231170000_production_requests.sql`.

Prix (menu « Prix », `prix.js`) : prix de vente par page, coût direct et marge, au dépôt, à la demande et dans la fiche livre. Les
montants vivent seulement dans la base (RPC `tourne_prices`, administrateur) : ne jamais en écrire ici, ce dépôt est public, et ne
jamais importer `prix.js` depuis `client.js` (vérifié par `tests/clients.test.mjs`). Les pages d'un PDF sont comptées dans le
navigateur par `pages-pdf.mjs` ; le compte définitif est celui du moteur.

Styles de film (menu « Styles de film », `styles-film.js`) : chaque style de livre animé avec son nom, son explication et sa vidéo de
démo, à montrer à un éditeur ; « Présenter » masque le menu et les réglages. Textes : `docs/styles-film/styles.json` du moteur, publié avec
le Wiki (champ `film_styles`). Vidéos : seau privé `tourne-films`, `demos/<id>.mp4`, déposées depuis la page par un administrateur
(migration `20270101090000_film_style_demos.sql`). Les idées mises de côté (`a_travailler` dans le même
fichier) s'affichent en bas, « À bosser plus tard », et « Présenter » les cache. Ne jamais mettre ici une vidéo, une image d'un livre d'éditeur ou un prix.

Coûts (`couts-onglets.js`) : s'ouvre sur « Total payé » (calcul pur `bilan`, testé) : tout l'argent réellement sorti, par
fournisseur et par mois, sans filtre de service. Un paiement daté dans le futur est « à venir ». Le service « Outils »
(ChatGPT, Claude) compte dans ce total, jamais dans le coût d'un livre. Base : migration `20270101120000_studio_spend_total.sql` du moteur.
