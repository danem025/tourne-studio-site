// Page « Coûts » en onglets : Total payé, Abonnements, Paiements, Consommation, Coûts par livre, Suivi détaillé (ancienne page).
// « Total payé » répond à « combien j'ai payé en tout » : toujours tous les services, seulement de l'argent réellement sorti.
// Lit tourne_spend_overview (admin) et écrit via tourne_payment_save / _delete et tourne_subscription_save.
// Aucune clé de fournisseur ici : les relevés (minutes GitHub, crédit ElevenLabs) sont faits chaque heure par le moteur.
// Tout texte est inséré via textContent (jamais innerHTML).
import { montrerCouts } from './couts-suivi.js?v=20261212-1';
import { repartirCommun } from './service.js?v=20261231-1';

const ONGLETS = [['total', 'Total payé'], ['abonnements', 'Abonnements'], ['verse', 'Paiements'], ['resume', 'Consommation'], ['livres', 'Coûts par livre'], ['suivi', 'Suivi détaillé']];
const TYPES = { abonnement: 'Abonnement', recharge: 'Recharge de crédit', depassement: 'Dépassement', autre: 'Autre' };
const OFFRES = { basic: 'Basic', basic_plus: 'Basic+', pro: 'Pro' };
const ETATS = { succeeded: 'Publié', published: 'Publié', failed: 'Échec', running: 'En cours', queued: 'En file', waiting: 'En attente', prototype: 'Essai', requested: 'Demandé', planning: 'Plan en cours', plan_ready: 'Plan à valider', approved: 'Plan validé', paused: 'En pause', cancelled: 'Annulé' };
const MEMO = 'tourne-couts-onglet-2';

const usd = (n, max = 2) => (n == null || n === '' ? '—' : Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: max }));
const nb = (n) => (n == null ? '—' : Math.round(Number(n)).toLocaleString('fr-FR'));
const jour = (s) => (s ? new Date(s.length === 10 ? s + 'T12:00:00Z' : s).toLocaleDateString('fr-FR', { dateStyle: 'medium' }) : '—');
const quand = (s) => (s ? new Date(s).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'jamais');
const mo = (b) => `${(Number(b) / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} Mo`;
const aujourdhui = () => new Date().toISOString().slice(0, 10);

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}
const carte = (titre, ...c) => el('section', { class: 'cs-carte' }, titre ? el('h2', {}, titre) : null, ...c);
const muet = (t) => el('p', { class: 'cs-muet' }, t);
function tableau(entetes, lignes, pied) {
  return el('div', { class: 'cs-defile' }, el('table', { class: 'cs-table' },
    el('thead', {}, el('tr', {}, entetes.map((h) => el('th', {}, h)))),
    el('tbody', {}, lignes.map((l) => el('tr', {}, l.map((c, i) => el('td', { 'data-label': entetes[i] }, c))))),
    pied ? el('tfoot', {}, el('tr', {}, pied.map((c, i) => el('td', { 'data-label': entetes[i] }, c)))) : null));
}
function jauge(utilise, limite, texte) {
  const p = limite > 0 ? Math.min(100, (100 * utilise) / limite) : 0;
  const niveau = p >= 90 ? 'danger' : p >= 70 ? 'alerte' : 'ok';
  return el('div', { class: 'cs-barre-ligne' }, el('div', { class: 'cs-piste', role: 'img', 'aria-label': `${Math.round(p)} %` },
    el('div', { class: `cs-jauge cs-${niveau}`, style: `width:${Math.max(p, utilise > 0 ? 1 : 0)}%` })), el('small', { class: 'cs-muet' }, texte));
}
const tuile = (titre, valeur, ...notes) => el('div', { class: 'cs-tuile' }, el('span', { class: 'cs-tuile-titre' }, titre), el('strong', { class: 'cs-tuile-valeur' }, valeur), ...notes.filter(Boolean).map((n) => el('small', { class: 'cs-muet' }, n)));

// ------------------------------------------------------------------ calculs (purs, testés)
export const SERVICES = [['tout', 'Tout'], ['audio', 'Livre audio'], ['video', 'Livre animé'], ['commun', 'Commun'], ['outils', 'Outils']];
const serviceDe = (d, provider) => ((d.subscriptions || []).find((s) => s.provider === provider) || {}).service || 'audio';
// Garde seulement les fournisseurs du service choisi (abonnements, paiements, conso) ; les livres gardent leur part.
export function filtrer(d, service) {
  if (!service || service === 'tout') return { ...d, service: 'tout' };
  const garde = (p) => serviceDe(d, p) === service;
  const livre = (b) => {
    const video = Number(b.video_usd || 0); const total = Number(b.total_usd || 0);
    const audio = b.audio_usd != null ? Number(b.audio_usd) : total - video;
    return { ...b, total_usd: service === 'video' ? video : service === 'audio' ? audio : 0 };
  };
  return { ...d, service, subscriptions: (d.subscriptions || []).filter((s) => garde(s.provider)),
    payments: (d.payments || []).filter((p) => garde(p.provider)), engine_usage: (d.engine_usage || []).filter((u) => garde(u.provider)),
    books: ['commun', 'outils'].includes(service) ? [] : (d.books || []).map(livre).filter((b) => service !== 'video' || Number(b.total_usd) > 0 || b.video_state) };
}

