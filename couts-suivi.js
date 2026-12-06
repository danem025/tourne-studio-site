// Page « Coûts & suivi » : sans dépendance, lit UNIQUEMENT via des RPC en lecture seule avec la session admin du CMS.
// Usage : import { montrerCouts } from './couts-suivi.js'; montrerCouts(document.querySelector('#view-couts'), { supabase });
// `supabase` doit seulement fournir `.rpc(nom, args) -> Promise<{data, error}>`. Tout texte est inséré via textContent (jamais innerHTML).
const NOMS = { elevenlabs_voice: 'Voix ElevenLabs', elevenlabs_scribe: 'Contrôle Scribe', openai_visual: 'Contrôle visuel OpenAI', openai_metadata: 'Fiches OpenAI' };
const RAISONS = { failed_stages_per_hour: 'Trop d’étapes en échec en 1 h', cost_24h: 'Coût sur 24 h dépassé', active_runs: 'Trop de traitements en cours', guardrails_missing: 'Réglage de sécurité absent', autre: 'Autre raison' };
const PLATEFORMES = [
  { cle: 'elevenlabs', nom: 'ElevenLabs (voix et contrôle audio)', services: ['elevenlabs_voice', 'elevenlabs_scribe'] },
  { cle: 'openai', nom: 'OpenAI (contrôle visuel et fiches)', services: ['openai_visual', 'openai_metadata'] },
];
const PLAFONDS = {
  max_cost_per_book_usd: { titre: 'Coût maximum par livre', aide: 'Si un livre en cours dépasse ce montant, le pilote automatique se coupe.', unite: 'usd' },
  max_cost_24h_usd: { titre: 'Coût maximum sur 24 heures', aide: 'Total de toutes les dépenses des dernières 24 h, tous livres confondus.', unite: 'usd' },
  max_active_runs: { titre: 'Traitements en même temps', aide: 'Nombre maximum de livres traités en parallèle.', unite: 'nb' },
  max_failed_stages_per_hour: { titre: 'Échecs par heure', aide: 'Au-delà de ce nombre d’étapes en échec en 1 h, le pilote automatique se coupe.', unite: 'nb' },
};
const PERIODES = [['ce_mois', 'Ce mois'], ['mois_dernier', 'Mois dernier'], ['3_mois', '3 derniers mois'], ['6_mois', '6 derniers mois']];
const UNITES = { month: 'par mois', '24h': 'sur 24 h', book: 'par livre', lot: 'par lot', asset: 'par fichier' };
const SERVICES_PLAFOND = { ...NOMS, global: 'TOUS les services (mandat du lot de test)', autopilot_breaker: 'Coupe-circuit (tous services, 24 h)' };
const CLASSES = { speech_qa: 'Contrôle de la parole', tts: 'Voix', package: 'Assemblage', visual_qa: 'Contrôle visuel', metadata: 'Fiche du livre', ocr: 'Lecture du texte', intake: 'Réception', page_extract: 'Pages', pdf_audit: 'Contrôle du fichier', page_map: 'Carte des pages', editorial_gate: 'Relecture', audio_assembly: 'Audio', reader_qa: 'Lecteur', release: 'Mise en ligne', publish: 'Publication', smoke: 'Test final', autopilot: 'Pilote automatique', autre: 'Autre', sans_code: 'Sans code' };

const ALERTES = { intake_failed: 'Réception du livre en échec', stage_failed_unrecovered: 'Étape en échec non récupérée', outbox_dead: 'Événement de relance mort', stage_stalled: 'Étape bloquée trop longtemps', stage_pending_no_outbox: 'Étape en attente sans relance', circuit_breaker_tripped: 'Pilote automatique coupé' };

const usd = (n) => (n == null ? '—' : Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 }));
const jourFr = (s) => (s ? new Date(s).toLocaleDateString('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' }) : '—');
const dateFr = (s) => (s ? new Date(s).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const duree = (s) => { s = Number(s) || 0; const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m ? `${m} min ${s % 60} s` : `${s} s`; };
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') n.className = v; else if (k.startsWith('style')) n.style.cssText = v; else n.setAttribute(k, v); }
  for (const k of kids.flat()) if (k != null) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}
const svgEl = (tag, attrs = {}) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const premierDuMois = (d) => d.slice(0, 8) + '01';

