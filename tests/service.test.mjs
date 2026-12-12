// node tests/service.test.mjs : productions par livre, filtre global, répartition du commun, page Services (sans navigateur).
import assert from 'node:assert/strict';
const s = await import('../service.js');
const v = await import('../services.js');

const prods = s.parLivre([
  { book_id: 'a', service: 'audio', state: 'succeeded', cost_usd: 0.4, month_usd: 0.4 },
  { book_id: 'a', service: 'video', state: 'prototype', cost_usd: 1.2, month_usd: 1.2 },
  { book_id: 'b', service: 'video', state: 'failed', cost_usd: 0.5, month_usd: 0 },
  { book_id: 'c', service: 'audio', state: 'queued', cost_usd: 0, month_usd: 0 },
]);
assert.deepEqual(s.servicesDuLivre('a', prods), ['audio', 'video'], 'un livre peut être audio et vidéo');
assert.deepEqual(s.servicesDuLivre('b', prods), ['video'], 'ou vidéo seulement');
assert.deepEqual(s.servicesDuLivre('z', prods), ['audio'], 'sans production connue : livre audio');
const books = ['a', 'b', 'c', 'z'].map((id) => ({ id }));
assert.deepEqual(books.filter((x) => s.garderLivre(x, prods, 'video')).map((x) => x.id), ['a', 'b']);
assert.deepEqual(books.filter((x) => s.garderLivre(x, prods, 'audio')).map((x) => x.id), ['a', 'c', 'z']);
assert.equal(books.filter((x) => s.garderLivre(x, prods, 'tout')).length, 4);

const all = [...prods.values()].flatMap((e) => Object.values(e));
const cv = s.compter(all, 'video');
assert.equal(cv.total, 2); assert.equal(cv.aVerifier, 1); assert.equal(cv.essais, 1);
assert.equal(Math.round(cv.coutTotal * 100), 170);
assert.equal(s.compter(all, 'audio').prets, 1);

// Commun réparti au prorata des appels payants du mois ; mois sans appel : tout sur l'audio.
assert.deepEqual(s.repartirCommun(20, { audio: 3, video: 1 }), { audio: 15, video: 5, partAudio: 0.75, partVideo: 0.25 });
assert.deepEqual(s.repartirCommun(20, {}), { audio: 20, video: 0, partAudio: 1, partVideo: 0 });

const j = [{ service: 'audio' }, { service: 'video' }, { service: 'commun' }];
assert.deepEqual(s.filtrerJournal(j, 'video').map((x) => x.service), ['video', 'commun']);
assert.equal(s.filtrerJournal(j, 'tout').length, 3);
assert.equal(s.normaliser('podcast'), 'tout');
assert.equal(s.lireService('https://x/?service=video'), 'video');

// Page Services : stack par service et blocs affichés selon le choix global.
const facts = { services: [{ nom: 'OpenAI', domaine: 'Audio' }, { nom: 'fal.ai', domaine: 'Vidéo' }, { nom: 'GitHub Actions', domaine: 'Commun' }],
  models: [{ role: 'Lecture', provider: 'OpenAI', value: 'gpt' }, { role: 'Plans', provider: 'fal.ai', value: 'kling' }] };
assert.deepEqual(v.stack(facts, 'Vidéo').modeles.map((m) => m.value), ['kling']);
assert.deepEqual(v.stack(facts, 'Audio').services.map((x) => x.nom), ['OpenAI']);
assert.deepEqual(v.blocsAffiches('video').map((b) => b.id), ['video', 'commun']);
assert.equal(v.blocsAffiches('tout').length, 3);
console.log('service : ok');