const ROLES = { openai: 'API : lecture des pages, films', anthropic: 'API : qui parle', elevenlabs: 'Voix et sons', fal: 'Essais vidéo IA',
  github: 'Machines du moteur', supabase: 'Base et fichiers', chatgpt: 'Outil de travail', claude: 'Outil de travail' };
const dateUTC = (a, m, j) => { const fin = new Date(Date.UTC(a, m + 1, 0)).getUTCDate(); return new Date(Date.UTC(a, m, Math.min(j, fin))).toISOString().slice(0, 10); };

// Tout l'argent sorti, tous services confondus : par fournisseur et par type, par mois, et ce qui va être prélevé. Pur, testé.
export function bilan(d, auj = aujourdhui()) {
  const subs = d.subscriptions || [];
  const sub = Object.fromEntries(subs.map((s) => [s.provider, s]));
  const tous = (d.payments || []).map((p) => ({ ...p, paid_on: String(p.paid_on), montant: Number(p.amount_usd) || 0 }));
  const payes = tous.filter((p) => p.paid_on <= auj);
  const f = {}; const mois = {};
  for (const p of payes) {
    const x = (f[p.provider] ||= { provider: p.provider, label: sub[p.provider]?.label || p.provider, role: ROLES[p.provider] || '', abonnement: 0, credit: 0, autre: 0, total: 0, mois: {} });
    const m = p.paid_on.slice(0, 7);
    x[p.kind === 'abonnement' ? 'abonnement' : p.kind === 'recharge' ? 'credit' : 'autre'] += p.montant;
    x.total += p.montant; x.mois[m] = (x.mois[m] || 0) + p.montant; mois[m] = (mois[m] || 0) + p.montant;
  }
  const fournisseurs = Object.values(f).sort((a, b) => b.total - a.total);
  const somme = (k) => fournisseurs.reduce((t, x) => t + x[k], 0);
  // À venir : paiements datés dans le futur, puis prochain renouvellement de chaque abonnement payant.
  const aVenir = tous.filter((p) => p.paid_on > auj).map((p) => ({ date: p.paid_on, label: sub[p.provider]?.label || p.provider, montant: p.montant, note: p.note || '' }));
  for (const s of subs) {
    if (!s.active || !(Number(s.monthly_usd) > 0) || !s.billing_day) continue;
    const [a, m] = [Number(auj.slice(0, 4)), Number(auj.slice(5, 7)) - 1];
    let date = dateUTC(a, m, s.billing_day);
    if (date <= auj) date = dateUTC(a, m + 1, s.billing_day);
    if (!tous.some((p) => p.provider === s.provider && p.kind === 'abonnement' && p.paid_on > auj)) aVenir.push({ date, label: s.label, montant: Number(s.monthly_usd), note: 'Abonnement mensuel' });
  }
  aVenir.sort((a, b) => a.date.localeCompare(b.date));
  return { total: somme('total'), abonnement: somme('abonnement'), credit: somme('credit'), autre: somme('autre'), fournisseurs, mois,
    depuis: payes.length ? payes.reduce((a, p) => (p.paid_on < a ? p.paid_on : a), payes[0].paid_on) : null,
    fixe: subs.filter((s) => s.active).reduce((t, s) => t + (Number(s.monthly_usd) || 0), 0), aVenir, totalAVenir: aVenir.reduce((t, x) => t + x.montant, 0),
    manquants: subs.filter((s) => s.active && s.monthly_usd == null).map((s) => s.label),
    gratuits: subs.filter((s) => s.active && Number(s.monthly_usd) === 0 && s.monthly_usd != null && !f[s.provider]).map((s) => s.label) };
}

