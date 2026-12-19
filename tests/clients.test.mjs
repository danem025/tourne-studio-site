// node tests/clients.test.mjs : choix du dépôt (offres.js), page Clients (clients.js), page d'un client (client.js).
import assert from 'node:assert/strict';
const o = await import('../offres.js');
const c = await import('../clients.js');
const p = await import('../client.js');

// Chaque choix a son explication.
for (const x of [...o.SERVICES_DEPOT, ...o.TYPES_VIDEO, ...o.OPTIONS_AUDIO]) assert.ok(x.aide && x.aide.length > 30, `explication manquante : ${x.titre}`);

// Lecture d'un formulaire : vidéo → type gardé ; audio seul → pas de type ; genre inconnu ignoré.
const form = (v) => ({ elements: {
  voice_mode: [{ value: 'single', checked: v.voice !== 'multi' }, { value: 'multi', checked: v.voice === 'multi' }],
  service: [{ value: 'audio', checked: v.service !== 'video' }, { value: 'video', checked: v.service === 'video' }],
  video_type: o.TYPES_VIDEO.map((t) => ({ value: t.id, checked: v.type === t.id })),
  with_music: { checked: !!v.music }, with_ambience: { checked: !!v.amb }, with_effects: { checked: !!v.fx },
  book_kind: { value: v.kind || '' },
} });
let r = o.lireOffre(form({ service: 'video', type: 'decor', voice: 'multi', kind: 'bd' }));
assert.deepEqual([r.service, r.video_type, r.voice_mode, r.production_offer, r.book_kind], ['video', 'decor', 'multi', 'pro', 'bd']);
r = o.lireOffre(form({ type: 'decor', amb: true, kind: 'poeme' }));
assert.deepEqual([r.service, r.video_type, r.production_offer, r.book_kind], ['audio', null, 'basic_plus', null]);
r = o.lireOffre(form({ service: 'video' }));
assert.equal(r.video_type, 'sauts', 'vidéo sans type : case par case par défaut');
assert.deepEqual(o.lireOffre(null), { voice_mode: 'single', with_music: false, with_ambience: false, with_effects: false,
  production_offer: 'basic', service: 'audio', video_type: null, book_kind: null });

// Genre : corrigé > détecté > à détecter.
assert.equal(o.genreLabel('bd', 'album'), 'Bande dessinée');
assert.equal(o.genreLabel(null, 'album'), 'Album illustré (détecté)');
assert.equal(o.genreLabel(null, null), 'À détecter');
assert.deepEqual(o.defautsPropres({ voice_mode: 'x', service: 'video', video_type: 'zzz', with_music: 1 }),
  { voice_mode: 'single', with_music: true, with_ambience: false, with_effects: false, service: 'video', video_type: 'sauts' });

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
assert.match(p.messageErreur('portal_link_invalid'), /plus valable/);
assert.match(p.messageErreur('boom'), /redéposez/);
// Marque blanche : logo refusé s'il n'est pas une image légère ; ombre des boutons calculée.
assert.equal(c.logoRefuse({ type: 'image/png', size: 1000 }), '');
assert.match(c.logoRefuse({ type: 'image/svg+xml', size: 1000 }), /PNG/);
assert.match(c.logoRefuse({ type: 'image/webp', size: 2 * 1024 * 1024 }), /1 Mo/);
assert.match(c.logoRefuse(null), /image/);
assert.equal(p.assombrir('#ffffff', 0.5), '#808080');
assert.equal(p.assombrir('rouge'), '');
console.log('clients : ok');
