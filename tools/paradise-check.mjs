// Compares the model with NIST Technical Note 2252 on the 2018 Camp Fire. Run: node tools/paradise-check.mjs [main|burn|cars|leave|wind|turned]; no name runs all six side by side.
import fs from 'node:fs'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { toNetwork } from '../towns.js'; import { simulate, fireArrival } from '../sim.js';
const net = toNetwork(JSON.parse(fs.readFileSync(new URL('../data/paradise.json', import.meta.url))));
const closedExits = ['New Skyway, north', 'Skyway Road, north', 'Centerville Road, north', 'Centerville Road, west', 'Honey Run Road, west'];
export const fire = { lat: 39.74, lon: -121.41, toward: 280, kmh: 6.5, start: -90 };
const clock = m => m == null ? 'never' : `${String(8 + Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
const run = x => [1, 2, 3].map(seed => simulate(net, { closedExits, fire, window: 60, seed, ...x }));
const mean = (rs, f) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
const plan = { cars: 10500, contraflow: ['Skyway', 'Skyway Road', 'Pentz Road', 'Clark Road'] }, pc = rs => (mean(rs, r => r.hit / r.n) * 100).toFixed(1) + '%';
const line = (name, x) => { const a = run(x), b = run({ ...plan, ...x, cars: Math.round((x.cars || 15000) * .7) }); console.log(`${name.padEnd(34)} no plan: 9 in 10 out ${clock(mean(a, r => r.t90))}, met by fire ${pc(a)} | full plan: ${clock(mean(b, r => r.t90))}, ${pc(b)}`); };
const parts = {
  main() {
    console.log('fire reaches: ' + Object.entries({ 'Pentz/Bille': [39.7703, -121.5794], 'Pearson/Pentz': [39.7477, -121.5724], 'Wagstaff/Skyway': [39.7777, -121.6063], 'Clark/American Way': [39.7367, -121.6129], 'Lower Skyway': [39.7449, -121.6521], 'Neal/Skyway': [39.7462, -121.6381] }).map(([k, p]) => `${k} ${clock(fireArrival(fire, ...p) / 60)}`).join(', '));
    const both = ['Skyway', 'Skyway Road', 'Clark Road'];
    for (const [name, x] of Object.entries({ 'no fire': { fire: null }, 'no fire, contraflow': { fire: null, contraflow: both }, 'fire': {}, 'fire, contraflow': { contraflow: both }, 'fire, contraflow, 2 h to leave': { contraflow: both, window: 120 }, 'fire, contraflow, 12,000 cars': { contraflow: both, cars: 12000 }, 'fire, contraflow, 18,000 cars': { contraflow: both, cars: 18000 } })) {
      const rs = run(x), r = rs[0];
      console.log(`${name.padEnd(32)} out ${Math.round(mean(rs, r => r.out))} exposed ${Math.round(mean(rs, r => r.exposed))} stranded ${r.stranded} | half out ${clock(r.t50)} 90% ${clock(mean(rs, r => r.t90))} last ${clock(r.last)} | ${r.roads.slice(0, 4).map(q => q.name).join(', ')} | ${Object.entries(r.byExit).map(([k, v]) => k.split(',')[0] + ' ' + v).join(', ')}`);
    }
  },
  // What the answer leans on. Each guess is changed on its own.
  burn() { for (const m of [15, 30, 60, 120]) line(`fire shuts a road for ${m} min`, { burn: m * 60 }); },
  cars() { for (const cars of [12000, 15000, 18000]) line(`${cars} cars`, { cars }); },
  leave() { for (const window of [60, 90, 120, 180]) line(`everyone sets off within ${window} min`, { window }); },
  wind() { for (const d of [-10, -5, 0, 5, 10]) line(`wind turned ${d} degrees`, { fire: { ...fire, toward: fire.toward + d } }); },
  turned() { for (const reversed of [.5, 2 / 3, 1]) line(`reversed lanes carry ${Math.round(reversed * 100)}%`, { reversed }); },
};
const only = process.argv[2];
if (only) parts[only](); else for (const p of Object.keys(parts)) spawn(process.execPath, [fileURLToPath(import.meta.url), p], { stdio: 'inherit' });
