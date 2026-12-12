// Page « Wiki » : qui fait quoi dans la chaîne Tourne (Studio, Supabase, GitHub Actions, OpenAI, Claude, ElevenLabs…).
// Le texte et les valeurs viennent du dépôt du moteur (docs/wiki/SERVICES.md + scripts/wiki_services.py), republiés
// automatiquement à chaque fusion sur main ; ce module les lit par le RPC tourne_wiki_get (administrateurs).
// Markdown volontairement réduit (titres, paragraphes, listes, tableaux, blocs de code, `code`, **gras**, liens nus).
// Tout texte est inséré via textContent (jamais innerHTML).

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}

export const ancre = (t) => 'wiki-' + t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const cellules = (ligne) => ligne.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

// Texte → blocs : {type:'h',niveau,texte} | {type:'p',texte} | {type:'ul'|'ol',items} | {type:'table',entetes,lignes} | {type:'code',texte}
export function blocs(md) {
  const lignes = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lignes.length) {
    const l = lignes[i];
    if (!l.trim()) { i++; continue; }
    if (l.trimStart().startsWith('```')) {
      const code = [];
      for (i++; i < lignes.length && !lignes[i].trimStart().startsWith('```'); i++) code.push(lignes[i]);
      out.push({ type: 'code', texte: code.join('\n') });
      i++;
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push({ type: 'h', niveau: h[1].length, texte: h[2].trim() }); i++; continue; }
    if (l.trim().startsWith('|') && /^\s*\|?[\s:|-]+\|?\s*$/.test(lignes[i + 1] || '') && (lignes[i + 1] || '').includes('-')) {
      const entetes = cellules(l);
      const rangs = [];
      for (i += 2; i < lignes.length && lignes[i].trim().startsWith('|'); i++) rangs.push(cellules(lignes[i]));
      out.push({ type: 'table', entetes, lignes: rangs });
      continue;
    }
    const puce = /^\s*[-*]\s+/, num = /^\s*\d+\.\s+/;
    if (puce.test(l) || num.test(l)) {
      const type = puce.test(l) ? 'ul' : 'ol', motif = type === 'ul' ? puce : num, items = [];
      while (i < lignes.length && lignes[i].trim()) {
        if (motif.test(lignes[i])) items.push(lignes[i].replace(motif, ''));
        else if (/^\s+\S/.test(lignes[i]) && items.length) items[items.length - 1] += ' ' + lignes[i].trim();
        else break;
        i++;
      }
      out.push({ type, items });
      continue;
    }
    const para = [];
    while (i < lignes.length && lignes[i].trim() && !/^(#{1,4}\s|```|\s*[-*]\s|\s*\d+\.\s|\s*\|)/.test(lignes[i])) para.push(lignes[i].trim()), i++;
    if (!para.length) { para.push(l.trim()); i++; }
    out.push({ type: 'p', texte: para.join(' ') });
  }
  return out;
}

// Texte d'une ligne → morceaux : {t:'texte'|'code'|'gras'|'lien', v}
export function morceaux(texte) {
  const out = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|(https?:\/\/[^\s)<>]+[^\s)<>.,;:])/g;
  let pos = 0, m;
  while ((m = re.exec(texte))) {
    if (m.index > pos) out.push({ t: 'texte', v: texte.slice(pos, m.index) });
    out.push(m[1] != null ? { t: 'code', v: m[1] } : m[2] != null ? { t: 'gras', v: m[2] } : { t: 'lien', v: m[3] });
    pos = re.lastIndex;
  }
  if (pos < texte.length) out.push({ t: 'texte', v: texte.slice(pos) });
  return out;
}

const enLigne = (texte) => morceaux(texte).map((m) => m.t === 'code' ? el('code', {}, m.v) : m.t === 'gras' ? el('strong', {}, m.v)
  : m.t === 'lien' ? el('a', { href: m.v, target: '_blank', rel: 'noopener' }, m.v) : document.createTextNode(m.v));

export function rendre(b) {
  if (b.type === 'h') return el(`h${Math.min(4, b.niveau + 1)}`, { id: ancre(b.texte) }, enLigne(b.texte));
  if (b.type === 'p') return el('p', {}, enLigne(b.texte));
  if (b.type === 'code') return el('pre', { class: 'wiki-schema' }, el('code', {}, b.texte));
  if (b.type === 'ul' || b.type === 'ol') return el(b.type, {}, b.items.map((t) => el('li', {}, enLigne(t))));
  if (b.type === 'table') return el('div', { class: 'wiki-defile' }, el('table', { class: 'wiki-table' },
    el('thead', {}, el('tr', {}, b.entetes.map((h) => el('th', {}, enLigne(h))))),
    el('tbody', {}, b.lignes.map((l) => el('tr', {}, l.map((c, i) => el('td', { 'data-label': b.entetes[i] || '' }, enLigne(c))))))));
  return null;
}

