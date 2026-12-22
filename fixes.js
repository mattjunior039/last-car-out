// Lists changes worth trying, and scores each against the unchanged town.
import { metres } from './osm.js';
export const SEEDS = [1, 2, 3];

export function apply(s, fix) {
  if (!fix) return s;
  const out = { ...s };
  for (const [k, v] of Object.entries(fix.patch)) out[k] = Array.isArray(v) ? [...(s[k] || []), ...v] : v;
  if (fix.carShare) out.cars = Math.round(s.cars * fix.carShare);
  return out;
}

export function candidates(net, s, base) {
  const main = new Set(net.links.filter(l => l.main).map(l => l.name)), twoWay = new Set(net.links.filter(l => l.main && l.rev >= 0).map(l => l.name));
  const jammed = [...new Set(base.roads.map(r => r.name).filter(n => main.has(n) && n !== 'unnamed road'))].slice(0, 6), list = [], done = new Set();
  for (const r of jammed) {
    if (done.has(r)) continue; const names = sameRoad(net, r); names.forEach(n => done.add(n));
    if (names.some(n => twoWay.has(n))) list.push({ id: `flow:${r}`, kind: 'road', title: r, action: 'All lanes outbound', note: 'Needs traffic control, and leaves fire engines no lane in.', patch: { contraflow: names } });
    list.push({ id: `lane:${r}`, kind: 'road', title: r, action: 'Add one lane outbound', note: 'A construction project, not a same-day step.', patch: { addLane: names } });
  }
  for (const c of shortcuts(net, base)) list.push({ id: `link:${c.a}-${c.b}`, kind: 'road', title: `${c.from} to ${c.to}`, action: `Open a ${Math.round(c.len / 10) * 10} m link`, note: 'Check the ground first: the model cannot see houses, walls or cliffs.', patch: { newLinks: [{ a: c.a, b: c.b }] } });
  list.push({ id: 'cars', kind: 'people', title: 'Take fewer cars', action: '3 in 10 cars stay home', note: 'Families travel together in one car.', patch: {}, carShare: .7 });
  if (!s.waves) list.push({ id: 'waves', kind: 'people', title: 'Leave in two waves', action: 'Farthest homes go first', note: 'Closer homes wait for the first wave to leave.', patch: { waves: true } });
  return list;
}

// "Skyway" becomes "Skyway Road" at the town line. Treat them as one road when they touch.
function sameRoad(net, name) {
  const stem = n => n.replace(/ (Road|Street|Avenue|Drive|Boulevard|Highway|Way|Lane)$/, ''), at = new Set(net.links.filter(l => l.name === name).flatMap(l => [l.a, l.b]));
  return [...new Set([name, ...net.links.filter(l => l.main && stem(l.name) === stem(name) && (at.has(l.a) || at.has(l.b))).map(l => l.name)])];
}

// Pairs of nearby junctions that are far apart by road at the height of the jam.
function shortcuts(net, base, want = 6) {
  const d = base.peakDist, cell = .0025, grid = new Map(), found = [], key = (y, x) => `${y},${x}`; if (!d) return [];
  const nameAt = []; for (const l of net.links) for (const n of [l.a, l.b]) if (!nameAt[n] || nameAt[n] === 'unnamed road') nameAt[n] = l.name;
  const near = i => [Math.floor(net.lat[i] / cell), Math.floor(net.lon[i] / cell)];
  const used = new Set(net.homes.map(h => h.node));
  net.lat.forEach((_, i) => { if (isFinite(d[i])) { const k = key(...near(i)); grid.has(k) ? grid.get(k).push(i) : grid.set(k, [i]); } });
  for (const i of used) {
    if (!isFinite(d[i])) continue; const [y, x] = near(i);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const j of grid.get(key(y + dy, x + dx)) || []) {
      const gain = d[i] - d[j]; if (gain < 300) continue;
      const len = metres(net.lat[i], net.lon[i], net.lat[j], net.lon[j]);
      if (len > 40 && len < 250 && nameAt[i] !== nameAt[j]) found.push({ a: i, b: j, len, gain, from: nameAt[i], to: nameAt[j] });
    }
  }
  found.sort((p, q) => q.gain - p.gain); const picked = [];
  for (const f of found) if (picked.length < want && picked.every(p => metres(net.lat[p.a], net.lon[p.a], net.lat[f.a], net.lon[f.a]) > 400)) picked.push(f);
  return picked;
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
// Same seed against same seed, so luck in who leaves when cancels out.
export function compare(base, tried) {
  // As a share of cars, so a plan with fewer cars gets no credit just for having fewer to count.
  const share = r => r.n ? (r.exposed + r.stranded) / r.n : 0, saved = tried.map((r, i) => (share(base[i]) - share(r)) * base[i].n);
  const mins = tried.map((r, i) => r.t90 != null && base[i].t90 != null ? base[i].t90 - r.t90 : null);
  const ok = mins.every(m => m != null);
  return { saved: Math.round(mean(saved)), savedLow: Math.min(...saved), before: mean(base.map(share)), after: mean(tried.map(share)), minutes: ok ? mean(mins) : null, low: ok ? Math.min(...mins) : null, high: ok ? Math.max(...mins) : null };
}
// Fewer cars met by fire (or stuck for good) first; when that is equal, more minutes saved.
export const better = (p, q) => q.saved - p.saved || (q.minutes ?? 0) - (p.minutes ?? 0);