// Coût complet de chaque service ce mois : abonnements propres + appels payants mesurés + part du commun.
// Commun = abonnements « commun » actifs + dépassement GitHub ; réparti au prorata des appels payants du mois
// (règle expliquée dans le Wiki ; mois sans appel : tout sur le Livre audio). Pur, testé.
export function comparer(d, auj = aujourdhui()) {
  const c = calculer({ ...d, service: 'tout' }, auj);
  const su = d.service_usage || {};
  const subs = (d.subscriptions || []).filter((s) => s.active);
  const fixe = (k) => subs.filter((s) => (s.service || 'audio') === k).reduce((t, s) => t + (Number(s.monthly_usd) || 0), 0);
  // Repli si la base n'a pas encore la conso par service : par fournisseur.
  const appels = (k) => (su[k] ? Number(su[k].month_usd || 0)
    : (d.engine_usage || []).filter((u) => serviceDe(d, u.provider) === k).reduce((t, u) => t + Number(u.month_usd || 0), 0));
  const commun = fixe('commun') + (c.gh.depassement || 0);
  const directs = { audio: appels('audio'), video: appels('video') };
  const part = repartirCommun(commun, directs);
  const prod = d.productions || {};
  const ligne = (k) => {
    const total = fixe(k) + directs[k] + part[k];
    const p = prod[k] || {};
    return { service: k, fixe: fixe(k), appels: directs[k], commun: part[k], total, productions: Number(p.total || 0),
      publiees: Number(p.succeeded || 0), duMois: Number(p.month || 0), depuisDebut: su[k] ? Number(su[k].all_usd || 0) : null,
      parProduction: Number(p.month || 0) > 0 ? total / Number(p.month) : null };
  };
  return { audio: ligne('audio'), video: ligne('video'), commun, partVideo: part.partVideo, partAudio: part.partAudio };
}

export function carteComparaison(d, service) {
  const k = comparer(d);
  const cols = [['audio', 'Livre audio'], ['video', 'Livre animé']].filter(([s]) => service === 'tout' || service === s || service === 'commun');
  const pct = (x) => `${Math.round(x * 100)} %`;
  const L = (lib, f) => [lib, ...cols.map(([s]) => f(k[s]))];
  return carte(service === 'tout' || service === 'commun' ? 'Comparer les services (ce mois)' : 'Coût complet du service (ce mois)',
    tableau(['', ...cols.map(([, n]) => n)], [
      L('Abonnements propres', (x) => usd(x.fixe)),
      L('Appels payants (moteur)', (x) => usd(x.appels, 3)),
      L('Part du commun', (x) => `${usd(x.commun)} (${pct(x.service === 'video' ? k.partVideo : k.partAudio)})`),
      L('Coût complet', (x) => el('strong', {}, usd(x.total))),
      L('Productions démarrées ce mois', (x) => nb(x.duMois)),
      L('Coût complet par production du mois', (x) => (x.parProduction == null ? '—' : usd(x.parProduction))),
      L('Productions au total (publiées)', (x) => `${nb(x.productions)} (${nb(x.publiees)})`),
      L('Appels payants depuis le début', (x) => (x.depuisDebut == null ? '—' : usd(x.depuisDebut, 3))),
    ]),
    muet(`Commun ce mois (GitHub, Supabase et autres services partagés) : ${usd(k.commun)}. Règle : réparti au prorata des appels payants de chaque service ce mois-ci ; un mois sans appel, tout va au Livre audio. Détail dans le Wiki.`));
}

export function calculer(d, auj = aujourdhui()) {
  const mois = (d.month_start || auj.slice(0, 8) + '01').slice(0, 7);
  const subs = d.subscriptions || [];
  const sub = Object.fromEntries(subs.map((s) => [s.provider, s]));
  const pay = (d.payments || []).filter((p) => String(p.paid_on) <= auj);   // daté dans le futur = à venir, pas encore payé
  const usage = Object.fromEntries((d.engine_usage || []).map((u) => [u.provider, u]));
  const verse = {}; const verseMois = {};
  for (const p of pay) {
    verse[p.provider] = (verse[p.provider] || 0) + Number(p.amount_usd);
    if (String(p.paid_on).slice(0, 7) === mois) verseMois[p.provider] = (verseMois[p.provider] || 0) + Number(p.amount_usd);
  }
  const gh = (d.usage || {}).github || null;
  const ghSub = sub.github || {};
  const ghMinutes = gh && gh.period_start && gh.period_start.slice(0, 7) === mois ? Number(gh.minutes) || 0 : null;
  const ghInclus = Number(ghSub.included_units) || 0;
  const ghDepassement = ghMinutes == null ? null : Math.max(0, ghMinutes - ghInclus) * (Number(ghSub.overage_usd_per_unit) || 0);
  // Fin de mois projetée au rythme actuel (jours écoulés depuis le 1er, UTC).
  const jourDuMois = Math.max(1, Number(auj.slice(8, 10)));
  const joursMois = new Date(Date.UTC(Number(auj.slice(0, 4)), Number(auj.slice(5, 7)), 0)).getUTCDate();
  const ghProjection = ghMinutes == null ? null : Math.round((ghMinutes / jourDuMois) * joursMois);
  const ghDepassementProjete = ghProjection == null ? null : Math.max(0, ghProjection - ghInclus) * (Number(ghSub.overage_usd_per_unit) || 0);
  const fixe = subs.filter((s) => s.active).reduce((t, s) => t + (Number(s.monthly_usd) || 0), 0);
  const prixInconnus = subs.filter((s) => s.active && s.monthly_usd == null).map((s) => s.label);
  const usageMois = Object.values(usage).reduce((t, u) => t + Number(u.month_usd || 0), 0);
  const el11 = (d.usage || {}).elevenlabs || null;
  const elMoteur = d.elevenlabs_engine || {};
  const elevenlabs = el11 && el11.limit ? { utilise: el11.used, limite: el11.limit, reset: el11.reset_at, offre: el11.tier, releve: el11.checked_at }
    : elMoteur.limit ? { utilise: elMoteur.limit - elMoteur.remaining, limite: elMoteur.limit, reset: elMoteur.reset_at, offre: null, releve: elMoteur.checked_at } : null;
  const livres = (d.books || []).filter((b) => Number(b.total_usd) > 0 || (d.service !== 'video' && ['succeeded', 'published'].includes(b.state)));
  const publies = livres.filter((b) => ['succeeded', 'published'].includes(b.state));
  const totalLivres = livres.reduce((t, b) => t + Number(b.total_usd || 0), 0);
  const moyennePublie = publies.length ? publies.reduce((t, b) => t + Number(b.total_usd || 0), 0) / publies.length : null;
  return {
    mois, sub, verse, verseMois, totalVerse: Object.values(verse).reduce((a, b) => a + b, 0),
    totalVerseMois: Object.values(verseMois).reduce((a, b) => a + b, 0), usage, fixe, prixInconnus, usageMois,
    gh: { releve: gh, minutes: ghMinutes, inclus: ghInclus, depassement: ghDepassement, projection: ghProjection, depassementProjete: ghDepassementProjete },
    estimeMois: fixe + usageMois + (ghDepassement || 0), elevenlabs, livres, publies, totalLivres, moyennePublie,
    supabase: d.supabase || {},
  };
}

