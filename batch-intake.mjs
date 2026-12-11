// Dépôt par lots : PDF multiples ou ZIP (une centaine de livres, plusieurs Go).
// Le ZIP est lu DANS LE NAVIGATEUR, morceau par morceau (File.slice + DecompressionStream) : rien n'est chargé en
// entier, un seul PDF à la fois est décompressé en mémoire, et aucun gros fichier ne transite par un serveur.
// Formats : ZIP classique et ZIP64 (archives > 4 Go ou > 65 535 fichiers), entrées « stockées » ou « deflate ».

export const MAX_PDF_BYTES = 50 * 1024 * 1024;   // limite du stockage actuel (Supabase gratuit : 50 Mo par fichier)

const SIG_EOCD = 0x06054b50, SIG_Z64_LOC = 0x07064b50, SIG_Z64_EOCD = 0x06064b50;
const SIG_CEN = 0x02014b50, SIG_LOC = 0x04034b50;

async function bytes(blob, start, end) {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}
function u64(view, at) { return Number(view.getBigUint64(at, true)); }

export function isZipName(name = '') { return /\.zip$/i.test(name); }
export function isPdfName(name = '') { return /\.pdf$/i.test(name); }
function baseName(path) { return String(path).split('/').filter(Boolean).pop() || String(path); }

/** Liste les entrées d'un ZIP sans le décompresser. */
export async function readZipEntries(blob) {
  const size = blob.size;
  const tailStart = Math.max(0, size - (65535 + 22));
  const tail = await bytes(blob, tailStart, size);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Ce fichier ZIP est illisible (fin d’archive introuvable).');
  let total = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const locAt = tailStart + eocd - 20;
    const loc = await bytes(blob, locAt, locAt + 20);
    if (loc.getUint32(0, true) !== SIG_Z64_LOC) throw new Error('ZIP64 illisible (localisateur absent).');
    const z64At = u64(loc, 8);
    const z64 = await bytes(blob, z64At, z64At + 56);
    if (z64.getUint32(0, true) !== SIG_Z64_EOCD) throw new Error('ZIP64 illisible (fin d’archive absente).');
    total = u64(z64, 32); cdSize = u64(z64, 40); cdOffset = u64(z64, 48);
  }
  const cd = await bytes(blob, cdOffset, cdOffset + cdSize);
  const utf8 = new TextDecoder('utf-8');
  const entries = [];
  let p = 0;
  for (let n = 0; n < total && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== SIG_CEN) throw new Error('Ce fichier ZIP est abîmé (répertoire central invalide).');
    const flags = cd.getUint16(p + 8, true), method = cd.getUint16(p + 10, true);
    let compressed = cd.getUint32(p + 20, true), uncompressed = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true), extraLen = cd.getUint16(p + 30, true), commentLen = cd.getUint16(p + 32, true);
    let offset = cd.getUint32(p + 42, true);
    const name = utf8.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = cd.getUint16(e, true), len = cd.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (uncompressed === 0xffffffff) { uncompressed = u64(cd, q); q += 8; }
        if (compressed === 0xffffffff) { compressed = u64(cd, q); q += 8; }
        if (offset === 0xffffffff) { offset = u64(cd, q); q += 8; }
      }
      e += 4 + len;
    }
    entries.push({ name, flags, method, compressed, size: uncompressed, offset, encrypted: (flags & 1) === 1,
                   directory: name.endsWith('/') });
    p = extraEnd + commentLen;
  }
  return entries;
}

/** Décompresse UNE entrée en File (PDF). */
export async function extractZipEntry(blob, entry) {
  const loc = await bytes(blob, entry.offset, entry.offset + 30);
  if (loc.getUint32(0, true) !== SIG_LOC) throw new Error('Entrée du ZIP introuvable.');
  const start = entry.offset + 30 + loc.getUint16(26, true) + loc.getUint16(28, true);
  const raw = blob.slice(start, start + entry.compressed);
  let out;
  if (entry.method === 0) out = raw;
  else if (entry.method === 8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Ce navigateur ne sait pas ouvrir les ZIP : utilisez Chrome, Edge, Safari ou Firefox à jour.');
    out = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
  } else throw new Error(`Compression ZIP non prise en charge (méthode ${entry.method}).`);
  if (out.size !== entry.size) throw new Error('Fichier abîmé dans le ZIP (taille inattendue).');
  return new File([out], baseName(entry.name), { type: 'application/pdf' });
}

