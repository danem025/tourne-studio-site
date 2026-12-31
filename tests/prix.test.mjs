// node tests/prix.test.mjs : prix par page, coût et marge (prix.js), demandes (demande.js), compte des pages (pages-pdf.mjs).
// Montants inventés : la vraie grille n'est que dans la base, jamais dans ce dépôt public.
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
const p = await import('../prix.js');
const d = await import('../demande.js');
const { compterPages } = await import('../pages-pdf.mjs');

const item = (id, price_eur, cost_usd, provisional = false) => ({ id, service: id.split('.')[0], label: id, price_eur, cost_usd, provisional });
const grille = { usd_per_eur: 2, items: [item('audio.base', 10, 1), item('audio.multi', 5, 0.5), item('audio.music', 1, 0), item('audio.ambience', 2, 0.2), item('audio.effects', 3, 0.3),
  item('video.base', 20, 4, true), item('video.vivant', 7, 1)], audio_measured: [{ voice_mode: 'multi', with_ambience: false, with_effects: false, books: 3, usd_per_page: 0.8 },
  { voice_mode: 'single', with_ambience: false, with_effects: false, books: 2, usd_per_page: 99 }], video_measured: null };
const audio = { audio: true, video: null, voice_mode: 'single', with_music: false, with_ambience: false, with_effects: false };

let c = p.calculerPrix(grille, audio, 10);
assert.deepEqual([c.prix, c.parPage, c.coutUsd, c.coutEur, c.marge, c.margePct, c.provisoire], [100, 10, 10, 5, 95, 95, false], '2 livres mesurés : trop peu, estimation gardée');
assert.equal(p.calculerPrix(grille, audio, 50).prix, 500, 'le prix suit les pages');
c = p.calculerPrix(grille, { ...audio, voice_mode: 'multi', with_music: true }, 10);
assert.deepEqual([c.prix, c.coutUsd, c.mesure], [160, 8, 3], 'coût mesuré dès 3 livres ; la musique ne change pas la mesure');
// Vidéo seule : la voix coûte mais n'est pas facturée ; déjà faite, elle ne coûte plus.
const film = { ...audio, audio: false, video: { etendue: 'livre', mouvement: 'vivant' } };
c = p.calculerPrix(grille, film, 10);
assert.deepEqual([c.prix, c.coutUsd, c.provisoire], [270, 60, true]);
assert.equal(p.calculerPrix(grille, film, 10, { voixFaite: true }).coutUsd, 50);
// Extrait : seules ses pages sont facturées.
c = p.calculerPrix(grille, { ...film, video: { etendue: 'extrait', page_from: 3, page_to: 6, mouvement: 'doux' } }, 10, { voixFaite: true });
assert.deepEqual([c.prix, c.coutUsd], [80, 16]);
assert.equal(p.calculerPrix({ ...grille, video_measured: { books: 3, usd_per_page: 0.5 } }, film, 10, { voixFaite: true }).coutUsd, 5);
assert.equal(p.calculerPrix(null, audio, 10), null);
assert.equal(p.calculerPrix(grille, { ...audio, audio: false }, 10).lignes.length, 0);

// Qui peut demander quoi.
assert.equal(d.audioManque({ status: 'published' }, { state: 'succeeded' }), false);
assert.equal(d.audioManque({ status: 'published', audio_wanted: false }, { state: 'succeeded' }), true);
assert.equal(d.audioManque({ status: 'published' }, undefined), false, 'ancien livre publié sans production');
assert.equal(d.audioManque({ status: 'failed' }, undefined), true);
assert.ok(d.videoDemandable(undefined) && d.videoDemandable({ state: 'prototype' }) && d.videoDemandable({ state: 'cancelled' }));
for (const state of ['requested', 'planning', 'plan_ready', 'approved', 'running', 'succeeded']) assert.ok(!d.videoDemandable({ state }), state);
assert.match(d.messageDemande('voice_in_progress'), /voix/);

// Nombre de pages d'un PDF : en clair, dictionnaire imbriqué, flux d'objets compressé, illisible.
const pdf = (...x) => new Blob(['%PDF-1.7\n', ...x]);
assert.equal(await compterPages(pdf('1 0 obj <</Type /Pages /Kids [2 0 R] /Count 32>> endobj 2 0 obj <</Type/Pages/Count 16>> endobj')), 32);
assert.equal(await compterPages(pdf('1 0 obj <</Type /Pages /Resources <</Font <<>> >> /Count 12>> endobj')), 12);
const flux = deflateSync(Buffer.from('1 0 <</Type/Pages/Kids[3 0 R]/Count 48>>'));
assert.equal(await compterPages(pdf('5 0 obj <</Type/ObjStm/N 1/First 4/Filter/FlateDecode>> stream\r\n', flux, '\nendstream endobj')), 48);
assert.equal(await compterPages(pdf('rien')), null);
console.log('prix : ok');
