// L'app d'écoute (lecture/) : fichiers présents, version à jour, nom modifiable, correctifs gardés.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { load, rename, version } from '../lecture/preparer.mjs';

const files = load(), info = JSON.parse(files['app-version.json']);
assert.equal(info.ui_version, version(files).slice(0, 12), 'lancer « node lecture/preparer.mjs »');
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) assert.ok(files[f].includes(info.ui_version), f);

const paths = new Set();
(function walk(v) {
  if (typeof v === 'string') { if (/\.(webp|mp3)$/.test(v)) paths.add(v); }
  else if (v && typeof v === 'object') Object.values(v).forEach(walk);
})(JSON.parse(files['catalog.json']));
for (const k of ['mode-help', 'paper-sound-only', 'paper-voice-sound', 'story-end']) paths.add(`./audio/internal/${k}.mp3`);
for (const p of paths) assert.ok(p.startsWith('./') && existsSync(new URL('../lecture/' + p, import.meta.url)), p);

assert.ok(!/chatgpt\.site|cdn-cgi/.test(Object.values(files).join('')), 'reste de l’ancien hébergeur');
assert.ok(!files['app.js'].includes('blank_page_dwell_seconds||4'));
assert.ok(files['app.js'].includes('function nextTrack(){if(openingTitleVisible)'), 'bouton « Suite » pendant les instructions');

rename(files, info.app_name, "L'Essai");
assert.ok(files['index.html'].includes("<title>L'Essai ·") && files['index.html'].includes('Tourne la page !'));
new Function(files['app.js']);
console.log(`lecture : ${paths.size} fichiers, version ${info.ui_version}, nom modifiable`);
