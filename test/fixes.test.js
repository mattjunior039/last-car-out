import test from 'node:test'; import assert from 'node:assert/strict';
import { simulate } from '../sim.js'; import { candidates, compare, apply, better, SEEDS, buildPlan, sameAs, badDays } from '../fixes.js'; import { town } from './helpers.js';
const s = { cars: 900, window: 10 };
const score = (net, sc) => { const run = x => SEEDS.map(seed => simulate(net, { ...x, seed })), base = run(sc); return candidates(net, sc, base[0]).map(f => ({ f, ...compare(base, run(apply(sc, f))) })).sort(better); };
test('with one jammed road, widening it comes out on top', () => { const best = score(town(), s)[0]; assert.match(best.f.id, /East Rd/); assert.ok(best.minutes > 15); });
test('with fire, the ranking puts fewer exposed cars first', () => { const r = score(town(), { ...s, fire: { lat: 0, lon: .02, toward: 270, kmh: 2 } }); assert.ok(r[0].saved > 0); for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].saved >= r[i].saved); });
test('applying a fix leaves the original plan alone', () => { const a = { ...s, contraflow: ['X'] }; apply(a, { patch: { contraflow: ['Y'] } }); assert.deepEqual(a.contraflow, ['X']); });
test('fewer cars get no credit just for being fewer', () => { const r = (n, exposed) => ({ n, exposed, stranded: 0, t90: 10 }); assert.equal(compare([r(1000, 500)], [r(700, 350)]).saved, 0); });
const each = net => async x => SEEDS.map(seed => simulate(net, { ...x, seed }));
test('a plan stacks changes, each one better than the last, and keeps a road in for fire engines', async () => {
  const net = town({ west: true, cars: 3000 }), sc = { cars: 3000, window: 10 }, run = each(net), before = await run(sc), p = await buildPlan(net, sc, before, run);
  assert.ok(p.steps.length >= 2); for (let i = 1; i < p.steps.length; i++) assert.ok(p.steps[i].minutes > p.steps[i - 1].minutes);
  assert.ok(net.exits.some(x => !(p.fix.patch.contraflow || []).includes(x.name)), 'some road still lets engines in');
  assert.deepEqual((await run(apply(sc, p.fix))).map(r => r.t90), (await run(apply(sc, p.fix))).map(r => r.t90));
});
test('with only one road, the plan never turns it all outbound', async () => { const net = town(), run = each(net), p = await buildPlan(net, s, await run(s), run); assert.ok(!p.fix.patch.contraflow); });
test('a road change is matched to a share of fewer cars', () => {
  const at = saved => ({ saved, minutes: 0 }), pts = [[.1, at(100)], [.2, at(200)], [.3, at(300)]], f = { fire: {} };
  assert.ok(Math.abs(sameAs(at(150), pts, f) - .15) < 1e-9); assert.equal(sameAs(at(400), pts, f), Infinity); assert.equal(sameAs(at(0), pts, f), null);
});
test('bad days change one thing each and shut the busiest way out', () => {
  const net = town({ west: true }), sc = { ...s, fire: { lat: 0, lon: .1, toward: 270, kmh: 2 } }, d = badDays(sc, simulate(net, sc)); assert.equal(d.length, 7);
  for (const x of d) assert.equal(Object.keys(x.scenario).filter(k => x.scenario[k] !== sc[k]).length, 1, x.name);
});