/**
 * Transforme ce que l'éditeur a déposé (PDF, ZIP, ou un mélange) en une liste de livres à importer.
 * Chaque livre a un load() qui ne lit le PDF qu'au moment de l'envoyer. Les fichiers écartés sont listés avec la raison.
 */
export async function collectBooks(fileList) {
  const items = [], skipped = [];
  for (const file of Array.from(fileList || [])) {
    if (isZipName(file.name) || file.type === 'application/zip' || file.type === 'application/x-zip-compressed') {
      let entries;
      try { entries = await readZipEntries(file); }
      catch (error) { skipped.push({ name: file.name, reason: error.message }); continue; }
      for (const entry of entries) {
        const base = baseName(entry.name);
        if (entry.directory || entry.name.startsWith('__MACOSX/') || base.startsWith('.')) continue;
        const label = `${file.name} › ${entry.name}`;
        if (!isPdfName(base)) { skipped.push({ name: label, reason: isZipName(base) ? 'ZIP dans le ZIP : déposez-le à part' : 'pas un PDF' }); continue; }
        if (entry.encrypted) { skipped.push({ name: label, reason: 'protégé par mot de passe dans le ZIP' }); continue; }
        if (entry.size > MAX_PDF_BYTES) { skipped.push({ name: label, reason: `trop lourd (${Math.round(entry.size / 1048576)} Mo, 50 Mo au plus)` }); continue; }
        items.push({ name: base, label, size: entry.size, source: file.name, load: () => extractZipEntry(file, entry) });
      }
    } else if (isPdfName(file.name) || file.type === 'application/pdf') {
      if (file.size > MAX_PDF_BYTES) { skipped.push({ name: file.name, reason: `trop lourd (${Math.round(file.size / 1048576)} Mo, 50 Mo au plus)` }); continue; }
      items.push({ name: file.name, label: file.name, size: file.size, source: null, load: async () => file });
    } else {
      skipped.push({ name: file.name, reason: 'ni PDF ni ZIP' });
    }
  }
  return { items, skipped };
}

/** Exécute fn sur chaque élément avec au plus `limit` en même temps ; un échec n'arrête jamais les autres. */
export async function runPool(list, limit, fn) {
  const results = new Array(list.length);
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const i = next++;
      try { results[i] = await fn(list[i], i); }
      catch (error) { results[i] = { status: 'error', message: error?.message || String(error) }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return results;
}

/** Estimation du lot avant lancement (coût en $ et crédit ElevenLabs), à partir de tourne_engine_estimate. */
export function batchEstimate(est, count) {
  const per = Number(est?.usd_per_book || 0), perHigh = Number(est?.usd_per_book_high || per);
  const chars = Number(est?.chars_per_book || 2500);
  const cap = Number(est?.max_cost_per_book_usd || 10);
  const out = { count, usd: per * count, usdHigh: perHigh * count, usdCap: cap * count, charsNeeded: chars * count,
                fitNow: null, waiting: null, monthsNeeded: null, resetAt: est?.el_reset_at || null, checkedAt: est?.el_checked_at || null };
  const remaining = est?.el_chars_remaining, limit = est?.el_chars_limit;
  if (remaining != null && chars > 0) {
    const free = Math.max(0, Number(remaining) - Number(est?.chars_ahead || 0));
    out.fitNow = Math.min(count, Math.floor(free / (chars * 1.1)));
    out.waiting = count - out.fitNow;
    if (out.waiting > 0 && limit) out.monthsNeeded = Math.ceil(out.waiting / Math.max(1, Math.floor(Number(limit) / (chars * 1.1))));
  }
  return out;
}
