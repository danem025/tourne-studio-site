import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const m = await import('../batch-intake.mjs');
const f = (p, type='') => new File([readFileSync(new URL('./fixtures/' + p, import.meta.url))], p, { type });
const { items, skipped } = await m.collectBooks([f('lot.zip'), f('z64.zip'), f('one.pdf'), f('one.pdf')]);
const names = items.map(i => i.name);
assert.deepEqual(names, ['Un été.pdf', 'stocke.PDF', 'big.pdf', 'one.pdf', 'one.pdf']);
assert.deepEqual(skipped.map(s => s.reason), ['pas un PDF']);
for (const it of items) { const file = await it.load(); const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()); assert.equal(head, '%PDF-'); assert.equal(file.size, it.size); }
const r = await m.runPool([1,2,3,4,5], 2, async x => { if (x === 3) throw new Error('boom'); return x * 2; });
assert.deepEqual(r.map(x => x.status || x), [2, 4, 'error', 8, 10]);
const e = m.batchEstimate({ usd_per_book: 0.35, usd_per_book_high: 0.6, chars_per_book: 2500, max_cost_per_book_usd: 10, el_chars_remaining: 30000, el_chars_limit: 95000, chars_ahead: 5000 }, 100);
assert.equal(e.fitNow, 9); assert.equal(e.waiting, 91); assert.equal(e.monthsNeeded, 3); assert.equal(Math.round(e.usd), 35);
console.log('batch-intake OK', names.length, 'livres');
