// Nombre de pages d'un PDF, lu dans le navigateur sans bibliothèque, pour estimer le prix avant l'envoi.
// On lit le compte de l'arbre des pages (/Type /Pages … /Count N), en clair ou dans les flux d'objets compressés
// (/ObjStm, PDF 1.5+). Renvoie null si le compte est introuvable (PDF chiffré ou abîmé) : jamais d'erreur.
// Le compte définitif reste celui du moteur, qui coupe les doubles pages en deux.

function compteDans(texte) {
  let max = 0;
  for (const m of texte.matchAll(/\/Type\s*\/Pages\b/g)) {
    // Dictionnaire autour de /Type /Pages : /Count peut être avant ou après. D'abord le dictionnaire seul, puis l'objet
    // entier (un dictionnaire imbriqué, comme /Resources, peut fermer « >> » avant /Count).
    const debut = Math.max(texte.lastIndexOf('<<', m.index), m.index - 20000, 0);
    const fin = texte.indexOf('>>', m.index); const objet = texte.indexOf('endobj', m.index);
    const lire = (f) => /\/Count\s+(\d+)/.exec(texte.slice(debut, f > 0 ? Math.min(f, m.index + 200000) : m.index + 20000));
    const c = lire(fin) || (objet > 0 ? lire(objet) : null);
    if (c) max = Math.max(max, Number(c[1]));
  }
  return max;
}

async function degonfler(octets) {
  const flux = new Blob([octets]).stream().pipeThrough(new DecompressionStream('deflate'));
  // Lecture par morceaux : quelques octets de trop après le flux ne doivent pas perdre ce qui est déjà lu.
  const lecteur = flux.getReader(); const dec = new TextDecoder('latin1'); let out = '';
  try { for (;;) { const { done, value } = await lecteur.read(); if (done) break; out += dec.decode(value, { stream: true }); } } catch { /* fin de flux */ }
  return out;
}

export async function compterPages(blob) {
  try {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const texte = new TextDecoder('latin1').decode(buf);
    let n = compteDans(texte);
    if (!n && typeof DecompressionStream !== 'undefined') {
      for (const m of texte.matchAll(/\/Type\s*\/ObjStm\b/g)) {
        const s = texte.indexOf('stream', m.index); if (s < 0) continue;
        let d = s + 6; if (texte[d] === '\r') d++; if (texte[d] === '\n') d++;
        const f = texte.indexOf('endstream', d); if (f < 0) continue;
        n = Math.max(n, compteDans(await degonfler(buf.subarray(d, f))));
      }
    }
    if (!n) n = [...texte.matchAll(/\/Type\s*\/Page\b(?!s)/g)].length;
    return n || null;
  } catch { return null; }
}
