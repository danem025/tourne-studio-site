// L'agent du livre animé, géré depuis la fiche d'un livre (onglet « Livre animé »).
// Il regarde chaque double page et propose un plan : qui bouge, comment, sur quel mot, où va la caméra. On lit, on corrige à la
// main ou en une phrase, on valide, puis le film se fabrique. Rien ne part tout seul : chaque dépense part d'un bouton d'ici.
// Données : RPC tourne_anime_* (dépôt du moteur, migration 20261231190000_anime_agent). Texte toujours via textContent.

import { el } from './service.js';

export const GESTES = {
  entrer: 'arrive', debouler: 'déboule en glissant', s_envoler: 's’envole', venir_de_derriere: 'sort de derrière', poser: 'se pose',
  saluer: 's’incline', parler: 'parle', dire_non: 'dit non', regarder_autour: 'regarde autour', tendre_le_cou: 'tend le cou',
  se_redresser: 'se redresse', baisser_la_tete: 'baisse la tête', sauter: 'sautille', trembler: 'tremble', vaciller: 'vacille',
  rugir: 's’avance d’un coup', reculer: 'recule', pousser: 'pousse', etre_pousse: 'est poussé', planer: 'plane',
  respirer: 'respire', eventer: 'se balance',
};
const FORCES = { 1: 'un peu', 2: 'normal', 3: 'fort' };
const TAILLES = { large: 'toute la page', moyen: 'plan moyen', serre: 'de près' };
const COULEURS = ['#e5484d', '#0b7bd3', '#8e4ec6', '#2b9a66', '#d97a00', '#c2298a', '#0797b9', '#6f6e77', '#5746af'];
const PAR_PAGE_IA = 0.007;                              // mesuré le 31/12/2026 (plan + contrôle de la découpe)

const LIBELLES = {
  requested: ['Demandé', 'L’agent regarde chaque double page et propose un plan. Tu le liras avant que le film soit fabriqué.'],
  planning: ['L’agent prépare son plan', 'Environ 30 secondes par double page. Tu peux fermer cette page, le travail continue.'],
  plan_ready: ['Plan à relire', 'Lis le plan, corrige ce qui te gêne, puis fabrique le film.'],
  approved: ['Fabrication lancée', 'La machine démarre.'],
  running: ['Film en fabrication', 'Quelques minutes par double page. Tu peux fermer cette page, le travail continue.'],
  succeeded: ['Film prêt', 'Tu peux corriger une page et refabriquer : seules les pages changées sont refaites.'],
  failed: ['Arrêté', 'Rien n’est perdu : relance, ce qui est fait est gardé.'],
  cancelled: ['Annulé', 'Tu peux relancer l’agent quand tu veux.'],
  prototype: ['Essai', 'Lance l’agent pour obtenir un plan.'],
};
const REFUS = {
  audio_first: 'Il faut d’abord la voix : le film suit les mots du narrateur.',
  bad_state: 'L’état a changé entre-temps. La page vient d’être mise à jour.',
  plans_to_check: 'Il reste des doubles pages à valider.',
  credential_unavailable: 'La machine n’a pas pu être réveillée. Réessaie dans un moment.',
  too_many: 'Trop de demandes à l’agent aujourd’hui.',
};

// ------------------------------------------------------------------ calculs purs (testés)
export function enTravail(etat) { return ['planning', 'approved', 'running'].includes(etat); }
export function libelle(etat) { const [titre, aide] = LIBELLES[etat] || [etat || 'Pas encore demandé', '']; return { titre, aide }; }
export function muette(production, maintenant = Date.now()) {
  return enTravail(production?.state) && maintenant - new Date(production.updated_at).getTime() > 20 * 60 * 1000;
}
export function actions(d, maintenant = Date.now()) {
  const p = d?.production; const e = p?.state; const plans = d?.plans || [];
  const aVoir = plans.filter((x) => x.etat === 'a_voir').length;
  const lisible = ['plan_ready', 'succeeded', 'failed'].includes(e) && plans.length > 0 && plans.every((x) => x.etat !== 'a_faire');
  return {
    lancer: !!p && (['requested', 'prototype', 'cancelled'].includes(e) || (e === 'failed' && !lisible) || (e === 'planning' && muette(p, maintenant))),
    lancerPossible: d?.audio === 'succeeded',
    corriger: lisible,
    fabriquer: lisible || (['approved', 'running'].includes(e) && muette(p, maintenant)),
    aVoir,
  };
}
export function nomDe(plan, id) { return (plan?.personnages || []).find((c) => c.id === id)?.nom || id; }
export function phraseGeste(plan, mots, g) {
  return `« ${mot(mots, g.mot)} » : ${nomDe(plan, g.qui)} ${GESTES[g.geste] || g.geste}`;
}
export function mot(mots, i) { return String((mots || [])[i] ?? '').replace(/^[«“"–—\s]+|[\s»”",.;:!?…]+$/g, '') || '…'; }
export function phraseCadre(plan, mots, c, i) {
  const qui = (c.sujets || []).map((s) => nomDe(plan, s));
  const liste = qui.length > 1 ? `${qui.slice(0, -1).join(', ')} et ${qui[qui.length - 1]}` : qui[0] || 'le décor';
  return `${i === 0 ? 'Au début' : `À « ${mot(mots, c.mot)} »`} : ${liste}, ${TAILLES[c.taille] || c.taille}`;
}
// Copie du plan avec un changement ; l'original n'est jamais touché.
export function changer(plan, quoi, i, valeurs) {
  const p = JSON.parse(JSON.stringify(plan));
  if (valeurs === null) p[quoi].splice(i, 1);
  else if (i === -1) p[quoi].push(valeurs);
  else Object.assign(p[quoi][i], valeurs);
  p[quoi].sort((a, b) => a.mot - b.mot);
  return p;
}
export function pagesDe(plans) { return (plans || []).reduce((n, x) => n + (x.pages || []).length, 0); }
export function dollars(n) { return Number(n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: n < 0.1 ? 3 : 2 }); }
export function duree(s) { const t = Math.round(Number(s || 0)); return `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')}`; }

