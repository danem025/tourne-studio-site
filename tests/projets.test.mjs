// node tests/projets.test.mjs : tri, filtres et sections de la page Projets (sans navigateur).
import assert from 'node:assert/strict';
const { compte, filtrer, sections } = await import('../projets.js');

const items = [
  { id: 'a', etat: 'En production', domaine: 'Audio' },
  { id: 'b', etat: 'Étude', domaine: 'Vidéo' },
  { id: 'c', etat: 'Terminé', domaine: 'Audio' },
  { id: 'd', etat: 'En production', domaine: 'Commun' },
];
assert.deepEqual(compte(items), [{ etat: 'En production', n: 2 }, { etat: 'Étude', n: 1 }, { etat: 'Terminé', n: 1 }]);
assert.deepEqual(filtrer(items).map((p) => p.id), ['a', 'b', 'd'], 'Actifs = tout sauf Terminé');
assert.deepEqual(filtrer(items, { etat: 'tous' }).map((p) => p.id), ['a', 'b', 'c', 'd']);
assert.deepEqual(filtrer(items, { etat: 'tous', domaine: 'Audio' }).map((p) => p.id), ['a', 'c']);
assert.deepEqual(filtrer(items, { etat: 'Étude' }).map((p) => p.id), ['b']);

const s = sections(`## Ce qu'il contient\n\n- un \`code\`\n- deux\n\n## Dernières décisions\n\nTexte.\n\n## Prochaines étapes\n\n- Aucune.`);
assert.deepEqual(s.map((x) => x.titre), ["Ce qu'il contient", 'Dernières décisions', 'Prochaines étapes']);
assert.equal(s[0].blocs[0].type, 'ul');
assert.equal(s[0].blocs[0].items.length, 2);
assert.equal(s[1].blocs[0].type, 'p');
console.log('projets : ok');
