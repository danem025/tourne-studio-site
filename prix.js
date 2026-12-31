// Prix de vente PAR PAGE, coût direct et marge. Studio seulement : la page du client (client.html) n'importe jamais ce
// fichier et la base ne donne la grille (RPC tourne_prices) qu'à l'administrateur. Aucun montant n'est écrit ici.
// Calculs purs testés : node tests/prix.test.mjs. Tout texte est inséré via textContent.
import { el } from './service.js?v=20261231-1';
import { champsOffre, lireOffre, erreurOffre } from './offres.js?v=20261231-1';

const MIN_MESURE = 3;   // en dessous de 3 livres terminés avec les mêmes options, on garde l'estimation
const eur = (n, max = 2) => Number(n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: max });
const usd = (n, max = 2) => Number(n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: max });

// Pages facturées en vidéo : l'extrait demandé, sinon tout le livre.
export function pagesVideo(video, pages) {
  if (video?.etendue !== 'extrait') return pages;
  return video.page_from && video.page_to >= video.page_from ? video.page_to - video.page_from + 1 : 0;
}

// Coût direct par page de la voix et des sons : mesuré sur les livres terminés avec les mêmes options, sinon estimé.
export function coutAudio(grille, o) {
  const m = (grille.audio_measured || []).find((x) => x.voice_mode === o.voice_mode && !!x.with_ambience === !!o.with_ambience && !!x.with_effects === !!o.with_effects);
  if (m && Number(m.books) >= MIN_MESURE) return { usd: Number(m.usd_per_page), mesure: Number(m.books) };
  const c = (id) => Number(grille.items.find((i) => i.id === id)?.cost_usd || 0);
  return { mesure: 0, usd: c('audio.base') + (o.voice_mode === 'multi' ? c('audio.multi') : 0) + (o.with_music ? c('audio.music') : 0)
    + (o.with_ambience ? c('audio.ambience') : 0) + (o.with_effects ? c('audio.effects') : 0) };
}

// offre : résultat de lireOffre. voixFaite : la voix existe déjà (demande de vidéo sur un livre audio), elle ne coûte plus rien.
export function calculerPrix(grille, offre, pages, { voixFaite = false } = {}) {
  if (!grille?.items?.length) return null;
  const n = Math.max(0, Number(pages) || 0);
  const item = (id) => grille.items.find((i) => i.id === id);
  const lignes = []; let cout = 0;
  const ajouter = (id, p) => { const i = item(id); if (i) lignes.push({ id, label: i.label, unite: Number(i.price_eur), pages: p, total: Number(i.price_eur) * p, provisoire: !!i.provisional }); };
  if (offre.audio) {
    ajouter('audio.base', n);
    if (offre.voice_mode === 'multi') ajouter('audio.multi', n);
    if (offre.with_music) ajouter('audio.music', n);
    if (offre.with_ambience) ajouter('audio.ambience', n);
    if (offre.with_effects) ajouter('audio.effects', n);
  }
  const voix = coutAudio(grille, offre);
  if ((offre.audio || offre.video) && !voixFaite) cout += voix.usd * n;
  if (offre.video) {
    const nv = pagesVideo(offre.video, n);
    ajouter('video.base', nv);
    if (offre.video.mouvement === 'vivant') ajouter('video.vivant', nv);
    if (!offre.audio && !voixFaite && offre.voice_mode === 'multi') ajouter('audio.multi', n);
    const m = grille.video_measured;
    cout += nv * (m && Number(m.books) >= MIN_MESURE ? Number(m.usd_per_page) : lignes.filter((l) => l.id.startsWith('video.')).reduce((t, l) => t + Number(item(l.id).cost_usd), 0));
  }
  const prix = lignes.reduce((t, l) => t + l.total, 0);
  const coutEur = cout / (Number(grille.usd_per_eur) || 1);
  return { lignes, pages: n, prix, parPage: lignes.reduce((t, l) => t + l.unite, 0), coutUsd: cout, coutEur, marge: prix - coutEur,
    margePct: prix > 0 ? (100 * (prix - coutEur)) / prix : null, provisoire: lignes.some((l) => l.provisoire), mesure: voix.mesure };
}

