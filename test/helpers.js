import { buildNetwork } from '../osm.js';
// A tiny town: homes on Home St, joined to one or two main roads that leave the box.
export function town({ lanes = 2, east = true, west = false, homesAt = 0, highway = 'secondary', ...rest } = {}) {
  const el = [], N = (id, lat, lon) => el.push({ type: 'node', id, lat, lon });
  N(1, 0, homesAt); N(2, .001, homesAt); N(3, 0, .02); N(4, 0, -.02); N(5, 0, .012); N(6, 0, -.012);
  el.push({ type: 'way', id: 10, nodes: [1, 2], tags: { highway: 'residential', name: 'Home St', lanes: '24' } });
  if (east) el.push({ type: 'way', id: 11, nodes: [1, 5, 3], tags: { highway, name: 'East Rd', lanes: String(lanes) } });
  if (west) el.push({ type: 'way', id: 12, nodes: [1, 6, 4], tags: { highway: 'secondary', name: 'West Rd', lanes: '2' } });
  return buildNetwork({ elements: el }, { bbox: [-.01, -.015, .01, .015], cars: 900, ...rest });
}
