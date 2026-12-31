// Page privée d'un client (éditeur) : client.html?k=<jeton>. Sans identifiant : le jeton de l'adresse est la clé.
// Rôle anon seulement, et uniquement via les RPC portal_get, portal_intake_create, portal_intake_submit et
// portal_set_kind (migration 20261219180000 du moteur). L'envoi du PDF n'est accepté qu'au chemin réservé par la base.
// Tout texte venu de la base est inséré via textContent.
import { champsOffre, lireOffre, erreurOffre, genreLabel, GENRES } from './offres.js?v=20261231-1';
import { MAX_PDF_BYTES, collectBooks, runPool } from './batch-intake.mjs?v=20261211-1';

export const ETATS = {
  uploading: ['Envoi en cours', 'queued-pill'],
  queued: ['Reçu · en file', 'queued-pill'],
  running: ['En production', 'running-pill'],
  waiting: ['En pause · reprend seul', 'review-pill'],
  ready: ['Prêt', 'done-pill'],
  failed: ['Problème · nous regardons', 'error-pill'],
};
export const ETAPES = { ingest: 'découpe des pages', read: 'lecture des pages', narrate: 'enregistrement des voix',
  check_audio: 'contrôle du son', release: 'mise en forme', publish: 'livraison', smoke: 'vérification finale' };
export const VIDEO = { prototype: 'Vidéo demandée · en préparation', requested: 'Vidéo demandée', planning: 'Vidéo en préparation',
  plan_ready: 'Vidéo en préparation', approved: 'Vidéo en préparation', queued: 'Vidéo en file', running: 'Vidéo en cours',
  succeeded: 'Vidéo prête', failed: 'Vidéo : problème', cancelled: 'Vidéo annulée', paused: 'Vidéo en pause' };

export function etat(book) {
  // Vidéo seule : la voix finie n'est qu'une étape, le livre est prêt quand le film l'est.
  if (book.audio_wanted === false && book.state === 'ready' && book.video?.state !== 'succeeded') return { label: 'Voix enregistrée', cls: 'running-pill', detail: 'le film vient ensuite' };
  const [label, cls] = ETATS[book.state] || [book.state || '—', ''];
  const detail = book.state === 'running' && ETAPES[book.step] ? ETAPES[book.step] : '';
  return { label, cls, detail };
}

export function messageErreur(message = '') {
  if (message.includes('portal_link_invalid')) return 'Ce lien n’est plus valable. Demandez un nouveau lien à Tourne.';
  if (message.includes('portal_paused')) return 'Les dépôts sont en pause pour votre compte. Contactez Tourne.';
  if (message.includes('invalid_video_pages')) return 'Extrait : vérifiez les numéros de page.';
  if (message.includes('no_service')) return 'Choisissez au moins un service.';
  if (message.includes('invalid_bytes')) return 'Fichier trop lourd (50 Mo au plus par PDF).';
  if (message.includes('invalid_filename')) return 'Ce fichier n’est pas un PDF.';
  if (message.includes('source_object_missing')) return 'L’envoi n’est pas arrivé en entier : redéposez le même fichier.';
  return 'Envoi interrompu : redéposez le même fichier, il reprendra là où il s’est arrêté.';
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

// Marque blanche : logo, nom et couleurs de l'éditeur à la place de Tourne (clients.brand, nettoyé par la base).
export function assombrir(hex, f = 0.78) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return '';
  const n = parseInt(m[1], 16);
  return '#' + [16, 8, 0].map((s) => Math.round(((n >> s) & 255) * f).toString(16).padStart(2, '0')).join('');
}
export function appliquerMarque(doc, brand = {}) {
  const b = brand || {};
  const marque = !!(b.logo_url || b.color || b.accent || b.display_name);
  const root = doc.documentElement;
  if (b.color) root.style.setProperty('--ink', b.color);
  if (b.accent) { root.style.setProperty('--marque-accent', b.accent); root.style.setProperty('--marque-accent-ombre', assombrir(b.accent)); }
  doc.body?.classList.toggle('marque', marque);
  const mark = doc.querySelector('#portal-mark');
  if (mark) {
    if (b.logo_url) { const img = doc.createElement('img'); img.src = b.logo_url; img.alt = b.name || ''; img.className = 'portal-logo'; mark.replaceWith(img); }
  }
  const eyebrow = doc.querySelector('#portal-eyebrow'); if (eyebrow) eyebrow.textContent = marque ? 'ESPACE PRIVÉ' : 'ESPACE PRIVÉ · TOURNE';
  if (b.name) doc.title = `${b.name} · Votre espace`;
  return marque;
}

