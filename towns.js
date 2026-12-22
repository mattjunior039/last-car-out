// Finds a town and its roads on OpenStreetMap's public servers.
import { buildNetwork } from './osm.js';
const MAPS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const PAD = .008, MAX_SPAN = .35;            // degrees; about 0.8 km and 35 km
const CARS_PER_PERSON = .57;                 // assumption: 15,000 cars for Paradise's 26,500 people

export async function findTown(query) {
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q: query, format: 'jsonv2', limit: 5, polygon_geojson: 1, polygon_threshold: .0005, extratags: 1 });
  const r = await fetch(url); if (!r.ok) throw new Error('The town search is not answering. Try again in a minute, or pick a saved town.');
  const hits = await r.json(), hit = hits.find(h => /Polygon/.test(h.geojson?.type)) || hits[0];
  if (!hit) throw new Error(`No place called “${query}” was found. Add the state or country.`);
  const [s, n, w, e] = hit.boundingbox.map(Number), g = hit.geojson;
  if (n - s > MAX_SPAN || e - w > MAX_SPAN) throw new Error(`${hit.name} is too big to simulate here. Try one of its neighbourhoods or a smaller town.`);
  return {
    name: hit.name || query, bbox: [s - PAD, w - PAD, n + PAD, e + PAD], people: parseInt(hit.extratags?.population) || await population(hit.extratags?.wikidata),
    polygon: g?.type === 'Polygon' ? g.coordinates : g?.type === 'MultiPolygon' ? g.coordinates.flat() : null,
  };
}

// Many towns have no population on the map but link to Wikidata, which lists one per census.
async function population(id) {
  if (!/^Q\d+$/.test(id || '')) return 0;
  try {
    const r = await fetch('https://www.wikidata.org/w/api.php?' + new URLSearchParams({ action: 'wbgetclaims', entity: id, property: 'P1082', format: 'json', origin: '*' }), { signal: AbortSignal.timeout(6000) });
    return newest((await r.json()).claims?.P1082 || []);
  } catch { return 0; }                      // the page then says the car count is a guess
}
export function newest(claims) {
  const when = c => c.qualifiers?.P585?.[0].datavalue?.value.time || '';
  const best = claims.filter(c => c.rank !== 'deprecated' && c.mainsnak.datavalue).sort((a, b) => when(b).localeCompare(when(a)))[0];
  return best ? +best.mainsnak.datavalue.value.amount : 0;
}

export async function fetchRoads(bbox) {
  const types = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
  const q = `[out:json][timeout:40];way["highway"~"^(${types})$"](${bbox.join(',')});out body;>;out skel qt;`;
  // The public servers are often full for a few seconds, and mirrors send error pages marked 200, so go round again.
  for (let round = 0; round < 4; round++) {
    if (round) await new Promise(r => setTimeout(r, 4000 * round));
    // Ask the second server only if the first has not answered in 8 seconds, and stop the slower one.
    const stop = new AbortController(), ask = async (url, wait) => {
      if (wait) await new Promise(r => setTimeout(r, wait)); if (stop.signal.aborted) throw 0;
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.any([stop.signal, AbortSignal.timeout(45000)]) });
      if (!r.ok) throw new Error(r.status); return slim(await r.json());
    };
    try { const got = await Promise.any(MAPS.map((url, i) => ask(url, i * 8000))); stop.abort(); return got; } catch { /* both failed: go round again */ }
  }
  throw new Error('The road map servers are busy. Try again in a minute, or pick a saved town.');
}

// Keeps only what the simulator reads.
function slim(osm) {
  const keep = ['highway', 'name', 'ref', 'lanes', 'lanes:forward', 'lanes:backward', 'oneway', 'junction'];
  return { elements: osm.elements.map(e => e.type === 'node' ? { type: 'node', id: e.id, lat: +e.lat.toFixed(5), lon: +e.lon.toFixed(5) }
    : { type: 'way', id: e.id, nodes: e.nodes, tags: Object.fromEntries(keep.filter(k => e.tags?.[k]).map(k => [k, e.tags[k]])) }) };
}

export function toNetwork(town) {
  const net = buildNetwork(town.osm, town);
  const metres = net.homes.reduce((s, h) => s + h.w, 0);
  net.guessed = !town.cars && !town.people;
  net.cars = Math.min(60000, Math.round((town.cars || town.people * CARS_PER_PERSON || metres / 12) / 100) * 100);
  return net;
}
