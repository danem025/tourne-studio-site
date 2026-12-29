// node tests/effets.test.mjs : catégories, filtres et fiches de la page Effets (sans navigateur).
import assert from 'node:assert/strict';
const { fichier, categories, filtrer, lignesReglages, badges } = await import('../effets.js');

const cat = {
  categories: ['Caméra', 'Météo', 'Lumière'],
  effets: [
    { id: 'pluie-fine@1', nom: 'Pluie fine', categorie: 'Météo', sert_a: 'Il pleut.', reglages: { densite: { min: 0.1, max: 0.6, defaut: 0.3 } } },
    { id: 'camera-glissement@1', nom: 'Glissement', categorie: 'Caméra', sert_a: 'Suivre un geste.', touche_au_dessin: false, signature_possible: true,
      reglages: { sens: { valeurs: ['droite', 'gauche'], defaut: 'droite' } } },
    { id: 'mot-surligne@1', nom: 'Mot surligné', categorie: 'Lecture', etat: 'à faire', reglages: {} },
    { id: 'ondulation-eau@1', nom: 'Eau qui ondule', categorie: 'Météo', touche_au_dessin: true, reglages: {} },
  ],
};
assert.equal(fichier('pluie-fine@1'), 'pluie-fine-v1');
assert.deepEqual(categories(cat), [{ categorie: 'Caméra', n: 1 }, { categorie: 'Météo', n: 2 }, { categorie: 'Lecture', n: 1 }],
  'ordre du catalogue, catégories vides omises, inconnues à la fin');
assert.deepEqual(filtrer(cat.effets, { categorie: 'Météo' }).map((e) => e.id), ['pluie-fine@1', 'ondulation-eau@1']);
assert.deepEqual(filtrer(cat.effets, { texte: 'GESTE' }).map((e) => e.id), ['camera-glissement@1'], 'recherche dans « sert à »');
assert.equal(filtrer(cat.effets).length, 4);
assert.deepEqual(lignesReglages(cat.effets[0]), ['densite : 0,1 à 0,6 (par défaut 0,3)']);
assert.deepEqual(lignesReglages(cat.effets[1]), ['sens : droite ou gauche (par défaut droite)']);
assert.deepEqual(badges(cat.effets[2]).map((b) => b.texte), ['À faire']);
assert.deepEqual(badges(cat.effets[3]).map((b) => b.texte), ['Touche au dessin']);
assert.deepEqual(badges(cat.effets[1]).map((b) => b.texte), ['Signature possible']);
console.log('effets : ok');
