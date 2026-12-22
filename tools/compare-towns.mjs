// Runs every saved town with no fire and writes data/towns.json, the list behind the search box and docs/towns.html.
// One town: node tools/compare-towns.mjs <id>   All of them, a few at a time: node tools/compare-towns.mjs
import fs from 'node:fs'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { toNetwork } from '../towns.js'; import { simulate } from '../sim.js'; import { SEEDS, buildPlan } from '../fixes.js';
const data = new URL('../data/', import.meta.url), id = process.argv[2];
if (id) {
  const t = JSON.parse(fs.readFileSync(new URL(`${id}.json`, data))), net = toNetwork(t), s = { cars: net.cars, window: 60, closedExits: [], fire: null };
  const each = async x => SEEDS.map(seed => simulate(net, { ...x, seed })), before = await each(s), plan = await buildPlan(net, s, before, each), t90 = before.reduce((a, r) => a + (r.t90 ?? Infinity), 0) / before.length;
  const outs = Object.values(before[0].byExit).sort((a, b) => b - a), busiest = Object.entries(before[0].byExit).sort((a, b) => b[1] - a[1])[0];
  console.log(JSON.stringify({ id, query: t.query, name: t.name, cars: net.cars, guessed: net.guessed, minutes: Math.round(t90), ways: outs.filter(x => x > net.cars * .02).length, busiest: busiest?.[0].split(',')[0], share: Math.round(busiest?.[1] / net.cars * 100),
    plan: plan ? plan.steps.map(x => x.f.kind === 'road' ? `${x.f.title}, all lanes out` : x.f.title) : [], planMinutes: plan ? Math.round(t90 - plan.steps.at(-1).minutes) : null }));
} else {
  const ids = fs.readdirSync(data).filter(f => f.endsWith('.json') && f !== 'towns.json').map(f => f.slice(0, -5)), out = [];
  await Promise.all(Array.from({ length: 7 }, async () => { for (let i; (i = ids.pop());) await new Promise(done => { let text = ''; const p = spawn(process.execPath, [fileURLToPath(import.meta.url), i], { stdio: ['ignore', 'pipe', 'inherit'] }); p.stdout.on('data', d => text += d); p.on('close', () => { try { out.push(JSON.parse(text)); } catch { console.log('FAILED', i); } done(); }); }); }));
  out.sort((a, b) => b.minutes - a.minutes); fs.writeFileSync(new URL('towns.json', data), JSON.stringify(out, null, 1)); for (const t of out) console.log(String(t.minutes).padStart(4), '→', String(t.planMinutes ?? '-').padStart(4), t.name.padEnd(24), t.cars, 'cars', t.ways, 'ways out', `${t.busiest} ${t.share}%`, t.guessed ? 'GUESSED' : '', '|', t.plan.join(' + '));
}
