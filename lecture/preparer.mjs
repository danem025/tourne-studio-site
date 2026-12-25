// À lancer après chaque changement dans lecture/ : node lecture/preparer.mjs ["Nouveau nom"]
// 1. change le nom de l'app partout où il s'affiche (si un nom est donné) ;
// 2. calcule la version : sans nouvelle version, les téléphones gardent l'ancienne app en mémoire.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = new URL('./', import.meta.url);
const read = f => readFileSync(new URL(f, dir), 'utf8');
const sha = s => createHash('sha256').update(s).digest('hex');

// Endroits où le nom s'affiche : [fichier, texte avant, texte après, mise en forme]. « Tourne la page ! » n'est pas le nom.
const same = n => n, upper = n => n.toUpperCase();
const PLACES = [
  ['index.html', '<title>', ' · Les histoires', same],
  ['index.html', '</svg></span>', '</button><button class="sound-guide"', upper],
  ['app.js', "artist:'", "',album:", n => n.replace(/['\\]/g, '\\$&')],
  ['app.js', 'Le verrou sera redemandé quand ', ' sera visible.', n => n.replace(/['\\]/g, '\\$&')],
  ['manifest.webmanifest', '"name": "', ' — histoires audio"', same],
  ['manifest.webmanifest', '"short_name": "', '"', same],
];

export function rename(files, from, to) {
  if (!to.trim() || /[<>"&]/.test(to)) throw new Error('nom invalide');
  for (const [file, before, after, form] of PLACES) {
    const parts = files[file].split(before + form(from) + after);
    if (parts.length !== 2) throw new Error(`nom introuvable dans ${file} après « ${before} »`);
    files[file] = parts.join(before + form(to) + after);
  }
}

// Empreinte des fichiers, sans les numéros de version qu'ils contiennent.
const STAMP = /(\?v=|SHELL_VERSION=')[0-9a-f]{12}/g;
export function version(files) {
  const names = ['app.js', 'catalog-loader.js', 'index.html', 'manifest.webmanifest', 'sw.js'];
  return sha(names.map(n => files[n].replace(STAMP, '$1')).join('\0'));
}

export function load() {
  return Object.fromEntries(['app.js', 'catalog-loader.js', 'catalog.json', 'index.html', 'manifest.webmanifest', 'sw.js', 'app-version.json'].map(f => [f, read(f)]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = load(), info = JSON.parse(files['app-version.json']);
  const name = process.argv[2] || info.app_name;
  if (name !== info.app_name) rename(files, info.app_name, name);
  const full = version(files), v = full.slice(0, 12);
  for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) files[f] = files[f].replace(STAMP, `$1${v}`);
  files['app-version.json'] = JSON.stringify({ schema_version: 1, app_name: name, ui_version: v, ui_sha256: full, catalog_sha256: sha(files['catalog.json']) }, null, 2) + '\n';
  for (const [f, text] of Object.entries(files)) writeFileSync(new URL(f, dir), text);
  console.log(`${name}, version ${v}`);
}