const quand = (s) => (s ? new Date(s).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

function valeursDuCode(f, manque, problemes) {
  const t = (entetes, lignes) => rendre({ type: 'table', entetes, lignes });
  return el('section', { class: 'wiki-carte', id: 'wiki-lu-dans-le-code' },
    el('h2', {}, 'Lu dans le code'),
    el('p', { class: 'wiki-muet' }, 'Recalculé à chaque fusion sur main, directement depuis le code du moteur. Si une valeur ici contredit le texte au-dessus, c’est cette valeur qui fait foi.'),
    problemes?.length ? el('p', { class: 'wiki-alerte' }, 'Services à déclarer : ', problemes.join(' · ')) : null,
    manque?.length ? el('p', { class: 'wiki-alerte' }, 'Le texte n’est pas à jour : il ne cite pas encore ', manque.map((m, i) => [i ? ', ' : '', el('code', {}, m.replace(/`/g, ''))]), '.') : null,
    el('h3', {}, 'Modèles utilisés'),
    t(['Rôle', 'Fournisseur', 'Modèle'], (f.models || []).map((m) => [m.role, m.provider, '`' + (m.value || 'aucun') + '`'])),
    el('h3', {}, 'Étapes d’un livre, dans l’ordre'),
    el('ol', { class: 'wiki-etapes' }, (f.steps || []).map((s) => el('li', {}, el('code', {}, s)))),
    el('h3', {}, 'Réglages'),
    t(['Réglage', 'Valeur'], [...(f.settings || []).map((s) => [s.label, '`' + s.value + '`']), ['Offres disponibles', (f.offers || []).map((o) => '`' + o + '`').join(' ')]]),
    (f.services || []).length ? [el('h3', {}, 'Services déclarés (registre)'),
      t(['Service', 'Domaine', 'Rôle', 'Page Coûts'], f.services.map((s) => [s.nom, s.domaine, s.role || '—', s.couts ? '`' + s.couts + '`' : 'Gratuit : ' + (s.gratuit || '—')]))] : null,
    el('h3', {}, 'Workflows GitHub Actions'),
    t(['Fichier', 'Nom', 'Déclenché par'], (f.workflows || []).map((w) => ['`' + w.file + '`', w.name, (w.triggers || []).join(', ') || '—'])));
}

export async function montrerWiki(racine, { supabase }) {
  racine.classList.add('wiki-page');
  racine.replaceChildren(el('p', { class: 'wiki-muet' }, 'Chargement…'));
  let doc = null, erreur = null;
  try { const { data, error } = await supabase.rpc('tourne_wiki_get'); if (error) erreur = error.message || 'erreur'; else doc = data; }
  catch { erreur = 'Service injoignable'; }
  const entete = el('div', { class: 'page-heading' }, el('div', {}, el('p', { class: 'eyebrow' }, 'DOCUMENTATION'), el('h1', {}, 'Wiki : qui fait quoi'),
    el('p', { class: 'muted' }, doc ? `Mis à jour automatiquement · publié le ${quand(doc.published_at)}${doc.commit ? ` · version ${doc.commit}` : ''}` : 'Tous les services de la chaîne, du PDF déposé au livre publié.')));
  if (!doc) {
    racine.replaceChildren(entete, el('div', { class: 'wiki-carte' }, el('p', {}, erreur ? `Wiki indisponible pour le moment (${erreur}).` : 'Le Wiki n’a pas encore été publié. Il apparaîtra après la prochaine fusion du moteur (ou dans l’heure).')));
    return;
  }
  const b = blocs(doc.markdown);
  const titres = b.filter((x) => x.type === 'h' && x.niveau === 2);
  const corps = b.filter((x, i) => !(i === 0 && x.type === 'h' && x.niveau === 1)).map(rendre);
  const sommaire = el('nav', { class: 'wiki-sommaire', 'aria-label': 'Sommaire' }, el('strong', {}, 'Sommaire'),
    el('ul', {}, [...titres.map((h) => el('li', {}, el('a', { href: '#' + ancre(h.texte) }, h.texte))), el('li', {}, el('a', { href: '#wiki-lu-dans-le-code' }, 'Lu dans le code'))]));
  sommaire.addEventListener('click', (ev) => { const a = ev.target.closest('a'); if (!a) return; ev.preventDefault(); racine.querySelector(a.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth' }); });
  racine.replaceChildren(entete, el('div', { class: 'wiki-grille' }, sommaire,
    el('div', { class: 'wiki-colonne' }, el('article', { class: 'wiki-carte wiki-texte' }, corps), valeursDuCode(doc.facts || {}, doc.doc_missing, doc.backoffice_problems))));
}