// ------------------------------------------------------------------ onglets
const nomMois = (m) => new Date(m + '-15T12:00:00Z').toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
function ongletTotal(d, allerA) {
  const b = bilan(d);
  const fort = (t) => el('strong', {}, t); const ou = (n) => (n ? usd(n) : '—');
  const lien = (k, t) => el('button', { type: 'button', class: 'cs-lien-bouton cs-lien-neutre', onclick: () => allerA(k) }, t);
  const tousMois = Object.keys(b.mois).sort(); const mois = tousMois.slice(-6); const avant = tousMois.slice(0, -6);
  const avantDe = (o) => avant.reduce((t, m) => t + (o[m] || 0), 0);
  const nom = (x) => el('span', { class: 'cs-nom' }, fort(x.label), x.role ? el('small', { class: 'cs-muet' }, x.role) : null);
  return [
    el('div', { class: 'cs-tuiles cs-kpis' },
      tuile('Payé en tout', usd(b.total), b.depuis ? `Depuis le ${jour(b.depuis)}, tous services confondus` : 'Aucun paiement noté',
        b.manquants.length ? `Sans : ${b.manquants.join(', ')}` : null),
      tuile('Abonnements, par mois', usd(b.fixe), b.manquants.length ? `Sans : ${b.manquants.join(', ')}` : 'Ce qui repart chaque mois'),
      tuile('À venir', usd(b.totalAVenir), b.aVenir.length ? `Prochain prélèvement : ${jour(b.aVenir[0].date)}` : 'Rien de prévu')),
    b.manquants.length ? el('div', { class: 'cs-etat cs-etat-alerte', role: 'note' }, el('span', {}, `Pas encore compté : ${b.manquants.join(', ')}. Le prix est à renseigner.`), lien('abonnements', 'Renseigner le prix')) : null,
    carte('Où est parti l’argent', b.fournisseurs.length ? tableau(['Fournisseur', 'Abonnement', 'Crédits achetés', 'Dépassement', 'Total payé'],
      b.fournisseurs.map((x) => [nom(x), ou(x.abonnement), ou(x.credit), ou(x.autre), fort(usd(x.total))]),
      [fort('Total'), fort(usd(b.abonnement)), fort(usd(b.credit)), fort(usd(b.autre)), fort(usd(b.total))]) : muet('Aucun paiement noté.'),
      b.gratuits.length ? muet(`Gratuit pour l’instant : ${b.gratuits.join(', ')}.`) : null),
    tousMois.length ? carte('Mois par mois', tableau(['Fournisseur', ...(avant.length ? ['Avant'] : []), ...mois.map(nomMois), 'Total'],
      b.fournisseurs.map((x) => [x.label, ...(avant.length ? [ou(avantDe(x.mois))] : []), ...mois.map((m) => ou(x.mois[m])), fort(usd(x.total))]),
      [fort('Total'), ...(avant.length ? [fort(usd(avantDe(b.mois)))] : []), ...mois.map((m) => fort(usd(b.mois[m]))), fort(usd(b.total))])) : null,
    b.aVenir.length ? carte('Prochains prélèvements', tableau(['Date', 'Fournisseur', 'Montant', 'Note'], b.aVenir.map((x) => [jour(x.date), x.label, fort(usd(x.montant)), x.note]))) : null,
    el('p', { class: 'cs-muet' }, 'Les abonnements et la facture GitHub se notent seuls. Une recharge de crédit se note dans ', lien('verse', 'Paiements'), '.')].filter(Boolean);
}
function ongletResume(d, c) {
  const k = el('div', { class: 'cs-tuiles cs-kpis' },
    tuile('Consommé ce mois (estimé)', usd(c.estimeMois), 'Pas de l’argent en plus : les API puisent dans les crédits déjà payés.', `Abonnements ${usd(c.fixe)} + conso ${usd(c.usageMois)}` + (c.gh.depassement ? ` + GitHub ${usd(c.gh.depassement)}` : ''),
      c.prixInconnus.length ? `Prix à renseigner : ${c.prixInconnus.join(', ')}` : null),
    tuile('Coût moyen d’un livre publié', usd(c.moyennePublie, 3), `${c.publies.length} livre(s) publié(s) par le moteur`));
  const lignes = [];
  // GitHub
  const g = c.gh; const gs = c.sub.github || {};
  if (c.sub.github) lignes.push(carte('GitHub Actions',
    g.minutes == null ? muet('Pas encore de relevé ce mois-ci (le moteur relève toutes les heures, quand GitHub Actions tourne).')
      : [jauge(g.minutes, g.inclus, `${nb(g.minutes)} minutes utilisées sur ${nb(g.inclus)} incluses ce mois (${g.releve.complete === false ? 'relevé en cours de rattrapage' : 'relevé ' + quand(g.releve.checked_at)}).`),
        el('p', {}, g.depassement > 0 ? `Dépassement : ${usd(g.depassement)} à ce jour.` : `Pas de dépassement à ce jour.`,
          g.projection != null ? ` Au rythme actuel : ~${nb(g.projection)} minutes en fin de mois` + (g.depassementProjete > 0 ? `, soit ~${usd(g.depassementProjete)} de dépassement.` : '.') : ''),
        topWorkflows(g.releve)],
    muet(`Mesure de ce dépôt (moteur). Les autres dépôts privés du compte consomment le même quota. ${gs.overage_usd_per_unit ? 'Au-delà : ' + usd(gs.overage_usd_per_unit, 3) + ' la minute.' : ''}`),
    el('a', { href: 'https://github.com/settings/billing', target: '_blank', rel: 'noopener noreferrer' }, 'Facture GitHub officielle')));
  // ElevenLabs
  const e = c.elevenlabs;
  if (c.sub.elevenlabs) lignes.push(carte('ElevenLabs (voix)',
    e ? [jauge(e.utilise, e.limite, `${nb(e.utilise)} caractères utilisés sur ${nb(e.limite)} ce mois${e.offre ? ` (offre ${e.offre})` : ''}. Reste ${nb(e.limite - e.utilise)}.`),
      muet(`Remise à zéro : ${jour(e.reset)}. Relevé ${quand(e.releve)}. Environ 2 500 caractères par livre.`)]
      : muet('Pas encore de relevé.'),
    muet(`Coût voix compté par le moteur ce mois : ${usd(c.usage.elevenlabs?.month_usd, 3)} (part du forfait, pas une facture en plus).`)));
  // API prépayées (OpenAI, Anthropic…) : conso mesurée par le moteur + argent versé.
  const API = { openai: ['OpenAI (lecture des pages)', 'https://platform.openai.com/settings/organization/billing/overview'],
    anthropic: ['Anthropic (Claude)', 'https://console.anthropic.com/settings/billing'],
    fal: ['fal.ai (vidéo IA : Kling, Seedance)', 'https://fal.ai/dashboard/billing'] };
  for (const [p, [titre, lien]] of Object.entries(API)) {
    if (!c.sub[p]) continue;
    const u = c.usage[p];
    lignes.push(carte(titre,
      el('p', {}, u ? `Ce mois : ${usd(u.month_usd, 3)} (${nb(u.month_calls || 0)} appels). Depuis le début : ${usd(u.all_usd, 3)}.` : 'Pas encore utilisé par le moteur.'),
      muet(`Versé au total : ${usd(c.verse[p] || 0)}` + '. Crédit prépayé : noter chaque recharge dans « Paiements ».'),
      el('a', { href: lien, target: '_blank', rel: 'noopener noreferrer' }, 'Solde chez le fournisseur')));
  }
  // Supabase
  const s = c.supabase; const lim = Number(c.sub.supabase?.included_units) || 1024;
  if (c.sub.supabase) lignes.push(carte('Supabase (base et fichiers)',
    s.storage_bytes != null ? jauge(Number(s.storage_bytes) / 1048576, lim, `Fichiers : ${mo(s.storage_bytes)} sur ${nb(lim)} Mo (${nb(s.storage_files)} fichiers).`) : null,
    s.db_bytes != null ? jauge(Number(s.db_bytes) / 1048576, 500, `Base : ${mo(s.db_bytes)} sur 500 Mo.`) : null,
    muet(c.sub.supabase?.plan === 'Gratuit' ? 'Plan gratuit. Au-delà de 1 Go de fichiers, il faudra le plan Pro (25 $ par mois).' : `Plan ${c.sub.supabase?.plan || '—'}.`)));
  return [k, d.service === 'outils' ? null : carteComparaison(d.brut || d, d.service), lignes.length ? el('div', { class: 'cs-grille' }, lignes) : muet('Rien de mesuré ici : voir « Total payé ».')].filter(Boolean);
}

