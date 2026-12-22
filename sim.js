// Evacuation engine: every link holds a limited number of cars and lets a limited number out per second, so jams spill back.
import { metres } from './osm.js';

const CAR_SPACE = 7.5;        // metres of lane per queued car
const REROUTE = 120;          // drivers re-choose their route this often, seconds
const UNSTICK = 300;          // a blocked car squeezes through after this long; stops circular jams from locking for ever
export const BURN = 3600;            // nobody can enter a road for this long after fire reaches it; cars already on it drive on
const REVERSED = 2 / 3;       // a lane turned round carries less than a normal one: wrong-side signs, blocked turns, merging at each end
const MAX_T = 24 * 3600;
const LONG_THIN = 3;          // fire ellipse length to width

export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// Metres per second along a compass bearing in radians. fire = {lat, lon, toward (degrees, 0 = north), kmh, start (minutes)}
export function fireSpeed(fire, bearing) {
  const e = Math.sqrt(1 - 1 / LONG_THIN ** 2);
  return fire.kmh / 3.6 * (1 - e) / (1 - e * Math.cos(bearing - fire.toward * Math.PI / 180));
}
// Seconds until fire reaches a point.
export function fireArrival(fire, lat, lon) {
  const d = metres(fire.lat, fire.lon, lat, lon);
  const bearing = Math.atan2((lon - fire.lon) * Math.cos(fire.lat * Math.PI / 180) * 111320, (lat - fire.lat) * 110540);
  return (fire.start || 0) * 60 + (d ? d / fireSpeed(fire, bearing) : 0);
}

function route(nNodes, links, into, isExit, shut, dist, next) {
  dist.fill(Infinity); next.fill(-1);
  const heapD = [], heapN = [];
  const push = (d, n) => {
    let i = heapD.length; heapD.push(d); heapN.push(n);
    while (i) { const p = i - 1 >> 1; if (heapD[p] <= d) break; heapD[i] = heapD[p]; heapN[i] = heapN[p]; i = p; }
    heapD[i] = d; heapN[i] = n;
  };
  for (let n = 0; n < nNodes; n++) if (isExit[n]) { dist[n] = 0; push(0, n); }
  while (heapD.length) {
    const d = heapD[0], u = heapN[0], ld = heapD.pop(), ln = heapN.pop(), size = heapD.length;
    if (size) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= size) break; if (c + 1 < size && heapD[c + 1] < heapD[c]) c++; if (heapD[c] >= ld) break; heapD[i] = heapD[c]; heapN[i] = heapN[c]; i = c; }
      heapD[i] = ld; heapN[i] = ln;
    }
    if (d > dist[u]) continue;
    for (const e of into[u]) {
      const l = links[e];
      if (isExit[l.a] || l.lanes <= 0 || shut(l)) continue;
      const k = d + Math.max(l.len / l.v, l.q.length / l.rate);
      if (k < dist[l.a]) { dist[l.a] = k; next[l.a] = e; push(k, l.a); }
    }
  }
}

