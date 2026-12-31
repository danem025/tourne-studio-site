// Deux services sur un même livre : « Livre audio » et « Livre animé » (vidéo).
// Un livre (le PDF de l'éditeur) a 0, 1 ou 2 productions (table book_productions du moteur), chacune avec son état,
// ses réglages, ses coûts, son journal et ses livrables. Ce module porte :
//   - le choix global Tout / Audio / Vidéo (en haut du Studio, mémorisé, aussi lisible dans l'adresse ?service=),
//   - les calculs purs (testés : node tests/service.test.mjs),
//   - les panneaux communs : badges de production, onglet « production » de la fiche livre, Journal.
// Tout texte est inséré via textContent (jamais innerHTML).

import { resumeAudio, resumeVideo } from './offres.js?v=20261231-1';

export const SERVICES = {
  audio: { nom: 'Livre audio', court: 'Audio', icone: '♪', domaine: 'Audio' },
  video: { nom: 'Livre animé', court: 'Vidéo', icone: '▶', domaine: 'Vidéo' },
};
export const CHOIX = [['tout', 'Tout'], ['audio', 'Audio'], ['video', 'Vidéo']];
export const ETATS = {
  requested: 'Demandé', planning: 'Plan en cours', plan_ready: 'Plan à valider', approved: 'Plan validé',
  queued: 'En file', running: 'En cours', paused: 'En pause', succeeded: 'Publié', failed: 'Échec',
  prototype: 'Essai', cancelled: 'Annulé',
};
const PASTILLE = { requested: 'lavender', planning: 'blue', plan_ready: 'amber', approved: 'blue', queued: 'blue', running: 'blue', paused: 'amber', succeeded: 'mint', failed: 'red', prototype: 'lavender', cancelled: 'gris' };
const CLE = 'tourne-service';

// ------------------------------------------------------------------ choix global
export function normaliser(s) { return CHOIX.some(([k]) => k === s) ? s : 'tout'; }
export function lireService(url = globalThis.location?.href) {
  try { const u = new URL(url).searchParams.get('service'); if (u) return normaliser(u); } catch { /* adresse absente (tests) */ }
  try { return normaliser(globalThis.localStorage?.getItem(CLE)); } catch { return 'tout'; }
}
export function ecrireService(s) {
  s = normaliser(s);
  try { globalThis.localStorage?.setItem(CLE, s); } catch { /* navigation privée */ }
  try {
    const u = new URL(globalThis.location.href);
    if (s === 'tout') u.searchParams.delete('service'); else u.searchParams.set('service', s);
    globalThis.history?.replaceState(globalThis.history.state, '', u);
  } catch { /* tests */ }
  return s;
}

// ------------------------------------------------------------------ calculs purs
// Productions groupées par livre : Map(book_id → {audio, video}).
export function parLivre(productions) {
  const m = new Map();
  for (const p of productions || []) {
    const e = m.get(p.book_id) || {};
    e[p.service] = p; m.set(p.book_id, e);
  }
  return m;
}

// Un livre sans production connue est un livre audio (le dépôt du Studio lance un livre audio).
export function servicesDuLivre(bookId, prods) {
  const e = prods.get(bookId);
  if (!e || (!e.audio && !e.video)) return ['audio'];
  return Object.keys(SERVICES).filter((k) => e[k]);
}
export function garderLivre(book, prods, service) {
  return service === 'tout' || servicesDuLivre(book.id, prods).includes(service);
}

// Compteurs d'une liste de productions (Vue d'ensemble).
export function compter(productions, service) {
  const l = (productions || []).filter((p) => service === 'tout' || p.service === service);
  const n = (f) => l.filter(f).length;
  return {
    total: l.length,
    enFile: n((p) => ['queued', 'running', 'paused', 'planning', 'plan_ready', 'approved'].includes(p.state)),
    aVerifier: n((p) => p.state === 'failed'),
    prets: n((p) => p.state === 'succeeded'),
    demandes: n((p) => p.state === 'requested'),
    essais: n((p) => p.state === 'prototype'),
    coutMois: l.reduce((t, p) => t + Number(p.month_usd || 0), 0),
    coutTotal: l.reduce((t, p) => t + Number(p.cost_usd || 0), 0),
  };
}