function topWorkflows(r) {
  const l = Object.entries((r && r.by_workflow) || {}).slice(0, 5);
  if (!l.length) return null;
  return el('details', {}, el('summary', {}, 'Ce qui consomme le plus de minutes'), tableau(['Workflow', 'Minutes'], l.map(([n, m]) => [n, nb(m)])));
}

function ongletAbonnements(d, c, ctx) {
  const blocs = (d.subscriptions || []).map((s) => {
    const conso = s.provider === 'github' ? (c.gh.minutes == null ? '—' : `${nb(c.gh.minutes)} / ${nb(s.included_units)} min`)
      : s.provider === 'elevenlabs' ? (c.elevenlabs ? `${nb(c.elevenlabs.utilise)} / ${nb(c.elevenlabs.limite)} car.` : '—')
      : s.provider === 'supabase' ? (c.supabase.storage_bytes != null ? `${mo(c.supabase.storage_bytes)} / ${nb(s.included_units)} Mo` : '—')
      : c.usage[s.provider] ? `${usd(c.usage[s.provider].month_usd, 3)} ce mois` : '—';
    const f = el('form', { class: 'cs-form', 'aria-label': `Modifier ${s.label}` });
    const champ = (nom, lib, val, type = 'text', extra = {}) => el('label', {}, lib, el('input', { name: nom, type, value: val ?? '', ...extra }));
    f.append(champ('plan', 'Offre', s.plan), champ('monthly_usd', 'Prix par mois ($)', s.monthly_usd, 'number', { step: '0.01', min: '0', placeholder: 'à renseigner' }),
      champ('billing_day', 'Jour de renouvellement', s.billing_day, 'number', { min: '1', max: '31' }),
      champ('included_units', `Inclus (${s.unit_label || 'unités'})`, s.included_units, 'number', { min: '0', step: 'any' }),
      champ('overage', 'Prix au-delà, par unité ($)', s.overage_usd_per_unit, 'number', { min: '0', step: 'any' }),
      champ('notes', 'Notes', s.notes),
      el('label', {}, 'Service', el('select', { name: 'service' }, SERVICES.filter(([k]) => k !== 'tout').map(([k, n]) => el('option', { value: k, selected: (s.service || 'audio') === k }, n)))),
      el('label', { class: 'cs-case' }, el('input', { type: 'checkbox', name: 'active', checked: s.active }), 'Abonnement actif'),
      el('button', { type: 'submit', class: 'cs-bouton cs-principal' }, 'Enregistrer'), el('span', { class: 'cs-msg', role: 'status' }));
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const v = new FormData(f); const msg = f.querySelector('.cs-msg'); msg.textContent = 'Enregistrement…';
      const num = (x) => (String(x ?? '').trim() === '' ? null : Number(x));
      const { error } = await ctx.supabase.rpc('tourne_subscription_save', { p_provider: s.provider, p_plan: v.get('plan'), p_monthly_usd: num(v.get('monthly_usd')),
        p_billing_day: num(v.get('billing_day')), p_included_units: num(v.get('included_units')), p_overage_usd_per_unit: num(v.get('overage')),
        p_notes: v.get('notes'), p_active: v.get('active') === 'on', p_label: s.label });
      if (error) { msg.textContent = 'Non enregistré : ' + (error.message || 'erreur'); return; }
      if (v.get('service') !== (s.service || 'audio')) {
        const r = await ctx.supabase.rpc('tourne_subscription_service', { p_provider: s.provider, p_service: v.get('service') });
        if (r.error) { msg.textContent = 'Service non enregistré : ' + (r.error.message || 'erreur'); return; }
      }
      msg.textContent = 'Enregistré.'; ctx.recharger();
    });
    return el('section', { class: 'cs-carte' }, el('div', { class: 'cs-abo-tete' }, el('h2', {}, s.label, ' ', el('span', { class: 'cs-etiquette' }, (SERVICES.find(([k]) => k === (s.service || 'audio')) || [])[1] || '')), el('strong', {}, s.monthly_usd == null ? 'Prix à renseigner' : `${usd(s.monthly_usd)} / mois`)),
      el('dl', { class: 'cs-dl' }, el('dt', {}, 'Offre'), el('dd', {}, s.plan || '—'), el('dt', {}, 'Renouvellement'), el('dd', {}, s.billing_day ? `le ${s.billing_day} de chaque mois` : '—'),
        el('dt', {}, 'Conso du mois'), el('dd', {}, conso), el('dt', {}, 'Versé ce mois'), el('dd', {}, usd(c.verseMois[s.provider] || 0)),
        el('dt', {}, 'Versé au total'), el('dd', {}, usd(c.verse[s.provider] || 0))),
      s.notes ? muet(s.notes) : null, el('details', {}, el('summary', {}, 'Modifier'), f));
  });
  return [muet(`Abonnements fixes actifs : ${usd(c.fixe)} par mois.` + (c.prixInconnus.length ? ` Prix à renseigner : ${c.prixInconnus.join(', ')}.` : '')), el('div', { class: 'cs-grille' }, blocs)];
}