// ------------------------------------------------------------------ affichage
function style() {
  if (document.querySelector('link[data-video-agent]')) return;
  const l = el('link', { rel: 'stylesheet', href: new URL('video-agent.css', import.meta.url).href, 'data-video-agent': true });
  document.head.append(l);
}
const adresseSure = (u) => { try { return new URL(u).protocol === 'https:' ? u : ''; } catch { return ''; } };
function choix(options, valeur, change, nom) {
  const s = el('select', { 'aria-label': nom }, options.map(([v, t]) => el('option', { value: v, selected: String(v) === String(valeur) }, t)));
  s.addEventListener('change', () => change(s.value));
  return s;
}

function image(x) {
  const H = x.hauteur || 750; const p = x.plan || {};
  const boite = el('div', { class: 'va-image' }, el('img', { src: adresseSure(x.image), alt: `Double page ${x.pages.join(' et ')}`, loading: 'lazy' }));
  const pose = (b, cl, couleur, texte) => {
    const n = el('span', { class: cl }, texte ? el('b', {}, texte) : null);
    n.style.left = `${b[0] / 15}%`; n.style.top = `${(b[1] / H) * 100}%`; n.style.width = `${(b[2] - b[0]) / 15}%`; n.style.height = `${((b[3] - b[1]) / H) * 100}%`;
    n.style.setProperty('--c', couleur); boite.append(n);
  };
  (p.personnages || []).forEach((c, i) => pose(c.boite, 'va-boite', COULEURS[i % COULEURS.length], c.nom));
  return boite;
}

