// Ce qu'on peut commander au dépôt d'un livre, avec une phrase d'explication pour chaque choix.
// Partagé par le Studio (fenêtre « Ajouter des livres », fiche client) et par la page privée d'un client (client.html).
// Aucun prix ici : cette page est aussi celle du client. Fonctions pures testées dans tests/clients.test.mjs ; le DOM est construit sans innerHTML.

export const SERVICES_DEPOT = [
  { id: 'audio', name: 'service_audio', titre: 'Livre audio',
    aide: 'Le livre lu à voix haute, page par page, avec les mots surlignés pendant la lecture. Prêt pour l’écoute en ligne et le QR code imprimé dans le livre.' },
  { id: 'video', name: 'service_video', titre: 'Livre animé (vidéo)',
    aide: 'Un film du livre : les personnages dessinés bougent au bon moment du récit. Il part de la voix, qui est donc toujours enregistrée. Rien ne se fabrique avant validation.' },
];

// Livre animé : mêmes clés que la base (engine.clean_video_settings) et que l'agent vidéo.
export const MOUVEMENTS = [
  { name: 'v_mouvement', value: 'vivant', type: 'radio', titre: 'Mouvement vivant',
    aide: 'Les personnages agissent : ils sautent, tendent le cou, se retournent. Pour les histoires d’action.' },
  { name: 'v_mouvement', value: 'doux', type: 'radio', titre: 'Mouvement doux',
    aide: 'Peu de gestes, lents. Pour les histoires du soir et les albums calmes.' },
];
export const OPTIONS_VIDEO = [
  { name: 'v_sous_titres', cle: 'sous_titres', titre: 'Sous-titres', aide: 'Le texte lu s’affiche en bas de l’image, mot après mot.' },
  { name: 'v_musique', cle: 'musique', titre: 'Musique du film', aide: 'Une musique douce sous la voix, du début à la fin du film.' },
  { name: 'v_bruitages', cle: 'bruitages', titre: 'Bruitages', aide: 'Des bruits calés sur les gestes des personnages : un pas, un plouf, un rugissement.' },
];
export const VIDEO_DEFAUT = { etendue: 'livre', mouvement: 'vivant', sous_titres: true, musique: true, bruitages: true };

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

const entier = (v) => (/^[0-9]{1,4}$/.test(String(v ?? '').trim()) ? Number(v) : null);

// Réglages du livre animé, toujours complets. Un extrait sans pages valables lève une erreur lisible.
export function videoPropre(v = {}) {
  const x = v || {};
  const out = { etendue: 'livre', mouvement: x.mouvement === 'doux' ? 'doux' : 'vivant' };
  for (const { cle } of OPTIONS_VIDEO) out[cle] = x[cle] == null ? VIDEO_DEFAUT[cle] : !!x[cle];
  if (x.etendue === 'extrait') { out.etendue = 'extrait'; out.page_from = entier(x.page_from); out.page_to = entier(x.page_to); }
  return out;
}

// Ce qui empêche d'envoyer les choix ('' = tout va bien). pages : nombre de pages du livre s'il est connu.
export function erreurOffre(o, pages = null) {
  if (!o.audio && !o.video) return 'Choisissez au moins un service : livre audio, livre animé, ou les deux.';
  const v = o.video;
  if (v?.etendue === 'extrait') {
    if (!v.page_from || !v.page_to || v.page_to < v.page_from) return 'Extrait : indiquez la première et la dernière page.';
    if (pages && v.page_to > pages) return `Extrait : ce livre a ${pages} pages.`;
  }
  return '';
}

// Lit les choix d'un formulaire (ou de tout objet { elements }) ; renvoie toujours un objet complet.
// video : null, ou les réglages du livre animé. Vidéo seule : seule la voix compte, pas les autres sons du livre audio.
export function lireOffre(form) {
  const f = form?.elements || {};
  const radio = (name) => { const r = f[name]; if (!r) return ''; if (r.value !== undefined && !r.length) return r.checked ? r.value : ''; return [...r].find((x) => x.checked)?.value || ''; };
  const coche = (name) => !!f[name]?.checked;
  const audio = coche('service_audio');
  const o = {
    voice_mode: radio('voice_mode') === 'multi' ? 'multi' : 'single',
    with_music: audio && coche('with_music'), with_ambience: audio && coche('with_ambience'), with_effects: audio && coche('with_effects'),
  };
  const kind = f.book_kind?.value || '';
  return {
    ...o, production_offer: offreDerivee(o), audio,
    video: coche('service_video') ? videoPropre({ etendue: radio('v_etendue'), page_from: f.v_page_from?.value, page_to: f.v_page_to?.value,
      mouvement: radio('v_mouvement'), ...Object.fromEntries(OPTIONS_VIDEO.map(({ name, cle }) => [cle, coche(name)])) }) : null,
    book_kind: GENRES.some(([k]) => k && k === kind) ? kind : null,
  };
}

// Les options cochées d'avance pour un client (fiche client), nettoyées. Les fiches d'avant le 31/12/2026 ont encore
// service: 'audio' | 'video' (la vidéo incluait l'audio).
export function defautsPropres(d = {}) {
  const video = d.video && typeof d.video === 'object' ? { ...videoPropre(d.video), etendue: 'livre' } : d.service === 'video' ? videoPropre() : null;
  if (video) { delete video.page_from; delete video.page_to; }
  return {
    voice_mode: d.voice_mode === 'multi' ? 'multi' : 'single',
    with_music: !!d.with_music, with_ambience: !!d.with_ambience, with_effects: !!d.with_effects,
    audio: d.audio === false ? !video : true, video,
  };
}