function ongletVerse(d, c, ctx) {
  const fournisseurs = (d.subscriptions || []).map((s) => [s.provider, s.label]);
  const f = el('form', { class: 'cs-form cs-form-ligne', 'aria-label': 'Noter un paiement' },
    el('label', {}, 'Date', el('input', { name: 'paid_on', type: 'date', value: aujourdhui(), required: true })),
    el('label', {}, 'Fournisseur', el('select', { name: 'provider' }, fournisseurs.map(([v, n]) => el('option', { value: v }, n)), el('option', { value: 'autre' }, 'Autre'))),
    el('label', {}, 'Type', el('select', { name: 'kind' }, Object.entries(TYPES).map(([v, n]) => el('option', { value: v }, n)))),
    el('label', {}, 'Montant ($)', el('input', { name: 'amount', type: 'number', step: '0.01', min: '0', required: true })),
    el('label', {}, 'Note', el('input', { name: 'note', type: 'text', maxlength: '300', placeholder: 'ex. limite GitHub relevée' })),
    el('button', { type: 'submit', class: 'cs-bouton cs-principal' }, 'Ajouter'), el('span', { class: 'cs-msg', role: 'status' }));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const v = new FormData(f); const msg = f.querySelector('.cs-msg'); msg.textContent = 'Enregistrement…';
    const { error } = await ctx.supabase.rpc('tourne_payment_save', { p_id: null, p_paid_on: v.get('paid_on'), p_provider: v.get('provider'), p_kind: v.get('kind'),
      p_amount_usd: Number(v.get('amount')), p_note: v.get('note') || '' });
    if (error) { msg.textContent = 'Non enregistré : ' + (error.message || 'erreur'); return; }
    ctx.recharger();
  });
  const nom = Object.fromEntries(fournisseurs);
  const lignes = (d.payments || []).map((p) => {
    const sup = el('button', { type: 'button', class: 'cs-lien-bouton', 'aria-label': `Supprimer le paiement du ${jour(p.paid_on)}` }, 'Supprimer');
    sup.addEventListener('click', async () => {
      if (sup.dataset.confirme !== '1') { sup.dataset.confirme = '1'; sup.textContent = 'Confirmer ?'; return; }
      const { error } = await ctx.supabase.rpc('tourne_payment_delete', { p_id: p.id });
      if (error) { sup.textContent = 'Erreur'; return; } ctx.recharger();
    });
    return [jour(p.paid_on) + (String(p.paid_on) > aujourdhui() ? ' (à venir)' : ''), nom[p.provider] || p.provider, TYPES[p.kind] || p.kind, el('strong', {}, usd(p.amount_usd)), p.note || '', sup];
  });
  const parFournisseur = Object.entries(c.verse).sort((a, b) => b[1] - a[1]);
  return [carte('Noter un paiement', muet('Tout ce que vous payez : abonnement, recharge de crédit, dépassement GitHub… Le total se met à jour tout de suite.'), f),
    el('div', { class: 'cs-tuiles cs-kpis' }, tuile('Total versé', usd(c.totalVerse), `Ce mois : ${usd(c.totalVerseMois)}`),
      parFournisseur.map(([p, t]) => tuile(nom[p] || p, usd(t), `Ce mois : ${usd(c.verseMois[p] || 0)}`))),
    carte('Historique des paiements', lignes.length ? tableau(['Date', 'Fournisseur', 'Type', 'Montant', 'Note', ''], lignes) : muet('Aucun paiement noté pour l’instant.'))];
}

