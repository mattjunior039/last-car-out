// Turns OpenStreetMap roads into a network of one-direction links between junctions.
const BIG = /^(motorway|trunk|primary|secondary|tertiary)/;
const HOMES = /^(residential|living_street|unclassified)$/;
// [free speed m/s, cars per hour per lane]. Assumptions: signals and side traffic cut surface roads well below freeway flow.
const kind = h => /^(motorway|trunk)/.test(h) ? [25, 1600] : /^primary/.test(h) ? [18, 900] : /^secondary/.test(h) ? [16, 900]
  : /^tertiary/.test(h) ? [13, 700] : [11, 500];

export function metres(lat1, lon1, lat2, lon2) {
  const x = (lon2 - lon1) * Math.cos(lat1 * Math.PI / 180) * 111320, y = (lat2 - lat1) * 110540;
  return Math.hypot(x, y);
}

export function inPolygon(rings, lat, lon) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > lat !== yj > lat && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Mappers often leave the lane count off a stretch in the middle of a wide road. Read as one lane, it becomes a jam that is not there.
// So a run of such stretches takes the smaller count from the two ends it joins. A run that joins only one is left alone: the road may really narrow.
function gapLanes(ways) {
  const each = w => { const n = parseInt(w.tags.lanes); return !n ? 0 : w.tags.oneway === 'yes' || w.tags.oneway === '-1' ? n : Math.max(1, Math.floor(n / 2)); };
  const roads = new Map(), found = new Map();
  for (const w of ways) if (BIG.test(w.tags.highway) && w.tags.name) roads.has(w.tags.name) ? roads.get(w.tags.name).push(w) : roads.set(w.tags.name, [w]);
  for (const road of roads.values()) {
    const at = new Map(), seen = new Set(); for (const w of road) for (const n of w.nodes) at.has(n) ? at.get(n).push(w) : at.set(n, [w]);
    for (const first of road) {
      if (each(first) || seen.has(first)) continue; const run = [first], ends = new Set(); seen.add(first);
      for (const w of run) for (const n of w.nodes) for (const o of at.get(n)) if (each(o)) ends.add(o); else if (!seen.has(o)) { seen.add(o); run.push(o); }
      if (ends.size > 1) { const lanes = Math.min(...[...ends].map(each)); for (const w of run) found.set(w, lanes); }
    }
  }
  return found;
}

// bbox = [south, west, north, east]. Main roads that run past it are the ways out.
export function buildNetwork(osm, { bbox, polygon = null, cars = 0, name = '' }) {
  const pos = new Map(), ways = [];
  for (const e of osm.elements) {
    if (e.type === 'node') pos.set(e.id, e);
    else if (e.type === 'way' && e.nodes?.length > 1 && e.tags?.highway) ways.push(e);
  }
  const gap = gapLanes(ways), uses = new Map();
  for (const w of ways) w.nodes.forEach((n, i) => uses.set(n, (uses.get(n) || 0) + (i === 0 || i === w.nodes.length - 1 ? 2 : 1)));

  const index = new Map(), lat = [], lon = [], links = [], homes = new Map(), big = new Set();
  const node = id => {
    if (!index.has(id)) { index.set(id, lat.length); lat.push(pos.get(id).lat); lon.push(pos.get(id).lon); }
    return index.get(id);
  };
  const inTown = polygon ? (a, o) => inPolygon(polygon, a, o) : (a, o) => a > bbox[0] && a < bbox[2] && o > bbox[1] && o < bbox[3];

  // The first point past the edge ends the road, or a road with no junction for miles would look like a slower way out.
  const past = (a, o) => a < bbox[0] || a > bbox[2] || o < bbox[1] || o > bbox[3], pastId = id => id != null && past(pos.get(id).lat, pos.get(id).lon);
  const crosses = (ids, i) => pastId(ids[i]) && (!pastId(ids[i - 1] ?? ids[i]) || !pastId(ids[i + 1] ?? ids[i]));

  for (const w of ways) {
    const t = w.tags, main = BIG.test(t.highway), [v, perLane] = kind(t.highway);
    const back = t.oneway === '-1', oneWay = back || t.oneway === 'yes' || t.junction === 'roundabout' || /^motorway/.test(t.highway);
    // No lane count listed: two each way on a divided main road, one each way otherwise.
    const total = parseInt(t.lanes) || gap.get(w) * (oneWay ? 1 : 2) || (oneWay && !/^(motorway|trunk|primary|secondary)$/.test(t.highway) ? 1 : 2);
    const fwd = oneWay ? total : parseInt(t['lanes:forward']) || Math.max(1, Math.floor(total / 2));
    const rev = oneWay ? 0 : parseInt(t['lanes:backward']) || Math.max(1, Math.floor(total / 2));
    let ids = w.nodes.filter(n => pos.has(n));
    if (back) ids = ids.reverse();
    let start = 0, len = 0;
    for (let i = 1; i < ids.length; i++) {
      const p = pos.get(ids[i - 1]), q = pos.get(ids[i]);
      len += metres(p.lat, p.lon, q.lat, q.lon);
      if (uses.get(ids[i]) < 2 && !crosses(ids, i)) continue;
      const a = node(ids[start]), b = node(ids[i]), pts = ids.slice(start, i + 1).map(n => [pos.get(n).lat, pos.get(n).lon]);
      const mid = pts[pts.length >> 1];
      if (HOMES.test(t.highway) && inTown(mid[0], mid[1])) for (const n of [a, b]) homes.set(n, (homes.get(n) || 0) + len / 2);
      if (main) big.add(a).add(b);
      if (a !== b) {
        const l = { a, b, len: Math.max(len, 1), v, perLane, lanes: fwd, name: t.name || t.ref?.replaceAll(';', ' / ') || 'unnamed road', main, pts, rev: -1 };
        links.push(l);
        if (rev) { l.rev = links.length; links.push({ ...l, a: b, b: a, lanes: rev, pts: [...pts].reverse(), rev: links.length - 1 }); }
      }
      start = i; len = 0;
    }
  }

  const cLat = (bbox[0] + bbox[2]) / 2, cLon = (bbox[1] + bbox[3]) / 2;
  const edge = new Set([...big].filter(n => past(lat[n], lon[n]))), exits = new Map();
  // A divided road's inbound side counts too: it becomes a way out when all lanes are turned outbound.
  for (const l of links) for (const [inner, n] of [[l.a, l.b], [l.b, l.a]]) if (edge.has(n) && !edge.has(inner)) {
    const angle = Math.atan2((lon[n] - cLon) * Math.cos(cLat * Math.PI / 180), lat[n] - cLat) * 180 / Math.PI;
    const side = ['north', 'east', 'south', 'west'][Math.round((angle + 360) / 90) % 4], id = `${l.name}, ${side}`;
    if (!exits.has(id)) exits.set(id, { id, name: l.name, side, nodes: [] });
    if (!exits.get(id).nodes.includes(n)) exits.get(id).nodes.push(n);
  }
  // Some streets are drawn with no connection to the rest. That is a map gap, not a trapped family, so skip them.
  const into = lat.map(() => []), linked = new Set([...exits.values()].flatMap(x => x.nodes)); links.forEach(l => into[l.b].push(l.a));
  for (const n of linked) for (const a of into[n]) linked.add(a);
  if (exits.size) for (const n of homes.keys()) if (!linked.has(n)) homes.delete(n);
  return { name, bbox, polygon, cars, lat, lon, links, homes: [...homes].map(([n, w]) => ({ node: n, w })), exits: [...exits.values()] };
}
