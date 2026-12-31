// node tests/accueil.test.mjs : liste « À traiter » de l'Accueil et filtres de la page Livres (sans navigateur).
import assert from 'node:assert/strict';
const { aTraiter, filtrerLivres, compterCategories, categorie, raisonEchec } = await import('../accueil.js');

const books = [
  { id: 'a', title: 'Le Loup', status: 'published', client_id: 'c1', source_filename: 'loup.pdf' },
  { id: 'b', title: 'Élan', status: 'failed', client_id: 'c1', source_filename: 'elan.pdf' },
  { id: 'c', title: 'Nuage', status: 'waiting_review', client_id: null, source_filename: 'nuage.pdf' },
  { id: 'd', title: 'Chiens', status: 'queued', client_id: 'c2', source_filename: 'chiens.pdf' },
];
const queue = { books: [{ id: 'b', state: 'failed', last_error: 'no_narratable_text' }, { id: 'd', state: 'paused' }],
  settings: { el_reset_at: '2026-12-21T10:00:00Z', el_chars_remaining: 10, el_chars_limit: 100000 } };

const t = aTraiter(books, queue);
assert.deepEqual(t.map((x) => x.niveau), ['urgent', 'attention', 'info'], 'du plus urgent au moins urgent');
assert.equal(t[0].bookId, 'b'); assert.match(t[0].detail, /aucun texte/);
assert.equal(t[1].bookId, 'c');
assert.match(t[2].titre, /1 livre en pause/); assert.equal(t[2].page, 'queue');
assert.equal(t.filter((x) => /Crédit de voix presque/.test(x.titre)).length, 0, 'pas de double alerte quand des livres sont déjà en pause');
assert.equal(aTraiter(books, { ...queue, settings: { breaker_tripped_at: 'x', breaker_reason: 'rafale' } })[0].titre, 'Moteur arrêté par le coupe-circuit');
assert.match(aTraiter([], { books: [], settings: { el_chars_remaining: 100, el_chars_limit: 100000 } })[0].titre, /presque épuisé/);
assert.deepEqual(aTraiter([], null), [], 'sans file : rien');
const v = (id, state) => ({ book_id: id, service: 'video', state });
assert.deepEqual(aTraiter(books, null, { productions: [v('a', 'plan_ready')] }).filter((x) => x.bookId === 'a').map((x) => [x.niveau, x.detail]), [['attention', 'Plan du film à valider']], 'même un livre audio publié');
assert.equal(aTraiter([books[0]], null, { productions: [v('a', 'requested')] })[0].niveau, 'info');
assert.match(aTraiter(books, null, { productions: [v('a', 'requested'), v('d', 'requested')] }).at(-1).titre, /2 livres animés demandés/);
assert.equal(aTraiter([{ id: 'x', status: 'failed' }], null, { publie: () => true }).length, 0, 'un livre publié n’est jamais à traiter');

assert.equal(categorie(books[0]), 'publies'); assert.equal(categorie(books[1]), 'averifier'); assert.equal(categorie(books[3]), 'encours');
assert.deepEqual(compterCategories(books), { all: 4, encours: 1, averifier: 2, publies: 1 });
assert.deepEqual(filtrerLivres(books, { etat: 'averifier' }).map((b) => b.id), ['b', 'c']);
assert.deepEqual(filtrerLivres(books, { client: 'c1' }).map((b) => b.id), ['a', 'b']);
assert.deepEqual(filtrerLivres(books, { client: 'aucun' }).map((b) => b.id), ['c']);
assert.deepEqual(filtrerLivres(books, { texte: 'elan' }).map((b) => b.id), ['b'], 'recherche sans accents');
assert.deepEqual(filtrerLivres(books, { texte: 'CHIENS.PDF' }).map((b) => b.id), ['d'], 'recherche dans le nom du fichier');
assert.equal(raisonEchec(null), 'échec');
console.log('accueil OK');