async function rpc(supabase, nom, args) {
  try { const { data, error } = await supabase.rpc(nom, args || {}); if (error) return { erreur: true, message: error.message || 'Erreur' }; return { data }; }
  catch (e) { return { erreur: true, message: 'Service injoignable' }; }
}

function carte(titre, ...contenu) { return el('section', { class: 'cs-carte' }, el('h2', {}, titre), ...contenu); }
function replie(titre, ...contenu) { return el('details', { class: 'cs-carte cs-replie' }, el('summary', {}, titre), ...contenu); }
function indispo(titre, r) { return carte(titre, el('p', { class: 'cs-muet' }, r.message && /not_authorized/.test(r.message) ? 'Accès réservé à l’administrateur.' : 'Information indisponible pour le moment.')); }
function vide(msg) { return el('p', { class: 'cs-muet' }, msg); }
function tableau(entetes, lignes) {
  const t = el('table', { class: 'cs-table' }, el('thead', {}, el('tr', {}, entetes.map((h) => el('th', {}, h)))),
    el('tbody', {}, lignes.map((l) => el('tr', {}, l.map((c, i) => el('td', { 'data-label': entetes[i] }, c))))));
  return el('div', { class: 'cs-defile' }, t);
}

function barres(services) {
  const box = el('div', { class: 'cs-barres' });
  for (const s of services) {
    const plafond = s.month_cap_usd == null ? null : Number(s.month_cap_usd); // 0 $ est un plafond DÉFINI, null = non déclaré
    const defini = plafond !== null;
    const charge = Number(s.month_charged_usd) + Number(s.month_reserved_usd);
    const pct = !defini ? 0 : plafond === 0 ? (charge > 0 ? 100 : 0) : Math.min(100, (charge / plafond) * 100);
    const niveau = !defini ? 'inconnu' : pct >= 90 ? 'danger' : pct >= 70 ? 'alerte' : 'ok';
    const inconnus = Number(s.month_charged_unknown_requests) || 0; const attente = Number(s.month_charged_pending_requests) || 0;
    box.append(el('div', { class: 'cs-barre-ligne' },
      el('div', { class: 'cs-barre-titre' }, el('strong', {}, NOMS[s.service_key] || 'Service'), el('span', {}, defini ? `${usd(charge)} sur ${usd(plafond)}` : `${usd(charge)} (plafond non déclaré)`)),
      el('div', { class: 'cs-piste', role: 'img', 'aria-label': defini ? `${Math.round(pct)} % du plafond` : 'Plafond non déclaré' }, el('div', { class: `cs-jauge cs-${niveau}`, style: `width:${defini ? Math.max(pct, charge > 0 ? 1 : 0) : 0}%` })),
      el('small', { class: 'cs-muet' }, `Facturé connu + réservé. Estimé ce mois : ${usd(s.month_estimated_usd)}.`),
      inconnus ? el('small', { class: 'cs-partiel' }, `PARTIEL : ${inconnus} montant(s) facturé(s) inconnu(s), non compté(s) dans cette barre.`) : null,
      attente ? el('small', { class: 'cs-muet' }, `${attente} requête(s) en attente de règlement.`) : null));
  }
  return box;
}

function vingtQuatre(o) {
  const h = o.last_24h || {};
  const l = [el('li', {}, `Estimé (voix) : ${usd(h.voice_estimated_usd)}`), el('li', {}, `Facturé connu : ${usd(h.charged_known_usd)}`), el('li', {}, `Réservé : ${usd(h.reserved_usd)}`),
    el('li', {}, h.charged_unknown_requests ? `Montants facturés inconnus : ${h.charged_unknown_requests} requête(s), non comptées ci-dessus` : 'Montants facturés inconnus : aucun'), el('li', {}, `En attente de règlement : ${h.charged_pending_requests || 0} requête(s)`)];
  return el('div', { class: 'cs-24h' }, el('strong', {}, 'Sur les 24 dernières heures (composantes séparées, à ne pas additionner)'), el('ul', {}, l),
    el('p', { class: 'cs-muet' }, `Base du coupe-circuit : ${usd(h.breaker_basis_usd)}` + (o.breaker_cost_24h_cap_usd != null ? ` sur un plafond de ${usd(o.breaker_cost_24h_cap_usd)} (tous services).` : '.')));
}