function ongletLivres(d, c) {
  const l = c.livres;
  return [el('div', { class: 'cs-tuiles cs-kpis' }, tuile('Livres', nb(l.length), `${c.publies.length} publié(s)`), tuile('Coût total des livres', usd(c.totalLivres, 3)),
    tuile('Moyenne par livre publié', usd(c.moyennePublie, 3), d.service === 'video' ? 'Livre animé seul' : d.service === 'audio' ? 'Livre audio seul' : 'Livre audio + livre animé')),
  carte('Coût de chaque livre (moteur)', l.length ? tableau(['Livre', 'Ajouté le', 'Offre', 'État audio', 'Voix', 'Lecture', 'Qui parle', 'Livre animé', 'Total'],
    l.map((b) => [b.title + (b.private ? ' (privé)' : ''), jour(b.created_at), OFFRES[b.offer] || b.offer, ETATS[b.state] || b.state, usd(b.elevenlabs_usd, 3), usd(b.openai_usd, 3), usd(b.anthropic_usd || 0, 3), usd(b.video_usd || 0, 3) + (b.video_state ? ` · ${ETATS[b.video_state] || b.video_state}` : ''), el('strong', {}, usd(b.total_usd, 3))]),
    [el('strong', {}, 'Total'), '', '', '', '', '', '', '', el('strong', {}, usd(c.totalLivres, 3))]) : muet('Aucun livre traité par le moteur.'),
  muet('La voix est comptée au prix des caractères du forfait ElevenLabs : c’est une part de l’abonnement, pas une facture en plus. Les livres supprimés lors du ménage n’apparaissent plus ici mais restent dans les totaux du mois.'))];
}

