// Page « Effets » : la bibliothèque d'effets du Livre animé, en grille de vignettes (à la manière de CapCut ou After Effects).
// Le catalogue n'est pas écrit ici : c'est engine/video_effects/catalogue.json du dépôt du moteur, le fichier même que lit
// le rendu, publié avec le Wiki (RPC tourne_wiki_get, champ effects) à chaque fusion sur main. Les aperçus (vignette .jpg +
// vidéo .mp4 de 6 s) sont rendus par engine/video_effects/previews.py et rangés dans effets/apercus/ de ce dépôt.
// Survol ou clavier : la vignette s'anime ; un toucher ou un clic ouvre la fiche, dont la vidéo tourne seule. Tout texte est inséré via textContent (jamais innerHTML).

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}

export const DOSSIER = 'effets/apercus/';

// « pluie-fine@1 » → « pluie-fine-v1 » (nom des fichiers d'aperçu).
export function fichier(id) { return String(id || '').replace('@', '-v'); }

// Catégories dans l'ordre du catalogue, avec leur nombre d'effets (les catégories vides sont omises).
export function categories(cat) {
  const ordre = Array.isArray(cat?.categories) ? cat.categories : [];
  const n = new Map();
  for (const e of cat?.effets || []) n.set(e.categorie, (n.get(e.categorie) || 0) + 1);
  const connues = ordre.filter((c) => n.has(c));
  const autres = [...n.keys()].filter((c) => !ordre.includes(c));
  return [...connues, ...autres].map((c) => ({ categorie: c, n: n.get(c) }));
}

// Filtre : catégorie ('' = toutes) et recherche dans le nom, l'identifiant et « sert à ».
export function filtrer(effets, { categorie = '', texte = '' } = {}) {
  const q = texte.trim().toLowerCase();
  return (effets || []).filter((e) => (!categorie || e.categorie === categorie)
    && (!q || [e.nom, e.id, e.sert_a].some((v) => String(v || '').toLowerCase().includes(q))));
}

// Réglages d'une fiche en lignes lisibles : « zoom : 1 à 1,1 (par défaut 1,06) ».
export function lignesReglages(fiche) {
  const nb = (v) => (typeof v === 'number' ? v.toLocaleString('fr-FR') : String(v));
  return Object.entries(fiche?.reglages || {}).map(([k, b]) => {
    const nom = k.replace(/_/g, ' ');
    if (Array.isArray(b.valeurs)) return `${nom} : ${b.valeurs.map(nb).join(' ou ')} (par défaut ${nb(b.defaut)})`;
    if ('min' in b) return `${nom} : ${nb(b.min)} à ${nb(b.max)} (par défaut ${nb(b.defaut)})`;
    return `${nom} : ${nb(b.defaut)}`;
  });
}

// Pastilles d'une fiche.
export function badges(fiche) {
  const out = [];
  if (fiche?.etat) out.push({ texte: fiche.etat === 'à faire' ? 'À faire' : fiche.etat, sorte: 'attente' });
  if (fiche?.touche_au_dessin) out.push({ texte: 'Touche au dessin', sorte: 'dessin' });
  if (fiche?.signature_possible) out.push({ texte: 'Signature possible', sorte: 'signature' });
  return out;
}

function pastilles(f) {
  return badges(f).map((b) => el('span', { class: `effet-badge effet-${b.sorte}` }, b.texte));
}

function vignette(f) {
  const nom = fichier(f.id);
  const boite = el('div', { class: 'effet-media' });
  if (f.etat) { boite.append(el('span', { class: 'effet-vide' }, 'Aperçu à venir')); return boite; }
  const img = el('img', { src: `${DOSSIER}${nom}.jpg`, alt: `Aperçu de l’effet ${f.nom}`, loading: 'lazy' });
  img.addEventListener('error', () => boite.replaceChildren(el('span', { class: 'effet-vide' }, 'Aperçu à venir')), { once: true });
  boite.append(img);
  let video = null;
  const jouer = () => {
    if (!video) {
      video = el('video', { src: `${DOSSIER}${nom}.mp4`, muted: true, loop: true, playsinline: true, preload: 'auto', 'aria-hidden': 'true' });
      video.muted = true;
      boite.append(video);
    }
    boite.classList.add('joue');
    video.play().catch(() => {});
  };
  const arreter = () => { if (video) { video.pause(); video.currentTime = 0; } boite.classList.remove('joue'); };
  return { boite, jouer, arreter };
}

function carte(f, ouvrir) {
  const v = vignette(f);
  const boite = v instanceof Node ? v : v.boite;
  const c = el('button', { type: 'button', class: 'effet-carte', 'aria-label': `${f.nom}, ${f.categorie} : voir la fiche` },
    boite,
    el('span', { class: 'effet-nom' }, f.nom),
    el('span', { class: 'effet-meta' }, f.categorie, ' · ', el('code', {}, f.id)),
    el('span', { class: 'effet-badges' }, pastilles(f)));
  if (!(v instanceof Node)) {
    c.addEventListener('mouseenter', v.jouer); c.addEventListener('mouseleave', v.arreter);
    c.addEventListener('focus', v.jouer); c.addEventListener('blur', v.arreter);
  }
  c.addEventListener('click', () => ouvrir(f));
  return c;
}