// Bloc « prix, coût, marge » : au dépôt, à la demande, dans la fiche d'un livre et dans le simulateur.
export function carteDevis(grille, offre, pages, { titre = 'Prix de vente', note = '', voixFaite = false } = {}) {
  const c = calculerPrix(grille, offre, pages, { voixFaite });
  if (!c || !c.lignes.length) return el('div', { class: 'devis' }, el('p', { class: 'muted' }, c ? 'Choisissez au moins un service pour voir le prix.' : 'Grille de prix indisponible pour le moment.'));
  const chiffre = (t, v, d) => el('div', { class: 'devis-chiffre' }, el('span', {}, t), el('strong', {}, v), d ? el('small', {}, d) : null);
  return el('div', { class: 'devis', 'aria-live': 'polite' },
    el('div', { class: 'devis-tete' }, el('strong', {}, titre), el('span', { class: 'devis-prive', title: 'Aucune page client ne montre ces montants.' }, 'Visible par toi seul')),
    el('div', { class: 'devis-chiffres' },
      c.pages ? chiffre('Prix', eur(c.prix), `${eur(c.parPage)} par page`) : chiffre('Prix par page', eur(c.parPage), 'nombre de pages inconnu'),
      c.pages ? chiffre('Coût direct', eur(c.coutEur), usd(c.coutUsd)) : null,
      c.pages ? chiffre('Marge brute', eur(c.marge), c.margePct == null ? '' : `${Math.round(c.margePct)} %, avant abonnements et temps passé`) : null),
    el('details', { class: 'devis-detail' }, el('summary', {}, 'Détail'),
      el('ul', {}, c.lignes.map((l) => el('li', {}, el('span', {}, `${l.label} · ${eur(l.unite)} × ${l.pages} pages`), el('b', {}, eur(l.total)))))),
    note ? el('p', { class: 'devis-note' }, note) : null,
    c.provisoire ? el('p', { class: 'devis-note' }, 'Prix provisoires, à fixer dans la page Prix.') : null);
}