async function sha256(file) {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function demarrer({ createClient, config, root, token }) {
  const $ = (s) => root.querySelector(s);
  if (!/^[0-9a-f]{64}$/.test(token || '')) { $('#portal-error').hidden = false; $('#portal-error').textContent = messageErreur('portal_link_invalid'); return; }
  // Aucune session : même si quelqu'un est connecté au Studio dans ce navigateur, la page parle en anonyme.
  const sb = createClient(config.url, config.publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'tourne-portal' } });
  let data = null, picked = { items: [], skipped: [] }, running = false;

  async function charger() {
    const r = await sb.rpc('portal_get', { p_token: token });
    if (r.error) { $('#portal-main').hidden = true; $('#portal-error').hidden = false; $('#portal-error').textContent = messageErreur(r.error.message); return false; }
    data = r.data; $('#portal-error').hidden = true; $('#portal-main').hidden = false;
    $('#client-name').textContent = data.client.brand?.name || data.client.name;
    appliquerMarque(document, data.client.brand);
    $('#private-note').textContent = data.client.private
      ? 'Vos livres restent privés : ils ne sont publiés nulle part sans votre accord.' : 'Vos livres sont aussi publiés dans l’app Tourne.';
    if (!$('#offer-slot').firstChild) $('#offer-slot').append(champsOffre(data.client.defaults || {}));
    livres();
    return true;
  }

  function livres() {
    const list = data?.books || [];
    $('#books-count').textContent = list.length ? `${list.length} livre${list.length > 1 ? 's' : ''}` : '';
    $('#books-empty').hidden = list.length > 0;
    $('#books').replaceChildren(...list.map((b) => {
      const e = etat(b);
      const sel = el('select', { 'aria-label': `Genre de ${b.title}` }, GENRES.map(([k, l]) => el('option', { value: k, selected: (b.kind || '') === k },
        k ? l : (b.kind_detected ? `Détecté : ${genreLabel(null, b.kind_detected).replace(' (détecté)', '')}` : 'À détecter'))));
      sel.addEventListener('change', async () => {
        sel.disabled = true;
        const r = await sb.rpc('portal_set_kind', { p_token: token, p_book: b.id, p_kind: sel.value || null });
        sel.disabled = false;
        toast(r.error ? 'Genre non enregistré, réessayez.' : 'Genre enregistré.');
      });
      return el('li', { class: 'pbook' },
        el('div', { class: 'pbook-main' }, el('strong', {}, b.title || b.filename),
          el('small', {}, `Déposé le ${new Date(b.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`),
          b.video ? el('small', { class: 'pbook-video' }, VIDEO[b.video.state] || 'Vidéo demandée') : null),
        el('label', { class: 'pbook-genre' }, 'Genre', sel),
        el('div', { class: 'pbook-state' }, el('span', { class: `status-pill ${e.cls}` }, el('i'), e.label), e.detail ? el('small', {}, e.detail) : null));
    }));
  }

  function toast(t) { const n = $('#toast'); n.textContent = t; n.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => n.classList.remove('show'), 3000); }

  async function choisir(files) {
    picked = await collectBooks(files);
    const n = picked.items.length;
    $('#file-name').textContent = n ? `${n} livre${n > 1 ? 's' : ''} prêt${n > 1 ? 's' : ''} à envoyer` : 'Aucun PDF trouvé · choisir d’autres fichiers';
    $('#results').replaceChildren(...picked.items.map((it, i) => el('li', { id: `r-${i}` }, el('span', {}, it.name), el('em', {}, 'prêt'))),
      ...picked.skipped.map((s) => el('li', { class: 'is-skipped' }, el('span', {}, s.name), el('em', {}, s.reason))));
    $('#send').disabled = !n;
  }

  async function envoyerUn(file, opts) {
    if (file.size > MAX_PDF_BYTES) return { status: 'skipped', message: 'trop lourd (50 Mo au plus)' };
    const head = new TextDecoder().decode(await file.slice(0, 1024).arrayBuffer());
    if (!head.includes('%PDF-')) return { status: 'skipped', message: 'ce n’est pas un PDF valide' };
    const hash = await sha256(file);
    const c = await sb.rpc('portal_intake_create', { p_token: token, p_sha256: hash, p_bytes: file.size, p_filename: file.name.slice(-200), p_options: opts });
    if (c.error) throw c.error;
    if (c.data.status === 'duplicate') return { status: 'duplicate', message: 'déjà reçu' };
    const up = await sb.storage.from('tourne-originals').upload(c.data.path, file, { contentType: 'application/pdf', upsert: false, cacheControl: '3600' });
    // Reprise : le fichier est peut-être déjà arrivé lors d'un premier essai (la base vérifie sa taille ensuite).
    if (up.error && !/exist|duplicate|409/i.test(`${up.error.message} ${up.error.statusCode || ''}`)) throw up.error;
    const s = await sb.rpc('portal_intake_submit', { p_token: token, p_book: c.data.book_id });
    if (s.error) throw s.error;
    return { status: 'queued' };
  }

  async function envoyer(ev) {
    ev.preventDefault();
    if (running || !picked.items.length) return;
    const o = lireOffre($('#upload-form')); const refus = erreurOffre(o);
    $('#send-message').className = refus ? 'form-message error' : 'form-message'; $('#send-message').textContent = refus;
    if (refus) return;
    running = true; $('#send').disabled = true;
    const opts = { voice_mode: o.voice_mode, with_music: o.with_music, with_ambience: o.with_ambience, with_effects: o.with_effects,
      book_kind: o.book_kind, audio: o.audio, video: o.video };
    const counts = { queued: 0, duplicate: 0, skipped: 0, error: 0 };
    const guard = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    const mark = (i, cls, t) => { const li = $(`#r-${i}`); if (li) { li.className = cls; li.querySelector('em').textContent = t; } };
    try {
      await runPool(picked.items, 2, async (it, i) => {
        mark(i, 'is-running', 'envoi…');
        let r;
        try { r = await envoyerUn(await it.load(), opts); } catch (error) { r = { status: 'error', message: messageErreur(error?.message || String(error)) }; }
        counts[r.status] = (counts[r.status] || 0) + 1;
        mark(i, `is-${r.status}`, r.status === 'queued' ? 'reçu' : r.message || r.status);
        return r;
      });
      const parts = [`${counts.queued} reçu${counts.queued > 1 ? 's' : ''}`];
      if (counts.duplicate) parts.push(`${counts.duplicate} déjà reçu${counts.duplicate > 1 ? 's' : ''}`);
      if (counts.skipped) parts.push(`${counts.skipped} écarté${counts.skipped > 1 ? 's' : ''}`);
      if (counts.error) parts.push(`${counts.error} à redéposer`);
      $('#send-message').textContent = `${parts.join(' · ')}.`;
      $('#send-message').className = counts.error ? 'form-message error' : 'form-message';
      await charger();
    } finally {
      window.removeEventListener('beforeunload', guard);
      running = false; $('#send').disabled = !picked.items.length;
    }
  }

  const input = $('#pdf-file'), drop = $('.upload-drop');
  input.addEventListener('change', () => { if (!running && input.files?.length) choisir(input.files); });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('drag-over'); });
  drop.addEventListener('dragleave', (e) => { if (!drop.contains(e.relatedTarget)) drop.classList.remove('drag-over'); });
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('drag-over'); if (!running && e.dataTransfer?.files?.length) choisir(e.dataTransfer.files); });
  $('#upload-form').addEventListener('submit', envoyer);
  $('#refresh').addEventListener('click', () => charger());
  setInterval(() => { if (!document.hidden && !running && data) charger(); }, 30000);
  await charger();
}