// Règle des coûts communs (GitHub, Supabase…) : répartis chaque mois au prorata des appels payants de chaque service
// ce mois-ci (« qui fait tourner la machine paie sa part ») ; mois sans aucun appel : tout sur le Livre audio,
// le seul service en production. Retourne { audio, video, partAudio, partVideo } en dollars et en fractions.
export function repartirCommun(commun, directs = {}) {
  const a = Math.max(0, Number(directs.audio) || 0); const v = Math.max(0, Number(directs.video) || 0);
  const partVideo = a + v > 0 ? v / (a + v) : 0;
  const c = Math.max(0, Number(commun) || 0);
  return { audio: c * (1 - partVideo), video: c * partVideo, partAudio: 1 - partVideo, partVideo };
}

// Journal : garde le service choisi et le commun (alertes générales).
export function filtrerJournal(lignes, service) {
  return (lignes || []).filter((l) => service === 'tout' || l.service === service || l.service === 'commun');
}

// ------------------------------------------------------------------ affichage
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}
const usd = (n, max = 2) => Number(n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: max });
const quand = (s) => (s ? new Date(s).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export function etiquetteService(service) {
  const s = SERVICES[service];
  return el('span', { class: `svc-tag svc-${service}` }, s ? `${s.icone} ${s.court}` : 'Commun');
}

// Badge d'une production : « ♪ Audio · Publié · 0,42 $ ».
export function badgeProduction(service, p) {
  const s = SERVICES[service];
  const etat = p ? p.state : 'queued';
  return el('span', { class: `svc-badge svc-${service}`, title: `${s.nom} : ${ETATS[etat] || etat}` },
    el('b', {}, `${s.icone} ${s.court}`), el('span', { class: `svc-etat ${PASTILLE[etat] || ''}` }, p?.voix_seule ? 'Voix du film' : ETATS[etat] || etat),
    p && Number(p.cost_usd) > 0 ? el('span', { class: 'svc-cout' }, usd(p.cost_usd, 2)) : null);
}
export function badgesLivre(bookId, prods, service = 'tout') {
  const e = prods.get(bookId) || {};
  return el('span', { class: 'svc-badges' }, servicesDuLivre(bookId, prods).filter((k) => service === 'tout' || k === service).map((k) => badgeProduction(k, e[k])));
}

// Sélecteur global (barre du haut).
export function selecteur(actuel, surChange) {
  const g = el('div', { class: 'svc-switch', role: 'group', 'aria-label': 'Service affiché' });
  const dessiner = (v) => g.replaceChildren(...CHOIX.map(([k, n]) => el('button', {
    type: 'button', 'aria-pressed': String(k === v), class: k === v ? 'actif' : '',
    onclick: () => { const s = ecrireService(k); dessiner(s); surChange(s); },
  }, k === 'tout' ? n : `${SERVICES[k].icone} ${n}`)));
  dessiner(actuel);
  return g;
}

// Journal du Studio (RPC tourne_journal). Repli : anciens événements si la base n'est pas encore à jour.
export async function montrerJournal(racine, { supabase, service, repli }) {
  racine.replaceChildren(el('p', { class: 'muted' }, 'Chargement…'));
  let lignes = null;
  try { const r = await supabase.rpc('tourne_journal', { p_service: service, p_limit: 250 }); if (!r.error) lignes = r.data; } catch { /* repli */ }
  if (!lignes) { lignes = repli ? repli() : []; }
  lignes = filtrerJournal(lignes, service);
  if (!lignes.length) { racine.replaceChildren(el('div', { class: 'panel empty-state' }, el('h3', {}, 'Aucun événement'), el('p', {}, 'Les événements de ce service s’afficheront ici.'))); return; }
  const NIVEAU = { error: 'ERREUR', warning: 'ATTENTION', info: 'INFO' };
  const SORTE = { step: 'Étape', alert: 'Alerte', studio: 'Studio' };
  racine.replaceChildren(...lignes.map((l) => el('article', { class: 'log-item' },
    el('span', { class: 'log-date' }, quand(l.at)),
    el('span', { class: `log-level ${l.level}` }, NIVEAU[l.level] || String(l.level || '').toUpperCase()),
    el('span', { class: 'log-text' }, etiquetteService(l.service), ' ', l.kind ? el('span', { class: 'svc-sorte' }, SORTE[l.kind] || l.kind) : null, ' ',
      l.book_id ? el('a', { href: `?book=${encodeURIComponent(l.book_id)}`, 'data-book': l.book_id, class: 'log-livre' }, l.title || 'Livre') : null,
      l.book_id ? ' · ' : '', l.message || ''))));
}

// Panneau d'une production dans la fiche livre (état, coût par fournisseur, étapes, appels, alertes, livrables).
export async function montrerProduction(racine, { supabase, bookId, service, production }) {
  const s = SERVICES[service];
  racine.replaceChildren(el('p', { class: 'muted' }, 'Chargement…'));
  let d = null; let erreur = null;
  try { const r = await supabase.rpc('tourne_production_detail', { p_book_id: bookId, p_service: service }); if (r.error) erreur = r.error.message; else d = r.data; }
  catch { erreur = 'Service injoignable'; }
  if (!d) {
    racine.replaceChildren(el('section', { class: 'detail-panel' }, el('h3', {}, s.nom),
      el('p', { class: 'muted' }, erreur && /function|PGRST|does not exist/.test(erreur) ? 'Mise à jour de la base en attente : ce panneau s’activera tout seul.' : 'Information indisponible pour le moment.')));
    return;
  }
  const p = d.production || production;
  if (!p) {
    racine.replaceChildren(el('section', { class: 'detail-panel svc-vide' }, el('h3', {}, `${s.icone} ${s.nom}`),
      el('p', {}, service === 'video' ? 'Pas encore de livre animé pour ce livre.' : 'Pas de production audio pour ce livre.')));
    return;
  }
  const etat = production?.state || p.state;
  const total = (d.by_provider || []).reduce((t, x) => t + Number(x.usd || 0), 0);
  const kv = (k, v) => el('div', { class: 'detail-kv' }, el('span', {}, k), el('strong', {}, v));
  const reglages = service === 'video' && p.settings?.format === 'anime' ? resumeVideo(p.settings) : service === 'audio' && p.settings?.voice_mode ? resumeAudio(p.settings)
    : Object.entries(p.settings || {}).filter(([, v]) => v !== false && v != null && v !== '').map(([k, v]) => (v === true ? k : `${k} : ${v}`)).join(' · ');
  const livrables = Object.entries(p.deliverables || {});
  const ETAPE = { succeeded: 'terminée', failed: 'échec', retry: 'nouvel essai', running: 'en cours' };
  racine.replaceChildren(el('div', { class: 'svc-prod' },
    el('section', { class: 'detail-panel' }, el('h3', {}, `${s.icone} Production ${s.nom.toLowerCase()}`),
      kv('État', ETATS[etat] || etat), kv('Coût', `${usd(total, 3)} · ${(d.calls || []).length} appel(s) payant(s)`),
      kv('Créée le', quand(p.created_at)), kv('Dernière activité', quand(p.updated_at)),
      reglages ? kv('Réglages', reglages) : null,
      livrables.length ? el('div', {}, el('h4', {}, 'Livrables'), livrables.map(([k, v]) => kv(k, /^https?:\/\//.test(String(v)) ? el('a', { href: String(v), target: '_blank', rel: 'noopener' }, 'Ouvrir') : String(v)))) : null,
      p.note ? el('p', { class: 'field-note' }, p.note) : null),
    el('section', { class: 'detail-panel' }, el('h3', {}, 'Coût par fournisseur'),
      (d.by_provider || []).length ? (d.by_provider || []).map((x) => kv(x.provider, `${usd(x.usd, 3)} · ${x.calls} appel(s)`)) : el('p', { class: 'muted' }, 'Aucun appel payant pour ce service.')),
    el('section', { class: 'detail-panel' }, el('h3', {}, 'Journal de la production'),
      el('div', { class: 'journal-defile', tabindex: '0', role: 'region', 'aria-label': 'Journal de la production' }, [...(d.alerts || []).map((a) => ({ at: a.created_at, t: `Alerte ${a.code} · ${a.message}`, n: 'error' })),
        ...(d.steps || []).map((x) => ({ at: x.started_at, t: `${x.step} · ${ETAPE[x.status] || x.status}${x.error_code ? ' · ' + x.error_code : ''}${x.duration_ms ? ` · ${Math.round(x.duration_ms / 1000)} s` : ''}`, n: x.status === 'failed' ? 'error' : 'info' })),
        ...(d.calls || []).map((c) => ({ at: c.created_at, t: `${c.provider} ${c.model} (${c.step}) · ${c.state}${c.cost_usd != null ? ' · ' + usd(c.cost_usd, 3) : ''}`, n: 'info' }))]
        .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 80)
        .map((x) => el('div', { class: 'step-row' }, el('span', { class: 'step-num' }, x.n === 'error' ? '!' : '·'), el('div', {}, el('div', { class: 'step-title' }, x.t), el('div', { class: 'step-desc' }, quand(x.at)))))
        .concat(!(d.steps || []).length && !(d.calls || []).length && !(d.alerts || []).length ? [el('p', { class: 'muted' }, 'Rien pour le moment.')] : [])))));
}
