// node tests/couts-onglets.test.mjs : calculs de la page Coûts (sans navigateur).
import assert from 'node:assert/strict';
const { calculer, comparer } = await import('../couts-onglets.js');

const d = {
  month_start: '2026-12-01',
  subscriptions: [
    { provider: 'github', label: 'GitHub', plan: 'Gratuit', monthly_usd: 0, included_units: 2000, overage_usd_per_unit: 0.006, active: true },
    { provider: 'elevenlabs', label: 'ElevenLabs', plan: 'Starter', monthly_usd: null, included_units: 95823, active: true },
    { provider: 'supabase', label: 'Supabase', plan: 'Gratuit', monthly_usd: 0, included_units: 1024, active: true },
    { provider: 'old', label: 'Ancien', monthly_usd: 99, active: false },
  ],
  payments: [
    { id: 1, paid_on: '2026-12-12', provider: 'github', kind: 'depassement', amount_usd: 20 },
    { id: 2, paid_on: '2026-11-17', provider: 'elevenlabs', kind: 'abonnement', amount_usd: 5 },
    { id: 3, paid_on: '2026-12-01', provider: 'openai', kind: 'recharge', amount_usd: 10 },
  ],
  engine_usage: [{ provider: 'openai', month_usd: 1.5, all_usd: 2 }, { provider: 'elevenlabs', month_usd: 0.5, all_usd: 0.5 }],
  usage: { github: { period_start: '2026-12-01', minutes: 3000, complete: true }, elevenlabs: { used: 77000, limit: 95823, reset_at: '2026-12-17T09:58:38Z' } },
  elevenlabs_engine: { remaining: 1, limit: 2 },
  supabase: { db_bytes: 70e6, storage_bytes: 788e6, storage_files: 10 },
  books: [{ id: 'a', state: 'succeeded', total_usd: 0.3 }, { id: 'b', state: 'succeeded', total_usd: 0.5 }, { id: 'c', state: 'failed', total_usd: 0.1 }, { id: 'd', state: 'queued', total_usd: 0 }],
};
const c = calculer(d, '2026-12-12');
assert.equal(c.totalVerse, 35);
assert.equal(c.totalVerseMois, 30, 'seuls les paiements de décembre comptent pour le mois');
assert.equal(c.verse.github, 20);
assert.equal(c.fixe, 0, 'abonnement inactif ignoré, prix inconnu non compté comme 0 caché');
assert.deepEqual(c.prixInconnus, ['ElevenLabs']);
assert.equal(c.gh.minutes, 3000);
assert.ok(Math.abs(c.gh.depassement - 6) < 1e-9, '1000 minutes au-delà × 0,006 $');
assert.equal(c.gh.projection, Math.round(3000 / 12 * 31));
assert.equal(c.usageMois, 2);
assert.ok(Math.abs(c.estimeMois - 8) < 1e-9);
assert.equal(c.elevenlabs.utilise, 77000, 'le relevé horaire prime sur le reste connu du moteur');
assert.equal(c.livres.length, 3, 'un livre sans coût et non publié est masqué');
assert.ok(Math.abs(c.moyennePublie - 0.4) < 1e-9);

// Relevé GitHub du mois précédent : pas de minutes affichées pour ce mois.
const c2 = calculer({ ...d, usage: { github: { period_start: '2026-11-01', minutes: 5000 } } }, '2026-12-12');
assert.equal(c2.gh.minutes, null);
assert.equal(c2.elevenlabs.utilise, 1, 'repli sur le reste connu du moteur');
// Données vides : rien ne casse.
const c3 = calculer({}, '2026-12-12');
assert.equal(c3.totalVerse, 0); assert.equal(c3.moyennePublie, null); assert.equal(c3.elevenlabs, null);
console.log('couts-onglets OK');

// Services : filtre Audio / Vidéo / Commun.
const { filtrer } = await import('../couts-onglets.js');
const ds = { ...d,
  subscriptions: [...d.subscriptions.map((s) => ({ ...s, service: ['github', 'supabase'].includes(s.provider) ? 'commun' : 'audio' })),
    { provider: 'openai', label: 'OpenAI', monthly_usd: 0, active: true, service: 'audio' },
    { provider: 'fal', label: 'fal.ai', monthly_usd: 0, active: true, service: 'video' }],
  payments: [...d.payments, { id: 9, paid_on: '2026-12-12', provider: 'fal', kind: 'recharge', amount_usd: 25 }],
  books: [{ id: 'a', state: 'succeeded', total_usd: 0.8, video_usd: 0.5 }, { id: 'b', state: 'succeeded', total_usd: 0.3, video_usd: 0 }] };