export function simulate(net, scenario = {}) {
  const s = { cars: net.cars, window: 30, waves: false, contraflow: [], addLane: [], newLinks: [], closedExits: [], fire: null, burn: BURN, capacity: 1, reversed: REVERSED, seed: 1, record: false, ...scenario };
  const nNodes = net.lat.length, random = rng(s.seed), dt = 2;
  const links = net.links.map(l => ({ ...l, perLane: l.perLane * s.capacity }));
  for (const { a, b } of s.newLinks) {
    const pts = [[net.lat[a], net.lon[a]], [net.lat[b], net.lon[b]]], len = Math.max(1, metres(...pts[0], ...pts[1]));
    const l = { a, b, len, v: 9, perLane: 500 * s.capacity, lanes: 1, name: 'new link', main: false, pts, rev: links.length + 1 };
    links.push(l, { ...l, a: b, b: a, pts: [...pts].reverse(), rev: links.length });
  }
  const into = Array.from({ length: nNodes }, () => []), isExit = new Uint8Array(nNodes), exitOf = new Map();
  for (const x of net.exits) if (!s.closedExits.includes(x.id)) for (const n of x.nodes) { isExit[n] = 1; exitOf.set(n, x.id); }
  links.forEach((l, i) => {
    into[l.b].push(i);
    l.rate = l.perLane * l.lanes / 3600; l.q = []; l.delay = 0; l.last = -1e9; l.credit = 1; l.seen = 0; l.on = false;
    l.fireAt = s.fire ? Math.min(...l.pts.map(p => fireArrival(s.fire, p[0], p[1]))) : Infinity;
  });
  const dist = new Float64Array(nNodes), next = new Int32Array(nNodes);
  let t = 0;
  const shut = l => t >= l.fireAt && t < l.fireAt + s.burn;
  route(nNodes, links, into, isExit, () => false, dist, next);

  // Road changes apply to the direction that leads out of town.
  const outbound = l => dist[l.b] < dist[l.a], flipped = [];
  // Which side of a divided road runs inbound: judged by distance to the edge if every road ran both ways.
  const far = new Float64Array(nNodes);
  if (s.contraflow.length) {
    const both = links.flatMap(l => [l, { ...l, a: l.b, b: l.a }]), intoBoth = into.map(() => []);
    both.forEach((l, i) => intoBoth[l.b].push(i)); route(nNodes, both, intoBoth, isExit, () => false, far, new Int32Array(nNodes));
  }
  links.forEach((l, i) => {
    if (l.rev >= 0 || far[l.b] <= far[l.a] || !s.contraflow.includes(l.name)) return;
    into[l.b].splice(into[l.b].indexOf(i), 1); [l.a, l.b] = [l.b, l.a]; into[l.b].push(i); flipped.push(i); l.perLane *= s.reversed;
  });
  for (const l of links) if (outbound(l)) {
    if (s.contraflow.includes(l.name) && l.rev >= 0) { l.turned = links[l.rev].lanes; links[l.rev].lanes = 0; }
    if (s.addLane.includes(l.name)) l.lanes++;
  }
  for (const l of links) { const turned = l.turned || 0; l.rate = l.perLane * (l.lanes + turned * s.reversed) / 3600; l.room = Math.max(2, l.len * (l.lanes + turned) / CAR_SPACE); }

  // Cars are spread along residential streets by length.
  const total = net.homes.reduce((x, h) => x + h.w, 0), n = total ? Math.round(s.cars) : 0, home = new Int32Array(n), leave = new Float64Array(n);
  const mid = net.homes.map(h => dist[h.node]).filter(isFinite).sort((a, b) => a - b), half = mid[mid.length >> 1];
  for (let c = 0, h = 0, sum = 0; c < n; c++) {
    while (h < net.homes.length - 1 && sum + net.homes[h].w < (c + .5) / n * total) sum += net.homes[h++].w;
    home[c] = net.homes[h].node;
    leave[c] = random() * s.window * 60 + (s.waves && dist[home[c]] <= half ? s.window * 60 : 0);
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => leave[a] - leave[b]);
  const homeFire = new Map();
  if (s.fire) for (const h of net.homes) homeFire.set(h.node, fireArrival(s.fire, net.lat[h.node], net.lon[h.node]));

  const recC = [], recL = [], recT = [], log = s.record ? (c, l) => { recC.push(c); recL.push(l); recT.push(t); } : () => {};
  const outT = [], byExit = {}, waiting = new Map(), burning = s.fire ? links.filter(l => isFinite(l.fireAt)).sort((a, b) => a.fireAt - b.fireAt) : [];
  const exposedAt = new Float32Array(n).fill(Infinity), gone = new Uint8Array(n), atHome = new Map();
  if (s.fire) { home.forEach((h, c) => atHome.has(h) ? atHome.get(h).push(c) : atHome.set(h, [c])); }
  const homesByFire = [...homeFire].filter(([h, at]) => atHome.has(h) && isFinite(at)).sort((a, b) => a[1] - b[1]);
  let active = [], departed = 0, exposed = 0, burnt = 0, burntHomes = 0, onRoad = 0, peak = -1, peakDist = null;
  const enter = (l, c) => {
    if (!l.on) { l.on = true; active.push(l); l.credit = Math.min(l.credit + (t - l.seen) * l.rate, 1 + l.rate * dt); l.seen = t; }
    l.q.push([t + l.len / l.v, c, t]); log(c, l.id);
  };
  links.forEach((l, i) => { l.id = i; });
  const outCar = [], leaveTown = (c, node) => { outT.push(t); outCar.push(c); byExit[exitOf.get(node)] = (byExit[exitOf.get(node)] || 0) + 1; log(c, -1); };
  const expose = c => { if (exposedAt[c] === Infinity) { exposedAt[c] = t; exposed++; } };

  for (; outT.length < n && t < MAX_T; t += dt) {
    while (burnt < burning.length && burning[burnt].fireAt <= t) for (const x of burning[burnt++].q) expose(x[1]);
    while (burntHomes < homesByFire.length && homesByFire[burntHomes][1] <= t) for (const c of atHome.get(homesByFire[burntHomes++][0])) if (!gone[c]) expose(c);
    if (t % REROUTE === 0) {
      route(nNodes, links, into, isExit, shut, dist, next);
      if (onRoad > peak) { peak = onRoad; peakDist = Float64Array.from(dist); }
    }
    while (departed < n && leave[order[departed]] <= t) { const c = order[departed++]; if (!waiting.has(home[c])) waiting.set(home[c], []); waiting.get(home[c]).push(c); }

    const shift = active.length ? Math.floor(random() * active.length) : 0, now = active; let moved = false;
    for (let k = 0; k < now.length; k++) {
      const l = now[(k + shift) % now.length];
      l.credit = Math.min(l.credit + (t - l.seen) * l.rate, 1 + l.rate * dt); l.seen = t;
      while (l.q.length && l.q[0][0] <= t && l.credit >= 1) {
        const [ready, c, since] = l.q[0];
        if (!isExit[l.b]) {
          const e = next[l.b]; if (e < 0) break;
          const m = links[e]; if (shut(m)) break;
          if (m.q.length >= m.room && t - Math.max(l.last, ready) < UNSTICK) break;
          l.q.shift(); enter(m, c);
        } else { l.q.shift(); onRoad--; leaveTown(c, l.b); }
        l.delay += t - since - l.len / l.v; l.credit--; l.last = t; moved = true;
      }
    }
    active = active.filter(l => l.q.length || (l.on = false));

    for (const [node, cars] of waiting) {
      if (isExit[node]) { cars.forEach(c => { gone[c] = 1; leaveTown(c, node); }); waiting.delete(node); continue; }
      const m = links[next[node]]; if (!m || shut(m)) continue;
      while (cars.length && m.q.length < m.room) { gone[cars[0]] = 1; enter(m, cars.shift()); onRoad++; moved = true; }
      if (!cars.length) waiting.delete(node);
    }
    // Nobody can move and no road will reopen: the rest are stranded.
    if (!moved && departed === n && !active.some(l => isExit[l.b] || next[l.b] >= 0) && ![...waiting.keys()].some(k => next[k] >= 0)
      && (!s.fire || burnt === burning.length && t > (burning.at(-1)?.fireAt ?? 0) + s.burn + REROUTE)) break;
  }

  const at = q => outT.length >= n * q && n ? outT[Math.min(outT.length - 1, Math.ceil(n * q) - 1)] / 60 : null;
  const roads = {}; for (const l of links) if (l.delay > 0) roads[l.name] = (roads[l.name] || 0) + l.delay / 3600;
  // A car met by fire that also never gets out is one car, not two.
  let hit = 0; const got = new Uint8Array(n); for (const c of outCar) got[c] = 1; for (let c = 0; c < n; c++) if (!got[c] || exposedAt[c] < Infinity) hit++;
  const result = {
    n, out: outT.length, exposed, hit, stranded: n - outT.length, t50: at(.5), t90: at(.9), last: outT.length ? outT.at(-1) / 60 : null, end: t / 60,
    outT, byExit, flipped, roads: Object.entries(roads).map(([name, hours]) => ({ name, hours })).sort((a, b) => b.hours - a.hours), peakDist,
  };
  if (s.record) result.trips = { ...pack(n, recC, recL, recT), exposedAt };
  return result;
}

// Groups events by car: car c owns events from[c] to from[c + 1].
function pack(n, recC, recL, recT) {
  const from = new Int32Array(n + 1); for (const c of recC) from[c + 1]++;
  for (let c = 0; c < n; c++) from[c + 1] += from[c];
  const fill = from.slice(), link = new Int32Array(recC.length), time = new Float32Array(recC.length);
  recC.forEach((c, i) => { const k = fill[c]++; link[k] = recL[i]; time[k] = recT[i]; });
  return { from, link, time };
}
