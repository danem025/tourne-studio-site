// Page « Styles de film » : chaque style de livre animé avec sa vidéo de démo, son nom et son explication, à montrer à un éditeur.
// Les textes ne sont pas écrits ici : docs/styles-film/styles.json du dépôt du moteur, publié avec le Wiki (RPC tourne_wiki_get, champ
// film_styles). Les vidéos sont dans le seau privé tourne-films (demos/<id>.mp4) : adresse signée, administrateur seulement. Ce dépôt est
// public : n'y mettre ni vidéo, ni image, ni titre d'un livre d'éditeur, et jamais un prix sur cette page.
// « Présenter » masque le menu et tout ce qui est réservé au Studio. Tout texte est inséré via textContent.

export const SEAU = 'tourne-films';
export const TAILLE_MAX = 50000000;

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}

// Styles utilisables : un identifiant et un nom ; le chemin de la démo suit toujours l'identifiant.
export function stylesDe(doc) {
  const liste = doc?.film_styles?.styles;
  return (Array.isArray(liste) ? liste : []).filter((s) => /^[a-z0-9-]{3,60}$/.test(s?.id || '') && s.nom)
    .map((s) => ({ ...s, chemin: `demos/${s.id}.mp4` }));
}

// Idées mises de côté par Dany : pas une offre, donc sans vidéo et jamais montrées en présentation.
export function ideesDe(doc) {
  const liste = doc?.film_styles?.a_travailler;
  return (Array.isArray(liste) ? liste : []).filter((s) => s?.id && s.nom);
}

// Message si le fichier choisi ne convient pas, sinon ''.
export function refusVideo(f) {
  if (!f) return 'Choisissez une vidéo.';
  if (f.type !== 'video/mp4') return 'Il faut une vidéo MP4.';
  if (f.size > TAILLE_MAX) return 'Vidéo trop lourde : 50 Mo au plus.';
  return '';
}

function bloc(titre, contenu) {
  if (!contenu || !contenu.length) return null;
  return el('div', { class: 'style-bloc' }, el('h3', {}, titre),
    Array.isArray(contenu) ? el('ul', {}, contenu.map((c) => el('li', {}, c))) : el('p', {}, contenu));
}

function carte(s, { supabase, notify }) {
  const cadre = el('div', { class: 'style-media' });
  const libelle = el('span', {}, 'Déposer la vidéo de démo');
  const choix = el('input', { type: 'file', accept: 'video/mp4', class: 'style-fichier' });
  const charger = async () => {
    const { data } = await supabase.storage.from(SEAU).createSignedUrl(s.chemin, 6 * 3600).catch(() => ({}));
    if (!data?.signedUrl) { cadre.replaceChildren(el('span', { class: 'style-vide' }, 'Démo à venir')); return; }
    libelle.textContent = 'Remplacer la vidéo de démo';
    // #t=3 : montre une image du film avant la lecture, sans vignette à fabriquer ni à ranger.
    const v = el('video', { src: `${data.signedUrl}#t=3`, controls: true, controlslist: 'nodownload', playsinline: true, preload: 'metadata', 'aria-label': `Démo du style ${s.nom}` });
    v.addEventListener('play', () => document.querySelectorAll('.style-media video').forEach((x) => { if (x !== v) x.pause(); }));
    cadre.replaceChildren(v);
  };
  choix.addEventListener('change', async () => {
    const f = choix.files[0]; choix.value = '';
    const refus = refusVideo(f);
    if (refus) { notify(refus); return; }
    const avant = libelle.textContent;
    choix.disabled = true; libelle.textContent = 'Envoi de la vidéo…';
    let erreur = null;
    try { ({ error: erreur } = await supabase.storage.from(SEAU).upload(s.chemin, f, { upsert: true, contentType: 'video/mp4', cacheControl: '60' })); } catch (e) { erreur = e; }
    choix.disabled = false; libelle.textContent = avant;
    if (erreur) { notify('La vidéo n’a pas pu être envoyée. Réessayez.'); return; }
    notify('Vidéo de démo enregistrée.');
    await charger();
  });
  charger();
  return el('article', { class: 'style-carte', 'aria-label': s.nom },
    el('div', { class: 'style-gauche' }, cadre, s.demo?.legende ? el('p', { class: 'style-legende' }, s.demo.legende) : null,
      el('label', { class: 'style-depot prive' }, libelle, choix)),
    el('div', { class: 'style-texte' }, el('h2', {}, s.nom), el('p', { class: 'style-accroche' }, s.accroche || ''), el('p', {}, s.explication || ''),
      el('div', { class: 'style-blocs' }, bloc('Ce qui bouge', s.bouge), bloc('Ce qui est respecté', s.respecte),
        bloc('Idéal pour', s.ideal), bloc('Moins adapté à', s.moins_adapte))));
}

function idees(liste) {
  if (!liste.length) return null;
  return el('section', { class: 'style-idees prive', 'aria-labelledby': 'style-idees-titre' },
    el('h2', { id: 'style-idees-titre' }, 'À bosser plus tard'),
    el('p', { class: 'muted' }, 'Réservé au Studio : « Présenter » cache cette partie.'),
    liste.map((s) => el('article', { class: 'style-idee', 'aria-label': s.nom }, el('h3', {}, s.nom), el('p', { class: 'style-accroche' }, s.accroche || ''),
      el('p', {}, s.explication || ''), s.suite ? el('p', {}, el('strong', {}, 'Pour reprendre : '), s.suite) : null)));
}

// Mode présentation : plein écran si le navigateur veut bien, sinon simple page sans menu. Échap ou « Quitter » en sort.
export function quitterPresentation() {
  document.body.classList.remove('presentation');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function presenter() {
  document.body.classList.add('presentation');
  document.documentElement.requestFullscreen?.().catch(() => {});
  window.scrollTo(0, 0);
}
let ecoute = false;
function ecouter() {
  if (ecoute) return; ecoute = true;
  let plein = false;
  document.addEventListener('fullscreenchange', () => {
    // Une vidéo ouverte en plein écran ne doit pas faire sortir de la présentation quand on la referme.
    if (document.fullscreenElement === document.documentElement) plein = true;
    else if (!document.fullscreenElement && plein) { plein = false; quitterPresentation(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.fullscreenElement) quitterPresentation(); });
}

export async function montrerStylesFilm(racine, { supabase, notify }) {
  racine.replaceChildren(el('p', { class: 'wiki-muet' }, 'Chargement…'));
  ecouter();
  let styles = []; let plusTard = [];
  try { const { data } = await supabase.rpc('tourne_wiki_get'); styles = stylesDe(data); plusTard = ideesDe(data); } catch { styles = []; }
  const montrer = el('button', { type: 'button', class: 'button primary prive' }, 'Présenter');
  montrer.addEventListener('click', presenter);
  const quitter = el('button', { type: 'button', class: 'button secondary style-quitter' }, 'Quitter');
  quitter.addEventListener('click', quitterPresentation);
  const entete = el('div', { class: 'page-heading' }, el('div', {}, el('h1', {}, 'Styles de film'),
    el('p', { class: 'muted' }, 'Le style se choisit pour tout le livre, selon ses illustrations.')), styles.length ? montrer : null, quitter);
  racine.replaceChildren(entete, styles.length
    ? el('div', { class: 'style-liste' }, styles.map((s) => carte(s, { supabase, notify })))
    : el('div', { class: 'wiki-carte' }, el('p', {}, 'Styles indisponibles pour le moment : ils arrivent avec le Wiki après la prochaine publication du moteur.')), idees(plusTard) || '');
}
