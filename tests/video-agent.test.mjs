import test from 'node:test';
import assert from 'node:assert/strict';
import { actions, changer, duree, GESTES, libelle, mot, muette, pagesDe, phraseCadre, phraseGeste } from '../video-agent.js';

const plan = { personnages: [{ id: 'loup', nom: 'Loup' }, { id: 'dino', nom: 'bébé Dino' }],
  gestes: [{ qui: 'loup', geste: 'reculer', mot: 2, force: 2 }], cadrages: [{ mot: 0, sujets: ['loup', 'dino'], taille: 'moyen' }] };
const mots = ['«\u00a0Loup', 'a', 'peur,', 'vraiment\u00a0!\u00a0»'];
const d = (state, extra = {}) => ({ production: { state, updated_at: new Date().toISOString() }, audio: 'succeeded', plans: [], ...extra });

test('une demande se lance, mais seulement avec la voix', () => {
  assert.equal(actions(d('requested')).lancer, true);
  assert.equal(actions(d('requested')).lancerPossible, true);
  assert.equal(actions(d('requested', { audio: 'queued' })).lancerPossible, false);
  assert.equal(actions(d('requested')).fabriquer, false);
});
test('un plan se corrige et se fabrique seulement quand il est complet', () => {
  const p = [{ etat: 'a_voir', pages: [5, 6] }, { etat: 'valide', pages: [7] }];
  assert.deepEqual([actions(d('plan_ready', { plans: p })).fabriquer, actions(d('plan_ready', { plans: p })).aVoir], [true, 1]);
  assert.equal(actions(d('planning', { plans: p })).corriger, false);
  assert.equal(actions(d('failed', { plans: [...p, { etat: 'a_faire', pages: [9] }] })).lancer, true);
  assert.equal(pagesDe(p), 3);
});
test('une machine muette depuis 20 minutes peut être relancée', () => {
  const vieux = { state: 'planning', updated_at: new Date(Date.now() - 21 * 60000).toISOString() };
  assert.equal(muette(vieux), true);
  assert.equal(actions({ production: vieux, audio: 'succeeded', plans: [] }).lancer, true);
  assert.equal(muette({ ...vieux, state: 'plan_ready' }), false);
});
test('le plan se lit en phrases', () => {
  assert.equal(phraseGeste(plan, mots, plan.gestes[0]), '« peur » : Loup recule');
  assert.equal(phraseCadre(plan, mots, plan.cadrages[0], 0), 'Au début : Loup et bébé Dino, plan moyen');
  assert.equal(mot(mots, 3), 'vraiment');
  assert.equal(mot(mots, 99), '…');
  assert.equal(duree(119.8), '2 min 00');
  assert.equal(libelle('plan_ready').titre, 'Plan à relire');
});
test('une correction ne touche pas l’original et garde l’ordre des mots', () => {
  const p = changer(plan, 'gestes', -1, { qui: 'dino', geste: 'sauter', mot: 0 });
  assert.deepEqual(p.gestes.map((g) => g.mot), [0, 2]);
  assert.equal(plan.gestes.length, 1);
  assert.equal(changer(plan, 'gestes', 0, null).gestes.length, 0);
});
test('les 22 gestes du moteur ont un nom', () => assert.equal(Object.keys(GESTES).length, 22));
