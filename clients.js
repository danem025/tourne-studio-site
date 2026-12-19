// Page « Clients » du Studio : les éditeurs sous contrat, leur lien privé (page client.html, sans identifiant), leurs
// livres et leurs chiffres. Sources : RPC tourne_clients (liste et chiffres), table clients (fiche), RPC
// tourne_client_link (nouveau lien / lien coupé), table books (livres rattachés). Texte inséré via textContent.
import { champsOffre, defautsPropres, genreLabel, lireOffre, GENRES, AIDE_GENRE } from './offres.js?v=20261219-1';

export const STATUTS = [['prospect', 'Prospect'], ['actif', 'Actif'], ['pause', 'En pause'], ['termine', 'Terminé']];
const NOM_STATUT = Object.fromEntries(STATUTS);
export const AIDE_STATUT = 'Actif ou prospect : le client dépose ses livres. En pause : il voit ses livres mais ne dépose plus. Terminé : son lien ne marche plus.';

// Adresse de la page privée d'un client (même site que le Studio).
export function lienClient(token, base) {
  if (!token) return '';
  const u = new URL('client.html', base || 'https://danem025.github.io/tourne-studio-site/');
  u.search = '';
  u.searchParams.set('k', token);
  return u.href;
}

export function resume(c) {
  const parts = [`${c.books || 0} livre${c.books > 1 ? 's' : ''}`];
  if (c.in_progress) parts.push(`${c.in_progress} en cours`);
  if (c.ready) parts.push(`${c.ready} prêt${c.ready > 1 ? 's' : ''}`);
  if (c.failed) parts.push(`${c.failed} en échec`);
  if (c.video_requested) parts.push(`${c.video_requested} vidéo${c.video_requested > 1 ? 's' : ''} demandée${c.video_requested > 1 ? 's' : ''}`);
  parts.push(`${Number(c.cost_usd || 0).toFixed(2)} $`);
  return parts.join(' · ');
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}
const champ = (label, input, aide) => el('label', { class: 'client-champ' }, label, input, aide ? el('small', { class: 'muted' }, aide) : null);

async function copier(texte, notify) {
  try { await navigator.clipboard.writeText(texte); notify?.('Lien copié.'); } catch { notify?.('Sélectionnez le lien et copiez-le.'); }
}

