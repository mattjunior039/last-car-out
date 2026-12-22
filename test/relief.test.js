import test from 'node:test'; import assert from 'node:assert/strict'; import { shade } from '../relief.js';
test('slopes facing the north-west light are brighter than slopes facing away, and open water is blue', () => {
  const w = 60, h = Float32Array.from({ length: w * w }, (_, i) => { const x = i % w; return x < 5 ? 1 : 100 + 20 * (x < 32 ? x : 64 - x); }), px = shade(h, w, w, 20), at = x => [...px.slice((30 * w + x) * 4, (30 * w + x) * 4 + 3)], sum = c => c[0] + c[1] + c[2];
  assert.ok(sum(at(20)) > sum(at(45))); const sea = at(1); assert.ok(sea[2] > sea[0]);
  const flat = shade(new Float32Array(w * w).fill(1), w, w, 20); assert.ok(flat[2] < flat[0] + 10, 'low flat land is not painted as sea');
});
