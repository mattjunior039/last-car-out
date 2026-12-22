// Compares the model with NIST Technical Note 2252 on the 2018 Camp Fire. Run: node tools/paradise-check.mjs
import fs from 'node:fs'; import { toNetwork } from '../towns.js'; import { simulate, fireArrival } from '../sim.js';
const net = toNetwork(JSON.parse(fs.readFileSync(new URL('../data/paradise.json', import.meta.url))));
const closedExits = ['New Skyway, north', 'Skyway Road, north', 'Centerville Road, north', 'Centerville Road, west', 'Honey Run Road, west'];
export const fire = { lat: 39.74, lon: -121.41, toward: 280, kmh: 6.5, start: -90 };
const clock = m => m == null ? 'never' : `${String(8 + Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
const run = x => [1, 2, 3].map(seed => simulate(net, { closedExits, fire, window: 60, seed, ...x }));
const mean = (rs, f) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
console.log('fire reaches: ' + Object.entries({ 'Pentz/Bille': [39.7703, -121.5794], 'Pearson/Pentz': [39.7477, -121.5724], 'Wagstaff/Skyway': [39.7777, -121.6063], 'Clark/American Way': [39.7367, -121.6129], 'Lower Skyway': [39.7449, -121.6521], 'Neal/Skyway': [39.7462, -121.6381] }).map(([k, p]) => `${k} ${clock(fireArrival(fire, ...p) / 60)}`).join(', '));
const both = ['Skyway', 'Skyway Road', 'Clark Road'];
for (const [name, x] of Object.entries({ 'no fire': { fire: null }, 'no fire, contraflow': { fire: null, contraflow: both }, 'fire': {}, 'fire, contraflow': { contraflow: both }, 'fire, contraflow, 2 h to leave': { contraflow: both, window: 120 }, 'fire, contraflow, 12,000 cars': { contraflow: both, cars: 12000 }, 'fire, contraflow, 18,000 cars': { contraflow: both, cars: 18000 } })) {
  const rs = run(x), r = rs[0];
  console.log(`${name.padEnd(32)} out ${Math.round(mean(rs, r => r.out))} exposed ${Math.round(mean(rs, r => r.exposed))} stranded ${r.stranded} | half out ${clock(r.t50)} 90% ${clock(r.t90)} last ${clock(r.last)} | ${r.roads.slice(0, 4).map(q => q.name).join(', ')} | ${Object.entries(r.byExit).map(([k, v]) => k.split(',')[0] + ' ' + v).join(', ')}`);
}