// Liste des clients à gauche, fiche du client ouvert à droite (onglets Livres / Accès / Fiche).
// ctx : { supabase, books, notify, ouvrirLivre, deposer }
const ONGLETS_FICHE = [['livres', 'Livres'], ['acces', 'Lien privé'], ['fiche', 'Fiche et réglages']];
export async function montrerClients(root, ctx) {
  const { supabase } = ctx;
  if (!root.childElementCount) root.replaceChildren(el('p', { class: 'muted' }, 'Chargement des clients…'));
  const r = await supabase.rpc('tourne_clients');
  if (r.error) {
    root.replaceChildren(el('div', { class: 'panel empty-state' }, el('h3', {}, 'Clients indisponibles'),
      el('p', {}, 'La base n’a pas encore la table des clients (migration 20261219180000). Elle arrive avec la prochaine mise à jour du moteur.')));
    return;
  }
  const clients = r.data || [];
  const url = new URL(window.location.href);
  let ouvert = url.searchParams.get('client');
  if (!ouvert && clients.length && window.matchMedia?.('(min-width: 900px)').matches) ouvert = clients[0].id;
  const onglet = url.searchParams.get('onglet') || 'livres';
  const head = el('div', { class: 'page-heading' },
    el('div', {}, el('h1', {}, 'Clients'),
      el('p', { class: 'muted' }, 'Une fiche par éditeur. Son lien privé lui sert à déposer ses livres, choisir audio ou vidéo et suivre l’avancement, sans identifiant.')),
    el('button', { class: 'button primary', type: 'button', onclick: () => nouveau() }, '＋ Nouveau client'));
  const liste = el('nav', { class: 'client-list', 'aria-label': 'Clients' });
  const fiche = el('div', { class: 'client-fiche' });
  root.replaceChildren(head, el('div', { class: `clients-split${ouvert ? ' has-open' : ''}` }, liste, fiche));
  if (!clients.length) {
    fiche.append(el('div', { class: 'panel empty-state' }, el('h3', {}, 'Aucun client pour le moment'),
      el('p', {}, 'Créez la fiche d’un éditeur : son lien privé est prêt aussitôt.'),
      el('button', { class: 'button primary', type: 'button', onclick: () => nouveau() }, 'Créer un premier client')));
  }
  for (const c of clients) {
    liste.append(el('button', { type: 'button', class: `client-card${c.id === ouvert ? ' actif' : ''}`, 'aria-current': c.id === ouvert ? 'true' : null, onclick: () => ouvrir(c.id) },
      el('span', { class: 'client-card-top' }, el('strong', {}, c.name), el('span', { class: `client-statut s-${c.status}` }, NOM_STATUT[c.status] || c.status)),
      el('small', {}, resume(c)), c.portal_token ? null : el('small', { class: 'client-coupe' }, 'Lien coupé')));
  }
  function ouvrir(id, tab) {
    const u = new URL(window.location.href); u.searchParams.set('client', id);
    if (tab) u.searchParams.set('onglet', tab); else u.searchParams.delete('onglet');
    window.history.replaceState(window.history.state, '', u);
    montrerClients(root, ctx);
  }
  function nouveau() {
    const d = el('dialog', { class: 'modal' });
    const nom = el('input', { type: 'text', name: 'name', required: true, maxlength: 160, placeholder: 'Ex. : Éditions du Sablier', id: 'new-client-name' });
    const f = el('form', { method: 'dialog' }, el('h2', {}, 'Nouveau client'),
      el('p', { class: 'muted' }, 'Le nom de la maison d’édition suffit. Son lien privé est créé aussitôt ; le reste se remplit dans sa fiche.'),
      el('label', { for: 'new-client-name' }, 'Maison d’édition'), nom,
      el('div', { class: 'modal-actions' }, el('button', { type: 'button', class: 'button secondary', onclick: () => d.close() }, 'Annuler'),
        el('button', { type: 'submit', class: 'button primary' }, 'Créer le client')));
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!nom.value.trim()) return;
      const ins = await supabase.from('clients').insert({ name: nom.value.trim(), status: 'actif' }).select('id').single();
      if (ins.error) { ctx.notify?.(`Client non créé : ${ins.error.message}`); return; }
      d.close(); d.remove();
      ctx.notify?.('Client créé, son lien privé est prêt.');
      ouvrir(ins.data.id, 'acces');
    });
    d.addEventListener('close', () => d.remove());
    d.append(f); document.body.append(d); d.showModal(); nom.focus();
  }
  const c = clients.find((x) => x.id === ouvert);
  if (c) fiche.append(ficheClient(c, { ...ctx, onglet, changerOnglet: (t) => ouvrir(c.id, t), fermer: () => { const u = new URL(window.location.href); u.searchParams.delete('client'); u.searchParams.delete('onglet'); window.history.replaceState(window.history.state, '', u); montrerClients(root, ctx); } }, () => montrerClients(root, ctx)));
  else if (clients.length) fiche.append(el('div', { class: 'panel empty-state client-choisir' }, el('h3', {}, 'Choisissez un client'), el('p', {}, 'Sa fiche, ses livres et son lien privé s’affichent ici.')));
}

