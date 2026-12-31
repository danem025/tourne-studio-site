// Accueil et liste des livres : calculs purs (testés : node tests/accueil.test.mjs).
//   - aTraiter : ce qui demande l'attention de l'administrateur, du plus urgent au moins urgent ;
//   - FILTRES / filtrerLivres : les filtres de la page Livres (état, client, recherche).
// Aucun accès au DOM ni à la base ici.

// Code d'échec du moteur → phrase courte.
export function raisonEchec(code) {
  code = String(code || '');
  if (code === 'no_narratable_text') return 'aucun texte à lire dans ce PDF';
  if (code.startsWith('pdf_unreadable') || code === 'pdf_has_no_pages') return 'PDF illisible';
  if (code === 'elevenlabs_plan_too_small') return 'livre plus long que le forfait de voix mensuel';
  if (code.startsWith('budget_')) return 'plafond de 10 $ par livre atteint (coupe-circuit)';
  if (code === 'too_many_doubtful_pages') return 'trop de pages illisibles';
  return code ? `échec (${code.slice(0, 60)})` : 'échec';
}

const jourMois = (s) => new Date(s).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

// Liste « À traiter ». books : lignes de la table books ; queue : résultat de tourne_engine_queue (ou null).
// Retourne [{ niveau: 'urgent'|'attention'|'info', titre, detail, bookId?, page? }].
// productions : résultat de tourne_productions (plans de film à valider, vidéos demandées).
export function aTraiter(books = [], queue = null, { publie = (b) => b.status === 'published', productions = [] } = {}) {
  const out = [];
  const s = queue?.settings || {};
  if (s.breaker_tripped_at) out.push({ niveau: 'urgent', titre: 'Moteur arrêté par le coupe-circuit', detail: `${s.breaker_reason || 'raison inconnue'}. Les livres restent en file.`, page: 'queue' });
  const parId = new Map((queue?.books || []).map((q) => [q.id, q]));
  for (const b of books) {
    if (publie(b)) continue;
    const q = parId.get(b.id);
    const titre = b.title || b.source_filename || 'Livre';
    if (q?.state === 'failed' || b.status === 'failed') out.push({ niveau: 'urgent', titre, detail: `Échec : ${raisonEchec(q?.last_error)}`, bookId: b.id });
    else if (b.status === 'waiting_review') out.push({ niveau: 'attention', titre, detail: 'Pages à vérifier avant publication', bookId: b.id });
    else if (b.status === 'blocked_quota') out.push({ niveau: 'attention', titre, detail: 'Quota atteint', bookId: b.id });
  }
  const noms = new Map(books.map((b) => [b.id, b.title || b.source_filename || 'Livre']));
  const videos = productions.filter((p) => p.service === 'video' && noms.has(p.book_id));
  for (const p of videos) if (p.state === 'plan_ready') out.push({ niveau: 'attention', titre: noms.get(p.book_id), detail: 'Plan du film à valider', bookId: p.book_id });
  const demandes = videos.filter((p) => p.state === 'requested');
  if (demandes.length === 1) out.push({ niveau: 'info', titre: noms.get(demandes[0].book_id), detail: 'Livre animé demandé. Rien n’est lancé.', bookId: demandes[0].book_id });
  else if (demandes.length) out.push({ niveau: 'info', titre: `${demandes.length} livres animés demandés`, detail: 'Rien n’est lancé. Ils sont dans les Livres, filtre Vidéo.', page: 'books' });
  const pause = (queue?.books || []).filter((q) => q.state === 'paused');
  if (pause.length) out.push({ niveau: 'info', titre: `${pause.length} livre${pause.length > 1 ? 's' : ''} en pause`,
    detail: `Crédit de voix épuisé, reprise automatique${s.el_reset_at ? ` le ${jourMois(s.el_reset_at)}` : ''}. Rien à faire.`, page: 'queue' });
  if (s.el_chars_limit > 0 && s.el_chars_remaining != null && s.el_chars_remaining / s.el_chars_limit < 0.1 && !pause.length)
    out.push({ niveau: 'info', titre: 'Crédit de voix presque épuisé', detail: `${Number(s.el_chars_remaining).toLocaleString('fr-FR')} caractères restants (environ ${Math.floor(s.el_chars_remaining / 2500)} livre(s)).`, page: 'couts' });
  const rang = { urgent: 0, attention: 1, info: 2 };
  return out.sort((a, b) => rang[a.niveau] - rang[b.niveau]);
}

// Filtres de la page Livres.
export const FILTRES = [
  ['all', 'Tous'],
  ['encours', 'En cours'],
  ['averifier', 'À vérifier'],
  ['publies', 'Publiés'],
];
export function categorie(b, publie = (x) => x.status === 'published') {
  if (publie(b) || b.status === 'ready_to_publish') return 'publies';
  if (['waiting_review', 'failed', 'blocked_quota'].includes(b.status)) return 'averifier';
  return 'encours';
}
const plat = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function filtrerLivres(books, { etat = 'all', client = '', texte = '' } = {}, publie) {
  const q = plat(texte).trim();
  return books.filter((b) => (etat === 'all' || categorie(b, publie) === etat)
    && (!client || (client === 'aucun' ? !b.client_id : b.client_id === client))
    && (!q || plat(b.title).includes(q) || plat(b.source_filename).includes(q)));
}
export function compterCategories(books, publie) {
  const n = { all: books.length, encours: 0, averifier: 0, publies: 0 };
  for (const b of books) n[categorie(b, publie)]++;
  return n;
}
