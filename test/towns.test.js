import test from 'node:test'; import assert from 'node:assert/strict'; import { newest } from '../towns.js';
const claim = (amount, time, rank = 'normal') => ({ rank, mainsnak: { datavalue: { value: { amount } } }, qualifiers: time && { P585: [{ datavalue: { value: { time } } }] } });
test('population is the newest listed count, ignoring retired ones', () => {
  assert.equal(newest([claim('+3000', '+2010-04-01'), claim('+4200', '+2020-04-01'), claim('+9', '+2023-01-01', 'deprecated')]), 4200);
  assert.equal(newest([claim('+77')]), 77); assert.equal(newest([]), 0);
});
