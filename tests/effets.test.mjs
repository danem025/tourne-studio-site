// node tests/effets.test.mjs : catégories, filtres et fiches de la page Effets (sans navigateur).
import assert from 'node:assert/strict';
const { fichier, categories, filtrer, lignesReglages, badges, ecriture, ecritureScene, exemple } = await import('../effets.js');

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
// Écriture : tous les réglages, dans l'ordre de la fiche (même forme que equation.py côté moteur).
assert.equal(ecriture(cat.effets[0]), 'pluie-fine@1(densite=0.3)');
assert.equal(ecriture(cat.effets[0], { densite: 0.45 }), 'pluie-fine@1(densite=0.45)');
assert.equal(ecriture(cat.effets[2]), 'mot-surligne@1', 'sans réglage : le nom seul');
assert.deepEqual(badges({ id: 'vignette@1', bouge: false, besoin: 'eau' }).map((b) => b.texte), ['Ne bouge pas', 'Pages avec de l’eau']);
assert.deepEqual(badges({ id: 'transition-fondu@1', type: 'transition', bouge: false }).map((b) => b.texte), [], 'une transition n’a pas « Ne bouge pas »');
const scenes = [
  { id: 'pluie-calme@1', effets: [['camera-glissement@1', {}], ['pluie-fine@1', { densite: 0.2 }]], transition_conseillee: 'transition-fondu@1' },
  { id: 'nuit@1', effets: [] },
];
assert.equal(ecritureScene(scenes[0], cat.effets), 'camera-glissement@1(sens=droite) + pluie-fine@1(densite=0.2)');
assert.equal(exemple({ catalogue: 'catalogue@2', scenes }),
  'video catalogue@2 graine=2026\npage dp14 7s = scene pluie-calme@1\ndp14 > dp15 = transition-fondu@1\npage dp15 7s = scene nuit@1');
assert.equal(exemple({ scenes: scenes.slice(0, 1) }), '', 'il faut deux scènes');
console.log('effets : ok');