export async function montrerCoutsOnglets(racine, { supabase, service: choisi } = {}) {
  racine.classList.add('cs-page');
  let actif = new URLSearchParams(location.search).get('onglet') || (() => { try { return localStorage.getItem(MEMO); } catch { return null; } })() || 'total';
  if (!ONGLETS.some(([k]) => k === actif)) actif = 'total';
  const nav = el('div', { class: 'cs-onglets', role: 'tablist', 'aria-label': 'Sections des coûts' });
  const filtre = el('div', { class: 'cs-filtre', role: 'group', 'aria-label': 'Service' });
  let service = choisi || 'tout';   // part toujours du choix global du Studio (Tout / Audio / Vidéo) ; « Commun » se choisit ici
  if (!SERVICES.some(([k]) => k === service)) service = 'tout';
  const corps = el('div', { class: 'cs-contenu cs-onglet-corps', role: 'tabpanel' });
  const page = el('div', { class: 'cs-contenu' },
    el('header', { class: 'page-heading' }, el('div', {}, el('h1', {}, 'Coûts'), el('p', { class: 'muted' }, 'Ce que vous payez, ce que vous consommez, ce que coûte chaque livre. En dollars US.'))), nav, filtre);
  racine.replaceChildren(page, corps);
  let donnees = null;
  const ctx = { supabase, recharger: async () => { donnees = null; await afficher(); } };
  async function afficher() {
    try { localStorage.setItem(MEMO, actif); } catch { /* navigation privée */ }
    nav.replaceChildren(...ONGLETS.map(([k, n]) => {
      const b = el('button', { type: 'button', role: 'tab', class: 'cs-onglet', 'aria-selected': String(k === actif), id: `cs-onglet-${k}` }, n);
      b.addEventListener('click', () => { actif = k; afficher(); });
      return b;
    }));
    corps.setAttribute('aria-labelledby', `cs-onglet-${actif}`);
    filtre.replaceChildren(el('span', { class: 'cs-muet' }, 'Service'), ...SERVICES.map(([k, n]) => {
      const b = el('button', { type: 'button', class: 'cs-bouton cs-puce', 'aria-pressed': String(k === service) }, n);
      b.addEventListener('click', () => { service = k; afficher(); });
      return b;
    }));
    filtre.hidden = actif === 'suivi' || actif === 'total';
    if (actif === 'suivi') { corps.replaceChildren(); await montrerCouts(corps, { supabase }); corps.classList.remove('cs-page'); return; }
    if (!donnees) {
      corps.replaceChildren(muet('Chargement…'));
      try { const { data, error } = await supabase.rpc('tourne_spend_overview'); donnees = error ? { erreur: error.message || 'erreur' } : data || { erreur: 'not_authorized' }; }
      catch { donnees = { erreur: 'Service injoignable' }; }
    }
    if (donnees.erreur) {
      corps.replaceChildren(carte('Coûts', muet(/not_authorized|null/.test(donnees.erreur) ? 'Accès réservé à l’administrateur.' : /function|does not exist|PGRST/.test(donnees.erreur) ? 'Mise à jour du moteur en attente : cet onglet s’activera tout seul. L’onglet « Suivi détaillé » reste disponible.' : 'Information indisponible pour le moment.')));
      return;
    }
    const vues = { ...filtrer(donnees, service), brut: donnees };
    const c = calculer(vues);
    // Le formulaire de paiement propose toujours tous les fournisseurs.
    const allerA = (k) => { actif = k; afficher(); };
    const vue = actif === 'total' ? ongletTotal(donnees, allerA) : actif === 'abonnements' ? ongletAbonnements(vues, c, ctx) : actif === 'verse' ? ongletVerse({ ...vues, subscriptions: donnees.subscriptions }, c, ctx) : actif === 'livres' ? ongletLivres(vues, c) : ongletResume(vues, c);
    corps.replaceChildren(...[vue].flat());
  }
  await afficher();
}