function ficheClient(c, ctx, recharger) {
  const { supabase, notify } = ctx;
  const lien = lienClient(c.portal_token, window.location.href);
  const input = el('input', { type: 'text', readonly: true, value: lien || 'Lien coupé : le client n’a plus accès.', class: 'client-lien' });
  const action = async (a, msg) => {
    if (a === 'new' && c.portal_token && !window.confirm('Remplacer le lien ? L’ancien cessera aussitôt de marcher.')) return;
    if (a === 'off' && !window.confirm('Couper le lien ? Le client n’aura plus accès tant qu’un nouveau lien n’est pas créé.')) return;
    const r = await supabase.rpc('tourne_client_link', { p_client: c.id, p_action: a });
    if (r.error) { notify?.(r.error.message); return; }
    notify?.(msg); recharger();
  };
  const blocLien = el('section', { class: 'detail-panel' }, el('h3', {}, 'Lien privé du client'),
    el('p', { class: 'muted' }, 'À envoyer à l’éditeur. Quiconque a ce lien voit et dépose les livres de ce client : remplacez-le s’il circule trop.'),
    el('div', { class: 'client-lien-row' }, input,
      lien ? el('button', { type: 'button', class: 'button secondary', onclick: () => copier(lien, notify) }, 'Copier') : null,
      lien ? el('a', { class: 'button secondary', href: lien, target: '_blank', rel: 'noopener' }, 'Ouvrir') : null),
    el('div', { class: 'client-lien-row' },
      el('button', { type: 'button', class: 'button secondary', onclick: () => action('new', 'Nouveau lien créé.') }, c.portal_token ? 'Remplacer le lien' : 'Créer un lien'),
      c.portal_token ? el('button', { type: 'button', class: 'button secondary', onclick: () => action('off', 'Lien coupé.') }, 'Couper le lien') : null));

  const statut = el('select', { name: 'status' }, STATUTS.map(([k, l]) => el('option', { value: k, selected: c.status === k }, l)));
  const form = el('form', { class: 'client-form' },
    el('div', { class: 'metadata-fields' },
      champ('Maison d’édition', el('input', { name: 'name', type: 'text', maxlength: 160, required: true, value: c.name })),
      champ('Statut', statut, AIDE_STATUT),
      champ('Contact', el('input', { name: 'contact_name', type: 'text', maxlength: 160, value: c.contact_name || '' })),
      champ('E-mail du contact', el('input', { name: 'contact_email', type: 'email', maxlength: 200, value: c.contact_email || '' }))),
    champ('Notes (contrat, tarifs, échéances)', el('textarea', { name: 'notes', rows: 3, maxlength: 4000 }, c.notes || '')),
    el('label', { class: 'check-row' }, el('input', { type: 'checkbox', name: 'publish_in_app', checked: c.publish_in_app }),
      el('span', {}, 'Publier aussi ses livres dans l’app Tourne (sinon : privés, livrés au client seulement)')),
    el('h4', {}, 'Choix cochés d’avance sur sa page'),
    champsOffre(c.defaults || {}),
    el('div', { class: 'metadata-actions' }, el('button', { class: 'button primary', type: 'submit' }, 'Enregistrer la fiche')));
  form.querySelector('select[name="book_kind"]')?.closest('fieldset')?.remove();   // le genre se choisit par livre
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = form.elements; const o = lireOffre(form);
    const patch = {
      name: f.name.value.trim(), status: f.status.value, contact_name: f.contact_name.value.trim() || null,
      contact_email: f.contact_email.value.trim() || null, notes: f.notes.value.trim() || null,
      publish_in_app: f.publish_in_app.checked, defaults: defautsPropres(o),
    };
    const r = await supabase.from('clients').update(patch).eq('id', c.id);
    if (r.error) { notify?.(`Fiche non enregistrée : ${r.error.message}`); return; }
    notify?.('Fiche client enregistrée.'); recharger();
  });

  const livres = (ctx.books || []).filter((b) => b.client_id === c.id);
  const blocLivres = el('section', { class: 'detail-panel' },
    el('div', { class: 'outbox-heading' }, el('p', { class: 'muted' }, 'Les livres déposés par ce client ou pour lui. Cliquez un livre pour ouvrir sa fiche.'),
      el('button', { type: 'button', class: 'button primary', onclick: () => ctx.deposer?.(c.id) }, '＋ Déposer pour ce client')),
    livres.length ? el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, el('tr', {}, ['Livre', 'Déposé', 'Genre', 'État'].map((t) => el('th', {}, t)))),
      el('tbody', {}, livres.map((b) => el('tr', { class: 'table-row', onclick: () => ctx.ouvrirLivre?.(b.id) },
        el('td', {}, el('strong', {}, b.title || b.source_filename || 'Livre')),
        el('td', {}, new Date(b.created_at).toLocaleDateString('fr-FR')),
        el('td', {}, genreLabel(b.book_kind, b.book_kind_detected)),
        el('td', {}, ctx.etat ? ctx.etat(b) : b.status))))))
      : el('p', { class: 'muted' }, 'Aucun livre pour ce client. Il peut déposer depuis son lien, ou vous pouvez déposer pour lui.'));

  const tab = ONGLETS_FICHE.some(([k]) => k === ctx.onglet) ? ctx.onglet : 'livres';
  const onglets = el('div', { class: 'svc-tabs client-tabs', role: 'tablist', 'aria-label': 'Fiche du client' },
    ONGLETS_FICHE.map(([k, l]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), class: k === tab ? 'actif' : '', onclick: () => ctx.changerOnglet?.(k) },
      k === 'livres' ? `${l} (${livres.length})` : l)));
  const panneau = tab === 'acces' ? [blocLien] : tab === 'fiche' ? [el('section', { class: 'detail-panel metadata-editor' }, form)] : [blocLivres];
  return el('div', { class: 'client-detail' },
    el('div', { class: 'client-detail-head' },
      el('button', { type: 'button', class: 'back-button client-retour', onclick: () => ctx.fermer?.() }, '← Tous les clients'),
      el('div', { class: 'client-titre' }, el('h2', {}, c.name), el('span', { class: `client-statut s-${c.status}` }, NOM_STATUT[c.status] || c.status)),
      el('p', { class: 'muted' }, [resume(c), c.contact_name || c.contact_email ? ` · Contact : ${[c.contact_name, c.contact_email].filter(Boolean).join(', ')}` : ''].join(''))),
    onglets, el('div', { role: 'tabpanel', class: 'client-panneau' }, panneau));
}

