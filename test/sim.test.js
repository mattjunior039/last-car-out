import test from 'node:test'; import assert from 'node:assert/strict';
import { simulate, fireArrival } from '../sim.js'; import { buildNetwork } from '../osm.js'; import { town } from './helpers.js';
const adds = r => assert.equal(r.out + r.stranded, r.n);

test('900 cars leave down one 900-per-hour lane in about an hour', () => { const r = simulate(town(), { window: 0 }); adds(r); assert.ok(Math.abs(r.last - 60) < 4, `took ${r.last}`); });
test('an extra lane halves it, and a reversed lane helps two-thirds as much', () => {
  assert.ok(Math.abs(simulate(town(), { window: 0, addLane: ['East Rd'] }).last - 30) < 3);
  assert.ok(Math.abs(simulate(town(), { window: 0, contraflow: ['East Rd'] }).last - 36) < 3);
});
test('every lane count and road type carries what it should', () => {
  for (const [lanes, highway, cars, perHour] of [[2, 'secondary', 900, 900], [4, 'secondary', 1800, 1800], [6, 'secondary', 2700, 2700], [8, 'secondary', 3600, 3600], [2, 'trunk', 1600, 1600], [4, 'trunk', 3200, 3200], [6, 'tertiary', 2100, 2100]]) {
    const r = simulate(town({ lanes, highway, cars }), { window: 0 }), flow = cars * .8 / (r.outT[Math.floor(cars * .9)] - r.outT[Math.floor(cars * .1)]) * 3600;
    assert.ok(Math.abs(flow / perHour - 1) < .03, `${highway}, ${lanes / 2} out: ${Math.round(flow)} an hour, not ${perHour}`);
  }
});
test('two exits share the traffic; closing one sends everyone to the other', () => {
  const net = town({ west: true }), both = simulate(net, { window: 0 }), one = simulate(net, { window: 0, closedExits: ['West Rd, west'] });
  assert.equal(Object.keys(both.byExit).length, 2); assert.equal(one.byExit['East Rd, east'], 900); assert.ok(one.last > both.last * 1.5);
});
test('no way out: everyone is stranded and the run ends', () => { const r = simulate(town({ east: false })); adds(r); assert.equal(r.stranded, 900); assert.equal(r.t90, null); });
test('an empty map does not crash', () => { const r = simulate(buildNetwork({ elements: [] }, { bbox: [0, 0, 1, 1], cars: 50 })); assert.equal(r.n, 0); });
test('fire runs fastest downwind', () => {
  const f = { lat: 0, lon: 0, toward: 90, kmh: 6 };
  assert.ok(Math.abs(fireArrival(f, 0, .009) - 1002 / (6 / 3.6)) < 2); assert.ok(fireArrival(f, 0, -.009) > 10 * fireArrival(f, 0, .009));
});
test('fire exposes cars and holds the rest back, but nobody disappears', () => {
  const calm = simulate(town(), { window: 60 }), r = simulate(town(), { window: 60, fire: { lat: 0, lon: .008, toward: 270, kmh: 3 } });
  adds(r); assert.ok(r.exposed > 0 && r.exposed < r.n); assert.equal(r.out, r.n); assert.ok(r.last > calm.last);
});
test('fire on the only exit still ends with every car counted', () => adds(simulate(town(), { fire: { lat: 0, lon: .012, toward: 90, kmh: 2 } })));
test('same seed, same answer', () => assert.deepEqual(simulate(town(), { seed: 7 }).outT, simulate(town(), { seed: 7 }).outT));
test('recorded trips move forward in time and finish', () => {
  const r = simulate(town({ west: true }), { record: true, fire: { lat: 0, lon: .01, toward: 270, kmh: 3 } }), { from, link, time } = r.trips; let out = 0;
  for (let c = 0; c < r.n; c++) { for (let i = from[c] + 1; i < from[c + 1]; i++) assert.ok(time[i] >= time[i - 1]); const e = link[from[c + 1] - 1]; if (e === -1) out++; }
  assert.equal(out, r.out); assert.equal(r.trips.exposedAt.filter(isFinite).length, r.exposed);
});
test('one-way roads tagged backwards are read the right way round', () => {
  const el = [{ type: 'node', id: 1, lat: 0, lon: 0 }, { type: 'node', id: 2, lat: 0, lon: .001 }, { type: 'way', id: 3, nodes: [1, 2], tags: { highway: 'primary', oneway: '-1' } }];
  const net = buildNetwork({ elements: el }, { bbox: [-1, -1, 1, 1] }); assert.equal(net.links.length, 1); assert.ok(net.lon[net.links[0].a] > net.lon[net.links[0].b]);
});
test('turning a divided road outbound uses the inbound side as well', () => {
  const N = (id, lat, lon) => ({ type: 'node', id, lat, lon }), way = (id, nodes, tags) => ({ type: 'way', id, nodes, tags });
  const el = [N(1, 0, 0), N(2, .001, 0), N(3, 0, .02), N(4, .0003, .02), way(10, [1, 2], { highway: 'residential', name: 'Home St', lanes: '8' }),
    way(11, [1, 3], { highway: 'secondary', name: 'East Rd', oneway: 'yes', lanes: '1' }), way(12, [4, 1], { highway: 'secondary', name: 'East Rd', oneway: 'yes', lanes: '1' })];
  const net = buildNetwork({ elements: el }, { bbox: [-.01, -.015, .01, .015], cars: 900 }), a = simulate(net, { window: 0 }), b = simulate(net, { window: 0, contraflow: ['East Rd'] });
  assert.ok(b.last < a.last * .66, `${a.last} to ${b.last}`); assert.equal(b.flipped.length, 1); adds(b);
});
test('every stretch of the inbound side turns outbound, even where the quickest legal way out is to drive in and turn round', () => {
  const N = (id, lat, lon) => ({ type: 'node', id, lat, lon }), way = (id, nodes, name, tags) => ({ type: 'way', id, nodes, tags: { highway: 'secondary', name, oneway: 'yes', lanes: '1', ...tags } });
  const el = [N(1, 0, 0), N(2, .001, 0), N(3, 0, .02), N(4, .0003, .02), N(5, .0003, .01), N(6, .0003, .005), way(10, [1, 2], 'Home St', { highway: 'residential', oneway: 'no', lanes: '24' }),
    way(11, [1, 3], 'East Rd'), way(12, [4, 5], 'East Rd'), way(13, [5, 6], 'East Rd'), way(14, [6, 1], 'East Rd')];
  const net = buildNetwork({ elements: el }, { bbox: [-.01, -.015, .01, .015], cars: 900 }), a = simulate(net, { window: 0 }), b = simulate(net, { window: 0, contraflow: ['East Rd'] });
  assert.equal(b.flipped.length, 3); assert.ok(b.last < a.last * .66, `${a.last} to ${b.last}`); adds(b);
});
test('every road counts as out at the town edge, however far away its next junction is', () => {
  const N = (id, lat, lon) => ({ type: 'node', id, lat, lon }), way = (id, nodes, name, tags) => ({ type: 'way', id, nodes, tags: { highway: 'secondary', name, oneway: 'yes', lanes: '1', ...tags } });
  // Outbound side: no junction for 9 km. Inbound side: one just past the edge.
  const el = [N(1, 0, 0), N(2, .001, 0), N(3, 0, .016), N(8, 0, .1), N(4, .0003, .016), N(9, .0003, .1), N(7, 0, .005), way(10, [1, 2], 'Home St', { highway: 'residential', oneway: 'no', lanes: '24' }),
    way(11, [1, 7], 'East Rd', { oneway: 'no', lanes: '4' }), way(12, [7, 3, 8], 'East Rd'), way(13, [9, 4], 'East Rd'), way(14, [4, 7], 'East Rd')];
  const net = buildNetwork({ elements: el }, { bbox: [-.01, -.015, .01, .015], cars: 900 }), a = simulate(net, { window: 0 }), b = simulate(net, { window: 0, contraflow: ['East Rd'] });
  assert.deepEqual(net.exits.flatMap(x => x.nodes).map(n => net.lon[n]), [.016, .016]);
  assert.ok(b.last < a.last * .66, `${a.last} to ${b.last}`); adds(b);
});
test('streets with no drawn connection to any way out are not counted as homes', () => {
  const N = (id, lat, lon) => ({ type: 'node', id, lat, lon }), way = (id, nodes, tags) => ({ type: 'way', id, nodes, tags });
  const net = buildNetwork({ elements: [N(1, 0, 0), N(2, .001, 0), N(3, 0, .02), N(4, .005, .005), N(5, .006, .005), way(10, [1, 2], { highway: 'residential', name: 'Home St' }),
    way(11, [1, 3], { highway: 'secondary', name: 'East Rd' }), way(12, [4, 5], { highway: 'residential', name: 'Island St' })] }, { bbox: [-.01, -.015, .01, .015], cars: 100 });
  assert.equal(net.homes.length, 2); assert.equal(simulate(net, { window: 0 }).stranded, 0);
});
test('a car met by fire that never gets out is counted once', () => { const r = simulate(town({ east: false }), { fire: { lat: 0, lon: 0, toward: 90, kmh: 5 } }); assert.equal(r.stranded, 900); assert.ok(r.exposed > 0); assert.equal(r.hit, 900); });
test('a stretch with no lane count, between stretches that have one, takes the smaller of the two; a loose end does not', () => {
  const N = (id, lon) => ({ type: 'node', id, lat: 0, lon }), way = (id, a, b, tags) => ({ type: 'way', id, nodes: [a, b], tags: { highway: 'secondary', name: 'Main St', ...tags } });
  const net = buildNetwork({ elements: [N(1, 0), N(2, .001), N(3, .002), N(4, .003), N(5, .004), N(6, .005), way(10, 1, 2, { lanes: '4' }), way(11, 2, 3), way(12, 3, 4), way(13, 4, 5, { lanes: '6' }), way(14, 5, 6)] }, { bbox: [-1, -1, 1, 1] });
  assert.deepEqual(net.links.filter((_, i) => i % 2 === 0).map(l => l.lanes), [2, 2, 2, 3, 1]);
});
