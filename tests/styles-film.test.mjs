// node tests/styles-film.test.mjs : liste des styles, contrôle de la vidéo, rien de privé dans le dépôt public (sans navigateur).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { stylesDe, ideesDe, refusVideo } = await import('../styles-film.js');
const doc = { film_styles: { styles: [{ id: 'tableau', nom: 'Tableau vivant', demo: { fichier: 'ailleurs.mp4' } }, { id: '../x', nom: 'Piège' }, { id: 'sans-nom' }] } };
assert.deepEqual(stylesDe(doc).map((s) => s.chemin), ['demos/tableau.mp4'], 'le chemin suit l’identifiant, les entrées douteuses sont écartées');
assert.deepEqual(stylesDe(null), []);
const avecIdee = { film_styles: { styles: [], a_travailler: [{ id: 'film-redessine', nom: 'Film redessiné' }, {}] } };
assert.deepEqual(stylesDe(avecIdee), [], 'une idée mise de côté n’est pas un style à montrer');
assert.deepEqual(ideesDe(avecIdee).map((s) => s.id), ['film-redessine']);
assert.deepEqual(ideesDe(doc), []);
assert.equal(refusVideo({ type: 'video/mp4', size: 31e6 }), '');
assert.match(refusVideo({ type: 'video/quicktime', size: 1 }), /MP4/);
assert.match(refusVideo({ type: 'video/mp4', size: 51e6 }), /50 Mo/);
const page = readFileSync(new URL('../styles-film.js', import.meta.url), 'utf8');
assert.ok(!/prix\.js|tourne_prices|€/.test(page), 'aucun prix sur une page montrée aux éditeurs');
console.log('styles-film : ok');
