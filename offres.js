// Ce qu'on peut commander au dépôt d'un livre, avec une phrase d'explication pour chaque choix.
// Partagé par le Studio (fenêtre « Ajouter des livres », fiche client) et par la page privée d'un client (client.html).
// Fonctions pures testées dans tests/offres.test.mjs ; le DOM est construit sans innerHTML.

export const SERVICES_DEPOT = [
  { id: 'audio', titre: 'Livre audio',
    aide: 'Le livre lu à voix haute, page par page, avec les mots surlignés pendant la lecture. Prêt pour l’écoute en ligne et le QR code imprimé dans le livre.' },
  { id: 'video', titre: 'Livre audio + vidéo',
    aide: 'En plus du livre audio, une vidéo du livre (YouTube, Spotify vidéo…). La vidéo part de la narration, le livre audio est donc toujours inclus. Service en préparation : la vidéo est réalisée après validation, rien ne part tout seul.' },
];

export const TYPES_VIDEO = [
  { id: 'sauts', titre: 'Case par case',
    aide: 'Les dessins d’origine, sans animation : l’image passe d’une zone à l’autre au fil de la lecture, comme on lit une BD. Le plus fidèle au livre et le moins cher.' },
  { id: 'decor', titre: 'Décor animé',
    aide: 'Le décor prend vie (eau, ciel, feuillages) ; les personnages restent tels que l’illustrateur les a dessinés.' },
  { id: 'animation', titre: 'Animation complète',
    aide: 'Les personnages bougent aussi. Le plus spectaculaire et le plus cher ; demande l’accord de l’illustrateur.' },
];

export const OPTIONS_AUDIO = [
  { name: 'voice_mode', value: 'single', type: 'radio', titre: 'Une voix',
    aide: 'Un seul narrateur lit tout le livre. Simple et chaleureux, idéal pour les albums.' },
  { name: 'voice_mode', value: 'multi', type: 'radio', titre: 'Plusieurs voix',
    aide: 'Une voix par personnage, le narrateur pour le reste. Idéal pour la BD et les histoires à dialogues.' },
  { name: 'with_music', titre: 'Musique',
    aide: 'Une musique douce sous toute l’histoire, pour l’écoute continue (sans tourner les pages).' },
  { name: 'with_ambience', titre: 'Ambiance',
    aide: 'Un fond sonore propre à chaque page (forêt, mer, ville…), discret sous la voix.' },
  { name: 'with_effects', titre: 'Effets sonores',
    aide: 'Des bruits ponctuels calés sur un mot du texte : une porte qui claque, un chien qui aboie.' },
];

export const GENRES = [
  ['', 'Je ne sais pas (détection automatique)'],
  ['album', 'Album illustré'],
  ['bd', 'Bande dessinée'],
  ['roman', 'Roman, première lecture'],
  ['documentaire', 'Documentaire'],
];
export const AIDE_GENRE = 'Le genre guide la lecture (cases et bulles pour la BD) et le style de la vidéo. Sans réponse, il est détecté à la lecture des pages et reste corrigeable.';

const NOM_GENRE = Object.fromEntries(GENRES.filter(([k]) => k));

// Genre affiché : la valeur corrigée l'emporte sur la détection.
export function genreLabel(kind, detected) {
  if (kind && NOM_GENRE[kind]) return NOM_GENRE[kind];
  if (detected && NOM_GENRE[detected]) return `${NOM_GENRE[detected]} (détecté)`;
  return 'À détecter';
}

// Ancienne offre dérivée des options (compatibilité moteur).
export function offreDerivee({ voice_mode, with_effects, with_ambience }) {
  return voice_mode === 'multi' ? 'pro' : (with_effects || with_ambience) ? 'basic_plus' : 'basic';
}

// Lit les choix d'un formulaire (ou de tout objet { elements }) ; renvoie toujours un objet complet.
export function lireOffre(form) {
  const f = form?.elements || {};
  const radio = (name) => { const r = f[name]; if (!r) return ''; if (r.value !== undefined && !r.length) return r.checked ? r.value : ''; return [...r].find((x) => x.checked)?.value || ''; };
  const coche = (name) => !!f[name]?.checked;
  const o = {
    voice_mode: radio('voice_mode') === 'multi' ? 'multi' : 'single',
    with_music: coche('with_music'), with_ambience: coche('with_ambience'), with_effects: coche('with_effects'),
  };
  const service = radio('service') === 'video' ? 'video' : 'audio';
  const type = radio('video_type');
  const kind = f.book_kind?.value || '';
  return {
    ...o, production_offer: offreDerivee(o), service,
    video_type: service === 'video' ? (TYPES_VIDEO.some((t) => t.id === type) ? type : 'sauts') : null,
    book_kind: GENRES.some(([k]) => k && k === kind) ? kind : null,
  };
}

// Les options cochées d'avance pour un client (fiche client), nettoyées.
export function defautsPropres(d = {}) {
  return {
    voice_mode: d.voice_mode === 'multi' ? 'multi' : 'single',
    with_music: !!d.with_music, with_ambience: !!d.with_ambience, with_effects: !!d.with_effects,
    service: d.service === 'video' ? 'video' : 'audio',
    video_type: TYPES_VIDEO.some((t) => t.id === d.video_type) ? d.video_type : 'sauts',
  };
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}

function choix({ type = 'checkbox', name, value, titre, aide, coche }) {
  return el('label', { class: type === 'radio' ? 'offre-choix' : 'offre-choix offer-check' },
    el('input', { type, name, value: value ?? 'on', checked: coche }),
    el('span', {}, el('strong', {}, titre), el('small', {}, aide)));
}

// Champs du dépôt : service, type de vidéo, options audio, genre. defaults = options d'un client.
// extra : nœuds ajoutés en fin de bloc audio (case « Privé » du Studio).
export function champsOffre(defaults = {}, { extra = [] } = {}) {
  const d = defautsPropres(defaults);
  const svc = el('fieldset', { class: 'offer-choice' }, el('legend', {}, 'Service'),
    SERVICES_DEPOT.map((s) => choix({ type: 'radio', name: 'service', value: s.id, titre: s.titre, aide: s.aide, coche: d.service === s.id })));
  const video = el('fieldset', { class: 'offer-choice', 'data-offre-video': '' }, el('legend', {}, 'Type de vidéo'),
    TYPES_VIDEO.map((t) => choix({ type: 'radio', name: 'video_type', value: t.id, titre: t.titre, aide: t.aide, coche: d.video_type === t.id })));
  const audio = el('fieldset', { class: 'offer-choice' }, el('legend', {}, 'Options du livre audio'),
    OPTIONS_AUDIO.map((o) => choix({ ...o, coche: o.type === 'radio' ? d.voice_mode === o.value : d[o.name] })), extra);
  const select = el('select', { name: 'book_kind' }, GENRES.map(([k, l]) => el('option', { value: k }, l)));
  const genre = el('fieldset', { class: 'offer-choice' }, el('legend', {}, 'Genre du livre'),
    el('label', { class: 'offre-genre' }, select, el('small', {}, AIDE_GENRE)));
  const wrap = el('div', { class: 'offre' }, svc, video, audio, genre);
  const sync = () => { video.hidden = !wrap.querySelector('input[name="service"][value="video"]')?.checked; };
  wrap.addEventListener('change', sync); sync();
  return wrap;
}