const v = calculer(filtrer(ds, 'video'), '2026-12-12');
assert.equal(v.totalVerse, 25, 'vidéo : seul fal.ai');
assert.equal(v.livres.length, 1); assert.equal(v.totalLivres, 0.5);
assert.equal(v.sub.github, undefined, 'GitHub est commun, pas vidéo');
const a = calculer(filtrer(ds, 'audio'), '2026-12-12');
assert.equal(a.totalVerse, 15, 'audio : ElevenLabs 5 + OpenAI 10, sans GitHub ni fal');
assert.ok(Math.abs(a.totalLivres - 0.6) < 1e-9, 'la part vidéo est retirée du livre');
assert.equal(calculer(filtrer(ds, 'commun'), '2026-12-12').totalVerse, 20);
assert.equal(calculer(filtrer(ds, 'tout'), '2026-12-12').totalVerse, 60);

// Comparaison des services : coût complet = abonnements propres + appels du mois + part du commun (au prorata des appels).
const dc = { ...ds, month_start: '2026-12-01',
  subscriptions: ds.subscriptions.map((s) => (s.provider === 'supabase' ? { ...s, monthly_usd: 20, active: true } : s.provider === 'github' ? { ...s, monthly_usd: 0, active: true } : s)),
  service_usage: { audio: { month_usd: 3, all_usd: 9 }, video: { month_usd: 1, all_usd: 1 } },
  productions: { audio: { total: 10, succeeded: 8, month: 3 }, video: { total: 1, succeeded: 0, month: 1 } } };
const k = comparer(dc, '2026-12-12');
assert.equal(k.commun - (calculer(dc, '2026-12-12').gh.depassement || 0), 20 + dc.subscriptions.filter((s) => s.active && s.service === 'commun' && !['supabase', 'github'].includes(s.provider)).reduce((t, s) => t + Number(s.monthly_usd || 0), 0));
assert.equal(k.partVideo, 0.25);
assert.ok(Math.abs(k.video.commun - k.commun * 0.25) < 1e-9);
assert.ok(Math.abs(k.video.total - (1 + k.commun * 0.25)) < 1e-9, 'vidéo : appels + part du commun');
assert.equal(k.audio.productions, 10); assert.equal(k.video.parProduction, k.video.total);
console.log('services OK');

// Total payé : tout l'argent sorti, jamais ce qui est daté dans le futur ; outils comptés ici mais pas dans le coût d'un service.
const { bilan } = await import('../couts-onglets.js');
const dt = { ...dc, payments: [...ds.payments, { id: 20, paid_on: '2026-12-24', provider: 'chatgpt', kind: 'abonnement', amount_usd: 20 }, { id: 21, paid_on: '2027-01-23', provider: 'github', kind: 'depassement', amount_usd: 25 }],
  subscriptions: [...dc.subscriptions, { provider: 'chatgpt', label: 'ChatGPT Plus', monthly_usd: 20, billing_day: 24, active: true, service: 'outils' }, { provider: 'claude', label: 'Claude', monthly_usd: null, active: true, service: 'outils' }] };
const t = bilan(dt, '2026-12-31');
assert.equal(t.total, 80, '35 + 25 fal + 20 ChatGPT, sans les 25 $ à venir');
assert.equal(t.abonnement + t.credit + t.autre, t.total);
assert.equal(Object.values(t.mois).reduce((a, b) => a + b, 0), t.total, 'les mois redonnent le total');
assert.deepEqual(t.aVenir.map((x) => [x.date, x.montant]), [['2027-01-23', 25], ['2027-01-24', 20]]);
assert.ok(t.manquants.includes('Claude'), 'un prix inconnu est signalé, pas compté comme zéro');
assert.equal(calculer(dt, '2026-12-31').totalVerse, 80);
assert.equal(bilan(dt, '2027-01-23').total, 105, 'le prélèvement compte à partir de sa date');
assert.equal(comparer(dt, '2026-12-12').audio.total, comparer(dc, '2026-12-12').audio.total, 'les outils ne changent pas le coût d’un livre');
assert.equal(bilan({}, '2026-12-31').total, 0);
console.log('bilan OK');