function carte(x, ctx) {
  const n = el('article', { class: `va-carte${x.etat === 'valide' ? ' valide' : ''}`, 'data-double': x.double });
  let plan = x.plan; let ouvert = false;
  const enregistrer = async (nouveau, valide) => {
    const r = await ctx.rpc('tourne_anime_corriger', { p_book: ctx.book, p_double: x.double, p_plan: nouveau, p_valide: valide });
    if (!r) return;
    if (nouveau) { plan = nouveau; x.plan = nouveau; x.corrige = true; }
    if (valide != null) x.etat = valide ? 'valide' : 'a_voir';
    dessiner(); ctx.resume();
  };
  const ligneGeste = (g, i) => {
    if (!ouvert) return el('li', {}, phraseGeste(plan, x.mots, g), g.pourquoi ? el('small', {}, g.pourquoi) : null);
    return el('li', { class: 'va-edition' },
      choix(x.mots.map((m, k) => [k, `${k + 1}. ${mot(x.mots, k)}`]), g.mot, (v) => enregistrer(changer(plan, 'gestes', i, { mot: Number(v) }), false), 'Sur quel mot'),
      choix(plan.personnages.map((c) => [c.id, c.nom]), g.qui, (v) => enregistrer(changer(plan, 'gestes', i, { qui: v }), false), 'Qui'),
      choix(Object.entries(GESTES), g.geste, (v) => enregistrer(changer(plan, 'gestes', i, { geste: v }), false), 'Geste'),
      choix(Object.entries(FORCES), g.force, (v) => enregistrer(changer(plan, 'gestes', i, { force: Number(v) }), false), 'Force'),
      el('button', { type: 'button', class: 'text-button va-retirer', 'aria-label': `Retirer : ${phraseGeste(plan, x.mots, g)}`, onclick: () => enregistrer(changer(plan, 'gestes', i, null), false) }, 'Retirer'));
  };
  const ligneCadre = (c, i) => {
    if (!ouvert) return el('li', {}, phraseCadre(plan, x.mots, c, i));
    return el('li', { class: 'va-edition' }, el('span', {}, phraseCadre(plan, x.mots, c, i)),
      choix(Object.entries(TAILLES), c.taille, (v) => enregistrer(changer(plan, 'cadrages', i, { taille: v }), false), 'Cadrage'),
      i > 0 ? el('button', { type: 'button', class: 'text-button va-retirer', onclick: () => enregistrer(changer(plan, 'cadrages', i, null), false) }, 'Retirer') : null);
  };
  function dessiner() {
    n.className = `va-carte${x.etat === 'valide' ? ' valide' : ''}`;
    const titre = el('header', {}, el('h4', {}, `Pages ${x.pages.join(' et ')}`),
      el('span', { class: `va-etat ${x.etat}` }, { a_faire: 'L’agent y travaille', a_voir: 'À relire', valide: 'Validée' }[x.etat]));
    if (!plan || x.etat === 'a_faire') { n.replaceChildren(titre, plan ? image(x) : el('p', { class: 'muted' }, 'Le plan arrive.')); return; }
    const champ = el('input', { type: 'text', maxlength: '400', placeholder: 'Exemple : le loup doit reculer quand le T-Rex rugit', 'aria-label': 'Ce que l’agent doit changer' });
    const refaire = el('form', { class: 'va-refaire' }, champ, el('button', { type: 'submit', class: 'button secondary' }, 'Demander à l’agent'));
    refaire.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!champ.value.trim()) { champ.focus(); return; }
      if (await ctx.rpc('tourne_anime_refaire', { p_book: ctx.book, p_double: x.double, p_consigne: champ.value.trim() })) ctx.relire();
    });
    n.replaceChildren(titre, image(x), el('div', { class: 'va-plan' },
      el('p', { class: 'va-resume' }, plan.resume || ''),
      el('div', {}, el('h5', {}, 'Ce qui bouge'), plan.gestes.length ? el('ul', {}, plan.gestes.map(ligneGeste)) : el('p', { class: 'muted' }, 'Rien ne bouge, seulement la caméra.')),
      el('div', {}, el('h5', {}, 'La caméra'), el('ul', {}, plan.cadrages.map(ligneCadre))),
      ctx.peut ? el('div', { class: 'va-actions' },
        el('button', { type: 'button', class: x.etat === 'valide' ? 'button secondary' : 'button primary', onclick: () => enregistrer(null, x.etat !== 'valide') }, x.etat === 'valide' ? 'Rouvrir' : 'Valider ces pages'),
        el('button', { type: 'button', class: 'button secondary', 'aria-expanded': String(ouvert), onclick: () => { ouvert = !ouvert; dessiner(); } }, ouvert ? 'Fermer les réglages' : 'Corriger à la main'),
        ouvert && plan.personnages.length ? el('button', { type: 'button', class: 'button secondary', onclick: () => enregistrer(changer(plan, 'gestes', -1, { qui: plan.personnages[0].id, geste: 'parler', mot: 0, mot_fin: -1, cote: 'aucun', force: 2, pourquoi: '' }), false) }, 'Ajouter un geste') : null) : null,
      ctx.peut ? refaire : null));
  }
  dessiner();
  return n;
}

