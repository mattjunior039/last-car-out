import test from 'node:test'; import assert from 'node:assert/strict'; import { hold, shade } from '../relief.js';
test('slopes facing the north-west light are brighter than slopes facing away, and open water is blue', () => {
  const w = 60, h = Float32Array.from({ length: w * w }, (_, i) => { const x = i % w; return x < 5 ? 1 : 100 + 20 * (x < 32 ? x : 64 - x); }), px = shade(h, w, w, 20), at = x => [...px.slice((30 * w + x) * 4, (30 * w + x) * 4 + 3)], sum = c => c[0] + c[1] + c[2];
  assert.ok(sum(at(20)) > sum(at(45))); const sea = at(1); assert.ok(sea[2] > sea[0]);
  const flat = shade(new Float32Array(w * w).fill(1), w, w, 20); assert.ok(flat[2] < flat[0] + 10, 'low flat land is not painted as sea');
});
test('zooming out or dragging never shows past the shaded area', () => {
  const area = { x: 7000, y: 3500 }, inside = v => Math.abs(v.x) + 500 / v.k <= 7000.01 && Math.abs(v.y) + 250 / v.k <= 3500.01;
  for (const v of [{ k: .001, x: 0, y: 0 }, { k: .2, x: 9e4, y: -9e4 }, { k: .1, x: -5000, y: 2000 }]) { hold(v, area, 1000, 500); assert.ok(inside(v), JSON.stringify(v)); }
  const fine = { k: .2, x: 100, y: -50 }; hold(fine, area, 1000, 500); assert.deepEqual(fine, { k: .2, x: 100, y: -50 });
});
test('a small low patch out at sea is sea, but a tall one is an island', () => {
  const w = 80, h = Float32Array.from({ length: w * w }, (_, i) => { const x = i % w, y = i / w | 0, near = (a, b) => Math.hypot(x - a, y - b) < 5; return x > 50 ? 200 : near(15, 20) ? 7 : near(15, 60) ? 40 : 0; }), px = shade(h, w, w, 30), blue = (x, y) => px[(y * w + x) * 4 + 2] > px[(y * w + x) * 4];
  assert.ok(blue(15, 20)); assert.ok(!blue(15, 60)); assert.ok(!blue(70, 40));
});
