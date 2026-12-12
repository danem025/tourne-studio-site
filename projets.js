// Page « Projets » : les chantiers de Tourne (moteur, voix, BD, Écouter, lots, compression, coûts, back office, vidéo…).
// Les fiches vivent dans le dépôt du moteur (docs/projects/*.md) et arrivent avec le Wiki par le RPC tourne_wiki_get
// (champ projects), republiées à chaque fusion sur main et chaque heure. Les PR fusionnées de chaque chantier sont
// retrouvées seules dans l'historique. Tout texte est inséré via textContent (jamais innerHTML).
import { blocs, rendre } from './wiki.js?v=20261212-2';

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}

export const ETATS = ['En production', 'En cours', 'Étude', 'En pause', 'Terminé'];
export const DOMAINES = ['Audio', 'Vidéo', 'Commun'];
const COULEUR = { 'En production': 'mint', 'En cours': 'blue', 'Étude': 'lavender', 'En pause': 'amber', 'Terminé': 'gris' };

// Compte par état, dans l'ordre d'ETATS (les états absents sont omis).
export function compte(items) {
  const n = new Map();
  for (const p of items || []) n.set(p.etat, (n.get(p.etat) || 0) + 1);
  return ETATS.filter((e) => n.has(e)).map((e) => ({ etat: e, n: n.get(e) }));
}

// Filtre : état ('' = tous sauf Terminé, 'tous' = tout) et domaine ('' = tous).
export function filtrer(items, { etat = '', domaine = '' } = {}) {
  return (items || []).filter((p) => (etat === 'tous' ? true : etat ? p.etat === etat : p.etat !== 'Terminé')
    && (!domaine || p.domaine === domaine));
}

// Markdown d'une fiche → sections {titre, blocs} (« Ce qu'il contient », « Dernières décisions », « Prochaines étapes »).
export function sections(md) {
  const out = [];
  for (const b of blocs(md)) {
    if (b.type === 'h' && b.niveau === 2) out.push({ titre: b.texte, blocs: [] });
    else if (out.length) out[out.length - 1].blocs.push(b);
  }
  return out;
}

const date = (s) => (s ? new Date(s + (s.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function pastille(etat) { return el('span', { class: `projet-etat ${COULEUR[etat] || ''}` }, etat || '—'); }

export function listePR(prs, total) {
  if (!prs?.length) return el('p', { class: 'wiki-muet' }, 'Aucune PR fusionnée rattachée pour le moment.');
  return el('div', {},
    el('ul', { class: 'projet-prs' }, prs.map((p) => el('li', {},
      el('a', { href: p.url, target: '_blank', rel: 'noopener' }, `#${p.pr}`), ' ', p.titre, ' ', el('span', { class: 'wiki-muet' }, `· ${date(p.date)}`)))),
    total > prs.length ? el('p', { class: 'wiki-muet' }, `… et ${total - prs.length} plus anciennes.`) : null);
}

export function fiche(p) {
  const corps = sections(p.markdown).map((s) => el('section', { class: 'projet-section' }, el('h3', {}, s.titre), s.blocs.map(rendre)));
  return el('details', { class: 'projet-carte', id: `projet-${p.id}` },
    el('summary', {},
      el('div', { class: 'projet-tete' }, el('strong', { class: 'projet-titre' }, p.titre || p.id), pastille(p.etat), el('span', { class: 'projet-domaine' }, p.domaine || '')),
      el('p', { class: 'projet-objectif' }, p.objectif || ''),
      el('p', { class: 'wiki-muet projet-meta' }, `Fiche mise à jour le ${date(p.mis_a_jour)} · ${p.prs_total || 0} PR fusionnée${(p.prs_total || 0) > 1 ? 's' : ''}`)),
    el('div', { class: 'projet-corps' }, corps, el('section', { class: 'projet-section' }, el('h3', {}, 'PR fusionnées'), listePR(p.prs, p.prs_total))));
}

const quand = (s) => (s ? new Date(s).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export async function montrerProjets(racine, { supabase }) {
  racine.classList.add('wiki-page');
  racine.replaceChildren(el('p', { class: 'wiki-muet' }, 'Chargement…'));
  let doc = null, erreur = null;
  try { const { data, error } = await supabase.rpc('tourne_wiki_get'); if (error) erreur = error.message || 'erreur'; else doc = data; }
  catch { erreur = 'Service injoignable'; }
  const proj = doc?.projects;
  const entete = el('div', { class: 'page-heading' }, el('div', {}, el('p', { class: 'eyebrow' }, 'BACK OFFICE'), el('h1', {}, 'Projets'),
    el('p', { class: 'muted' }, proj ? `Chaque chantier, ce qu’il contient et où il en est · publié le ${quand(doc.published_at)}` : 'Chaque chantier, ce qu’il contient et où il en est.')));
  if (!proj?.items?.length) {
    racine.replaceChildren(entete, el('div', { class: 'wiki-carte' }, el('p', {}, erreur ? `Projets indisponibles pour le moment (${erreur}).` : 'Les projets n’ont pas encore été publiés. Ils apparaîtront après la prochaine fusion du moteur (ou dans l’heure).')));
    return;
  }
  const etat = { etat: '', domaine: '' };
  const grille = el('div', { class: 'projet-grille' });
  const bouton = (cle, val, texte) => {
    const b = el('button', { type: 'button', class: 'projet-filtre', 'data-cle': cle, 'data-val': val }, texte);
    b.addEventListener('click', () => { etat[cle] = val; dessiner(); });
    return b;
  };
  const filtres = el('div', { class: 'projet-filtres' },
    bouton('etat', '', 'Actifs'), compte(proj.items).map((c) => bouton('etat', c.etat, `${c.etat} (${c.n})`)), bouton('etat', 'tous', 'Tous'),
    el('span', { class: 'projet-sep' }), bouton('domaine', '', 'Tous domaines'), DOMAINES.map((d) => bouton('domaine', d, d)));
  function dessiner() {
    for (const b of filtres.querySelectorAll('button')) b.classList.toggle('actif', etat[b.dataset.cle] === b.dataset.val);
    const liste = filtrer(proj.items, etat);
    grille.replaceChildren(...(liste.length ? liste.map(fiche) : [el('p', { class: 'wiki-muet' }, 'Aucun projet pour ce filtre.')]));
  }
  dessiner();
  const alertes = [];
  if (proj.problemes?.length) alertes.push(el('p', { class: 'wiki-alerte' }, 'Fiches à compléter : ', proj.problemes.join(' · ')));
  const seules = proj.prs_sans_projet || [];
  const orphelines = seules.length ? el('details', { class: 'wiki-carte projet-orphelines' },
    el('summary', {}, `${seules.length} PR récente${seules.length > 1 ? 's' : ''} sans projet`), listePR(seules, seules.length)) : null;
  racine.replaceChildren(entete, ...alertes, filtres, grille, orphelines || '');
}
