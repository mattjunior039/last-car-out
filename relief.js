// Shaded relief under the roads, from the public Terrain Tiles on AWS. If it does not load, the map is plain and everything still works.
const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium', D = Math.PI / 180;
const LOW = [201, 217, 184], MID = [229, 229, 200], HIGH = [250, 240, 216], SHADE = [84, 98, 112], SEA = [178, 208, 222];
const tx = (lon, z) => (lon + 180) / 360 * 2 ** z, ty = (lat, z) => (1 - Math.asinh(Math.tan(lat * D)) / Math.PI) / 2 * 2 ** z;
const lonOf = (x, z) => x / 2 ** z * 360 - 180, latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / D;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Heights to colour. Light from the north-west; metres = ground size of one pixel.
// The tiles put open sea anywhere from below zero to about 3 m. Places with no high ground get no sea colour, or New Orleans would look drowned.
export function shade(h, w, height, metres) {
  const sorted = Float32Array.from(h.filter((_, i) => i % 97 === 0)).sort(), lo = Math.max(0, sorted[sorted.length * .03 | 0]), hi = Math.max(lo + 60, sorted[sorted.length * .97 | 0]), coast = sorted[sorted.length * .97 | 0] > 60 ? 3.5 : -Infinity, out = new Uint8ClampedArray(w * height * 4), flat = Math.SQRT1_2;
  for (let y = 0; y < height; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, at = (dx, dy) => h[Math.min(height - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))];
    const gx = (at(1, 0) - at(-1, 0)) / (2 * metres) * 1.5, gy = (at(0, 1) - at(0, -1)) / (2 * metres) * 1.5, s = (gx * .5 + gy * .5 + flat) / Math.hypot(gx, gy, 1);
    const t = Math.min(1, Math.max(0, (h[i] - lo) / (hi - lo))), base = h[i] < coast ? SEA : t < .5 ? mix(LOW, MID, t * 2) : mix(MID, HIGH, t * 2 - 1);
    const c = h[i] < coast ? base : s < flat ? mix(base, SHADE, Math.min(.72, (flat - s) / flat * .85)) : mix(base, [255, 255, 255], Math.min(.6, (s - flat) / (1 - flat) * .7));
    out.set([c[0], c[1], c[2], 255], i * 4);
  }
  return out;
}

export async function relief([s, w, n, e]) {
  const midLat = (s + n) / 2, wide = Math.max(e - w, (n - s) / Math.cos(midLat * D)) * .75, box = [midLat - wide * .8 * Math.cos(midLat * D) - (n - s) / 4, (w + e) / 2 - wide * 1.7, midLat + wide * .8 * Math.cos(midLat * D) + (n - s) / 4, (w + e) / 2 + wide * 1.7];
  let z = 13, x0, x1, y0, y1; do { x0 = Math.floor(tx(box[1], z)); x1 = Math.floor(tx(box[3], z)); y0 = Math.floor(ty(box[2], z)); y1 = Math.floor(ty(box[0], z)); } while ((x1 - x0 + 1) * (y1 - y0 + 1) > 24 && z-- > 8);
  const c = document.createElement('canvas'); c.width = (x1 - x0 + 1) * 256; c.height = (y1 - y0 + 1) * 256; const g = c.getContext('2d', { willReadFrequently: true });
  await Promise.all(Array.from({ length: (x1 - x0 + 1) * (y1 - y0 + 1) }, async (_, i) => { const x = x0 + i % (x1 - x0 + 1), y = y0 + Math.floor(i / (x1 - x0 + 1)), im = new Image(); im.crossOrigin = 'anonymous'; im.src = `${TILES}/${z}/${x}/${y}.png`; await im.decode(); g.drawImage(im, (x - x0) * 256, (y - y0) * 256); }));
  const px = g.getImageData(0, 0, c.width, c.height).data, h = new Float32Array(c.width * c.height); for (let i = 0; i < h.length; i++) h[i] = px[4 * i] * 256 + px[4 * i + 1] + px[4 * i + 2] / 256 - 32768;
  g.putImageData(new ImageData(shade(h, c.width, c.height, 156543 * Math.cos(midLat * D) / 2 ** z), c.width, c.height), 0, 0);
  g.globalCompositeOperation = 'destination-in'; for (const [a, b] of [[c.width, 0], [0, c.height]]) { const f = g.createLinearGradient(0, 0, a, b); f.addColorStop(0, '#0000'); f.addColorStop(.12, '#000'); f.addColorStop(.88, '#000'); f.addColorStop(1, '#0000'); g.fillStyle = f; g.fillRect(0, 0, c.width, c.height); }
  return { canvas: c, box: [latOf(y1 + 1, z), lonOf(x0, z), latOf(y0, z), lonOf(x1 + 1, z)] };
}
