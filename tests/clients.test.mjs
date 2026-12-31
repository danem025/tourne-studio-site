// node tests/clients.test.mjs : choix du dépôt (offres.js), page Clients (clients.js), page d'un client (client.js).
import assert from 'node:assert/strict';
const o = await import('../offres.js');
const c = await import('../clients.js');
const p = await import('../client.js');

// Chaque choix a son explication.
for (const x of [...o.SERVICES_DEPOT, ...o.MOUVEMENTS, ...o.OPTIONS_VIDEO, ...o.OPTIONS_AUDIO]) assert.ok(x.aide && x.aide.length > 30, `explication manquante : ${x.titre}`);

// Lecture d'un formulaire : services indépendants, réglages complets, genre inconnu ignoré.
const c1 = (v) => ({ checked: !!v });
const form = (v) => ({ elements: {
  service_audio: c1(v.audio ?? true), service_video: c1(v.video),
  voice_mode: [{ value: 'single', checked: v.voice !== 'multi' }, { value: 'multi', checked: v.voice === 'multi' }],
  v_etendue: [{ value: 'livre', checked: !v.pages }, { value: 'extrait', checked: !!v.pages }],
  v_page_from: { value: v.pages?.[0] ?? '' }, v_page_to: { value: v.pages?.[1] ?? '' },
  v_mouvement: [{ value: 'vivant', checked: !v.doux }, { value: 'doux', checked: !!v.doux }],
  v_sous_titres: c1(true), v_musique: c1(v.vmusique), v_bruitages: c1(true),
  with_music: c1(v.music), with_ambience: c1(v.amb), with_effects: c1(v.fx), book_kind: { value: v.kind || '' },
} });
let r = o.lireOffre(form({ video: true, doux: true, pages: ['3', '12'], voice: 'multi', kind: 'bd' }));
assert.deepEqual([r.audio, r.voice_mode, r.production_offer, r.book_kind], [true, 'multi', 'pro', 'bd']);
assert.deepEqual(r.video, { etendue: 'extrait', page_from: 3, page_to: 12, mouvement: 'doux', sous_titres: true, musique: false, bruitages: true });
assert.equal(o.resumeVideo(r.video), 'Pages 3 à 12 · mouvement doux · sous-titres · bruitages');
r = o.lireOffre(form({ amb: true, kind: 'poeme' }));
assert.deepEqual([r.audio, r.video, r.production_offer, r.book_kind], [true, null, 'basic_plus', null]);
r = o.lireOffre(form({ audio: false, video: true, amb: true, music: true }));
assert.deepEqual([r.audio, r.with_ambience, r.with_music, r.production_offer], [false, false, false, 'basic'], 'vidéo seule : les sons du livre audio ne partent pas');
assert.equal(o.erreurOffre(r), '');
assert.match(o.erreurOffre(o.lireOffre(null)), /au moins un service/);
assert.match(o.erreurOffre(o.lireOffre(form({ video: true, pages: ['9', '3'] }))), /première et la dernière/);
assert.match(o.erreurOffre(o.lireOffre(form({ video: true, pages: ['', ''] }))), /première et la dernière/);
assert.match(o.erreurOffre(o.lireOffre(form({ video: true, pages: ['3', '40'] })), 32), /32 pages/);

// Genre : corrigé > détecté > à détecter.
assert.equal(o.genreLabel('bd', 'album'), 'Bande dessinée');
assert.equal(o.genreLabel(null, 'album'), 'Album illustré (détecté)');
assert.equal(o.genreLabel(null, null), 'À détecter');
// Fiches clients d'avant : service 'video' incluait l'audio ; un extrait n'est jamais un choix par défaut.
let d = o.defautsPropres({ voice_mode: 'x', service: 'video', video_type: 'decor', with_music: 1 });
assert.deepEqual([d.voice_mode, d.with_music, d.audio, d.video.mouvement], ['single', true, true, 'vivant']);
assert.deepEqual([o.defautsPropres({}).audio, o.defautsPropres({}).video, o.defautsPropres({ service: 'audio' }).video], [true, null, null]);
d = o.defautsPropres({ audio: false, video: { etendue: 'extrait', page_from: 1, page_to: 4, mouvement: 'doux' } });
assert.deepEqual([d.audio, d.video.etendue, 'page_from' in d.video, d.video.mouvement], [false, 'livre', false, 'doux']);

// Lien privé du client : même site que le Studio, jeton dans k.
const tok = 'a'.repeat(64);
assert.equal(c.lienClient(tok, 'https://danem025.github.io/tourne-studio-site/?page=clients&client=x'),
  `https://danem025.github.io/tourne-studio-site/client.html?k=${tok}`);
assert.equal(c.lienClient(null), '');
assert.equal(c.resume({ books: 3, in_progress: 1, ready: 2, video_requested: 1, cost_usd: 0.456 }),
  '3 livres · 1 en cours · 2 prêts · 1 vidéo demandée · 0.46 $');

// Page du client : états lisibles, erreurs sans jargon.
assert.equal(p.etat({ state: 'running', step: 'narrate' }).detail, 'enregistrement des voix');
assert.equal(p.etat({ state: 'ready' }).label, 'Prêt');
assert.equal(p.etat({ state: 'ready', audio_wanted: false, video: { state: 'requested' } }).label, 'Voix enregistrée', 'vidéo seule : pas prêt sans film');
assert.equal(p.etat({ state: 'ready', audio_wanted: false, video: { state: 'succeeded' } }).label, 'Prêt');
assert.match(p.messageErreur('portal_link_invalid'), /plus valable/);
assert.match(p.messageErreur('boom'), /redéposez/);
// Marque blanche : logo refusé s'il n'est pas une image légère ; ombre des boutons calculée.
assert.equal(c.logoRefuse({ type: 'image/png', size: 1000 }), '');
assert.match(c.logoRefuse({ type: 'image/svg+xml', size: 1000 }), /PNG/);
assert.match(c.logoRefuse({ type: 'image/webp', size: 2 * 1024 * 1024 }), /1 Mo/);
assert.match(c.logoRefuse(null), /image/);
assert.equal(p.assombrir('#ffffff', 0.5), '#808080');
assert.equal(p.assombrir('rouge'), '');
// Le client ne reçoit jamais de prix : aucun de ses fichiers n'importe la page Prix.
const { readFileSync } = await import('node:fs');
for (const f of ['client.js', 'client.html', 'offres.js']) assert.ok(!/prix\.js|tourne_prices|demande\.js/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')), `${f} ne doit rien savoir des prix`);
console.log('clients : ok');