// ------------------------------------------------------------------ page « Prix »
export async function montrerPrix(racine, { supabase, notify, surChange }) {
  if (!racine.childElementCount) racine.replaceChildren(el('p', { class: 'muted' }, 'Chargement…'));
  let grille = null;
  try { const r = await supabase.rpc('tourne_prices'); grille = r.error ? null : r.data; } catch { grille = null; }
  const entete = el('div', { class: 'page-heading' }, el('div', {}, el('h1', {}, 'Prix'),
    el('p', { class: 'muted' }, 'Ce que tu factures, par page. Visible par toi seul : aucun client ne voit cette page ni ces montants.')));
  if (!grille?.items) {
    racine.replaceChildren(entete, el('div', { class: 'panel empty-state' }, el('h3', {}, 'Grille indisponible'), el('p', {}, 'Elle arrive avec la prochaine mise à jour de la base.')));
    return;
  }
  surChange?.(grille);

  // Simulateur
  const pages = el('input', { type: 'number', min: 1, max: 9999, value: 32, inputmode: 'numeric', id: 'prix-pages' });
  const form = el('form', { class: 'prix-form' }, el('label', { class: 'prix-pages', for: 'prix-pages' }, 'Nombre de pages du livre', pages), champsOffre({ audio: true, video: {} }));
  form.querySelector('select[name="book_kind"]')?.closest('fieldset')?.remove();
  form.addEventListener('submit', (ev) => ev.preventDefault());
  const resultat = el('div', { class: 'prix-resultat' });
  const simuler = () => { const o = lireOffre(form); const e = erreurOffre(o, Number(pages.value)); resultat.replaceChildren(e ? el('div', { class: 'devis' }, el('p', { class: 'muted' }, e)) : carteDevis(grille, o, Number(pages.value), { titre: 'Ce livre' })); };
  form.addEventListener('input', simuler); form.addEventListener('change', simuler);

  // Grille
  const ligne = (i) => {
    const n = (name, value, label, step) => el('input', { type: 'number', name, min: 0, step, value: Number(value), 'aria-label': `${label} : ${i.label}` });
    const prix = n('price', i.price_eur, 'Prix par page en euros', '0.01'); const cout = n('cost', i.cost_usd, 'Coût estimé par page en dollars', 'any');
    const prov = el('input', { type: 'checkbox', checked: i.provisional, 'aria-label': `Provisoire : ${i.label}` });
    const marge = el('td', { 'data-label': 'Marge' });
    const calc = () => { const p = Number(prix.value); const m = p - Number(cout.value) / Number(grille.usd_per_eur); marge.textContent = p > 0 ? `${eur(m)} · ${Math.round((100 * m) / p)} %` : '—'; };
    const enregistrer = async () => {
      if (prix.value === '' || cout.value === '' || !prix.validity.valid || !cout.validity.valid) { notify?.('Montant non valable.'); return; }
      const r = await supabase.rpc('tourne_price_save', { p_id: i.id, p_price_eur: Number(prix.value), p_cost_usd: Number(cout.value), p_provisional: prov.checked });
      if (r.error) { notify?.(`Prix non enregistré : ${r.error.message}`); return; }
      Object.assign(i, { price_eur: Number(prix.value), cost_usd: Number(cout.value), provisional: prov.checked });
      calc(); simuler(); surChange?.(grille); notify?.('Prix enregistré.');
    };
    [prix, cout, prov].forEach((x) => x.addEventListener('change', enregistrer)); calc();
    return el('tr', {}, el('td', { 'data-label': 'Service' }, el('strong', {}, i.id.endsWith('.base') ? i.label : `+ ${i.label}`)),
      el('td', { 'data-label': 'Prix par page' }, el('span', { class: 'prix-champ' }, prix, '€')), el('td', { 'data-label': 'Coût estimé' }, el('span', { class: 'prix-champ' }, cout, '$')),
      marge, el('td', { 'data-label': 'Provisoire' }, prov));
  };
  const table = (service) => el('div', { class: 'table-wrap' }, el('table', { class: 'prix-table' },
    el('thead', {}, el('tr', {}, ['Service', 'Prix par page', 'Coût estimé', 'Marge', 'Provisoire'].map((t) => el('th', {}, t)))),
    el('tbody', {}, grille.items.filter((i) => i.service === service).map(ligne))));
  const taux = el('input', { type: 'number', min: '0.5', max: 3, step: '0.01', value: Number(grille.usd_per_eur), id: 'prix-taux' });
  taux.addEventListener('change', async () => {
    if (!taux.value || !taux.validity.valid) { notify?.('Taux non valable.'); return; }
    const r = await supabase.rpc('tourne_price_rate_save', { p_usd_per_eur: Number(taux.value) });
    if (r.error) { notify?.(`Taux non enregistré : ${r.error.message}`); return; }
    notify?.('Taux enregistré.'); montrerPrix(racine, { supabase, notify, surChange });
  });
  const mesures = (grille.audio_measured || []).filter((m) => Number(m.books) >= MIN_MESURE);
  racine.replaceChildren(entete,
    el('div', { class: 'prix-split' },
      el('section', { class: 'detail-panel' }, el('h2', {}, 'Simulateur'), form),
      el('div', { class: 'prix-colonne' }, resultat)),
    el('section', { class: 'detail-panel prix-grille' }, el('h2', {}, 'Grille par page'),
      el('p', { class: 'muted' }, 'Change un montant : il est enregistré aussitôt et s’applique partout. Les lignes « + » s’ajoutent au prix de base.'),
      el('h3', {}, 'Livre audio'), table('audio'), el('h3', {}, 'Livre animé'), table('video'),
      el('label', { class: 'prix-taux', for: 'prix-taux' }, '1 € =', taux, '$'),
      el('p', { class: 'field-note' }, `Coût direct : ce que les IA facturent, hors abonnements (page Coûts). ${mesures.length
        ? `Pour l’audio, le calcul prend le coût mesuré sur les livres terminés avec les mêmes options quand il y en a au moins ${MIN_MESURE} ; sinon l’estimation de la grille.`
        : 'Les coûts mesurés remplaceront ces estimations dès que 3 livres auront été terminés avec les mêmes options.'} Page = page du livre papier : une double page compte pour deux.`)));
  simuler();
}