// Réglages en phrases courtes (fiche livre, demandes).
export function resumeAudio(o = {}) {
  return [o.voice_mode === 'multi' ? 'Plusieurs voix' : 'Une voix', o.with_music ? 'musique' : '', o.with_ambience ? 'ambiance' : '', o.with_effects ? 'effets sonores' : ''].filter(Boolean).join(' · ');
}
export function resumeVideo(v) {
  const x = videoPropre(v);
  return [x.etendue === 'extrait' ? `Pages ${x.page_from ?? '?'} à ${x.page_to ?? '?'}` : 'Livre entier', x.mouvement === 'doux' ? 'mouvement doux' : 'mouvement vivant',
    ...OPTIONS_VIDEO.filter(({ cle }) => x[cle]).map((o) => o.titre.toLowerCase())].join(' · ');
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

const groupe = (titre, ...kids) => el('fieldset', { class: 'offer-choice' }, el('legend', {}, titre), ...kids);

// Réglages du livre audio : la voix (gardée aussi pour un film seul), puis les sons.
function champsAudio(d, extra = []) {
  const voix = groupe('Voix', OPTIONS_AUDIO.filter((o) => o.type === 'radio').map((o) => choix({ ...o, coche: d.voice_mode === o.value })));
  const sons = groupe('Sons du livre audio', OPTIONS_AUDIO.filter((o) => o.type !== 'radio').map((o) => choix({ ...o, coche: d[o.name] })), extra);
  return { voix, sons };
}

// Réglages du livre animé. extrait : proposer un extrait de pages (pas dans les choix par défaut d'un client).
function champsVideo(video, { extrait = true, pages = null } = {}) {
  const v = videoPropre(video || {});
  const nombre = (name, label, value) => el('label', { class: 'offre-page' }, label, el('input', { type: 'number', name, min: 1, max: pages || 9999, inputmode: 'numeric', value: value ?? '' }));
  const bornes = el('div', { class: 'offre-pages' }, nombre('v_page_from', 'De la page', v.page_from), nombre('v_page_to', 'à la page', v.page_to));
  const etendue = extrait ? [
    choix({ type: 'radio', name: 'v_etendue', value: 'livre', titre: 'Livre entier', aide: 'Toutes les pages du récit, du début à la fin.', coche: v.etendue !== 'extrait' }),
    choix({ type: 'radio', name: 'v_etendue', value: 'extrait', titre: 'Extrait', aide: 'Quelques pages seulement : bande-annonce, ou essai avant de lancer tout le livre.', coche: v.etendue === 'extrait' }),
    bornes] : [];
  const bloc = groupe('Livre animé', ...etendue, extrait ? el('hr', { class: 'offre-trait' }) : null,
    MOUVEMENTS.map((m) => choix({ ...m, coche: v.mouvement === m.value })), el('hr', { class: 'offre-trait' }),
    OPTIONS_VIDEO.map((o) => choix({ ...o, coche: v[o.cle] })));
  const sync = () => { bornes.hidden = !bloc.querySelector('input[name="v_etendue"][value="extrait"]')?.checked; };
  bloc.addEventListener('change', sync); sync();
  return bloc;
}

// Champs du dépôt : services (un ou deux), réglages de chacun, genre. defaults = options d'un client.
// extra : nœuds ajoutés après les sons du livre audio (case « Privé » du Studio). extrait : voir champsVideo.
export function champsOffre(defaults = {}, { extra = [], extrait = true } = {}) {
  const d = defautsPropres(defaults);
  const svc = groupe('Que voulez-vous ?', SERVICES_DEPOT.map((s) => choix({ name: s.name, titre: s.titre, aide: s.aide, coche: s.id === 'audio' ? d.audio : !!d.video })));
  const { voix, sons } = champsAudio(d, extra);
  const video = champsVideo(d.video, { extrait });
  const select = el('select', { name: 'book_kind' }, GENRES.map(([k, l]) => el('option', { value: k }, l)));
  const genre = groupe('Genre du livre', el('label', { class: 'offre-genre' }, select, el('small', {}, AIDE_GENRE)));
  const wrap = el('div', { class: 'offre' }, svc, voix, sons, video, genre);
  const sync = () => {
    const a = wrap.querySelector('input[name="service_audio"]')?.checked; const v = wrap.querySelector('input[name="service_video"]')?.checked;
    sons.hidden = !a; video.hidden = !v; voix.hidden = !a && !v;
  };
  wrap.addEventListener('change', sync); sync();
  return wrap;
}

// Champs d'une demande sur un livre déjà là : un seul service, coché d'office (champ caché lu par lireOffre).
export function champsDemande(service, defaults = {}, { extra = [], pages = null } = {}) {
  const marque = el('input', { type: 'checkbox', name: service === 'video' ? 'service_video' : 'service_audio', checked: true, hidden: true });
  if (service === 'video') return el('div', { class: 'offre' }, marque, champsVideo(defaults, { pages }));
  const { voix, sons } = champsAudio(defautsPropres(defaults), extra);
  return el('div', { class: 'offre' }, marque, voix, sons);
}