export async function montrerAgent(racine, { supabase, book, production, notify = () => {}, recharger = () => {} }) {
  style();
  const id = book?.id || production?.book_id;
  let minuterie = null; let empreinte = '';
  const rpc = async (nom, args) => {
    let r; try { r = await supabase.rpc(nom, args); } catch (e) { r = { error: e }; }
    if (r.error) { notify('La demande n’est pas passée. Réessaie.', 'error'); return null; }
    if (r.data && r.data.ok === false) { notify(REFUS[r.data.reason] || 'Impossible pour le moment.', 'error'); if (r.data.reason === 'bad_state') lire(); return null; }
    return r.data || {};
  };
  racine.replaceChildren(el('p', { class: 'muted' }, 'Chargement…'));

  async function lire() {
    clearTimeout(minuterie);
    let d = null; let erreur = null;
    try { const r = await supabase.rpc('tourne_anime_plans', { p_book: id }); d = r.data; erreur = r.error; } catch (e) { erreur = e; }
    if (!d) {
      if (!empreinte) racine.replaceChildren(el('section', { class: 'detail-panel' }, el('h3', {}, 'L’agent du livre animé'), el('p', { class: 'muted' }, erreur ? 'L’agent n’est pas encore installé dans la base. Ce panneau s’activera tout seul.' : 'Information indisponible pour le moment.')));
      return;
    }
    const e = JSON.stringify([d.production?.state, d.production?.deliverables, d.production?.note, d.audio, (d.plans || []).map((x) => [x.double, x.updated_at])]);
    if (e !== empreinte && !racine.contains(document.activeElement?.closest?.('.va-refaire input:not(:placeholder-shown)'))) { const change = empreinte && !e.startsWith(empreinte.slice(0, 12)); empreinte = e; await dessiner(d); if (change) recharger(); }
    if (enTravail(d.production?.state) && racine.isConnected) minuterie = setTimeout(lire, 8000);
  }

  async function dessiner(d) {
    const p = d.production; const a = actions(d); const { titre, aide } = libelle(p?.state); const L = p?.deliverables || {};
    const av = L.avancement; const pages = pagesDe(d.plans);
    const tete = el('section', { class: 'detail-panel va-tete' }, el('h3', {}, titre), el('p', { class: 'muted' }, p?.note || aide));
    if (av?.total) {
      const nom = av.etape === 'film' ? 'doubles pages fabriquées' : 'doubles pages lues';
      tete.append(el('div', { class: 'va-barre' }, el('progress', { max: av.total, value: av.fait, 'aria-label': nom }), el('span', {}, `${av.fait} sur ${av.total} ${nom}`)));
    }
    if (a.lancer) {
      const b = el('button', { type: 'button', class: 'button primary', disabled: !a.lancerPossible }, p.state === 'requested' ? 'Lancer l’agent' : 'Relancer l’agent');
      b.addEventListener('click', async () => { b.disabled = true; if (await rpc('tourne_anime_lancer', { p_book: id })) lire(); else b.disabled = !a.lancerPossible; });
      tete.append(el('div', { class: 'va-actions' }, b, el('span', { class: 'field-note' }, a.lancerPossible ? `Environ ${dollars(PAR_PAGE_IA)} par page d’analyse.` : REFUS.audio_first)));
    }
    const etatPlans = el('p', { class: 'field-note' });
    const ctx = { rpc, book: id, peut: a.corriger, relire: () => { empreinte = ''; lire(); }, resume: () => {
      const reste = d.plans.filter((x) => x.etat !== 'valide').length;
      etatPlans.textContent = reste ? `${d.plans.length - reste} double(s) page(s) validée(s) sur ${d.plans.length}.` : 'Tout est validé.';
      if (bouton) bouton.textContent = reste ? 'Tout valider et fabriquer le film' : p.state === 'succeeded' ? 'Refabriquer le film' : 'Fabriquer le film';
    } };
    let bouton = null;
    if (a.fabriquer) {
      bouton = el('button', { type: 'button', class: 'button primary' });
      bouton.addEventListener('click', async () => { bouton.disabled = true; if (await rpc('tourne_anime_fabriquer', { p_book: id, p_tout: true })) lire(); else bouton.disabled = false; });
      tete.append(el('div', { class: 'va-actions' }, bouton, etatPlans)); ctx.resume();
    }
    const cout = L.cout;
    tete.append(el('p', { class: 'field-note' }, cout ? `Coût réel : ${dollars(cout.par_page_usd)} par page (${dollars(cout.ia_usd)} d’IA et ${dollars(cout.machine_usd)} de machine pour ${cout.pages} pages).`
      : pages && d.usd ? `Dépensé pour l’agent : ${dollars(d.usd)}, soit ${dollars(d.usd / pages)} par page.` : ''));
    const blocs = [tete];
    if (L.film?.chemin) {
      const s = await supabase.storage.from(L.film.seau).createSignedUrl(L.film.chemin, 6 * 3600);
      const u = adresseSure(s?.data?.signedUrl);
      blocs.push(el('section', { class: 'detail-panel' }, el('h3', {}, 'Le film'), u ? el('video', { src: u, controls: true, playsinline: true, preload: 'metadata', class: 'va-film' }) : el('p', { class: 'muted' }, 'La vidéo n’a pas pu être ouverte.'),
        el('p', { class: 'field-note' }, `${duree(L.film.duree)} · ${Math.round(L.film.octets / 1e6)} Mo`), u ? el('a', { href: u, download: 'film.mp4' }, 'Télécharger') : null));
    }
    if (d.plans?.length) blocs.push(el('section', { class: 'va-liste', 'aria-label': 'Plan du film, page par page' }, d.plans.map((x) => carte(x, ctx))));
    racine.replaceChildren(el('div', { class: 'va' }, blocs));
  }
  await lire();
  return () => clearTimeout(minuterie);
}