function fiche(f) {
  const nom = fichier(f.id);
  const media = f.etat ? el('div', { class: 'effet-media grand' }, el('span', { class: 'effet-vide' }, 'Aperçu à venir'))
    : el('video', { class: 'effet-video', src: `${DOSSIER}${nom}.mp4`, poster: `${DOSSIER}${nom}.jpg`, controls: true, muted: true, loop: true, playsinline: true, autoplay: true });
  if (media.tagName === 'VIDEO') media.muted = true;
  const reglages = lignesReglages(f);
  return el('div', { class: 'effet-fiche' },
    media,
    el('div', { class: 'effet-fiche-texte' },
      el('h2', {}, f.nom), el('p', { class: 'effet-meta' }, f.categorie, ' · ', el('code', {}, f.id)),
      el('p', { class: 'effet-badges' }, pastilles(f)),
      el('h3', {}, 'Sert à'), el('p', {}, f.sert_a || ''),
      el('h3', {}, 'À éviter'), el('p', {}, f.eviter || ''),
      el('h3', {}, 'Réglages'), reglages.length ? el('ul', {}, reglages.map((r) => el('li', {}, r))) : el('p', { class: 'wiki-muet' }, 'Aucun.'),
      el('h3', {}, 'Comment c’est fait'), el('p', {}, f.recette || ''),
      el('p', { class: 'wiki-muet' }, `Licence : ${f.licence || 'à vérifier'} · Budget : ${f.budget ?? '?'} ${f.budget === 1 ? 'point' : 'point(s)'} par page`)));
}

export async function montrerEffets(racine, { supabase }) {
  racine.replaceChildren(el('p', { class: 'wiki-muet' }, 'Chargement…'));
  let cat = null;
  try { const { data } = await supabase.rpc('tourne_wiki_get'); cat = data?.effects || null; } catch { cat = null; }
  const entete = el('div', { class: 'page-heading' }, el('div', {}, el('h1', {}, 'Bibliothèque d’effets'),
    el('p', { class: 'muted' }, 'Les effets du Livre animé. L’IA ne choisit que dans cette liste, et le client choisit les catégories permises. Survolez une vignette pour la voir bouger ; touchez-la ou cliquez pour ouvrir sa fiche.')));
  if (!cat || !Array.isArray(cat.effets)) {
    racine.replaceChildren(entete, el('div', { class: 'wiki-carte' }, el('p', {}, 'Bibliothèque indisponible pour le moment : elle arrive avec le Wiki après la prochaine publication du moteur.')));
    return;
  }
  const etat = { categorie: new URL(window.location.href).searchParams.get('categorie') || '', texte: '' };
  const filtres = el('div', { class: 'effet-filtres', role: 'toolbar', 'aria-label': 'Filtrer par catégorie' });
  const recherche = el('input', { type: 'search', class: 'effet-recherche', placeholder: 'Chercher un effet (pluie, soleil…)', 'aria-label': 'Chercher un effet' });
  const grille = el('div', { class: 'effet-grille' });
  const dialogue = el('dialog', { class: 'modal effet-dialogue' });
  const fermer = el('button', { type: 'button', class: 'modal-close', 'aria-label': 'Fermer' }, '×');
  fermer.addEventListener('click', () => dialogue.close());
  dialogue.addEventListener('click', (ev) => { if (ev.target === dialogue) dialogue.close(); });
  dialogue.addEventListener('close', () => dialogue.querySelectorAll('video').forEach((v) => v.pause()));
  const ouvrir = (f) => { dialogue.replaceChildren(fermer, fiche(f)); dialogue.showModal(); };

  const dessinerFiltres = () => {
    const tous = (cat.effets || []).length;
    const bouton = (valeur, texte, n) => {
      const b = el('button', { type: 'button', class: `projet-filtre${etat.categorie === valeur ? ' actif' : ''}`, 'aria-pressed': etat.categorie === valeur ? 'true' : 'false' }, texte, ' ', el('b', {}, String(n)));
      b.addEventListener('click', () => { etat.categorie = valeur; dessinerFiltres(); dessinerGrille(); });
      return b;
    };
    filtres.replaceChildren(bouton('', 'Toutes', tous), ...categories(cat).map((c) => bouton(c.categorie, c.categorie, c.n)));
  };
  const dessinerGrille = () => {
    const liste = filtrer(cat.effets, etat);
    grille.replaceChildren(...(liste.length ? liste.map((f) => carte(f, ouvrir)) : [el('p', { class: 'wiki-muet' }, 'Aucun effet ne correspond.')]));
  };
  recherche.addEventListener('input', () => { etat.texte = recherche.value; dessinerGrille(); });
  dessinerFiltres(); dessinerGrille();

  const regles = Array.isArray(cat.regles_communes) && cat.regles_communes.length
    ? el('details', { class: 'wiki-carte effet-regles' }, el('summary', {}, 'Règles communes à tous les effets'), el('ul', {}, cat.regles_communes.map((r) => el('li', {}, r))))
    : null;
  racine.replaceChildren(entete,
    el('p', { class: 'effet-version' }, `${cat.catalogue || 'catalogue'} · ${(cat.effets || []).length} effets`),
    el('div', { class: 'effet-barre' }, filtres, recherche), grille, regles,
    el('p', { class: 'wiki-muet effet-credits' }, 'Images des aperçus : « A Beautiful Day », Book Dash (CC BY 4.0). Rendus sans IA, à 0 $ : même réglage et même graine donnent exactement la même vidéo.'),
    dialogue);
}