// Fiche d'un livre (onglet « Le livre ») : client et genre, corrigeables.
export function panneauClientLivre(book, clients, { supabase, notify, apres }) {
  const sel = el('select', { name: 'client_id' }, el('option', { value: '' }, '— Aucun client —'),
    (clients || []).map((c) => el('option', { value: c.id, selected: c.id === book.client_id }, c.name)));
  const genre = el('select', { name: 'book_kind' }, GENRES.map(([k, l]) => el('option', { value: k, selected: (book.book_kind || '') === k },
    k ? l : `Détection automatique${book.book_kind_detected ? ` : ${genreLabel(null, book.book_kind_detected)}` : ' (après la lecture des pages)'}`)));
  const form = el('form', { class: 'client-form' },
    el('div', { class: 'metadata-fields' }, champ('Client (éditeur)', sel), champ('Genre du livre', genre, AIDE_GENRE)),
    el('div', { class: 'metadata-actions' }, el('button', { class: 'button primary', type: 'submit' }, 'Enregistrer')));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const r = await supabase.from('books').update({ client_id: sel.value || null, book_kind: genre.value || null }).eq('id', book.id);
    if (r.error) { notify?.(`Non enregistré : ${r.error.message}`); return; }
    notify?.('Client et genre enregistrés.'); apres?.();
  });
  return el('section', { class: 'detail-panel metadata-editor' }, el('h3', {}, 'Client et genre'),
    el('p', { class: 'muted' }, `Genre actuel : ${genreLabel(book.book_kind, book.book_kind_detected)}.`), form);
}
