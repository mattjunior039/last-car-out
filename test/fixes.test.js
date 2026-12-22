import test from 'node:test'; import assert from 'node:assert/strict';
import { simulate } from '../sim.js'; import { candidates, compare, apply, better, SEEDS } from '../fixes.js'; import { town } from './helpers.js';
const s = { cars: 900, window: 10 };
const score = (net, sc) => { const run = x => SEEDS.map(seed => simulate(net, { ...x, seed })), base = run(sc); return candidates(net, sc, base[0]).map(f => ({ f, ...compare(base, run(apply(sc, f))) })).sort(better); };
test('with one jammed road, widening it comes out on top', () => { const best = score(town(), s)[0]; assert.match(best.f.id, /East Rd/); assert.ok(best.minutes > 15); });
test('with fire, the ranking puts fewer exposed cars first', () => { const r = score(town(), { ...s, fire: { lat: 0, lon: .02, toward: 270, kmh: 2 } }); assert.ok(r[0].saved > 0); for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].saved >= r[i].saved); });
test('applying a fix leaves the original plan alone', () => { const a = { ...s, contraflow: ['X'] }; apply(a, { patch: { contraflow: ['Y'] } }); assert.deepEqual(a.contraflow, ['X']); });
test('fewer cars get no credit just for being fewer', () => { const r = (n, exposed) => ({ n, exposed, stranded: 0, t90: 10 }); assert.equal(compare([r(1000, 500)], [r(700, 350)]).saved, 0); });
