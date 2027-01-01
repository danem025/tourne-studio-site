// node tests/styles-film.test.mjs : liste des styles, contrôle de la vidéo, rien de privé dans le dépôt public (sans navigateur).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { stylesDe, refusVideo } = await import('../styles-film.js');
const doc = { film_styles: { styles: [{ id: 'tableau', nom: 'Tableau vivant', demo: { fichier: 'ailleurs.mp4' } }, { id: '../x', nom: 'Piège' }, { id: 'sans-nom' }] } };
assert.deepEqual(stylesDe(doc).map((s) => s.chemin), ['demos/tableau.mp4'], 'le chemin suit l’identifiant, les entrées douteuses sont écartées');
assert.deepEqual(stylesDe(null), []);
assert.equal(refusVideo({ type: 'video/mp4', size: 31e6 }), '');
assert.match(refusVideo({ type: 'video/quicktime', size: 1 }), /MP4/);
assert.match(refusVideo({ type: 'video/mp4', size: 51e6 }), /50 Mo/);
const page = readFileSync(new URL('../styles-film.js', import.meta.url), 'utf8');
assert.ok(!/prix\.js|tourne_prices|€/.test(page), 'aucun prix sur une page montrée aux éditeurs');
console.log('styles-film : ok');
