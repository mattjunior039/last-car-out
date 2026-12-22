// Saves road maps so the demo works even when the public map servers are busy. Run: node tools/make-presets.mjs for the missing ones, or name town ids to rebuild them.
import fs from 'node:fs'; import { findTown, fetchRoads } from '../towns.js';
const real = globalThis.fetch; globalThis.fetch = (u, o = {}) => real(u, { ...o, headers: { ...o.headers, 'User-Agent': 'node-script/1.0' } });
// Pacific Palisades has no outline on OpenStreetMap, so this one is hand-drawn and approximate.
const palisades = [[[-118.572, 34.040], [-118.572, 34.092], [-118.545, 34.092], [-118.520, 34.068], [-118.503, 34.062], [-118.503, 34.050], [-118.512, 34.034], [-118.520, 34.027], [-118.535, 34.034], [-118.555, 34.036], [-118.572, 34.040]]];
const want = {
  // North was cut off by fire by 09:45 and the report does not count Honey Run or Centerville as ways out (NIST TN 2252, table 4 and section 7.5).
  paradise: ['Paradise, Butte County, California', { people: 26500, cars: 15000, clock: 8, fire: { lat: 39.74, lon: -121.41, toward: 280, kmh: 6.5, start: -90 }, closedExits: ['New Skyway, north', 'Skyway Road, north', 'Centerville Road, north', 'Centerville Road, west', 'Honey Run Road, west'] }],
  palisades: ['Pacific Palisades, Los Angeles', { cars: 12000, fire: { lat: 34.075, lon: -118.538, toward: 205, kmh: 2.5, start: 0 }, polygon: palisades, bbox: [34.024, -118.578, 34.100, -118.498] }],
  idyllwild: ['Idyllwild, California', {}], ojai: ['Ojai, California', {}], millvalley: ['Mill Valley, California', {}],
  // Small towns in or beside fire country, chosen before any of them was simulated.
  ...Object.fromEntries(['Sisters, Oregon', 'Ashland, Oregon', 'Leavenworth, Washington', 'Chelan, Washington', 'Ketchum, Idaho', 'McCall, Idaho', 'Park City, Utah', 'Estes Park, Colorado', 'Woodland Park, Colorado',
    'Los Alamos, New Mexico', 'Ruidoso, New Mexico', 'Payson, Arizona', 'Prescott, Arizona', 'Gatlinburg, Tennessee', 'Truckee, California', 'South Lake Tahoe, California', 'Nevada City, California', 'Grass Valley, California',
    'Big Bear Lake, California', 'Lake Arrowhead, California', 'La Cañada Flintridge, California', 'Sierra Madre, California', 'Laguna Beach, California', 'Orinda, California', 'Los Gatos, California']
    .map(q => [q.normalize('NFD').replace(/[^\w ,]/g, '').toLowerCase().replace(/, /g, '-').replace(/ /g, '-'), [q, {}]])),
};
// Lane counts the map leaves out, from NIST TN 2252 sections 7.5.2.2 and 7.5.2.3: wide in the middle of town, two lanes north of it.
function paradiseLanes(osm) {
  const lat = new Map(osm.elements.filter(e => e.type === 'node').map(e => [e.id, e.lat]));
  for (const w of osm.elements) {
    if (w.type !== 'way') continue; const mid = lat.get(w.nodes[w.nodes.length >> 1]), t = w.tags;
    if (/^Skyway( Road)?$/.test(t.name) && t.highway === 'secondary') { if (t.oneway === 'yes') t.lanes = '2'; else t.lanes = mid < 39.7705 ? '4' : '2'; }
    if (t.name === 'Clark Road' && t.highway !== 'residential') t.lanes = mid > 39.7523 && mid < 39.7777 ? '4' : '2';
    if (/^(Pentz|Neal) Road$/.test(t.name) && t.oneway !== 'yes') t.lanes = '2';
  }
}
const only = process.argv.slice(2);
for (const [id, [q, extra]] of Object.entries(want)) {
  if (only.length ? !only.includes(id) : fs.existsSync(new URL(`../data/${id}.json`, import.meta.url))) continue;
  const file = new URL(`../data/${id}.json`, import.meta.url), old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : null;
  try {
  const t = { ...(old?.query === q ? old : await findTown(q)), ...extra, query: q };
  if (!old || String(old.bbox) !== String(t.bbox)) t.osm = await fetchRoads(t.bbox); else t.osm = old.osm;   // reuse saved roads: the servers are shared
  if (id === 'paradise') paradiseLanes(t.osm);
  fs.writeFileSync(file, JSON.stringify(t)); console.log(id, t.name, t.people, 'people', t.osm.elements.length, 'map elements');
  } catch (e) { console.log('SKIPPED', id, e.message); }
  await new Promise(r => setTimeout(r, 1500));      // Nominatim allows one request a second
}