// ---- Périodes (toutes en UTC, calculées sur la date du jour : le mois change tout seul le 1er) ----
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`; // m = 1..12
const finDeMois = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function ajouterMois(y, m, delta) { const t = y * 12 + (m - 1) + delta; return [Math.floor(t / 12), (t % 12) + 1]; }
const nomMois = (y, m) => new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
function plage(choix, auj) {
  const y = Number(auj.slice(0, 4)), m = Number(auj.slice(5, 7)), j = Number(auj.slice(8, 10));
  let n = 1, ym = [y, m], fin = auj, etiquette;
  if (choix === 'ce_mois') etiquette = `Ce mois (${nomMois(y, m)})`;
  else if (choix === 'mois_dernier') { ym = ajouterMois(y, m, -1); fin = iso(ym[0], ym[1], finDeMois(ym[0], ym[1])); etiquette = `Mois dernier (${nomMois(ym[0], ym[1])})`; }
  else if (choix === '3_mois') { n = 3; ym = ajouterMois(y, m, -2); etiquette = '3 derniers mois (mois en cours inclus)'; }
  else if (choix === '6_mois') { n = 6; ym = ajouterMois(y, m, -5); etiquette = '6 derniers mois (mois en cours inclus)'; }
  else { const mm = /^(\d{4})-(\d{2})$/.exec(choix); ym = [Number(mm[1]), Number(mm[2])]; const ec = ym[0] === y && ym[1] === m; fin = ec ? auj : iso(ym[0], ym[1], finDeMois(ym[0], ym[1])); etiquette = nomMois(ym[0], ym[1]); }
  const debut = iso(ym[0], ym[1], 1);
  // Période de comparaison : même durée, juste avant (même nombre de jours écoulés dans le mois si le mois est en cours).
  const pym = ajouterMois(ym[0], ym[1], -n);
  const finY = Number(fin.slice(0, 4)), finM = Number(fin.slice(5, 7)), finJ = Number(fin.slice(8, 10));
  const pfin = ajouterMois(finY, finM, -n);
  const complet = finJ === finDeMois(finY, finM);
  const prec = { debut: iso(pym[0], pym[1], 1), fin: iso(pfin[0], pfin[1], complet ? finDeMois(pfin[0], pfin[1]) : Math.min(finJ, finDeMois(pfin[0], pfin[1]))) };
  return { debut, fin, prec, etiquette, granularite: n > 1 ? 'month' : 'day', mois: n };
}
function moisProposes(auj) { const y = Number(auj.slice(0, 4)), m = Number(auj.slice(5, 7)); const l = []; for (let i = 0; i < 12; i++) { const [yy, mm] = ajouterMois(y, m, -i); l.push([`${yy}-${pad(mm)}`, nomMois(yy, mm)]); } return l; }

// ---- Totaux ----
function totaux(rows, services) {
  const t = { requetes: 0, estime: 0, reserve: 0, facture: 0, inconnus: 0, attente: 0, echecs: 0 };
  for (const r of rows) if (!services || services.includes(r.service_key)) {
    t.requetes += r.requests; t.estime += Number(r.estimated_usd); t.reserve += Number(r.reserved_usd); t.facture += Number(r.charged_usd);
    t.inconnus += Number(r.charged_unknown_requests) || 0; t.attente += Number(r.charged_pending_requests) || 0; t.echecs += r.failed_requests;
  }
  t.total = t.facture + t.reserve; return t;
}
const pct = (a, b) => (b > 0 ? `${Math.round((100 * a) / b)} %` : '—');
function evolution(actuel, avant) {
  if (!(avant > 0)) return actuel > 0 ? 'Nouveau (rien sur la période précédente)' : 'Stable à 0 $';
  const d = ((actuel - avant) / avant) * 100; return `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d))} % par rapport à la période précédente (${usd(avant)})`;
}
function tuile(titre, valeur, ...notes) { return el('div', { class: 'cs-tuile' }, el('span', { class: 'cs-tuile-titre' }, titre), el('strong', { class: 'cs-tuile-valeur' }, valeur), ...notes.map((n) => el('small', { class: 'cs-muet' }, n))); }

function courbe(lignes, plg) {
  const buckets = [];
  if (plg.granularite === 'day') for (let d = new Date(plg.debut + 'T00:00:00Z'); d <= new Date(plg.fin + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) buckets.push(d.toISOString().slice(0, 10));
  else { let [y, m] = [Number(plg.debut.slice(0, 4)), Number(plg.debut.slice(5, 7))]; const [fy, fm] = [Number(plg.fin.slice(0, 4)), Number(plg.fin.slice(5, 7))]; while (y < fy || (y === fy && m <= fm)) { buckets.push(`${y}-${pad(m)}`); [y, m] = ajouterMois(y, m, 1); } }
  const par = Object.fromEntries(buckets.map((j) => [j, 0]));
  for (const r of lignes) if (par[r.period] != null) par[r.period] += Number(r.charged_usd) + Number(r.reserved_usd);
  const vals = buckets.map((j) => par[j]); const max = Math.max(...vals, 0.0001);
  const W = 320, H = 130, g = 34, b = 18, n = Math.max(buckets.length, 1);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'cs-courbe', role: 'img', 'aria-label': plg.granularite === 'day' ? 'Facturé connu plus réservé, par jour' : 'Facturé connu plus réservé, par mois' });
  const bw = (W - g) / n;
  vals.forEach((v, i) => { const h = ((H - b - 8) * v) / max; const c = svgEl('rect', { x: g + i * bw + 1, y: H - b - h, width: Math.max(bw - 2, 1), height: Math.max(h, v > 0 ? 1 : 0), class: 'cs-colonne' }); const ti = svgEl('title'); ti.textContent = `${buckets[i]} : ${usd(v)}`; c.append(ti); svg.append(c); });
  const t = (x, y, s, anc) => { const e = svgEl('text', { x, y, class: 'cs-axe', 'text-anchor': anc }); e.textContent = s; svg.append(e); };
  t(g - 3, 12, usd(max), 'end'); t(g - 3, H - b, '0', 'end'); t(g, H - 3, buckets[0].slice(plg.granularite === 'day' ? 5 : 0), 'start'); t(W, H - 3, buckets[buckets.length - 1].slice(plg.granularite === 'day' ? 5 : 0), 'end');
  return svg;
}

function carteLimites(lim, ov) {
  if (lim.erreur) return indispo('Plafonds en vigueur', lim);
  const d = lim.data;
  if (d.guardrails_missing) return carte('Plafonds en vigueur', el('p', { class: 'cs-bandeau', role: 'alert' }, 'Aucun plafond de sécurité n’est défini : le pilote automatique ne doit pas tourner.'));
  const liste = el('div', { class: 'cs-plafonds' });
  for (const [cle, valeur] of Object.entries(d.caps)) {
    const def = PLAFONDS[cle] || { titre: cle, aide: 'Plafond ajouté récemment (pas encore expliqué sur cette page).', unite: 'nb' };
    const cap = Number(valeur); const util = Number((d.usage || {})[cle]) || 0; const p = cap > 0 ? Math.min(100, (util / cap) * 100) : (util > 0 ? 100 : 0);
    const niveau = p >= 90 ? 'danger' : p >= 70 ? 'alerte' : 'ok'; const f = (x) => (def.unite === 'usd' ? usd(x) : String(x));
    liste.append(el('div', { class: 'cs-barre-ligne' }, el('div', { class: 'cs-barre-titre' }, el('strong', {}, def.titre), el('span', {}, `${f(util)} utilisé sur ${f(cap)} autorisé`)),
      el('div', { class: 'cs-piste', role: 'img', 'aria-label': `${Math.round(p)} % du plafond` }, el('div', { class: `cs-jauge cs-${niveau}`, style: `width:${Math.max(p, util > 0 ? 1 : 0)}%` })), el('small', { class: 'cs-muet' }, def.aide)));
  }
  const coupe = d.breaker && d.breaker.tripped_at ? el('p', { class: 'cs-bandeau', role: 'alert' }, `Pilote automatique coupé le ${dateFr(d.breaker.tripped_at)} : ${RAISONS[d.breaker.tripped_reason] || RAISONS.autre}.`) : null;
  const pil = d.autopilot && d.autopilot.mode ? el('p', { class: 'cs-muet' }, `Pilote automatique : ${d.autopilot.mode === 'off' ? 'éteint (aucun livre armé)' : `allumé pour ${d.autopilot.armed_books} livre(s)`}.`) : null;
  return carte('Plafonds en vigueur (lus en direct dans la base)', coupe, liste, pil,
    el('p', { class: 'cs-muet' }, 'Ces valeurs viennent directement du réglage de sécurité : si un plafond change, cette page le montre sans aucune retouche. Le détail des changements est dans « Changements de plafond » plus bas.'),
    ov && !ov.erreur ? vingtQuatre(ov.data) : null);
}

function carteNonMesure() {
  return replie('Ce qui n’est pas mesuré ici',
    el('p', { class: 'cs-muet' }, 'Cette page ne compte que les services payants appelés par le pipeline (ElevenLabs, OpenAI). Ne sont PAS mesurés automatiquement, faute de source de données dans la base :'),
    el('ul', {}, el('li', {}, 'GitHub (minutes d’exécution des workflows, stockage) : dépend de l’offre du compte. ', el('a', { href: 'https://github.com/settings/billing', target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir la facturation GitHub')),
      el('li', {}, 'Supabase (base, stockage, fonctions) : ', el('a', { href: 'https://supabase.com/dashboard', target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir le tableau de bord Supabase')),
      el('li', {}, 'Hébergement du CMS : à lire chez l’hébergeur.')),
    el('p', { class: 'cs-muet' }, 'Un total « tous coûts » fiable demande de brancher ces trois sources ; c’est noté au backlog, sans rien inventer d’ici là.'));
}

export async function montrerCouts(racine, { supabase, apercu = false } = {}) {
  racine.classList.add('cs-page'); racine.replaceChildren(el('p', { class: 'cs-muet' }, 'Chargement…'));
  const etat = { periode: 'ce_mois' };
  async function dessiner() {
    const auj = aujourdhui(); const plg = plage(etat.periode, auj);
    const [ov, lim, cur, prev, ch, lv, al, sante, hum] = await Promise.all([
      rpc(supabase, 'tourne_cost_overview'),
      rpc(supabase, 'tourne_limits_overview'),
      rpc(supabase, 'tourne_cost_report', { p_from: plg.debut, p_to: plg.fin, p_granularity: plg.granularite }),
      rpc(supabase, 'tourne_cost_report', { p_from: plg.prec.debut, p_to: plg.prec.fin, p_granularity: 'month' }),
      rpc(supabase, 'tourne_budget_changes_list', { p_limit: 30 }),
      rpc(supabase, 'tourne_books_report', { p_limit: 50 }),
      rpc(supabase, 'tourne_cost_alerts', { p_limit: 10 }),
      rpc(supabase, 'tourne_pipeline_health'),
      rpc(supabase, 'tourne_human_alerts', { p_limit: 20 })]);
    const page = el('div', { class: 'cs-contenu' });
    const choix = el('select', { class: 'cs-select', 'aria-label': 'Choisir un mois précis' }, el('option', { value: '' }, 'Un mois précis…'), moisProposes(auj).map(([v, n]) => { const o = el('option', { value: v }, n); if (etat.periode === v) o.selected = true; return o; }));
    choix.addEventListener('change', () => { if (choix.value) { etat.periode = choix.value; dessiner(); } });
    const boutons = PERIODES.map(([cle, nom]) => { const b = el('button', { type: 'button', class: 'cs-bouton', 'aria-pressed': String(etat.periode === cle) }, nom); b.addEventListener('click', () => { etat.periode = cle; dessiner(); }); return b; });
    page.append(el('header', { class: 'cs-entete' }, el('div', {}, el('p', { class: 'cs-sur' }, 'SUIVI'), el('h1', {}, 'Coûts & suivi'), el('p', { class: 'cs-muet' }, 'Dépenses par plateforme, plafonds, livres terminés. Dollars US, jours en heure UTC.')),
      el('div', { class: 'cs-periodes' }, el('div', { class: 'cs-bascule', role: 'group', 'aria-label': 'Période' }, boutons), choix)));
    page.append(el('nav', { class: 'cs-liens', 'aria-label': 'Autres pages' }, el('span', { class: 'cs-muet' }, 'Aller à :'), [['overview', 'Vue d’ensemble'], ['books', 'Livres'], ['queue', 'File de traitement'], ['logs', 'Journal']].map(([v, n]) => el('a', { href: `?page=${v}`, 'data-view': v }, n))));
    const nbAl = !hum.erreur && hum.data && Array.isArray(hum.data.open) ? hum.data.open.length : 0;
    const coupe = !al.erreur && al.data.breaker_trips && al.data.breaker_trips.length > 0;
    const proche = !lim.erreur && lim.data && lim.data.caps && Object.entries(lim.data.caps).some(([k, v]) => Number(v) > 0 && (Number((lim.data.usage || {})[k]) || 0) / Number(v) >= 0.7);
    const illisible = [hum, al, lim].filter((x) => x.erreur).length;
    const etat2 = illisible ? ['inconnu', '? Indéterminé', `${illisible} contrôle(s) illisible(s) : ne pas conclure que tout va bien`] : nbAl || coupe ? ['danger', '⚠ À traiter', `${nbAl} alerte(s)${coupe ? ', pilote coupé' : ''}`] : proche ? ['alerte', '● Attention', 'un plafond est presque atteint'] : ['ok', '✓ Tout va bien', 'aucune alerte, plafonds respectés'];
    page.append(el('div', { class: `cs-etat cs-etat-${etat2[0]}`, role: 'status' }, el('strong', {}, etat2[1]), el('span', {}, etat2[2])));
    if (apercu) page.prepend(el('div', { class: 'cs-demo', role: 'note' }, 'DÉMO : données inventées, rien ne vient de la base.'));
    if (!hum.erreur && hum.data && Array.isArray(hum.data.open)) {
      page.append(hum.data.open.length
        ? el('div', { class: 'cs-bandeau', role: 'alert' }, el('strong', {}, `${hum.data.open.length} alerte(s) à traiter : `), hum.data.open.map((a) => `${ALERTES[a.kind] || 'Autre'} (depuis ${dateFr(a.first_seen_at)})`).join(' ; '), ' ', el('a', { href: '?page=logs', 'data-view': 'logs', class: 'cs-lien-bandeau' }, 'Voir le Journal'))
        : carte('Alertes', vide('Rien à traiter pour le moment.')));
    }
    if (!al.erreur && al.data.breaker_trips.length) {
      const t = al.data.breaker_trips[0];
      page.append(el('div', { class: 'cs-bandeau', role: 'alert' }, el('strong', {}, 'Le pilote automatique a été coupé. '), `${dateFr(t.at)} : ${RAISONS[t.reason] || RAISONS.autre}.`));
    }

    // Tableau de bord de la période : total + par plateforme
    let graphique = null; let detailPlateformes = null;
    if (cur.erreur) page.append(indispo('Dépenses', cur));
    else {
      const rows = cur.data.rows; const T = totaux(rows); const P = prev.erreur ? null : totaux(prev.data.rows);
      const tuiles = el('div', { class: 'cs-tuiles' }, tuile('Total dépensé', usd(T.total), 'Facturé connu + réservé', P ? evolution(T.total, P.total) : 'Comparaison indisponible',
        T.inconnus ? `PARTIEL : ${T.inconnus} montant(s) facturé(s) inconnu(s), non compté(s).` : null, T.attente ? `${T.attente} requête(s) en attente de règlement.` : null));
      for (const pf of PLATEFORMES) { const x = totaux(rows, pf.services); tuiles.append(tuile(pf.nom, usd(x.total), `${pct(x.total, T.total)} du total`, `${x.requetes} requête(s), ${x.echecs} en échec`, x.inconnus ? `PARTIEL : ${x.inconnus} inconnu(s)` : null)); }
      tuiles.classList.add('cs-kpis');
      page.append(el('h2', { class: 'cs-titre-section' }, plg.etiquette), tuiles, el('p', { class: 'cs-muet' }, `Du ${jourFr(plg.debut)} au ${jourFr(plg.fin)}. Estimé voix sur la période : ${usd(T.estime)} (prévision, non facturée).`));
      graphique = carte(plg.granularite === 'day' ? 'Dépense par jour' : 'Dépense par mois', courbe(rows, plg), el('p', { class: 'cs-muet' }, 'Facturé connu + réservé. Un montant inconnu n’est jamais compté comme zéro.'));
      const lignes = [];
      for (const pf of PLATEFORMES) {
        const x = totaux(rows, pf.services);
        lignes.push([el('strong', {}, pf.nom), x.requetes, usd(x.estime), usd(x.reserve), usd(x.facture), el('strong', {}, usd(x.total)), pct(x.total, T.total)]);
        for (const s of pf.services) { const y = totaux(rows, [s]); lignes.push(['   ' + NOMS[s], y.requetes, usd(y.estime), usd(y.reserve), usd(y.facture), usd(y.total), pct(y.total, T.total)]); }
      }
      lignes.push([el('strong', {}, 'TOTAL'), T.requetes, usd(T.estime), usd(T.reserve), usd(T.facture), el('strong', {}, usd(T.total)), '100 %']);
      detailPlateformes = replie('Détail par plateforme et par service', rows.length ? tableau(['Plateforme / service', 'Requêtes', 'Estimé', 'Réservé', 'Facturé', 'Total', 'Part'], lignes) : vide('Aucune dépense sur cette période.'),
        el('p', { class: 'cs-muet' }, 'Estimé = prévision. Réservé = montant bloqué avant l’appel. Facturé = montant réellement facturé par le service. Total = facturé + réservé.'));
    }

    page.append(el('div', { class: 'cs-grille' }, graphique, carteLimites(lim, ov)));
    if (detailPlateformes) page.append(detailPlateformes);
    // Plafonds mensuels par service : seulement s'il en existe de déclarés.
    if (!ov.erreur && ov.data.services.some((s) => s.month_cap_usd != null)) page.append(replie('Plafonds mensuels par service (mois en cours)', barres(ov.data.services)));
    page.append(ch.erreur ? indispo('Changements de plafond', ch) : replie('Changements de plafond',
      ch.data.length ? tableau(['Quand', 'Service', 'Plafond', 'Ancien', 'Nouveau', 'Qui', 'Pourquoi'],
        ch.data.map((c) => [(c.heure_connue === false ? jourFr(c.changed_at) : dateFr(c.changed_at)) + (c.date_certaine ? '' : ' (date approchée)'), SERVICES_PLAFOND[c.service_key] || 'Service', UNITES[c.period_kind] || '', usd(c.old_usd), usd(c.new_usd), c.changed_by, `${c.reason}${c.reference ? ' — ' + c.reference : ''}`])) : vide('Aucun changement enregistré.')));
    page.append(carteNonMesure());

    if (lv.erreur) page.append(indispo('Livres terminés', lv));
    else {
      page.append(replie('Lots (coût = facturé connu + réservé)', tableau(['Groupe', 'Livres', 'Terminés', 'Coût total', 'Moyenne par livre'],
        lv.data.batches.map((b) => [b.batch === 'lot_de_test' ? 'Lot de test' : 'Livres historiques', b.books, b.finished_books, usd(b.total_usd) + (b.total_is_partial ? ` (partiel : ${b.charged_unknown_requests} montant(s) inconnu(s))` : '') + (b.charged_pending_requests ? ` (dont ${b.charged_pending_requests} en attente de règlement)` : ''), usd(b.avg_usd_per_book) + (b.total_is_partial ? ' (partielle)' : '')]))));
      page.append(replie('Livres terminés', lv.data.finished_books.length ? tableau(['Livre', 'Pages', 'Étapes', 'Durée machine', 'Voix', 'Scribe', 'Visuel', 'Fiche', 'Total'],
        lv.data.finished_books.map((b) => [b.title + (b.is_test ? ' (test)' : ''), b.pages ?? '—', `${b.stages_ok}/${b.stages_total}`, duree(b.machine_seconds), usd(b.voice_usd), usd(b.scribe_usd), usd(b.visual_usd), usd(b.metadata_usd), usd(b.total_usd) + (b.charged_unknown_requests ? ` (+ ${b.charged_unknown_requests} inconnu(s))` : '') + (b.charged_pending_requests ? ` (${b.charged_pending_requests} en attente)` : '')])) : vide('Aucun livre terminé.')));
    }
    if (sante.erreur) page.append(carte('Blocages récents', el('p', { class: 'cs-muet' }, 'Non disponible avec ce compte (le rapport de santé est réservé au service). Voir la page Journal.')));
    else {
      const codes = Object.entries(sante.data.blocked_or_failed_stages_24h_by_code || {});
      page.append(replie('Blocages des dernières 24 h', codes.length ? tableau(['Type', 'Nombre'], codes.map(([k, v]) => [CLASSES[k] || 'Autre', v])) : vide('Aucun blocage.'),
        el('p', { class: 'cs-muet' }, `Étapes trop longues : ${sante.data.running_longer_than_45min} · En attente sans suite : ${sante.data.pending_without_active_outbox_30min} · Pilote : ${sante.data.autopilot_mode}`)));
    }
    racine.replaceChildren(page);
  }
  await dessiner();
}
