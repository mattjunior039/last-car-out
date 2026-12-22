import { findTown, fetchRoads, toNetwork } from './towns.js';
import { hold, relief } from './relief.js';
import { fireSpeed, BURN } from './sim.js';
import { SEEDS, apply, candidates, compare, better, helps, sameAs, buildPlan, badDays, slower } from './fixes.js';

const $ = id => document.getElementById(id), css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const C = Object.fromEntries(['land', 'ink', 'soft', 'move', 'jam', 'fire'].map(k => [k, css('--' + k)]));
const SAVED = { paradise: 'Paradise, 2018', palisades: 'Pacific Palisades', idyllwild: 'Idyllwild', ojai: 'Ojai', millvalley: 'Mill Valley' };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const num = n => Math.round(n).toLocaleString('en-US'), plural = (n, w) => `${num(n)} ${w}${Math.round(n) === 1 ? '' : 's'}`;
const map = $('map'), g = map.getContext('2d'), roads = document.createElement('canvas'), rg = roads.getContext('2d'), signs = document.createElement('canvas'), sg = signs.getContext('2d');

let town, net, plan, geo = [], base, shown, fix = null, view = { x: 0, y: 0, k: .05 }, W = 0, H = 0, dpr = 1;
let T = 0, playing = false, stale = true, placing = false, token = 0, exitBoxes = [], ground = null, area = null, tried = [], before, full = null;

/* ---------- workers ---------- */
const jobs = new Map(); let jobId = 0, turn = 0;
const pool = Array.from({ length: Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2)) }, () => {
  const w = new Worker('worker.js', { type: 'module' });
  w.onmessage = ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); data.error ? j.no(new Error(data.error)) : j.yes(data.result); };
  return w;
});
const run = scenario => new Promise((yes, no) => { jobs.set(++jobId, { yes, no }); pool[turn++ % pool.length].postMessage({ id: jobId, scenario }); });

/* ---------- town ---------- */
let ticking;
function loading(text) {
  clearInterval(ticking); $('loading').hidden = !text; if (!text) return; const began = Date.now(), show = () => { const s = Math.round((Date.now() - began) / 1000); $('loading').textContent = s > 2 ? `${text} ${s} seconds so far.` : text; }; show(); ticking = setInterval(show, 1000);
}
function say(text = '', bad = false) { $('status').textContent = text; $('status').className = bad ? 'bad' : ''; }

async function open(id, query) {
  const mine = ++token; playing = false; syncPlay(); say(); loading(query && !id ? `Finding ${query} and its roads. This can take up to a minute.` : 'Loading the map.'); if (id && !query) $('q').value = '';
  try {
    let t;
    if (id) { const r = await fetch(`data/${id}.json`); if (!r.ok) throw new Error('The saved town did not load. Refresh the page.'); t = await r.json(); }
    else { t = await findTown(query); if (mine !== token) return; t.osm = await fetchRoads(t.bbox); }
    if (mine !== token) return;
    const n = toNetwork(t);
    if (!n.homes.length) throw new Error(`No residential streets were found in ${t.name}. Try a nearby town.`);
    if (!n.exits.length) throw new Error(`No main road out of ${t.name} was found, so there is nothing to test. Try a nearby town.`);
    town = t; net = n; fix = null; ground = area = null; $('townName').textContent = t.name; $('setup').open = true; base = shown = undefined; clearFixes();
    const [s, w, no, e] = net.bbox;
    plan = { cars: net.cars, window: 60, closedExits: t.closedExits || [], fire: t.fire || null, waves: false, contraflow: [], addLane: [], newLinks: [] };
    town.fireSpot = t.fire || { lat: no, lon: e, toward: 225, kmh: 3, start: 0 };
    pool.forEach(p => p.postMessage({ net }));
    const lat0 = (s + no) / 2, lon0 = (w + e) / 2, kx = Math.cos(lat0 * Math.PI / 180) * 111320;
    geo.to = (la, lo) => [(lo - lon0) * kx, (lat0 - la) * 110540]; geo.back = (x, y) => [lat0 - y / 110540, lon0 + x / kx];
    geo = Object.assign(net.links.map(l => shape(l.pts)), { to: geo.to, back: geo.back });
    fit(); fillControls(); T = 0; document.title = `Last Car Out: ${t.name}`;
    for (const b of $('saved').children) b.setAttribute('aria-current', b.dataset.id === id);
    const note = id === 'paradise' ? 'The morning of 8 November 2018, with the fire matched to three recorded road closures.' : t.fire ? 'Fire start and wind are an illustration, not a record.'
      : net.guessed ? 'No population was listed, so the car count is a guess. Adjust it below.' : `Car count comes from a population of ${num(t.people)}. Adjust it below.`;
    loading(); await rerun(note, true);
  } catch (e) { if (mine === token) { loading(); say(e.message, true); if (base) $('find').disabled = false; } }
}
const shape = pts => { const xy = new Float32Array(pts.length * 2), cum = new Float32Array(pts.length); pts.forEach(([a, o], i) => { const [x, y] = geo.to(a, o); xy[2 * i] = x; xy[2 * i + 1] = y; if (i) cum[i] = cum[i - 1] + Math.hypot(x - xy[2 * i - 2], y - xy[2 * i - 1]); }); return { xy, cum }; };

function fit() {
  measure(); const [s, w, n, e] = net.bbox, [x0, y0] = geo.to(n, w), [x1, y1] = geo.to(s, e), pad = innerWidth > 820 ? 60 : 24;
  view.k = Math.min((W - pad) / (x1 - x0), (H - pad) / (y1 - y0)); view.x = (x0 + x1) / 2; view.y = (y0 + y1) / 2; stale = true;
  const wide = W / 2 / view.k, tall = H / 2 / view.k; if (area && wide <= area.x && tall <= area.y) return;
  const mine = area = { x: wide * 1.4, y: tall * 1.4 }, [no, we] = geo.back(-mine.x, -mine.y), [so, ea] = geo.back(mine.x, mine.y);
  relief([so, we, no, ea]).then(x => { if (area === mine) { ground = x; stale = true; } }).catch(() => {});
}

let timer;
function change() { clearTimeout(timer); timer = setTimeout(() => rerun(), 200); fillControls(); }
async function rerun(note = '', start = false) {
  const mine = ++token, cut = !$('prog').hidden || $('stack').disabled; clearFixes(); fix = null; if (cut) $('findNote').textContent = 'You changed the settings, so the search stopped. Run it again to test the new ones.';
  try {
    const r = await run({ ...plan, record: true }); if (mine !== token) return;
    base = shown = r; ready(note);
    if (start && !calm) { playing = true; syncPlay(); }
  } catch (e) { if (mine === token) say(`The simulation stopped: ${e.message}`, true); }
}
function ready(note) {
  shown.backward = new Set(shown.flipped); $('find').disabled = false;
  T = Math.min(T, span()); stale = true;
  const stuck = shown.stranded; say([stuck && `${plural(stuck, 'car')} had no open road out.`, note].filter(Boolean).join(' '), stuck > shown.n * .01);
  fillControls(); drawChart();
}
const span = () => Math.max(60, base.end * 60, shown.end * 60);

/* ---------- controls ---------- */
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
function fillControls() {
  const f = town.fireSpot, on = !!plan.fire;
  $('cars').value = plan.cars; $('carsOut').value = num(plan.cars); $('window').value = plan.window; $('windowOut').value = plan.window < 120 ? `${plan.window} min` : `${+(plan.window / 60).toFixed(1)} h`;
  $('fireOn').checked = on; $('wind').value = f.toward; $('windOut').value = COMPASS[Math.round(f.toward / 45) % 8];
  $('speed').value = f.kmh / 1.609; $('speedOut').value = `${(f.kmh / 1.609).toFixed(1)} mph`; $('wind').disabled = $('speed').disabled = !on;
  $('exits').replaceChildren(...usedExits().map(x => { const l = document.createElement('label'), c = document.createElement('input'), b = document.createElement('b'); l.className = 'check'; c.type = 'checkbox'; c.checked = !plan.closedExits.includes(x.id); c.onchange = () => toggleExit(x.id); b.dataset.id = x.id; b.textContent = num(shown?.byExit[x.id] || 0); l.append(c, x.id, b); return l; }));
  $('setupNote').textContent = `${num(plan.cars)} cars, all leaving within ${$('windowOut').value}${on ? `, fire pushed ${$('windOut').value}` : ', no fire'}`;
  $('exitCount').textContent = `(${usedExits().length - plan.closedExits.length} used, ${plan.closedExits.length} shut)`;
}
// Big towns touch dozens of streets at the edge; list only those people use or that someone has shut.
const usedExits = () => net.exits.filter(x => plan.closedExits.includes(x.id) || shown?.byExit[x.id]).sort((a, b) => (shown?.byExit[b.id] || 0) - (shown?.byExit[a.id] || 0));   // busiest first, so its sign gets the space
function toggleExit(id) { const c = new Set(plan.closedExits); c.has(id) ? c.delete(id) : c.add(id); plan.closedExits = [...c]; change(); }
function setFire(p) { town.fireSpot = { ...town.fireSpot, ...p }; if (plan.fire || p.lat) plan.fire = town.fireSpot; change(); }
$('cars').oninput = e => { plan.cars = +e.target.value; change(); };
$('window').oninput = e => { plan.window = +e.target.value; change(); };
$('fireOn').onchange = e => { plan.fire = e.target.checked ? town.fireSpot : null; change(); };
$('wind').oninput = e => setFire({ toward: +e.target.value });
$('speed').oninput = e => setFire({ kmh: e.target.value * 1.609 });
$('moveFire').onclick = () => place(!placing);
function place(on) { placing = on; map.classList.toggle('placing', on); map.style.cursor = ''; $('moveFire').setAttribute('aria-pressed', on); $('moveFire').textContent = on ? 'Click where it starts' : 'Place fire on map'; }
// Towns saved ahead of time open at once, so the busy public map servers are only needed for the rest.
const plain = s => s.normalize('NFD').replace(/[^\w ]/g, '').toLowerCase().trim(); let index = [];
fetch('data/towns.json').then(r => r.json()).then(list => { index = list; $('towns').append(...list.map(t => { const o = document.createElement('option'); o.value = t.query; return o; })); }).catch(() => {});
const SHORT = { ca: 'california', or: 'oregon', wa: 'washington', id: 'idaho', ut: 'utah', co: 'colorado', nm: 'new mexico', az: 'arizona', tn: 'tennessee' };
function savedTown(q) {                    // "Sisters", "sisters, OR" and "Sisters, Oregon" are the same place; "Paradise, Nevada" is not ours
  const cut = s => { const p = s.split(',').map(plain); return [p[0], p.length > 1 ? SHORT[p.at(-1)] || p.at(-1) : '']; }, [town, state] = cut(q);
  return index.find(t => { const [a, b] = cut(t.query); return a === town && (!state || state === b); });
}
$('search').onsubmit = e => { e.preventDefault(); const q = $('q').value.trim(); if (q) open(savedTown(q)?.id, q); };
$('saved').append(...Object.entries(SAVED).map(([id, name]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.dataset.id = id; b.onclick = () => open(id); return b; }));

/* ---------- fixes ---------- */
function clearFixes() { tried = []; full = null; $('plan').hidden = $('stack').hidden = true; $('stack').disabled = false; $('list').replaceChildren(); $('prog').hidden = true; $('find').disabled = !base; $('findNote').textContent = 'Tests changes to roads and to how people leave, three times each.'; }
const runs3 = (s, tick = () => {}) => Promise.all(SEEDS.map(seed => run({ ...s, seed }).then(r => { tick(); return r; })));
$('find').onclick = async () => {
  if (!base) return;
  const mine = token, began = performance.now(), p = $('prog'); let done = 0; clearFixes(); $('find').disabled = true; $('setup').open = false; p.hidden = false; p.removeAttribute('value');
  const each = s => runs3(s, () => { if (mine === token) p.value = ++done; });
  try {
    before = await each(plan); const list = candidates(net, plan, before[0]), fewer = [.1, .2]; if (mine !== token) return; p.max = SEEDS.length * (list.length + 1 + fewer.length); p.value = done;
    const score = async f => ({ f, ...compare(before, await each(apply(plan, f))) });
    const [all, less] = await Promise.all([Promise.all(list.map(score)), Promise.all(fewer.map(x => score({ patch: {}, carShare: 1 - x })))]); if (mine !== token) return;
    const points = [...fewer.map((x, i) => [x, less[i]]), [.3, all.find(x => x.f.carShare)]]; for (const x of all) if (x.f.kind === 'road') x.same = sameAs(x, points, plan);
    $('stack').hidden = false; tried = all.sort(better); $('findNote').textContent = `Ran ${done} evacuations in ${((performance.now() - began) / 1000).toFixed(1)} seconds. Pick one to watch it.`; showFixes();
    if (!tried.some(x => helps(x, plan))) nothingHelps();
  } catch (e) { if (mine === token) $('findNote').textContent = `The search stopped: ${e.message}`; }
  if (mine === token) { $('find').disabled = false; p.hidden = true; }
};
function nothingHelps() {
  const t = before.every(r => r.t90 != null) ? before.reduce((a, r) => a + r.t90, 0) / before.length : null, b = el('button', 'plain', plan.fire ? 'Move the fire' : 'Start a fire'); b.type = 'button'; b.onclick = () => { $('setup').open = true; place(true); if (innerWidth <= 820) scrollTo({ top: 0 }); };
  $('stack').hidden = true; $('plan').hidden = false; $('plan').replaceChildren(el('div', 'test', '', el('p', '', t == null ? 'Some cars have no open way out, and nothing tested here fixes that.' : `9 in 10 cars get out of ${town.name} in ${long(t)}, and nothing tested makes a clear difference. Try a fire on the map, or more cars.`), b));
}
function gain(x) {
  const m = x.minutes == null ? '' : Math.abs(x.minutes) < 1 ? 'no time saved' : `${long(Math.abs(x.minutes))} ${x.minutes > 0 ? 'sooner' : 'later'}`;
  if (!plan.fire) return m || 'no clear change';
  const same = Math.round(x.before * 100) === Math.round(x.after * 100);
  if (x.f.carShare && same && m) return m[0].toUpperCase() + m.slice(1);
  if (x.f.carShare) return `Cars met by fire fall from ${Math.round(x.before * 100)}% to ${Math.round(x.after * 100)}%${m ? ', ' + m : ''}`;
  return `${x.saved > 0 ? num(x.saved) + ' fewer' : num(-x.saved) + ' more'} cars met by fire${m ? ', ' + m : ''}`;
}
// How bad is it, in one figure: the share of cars met by fire, or the time until 9 in 10 are out.
const badness = (share, t90) => plan.fire ? `${Math.round(share * 100)}%` : t90 == null ? 'never' : long(t90).replace(/ minutes?$/, ' min');
// 95 minutes, 3 h 48 min
const long = m => m < 120 ? plural(m, 'minute') : `${Math.floor(Math.round(m) / 60)} h${Math.round(m) % 60 ? ` ${Math.round(m) % 60} min` : ''}`;
const el = (tag, cls, text, ...kids) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; e.append(...kids); return e; };
$('stack').onclick = async () => {
  const mine = token, b = $('stack'); b.disabled = $('find').disabled = true; b.textContent = 'Building a plan…'; let ran = 0; const each = s => runs3(s, () => ran++);
  try {
    const got = await buildPlan(net, plan, before, each); if (mine !== token) return;
    if (!got) { b.hidden = true; $('plan').hidden = false; $('plan').replaceChildren(el('div', 'test', 'No same-day change makes a clear difference here.')); return; }
    b.textContent = 'Testing it on other days…';
    const days = await Promise.all(badDays(plan, before[0]).map(async d => { const [was, now] = await Promise.all([each(d.scenario), each(apply(d.scenario, got.fix))]); return { name: d.name, ...compare(was, now), s: d.scenario }; })); if (mine !== token) return;
    const late = await Promise.all(slower(plan).map(async d => { const [was, now] = await Promise.all([each(d.scenario), each(apply(d.scenario, got.fix))]); return { ...d, ...compare(was, now) }; })); if (mine !== token) return;
    full = { ...got, days, late, ran }; b.hidden = true; showPlan(); choose(full.fix);
  } catch (e) { if (mine === token) $('findNote').textContent = `The plan stopped: ${e.message}`; }
  finally { b.textContent = 'Stack them into one plan'; b.disabled = $('find').disabled = false; }
};
function showPlan() {
  const last = full.steps.at(-1), mean90 = before.every(r => r.t90 != null) ? before.reduce((a, r) => a + r.t90, 0) / before.length : null, b = el('button', 'steps', '');
  // One bar per step. Its length is the share of cars met by fire, or the time until 9 in 10 are out.
  const size = x => plan.fire ? x.after : x.minutes == null ? 1 : mean90 - x.minutes, most = plan.fire ? last.before : mean90 ?? 1, bar = (cls, part) => { const e = el('i', cls, ''); e.style.width = `${Math.min(1, part || 0) * 100}%`; return e; };
  const step = (name, value, part, cls = '') => el('span', `step ${cls}`, '', el('span', '', name), el('b', '', value), bar('', part)), at = x => badness(x.after, mean90 == null || x.minutes == null ? null : mean90 - x.minutes);
  b.type = 'button'; b.setAttribute('aria-pressed', fix === full.fix); b.onclick = () => choose(fix === full.fix ? null : full.fix);
  b.append(el('strong', '', gain({ ...last, f: { carShare: 1 } })), step('Do nothing', badness(last.before, mean90), 1, 'none'), ...full.steps.map(x => step(`+ ${x.f.title}${x.f.kind === 'road' ? ', all lanes out' : ''}`, at(x), size(x) / most)));
  const change = d => plan.fire ? `${Math.round(d.before * 100)}% → ${Math.round(d.after * 100)}%` : d.minutes == null ? 'unclear' : `${long(d.minutes).replace(/ minutes?$/, ' min')} sooner`;
  const pair = (name, d) => el('div', 'pair', '', el('span', '', name), el('b', '', change(d)), ...(plan.fire ? [el('span', 'bars', '', bar('was', d.before), bar('now', d.after))] : []));
  const first = full.late[0], last3 = full.late.at(-1), gone = d => plan.fire && d.before - d.after < (first.before - first.after) / 2, won = full.days.filter(d => helps(d, d.s)).length;
  const late = el('div', 'test', '', el('h3', '', gone(last3) ? 'It only works if people leave quickly' : 'If people are slower to leave'), ...full.late.map(d => pair(`All set off within ${long(d.window).replace(/ minutes?$/, ' min')}`, d)));
  const days = el('div', 'test', '', el('h3', '', `Also helps on ${won} of ${full.days.length} other days`), ...full.days.map(d => pair(d.name, d)), el('p', 'note', 'The plan never turns every main road outbound, so fire engines keep a lane in. Fire can still close it.'));
  $('plan').replaceChildren(el('h3', '', full.fix.title), b, late, days, el('h3', '', 'Single changes')); $('plan').hidden = false;
}
function showFixes() {
  $('list').replaceChildren(...tried.slice(0, 10).map(x => {
    const li = document.createElement('li'), b = document.createElement('button'), add = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; b.append(e); };
    b.type = 'button'; b.className = helps(x, plan) ? x.f.kind : 'weak'; b.setAttribute('aria-pressed', fix === x.f);
    add('strong', '', x.f.title); add('span', '', x.f.action); const good = helps(x, plan); add('span', 'gain', good ? gain(x) : 'No clear gain'); if (good && x.same) add('span', 'note', `As good as ${isFinite(x.same) ? Math.max(1, Math.round(x.same * 100)) : 'over 30'}% fewer cars.`); if (good) add('span', 'note', x.f.note);
    b.onclick = () => choose(fix === x.f ? null : x.f); li.append(b); return li;
  }));
}
async function choose(f) {
  const mine = ++token; fix = f;
  const r = f ? await run({ ...apply(plan, f), record: true }) : base; if (mine !== token) return;
  geo.length = net.links.length; for (const { a, b } of f?.patch.newLinks || []) { const p = [[net.lat[a], net.lon[a]], [net.lat[b], net.lon[b]]]; geo.push(shape(p), shape([p[1], p[0]])); }
  shown = r; T = 0; if (full) showPlan(); ready(f ? `Showing: ${f.title}, ${f.action.toLowerCase()}${f.carShare < 1 ? `, with ${num(r.n)} cars` : ''}. The dashed line is without it.` : ''); showFixes(); if (!calm) playing = true; syncPlay();
  if (innerWidth <= 820) scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
}

/* ---------- drawing ---------- */
function measure() { const r = map.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; for (const c of [map, roads, signs]) { c.width = W * dpr; c.height = H * dpr; } stale = true; }
const sx = x => (x - view.x) * view.k + W / 2, sy = y => (y - view.y) * view.k + H / 2;
function trace(c, xy) { c.moveTo(sx(xy[0]), sy(xy[1])); for (let i = 2; i < xy.length; i += 2) c.lineTo(sx(xy[i]), sy(xy[i + 1])); }

function drawRoads() {
  const c = rg; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = C.land; c.fillRect(0, 0, W, H); c.lineCap = c.lineJoin = 'round';
  if (ground) { const [s, w, n, e] = ground.box, [x0, y0] = geo.to(n, w), [x1, y1] = geo.to(s, e); c.imageSmoothingQuality = 'high'; c.drawImage(ground.canvas, sx(x0), sy(y0), (x1 - x0) * view.k, (y1 - y0) * view.k); }
  if (net.polygon) { c.beginPath(); for (const r of net.polygon) { r.forEach(([o, a], i) => { const [x, y] = geo.to(a, o); i ? c.lineTo(sx(x), sy(y)) : c.moveTo(sx(x), sy(y)); }); c.closePath(); } c.fillStyle = '#ffffff4d'; c.fill('evenodd'); c.strokeStyle = '#1a1a1a8c'; c.lineWidth = 1.25; c.setLineDash([2, 5]); c.stroke(); c.setLineDash([]); }
  const pass = (pick, w, color) => { c.beginPath(); net.links.forEach((l, i) => { if (pick(l)) trace(c, geo[i].xy); }); c.lineWidth = w; c.strokeStyle = color; c.stroke(); };
  const z = Math.max(.7, Math.min(2.4, view.k * 12)), once = l => l.rev < 0 || l.a < l.b;
  pass(l => !l.main && once(l), 1.1 * z, '#ffffffc7'); pass(l => l.main && once(l), 5.4 * z, '#5d6660'); pass(l => l.main && once(l), 3.8 * z, '#fff');
  if (fix) { const named = new Set([...(fix.patch.contraflow || []), ...(fix.patch.addLane || [])]); if (named.size) pass(l => named.has(l.name) && once(l), 6.4 * z, C.ink); arrows(c, fix.patch.contraflow || []); if (geo.length > net.links.length) { c.beginPath(); trace(c, geo[net.links.length].xy); c.lineWidth = 9; c.strokeStyle = C.ink; c.stroke(); } }
  drawSigns(); stale = false;
}
// White arrowheads along each road turned outbound, pointing the way its cars now go.
function arrows(c, names) {
  const on = new Set(names), put = []; c.lineWidth = 2; c.strokeStyle = '#fff';
  net.links.forEach((l, i) => {
    if (!on.has(l.name) || shown.backward.has(i) && l.rev >= 0) return; const { xy } = geo[i], m = (xy.length >> 2) * 2 || 2, x = sx(xy[m]), y = sy(xy[m + 1]); if (put.some(p => Math.hypot(p[0] - x, p[1] - y) < 30)) return; put.push([x, y]);
    const a = Math.atan2(sy(xy[m + 1]) - sy(xy[m - 1]), sx(xy[m]) - sx(xy[m - 2])) + (shown.backward.has(i) ? Math.PI : 0), p = (r, t) => [x + Math.cos(a + t) * r, y + Math.sin(a + t) * r]; c.beginPath(); c.moveTo(...p(4, 2.4)); c.lineTo(...p(3, 0)); c.lineTo(...p(4, -2.4)); c.stroke();
  });
}
function drawSigns() {
  const c = sg; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); c.lineJoin = 'round';
  // Names go on the longest stretch of each main road, skipping any that would overlap.
  const longest = new Map(), taken = []; net.links.forEach((l, i) => { if (l.main && l.name !== 'unnamed road' && l.len > (longest.get(l.name)?.len || 150)) longest.set(l.name, { len: l.len, i }); });
  const free = b => taken.every(t => b[0] > t[2] || b[2] < t[0] || b[1] > t[3] || b[3] < t[1]);
  exitBoxes = []; c.textBaseline = 'middle'; c.font = '700 13px Archivo, sans-serif';
  for (const x of usedExits()) {
    const n = x.nodes[0]; let [px, py] = geo.to(net.lat[n], net.lon[n]); const label = x.name, w = c.measureText(label).width + 18;
    const lo = 10, hi = W - 10 - w, bottom = H - (innerWidth > 820 ? $('credit').offsetHeight + 18 : 16); px = Math.max(lo, Math.min(hi, sx(px) - w / 2)); py = Math.max(18, Math.min(bottom, sy(py)));
    const shut = plan.closedExits.includes(x.id); let b = [px, py - 12, px + w, py + 12]; for (let k = 0; k < 12 && !free(b); k++) { py += py > H / 2 ? -26 : 26; b = [px, py - 12, px + w, py + 12]; }
    if (!free(b)) continue; taken.push(b); exitBoxes.push({ b, id: x.id }); c.beginPath(); c.rect(b[0], b[1], w, 24); c.fillStyle = shut ? '#ffffffd9' : C.ink; c.fill(); c.fillStyle = shut ? C.soft : '#fff'; c.fillText(label, px + 9, py + 1);
    if (shut) { c.fillRect(px + 9, py, w - 18, 1.5); }
  }
  c.font = '600 12px Archivo, sans-serif'; c.textAlign = 'center';
  for (const [name, { i }] of [...longest].sort((a, b) => b[1].len - a[1].len)) { const { xy } = geo[i], m = (xy.length >> 2) * 2, x = sx(xy[m]), y = sy(xy[m + 1]), w = c.measureText(name).width / 2 + 4, b = [x - w, y - 9, x + w, y + 9]; if (x < 0 || y < 0 || x > W || y > H || !free(b)) continue; taken.push(b); c.lineWidth = 3.5; c.strokeStyle = '#ffffffe6'; c.strokeText(name, x, y); c.fillStyle = C.ink; c.fillText(name, x, y); }
  c.textAlign = 'left';
}

function drawFire() {
  const f = plan.fire; if (!f) return; const [ox, oy] = geo.to(f.lat, f.lon), age = T - (f.start || 0) * 60;
  const oval = sec => { g.beginPath(); for (let i = 0; i < 90; i++) { const u = i / 45 - 1, a = f.toward * Math.PI / 180 + Math.sign(u) * Math.abs(u) ** 3 * Math.PI, d = fireSpeed(f, a) * Math.max(0, sec); g.lineTo(sx(ox + Math.sin(a) * d), sy(oy - Math.cos(a) * d)); } g.closePath(); };
  if (age > 0) {
    const reach = fireSpeed(f, f.toward * Math.PI / 180) * age * view.k, a = f.toward * Math.PI / 180, x = sx(ox), y = sy(oy), heat = g.createLinearGradient(x, y, x + Math.sin(a) * reach, y - Math.cos(a) * reach); heat.addColorStop(0, '#17110fd0'); heat.addColorStop(.6, '#2e1711c4'); heat.addColorStop(1, '#6e220aa8');
    oval(age); g.fillStyle = heat; g.fill(); g.lineWidth = 11; g.strokeStyle = '#ff7a1a59'; g.stroke(); g.lineWidth = 2.5; g.strokeStyle = '#ff5a0a'; g.stroke(); if (age > BURN) { oval(age - BURN); g.fillStyle = '#0a080766'; g.fill(); }
  }
  const x = sx(ox), y = sy(oy), a = f.toward * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a);
  g.lineCap = g.lineJoin = 'round'; for (const [w, color] of [[8, '#fff'], [3.5, C.ink]]) { g.lineWidth = w; g.strokeStyle = color; g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx * 42, y + dy * 42); g.moveTo(x + dx * 42 - (dx + dy * .7) * 12, y + dy * 42 - (dy - dx * .7) * 12); g.lineTo(x + dx * 42, y + dy * 42); g.lineTo(x + dx * 42 - (dx - dy * .7) * 12, y + dy * 42 - (dy + dx * .7) * 12); g.stroke(); }
  g.beginPath(); g.arc(x, y, 8, 0, 7); g.fillStyle = '#ff5a0a'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
}

const spots = [[], [], []], dots = new Map();
// A car is a round dot with a pale rim, drawn once and stamped thousands of times.
function dot(color, s) {
  const key = color + s.toFixed(1) + dpr; if (dots.has(key)) return dots.get(key); const d = document.createElement('canvas'), x = d.getContext('2d'), r = s / 2 * dpr, m = Math.ceil(2 * r + 2.4 * dpr); d.width = d.height = m;
  x.beginPath(); x.arc(m / 2, m / 2, r + .8 * dpr, 0, 7); x.fillStyle = color === C.fire ? '#2a0f04' : '#ffffffd9'; x.fill(); x.beginPath(); x.arc(m / 2, m / 2, r, 0, 7); x.fillStyle = color; x.fill(); dots.set(key, d); return d;
}
function drawCars() {
  const { from, link, time, exposedAt } = shown.trips, nBase = net.links.length; let moving = 0, stuck = 0, hot = 0; for (const s of spots) s.length = 0;
  for (let c = 0; c < shown.n; c++) {
    const met = exposedAt[c] <= T; if (met) hot++;
    let lo = from[c], hi = from[c + 1] - 1; if (hi < lo || time[lo] > T || time[hi] <= T && link[hi] === -1) continue;
    while (lo < hi) { const m = lo + hi + 1 >> 1; if (time[m] <= T) lo = m; else hi = m - 1; }
    const id = link[lo]; if (id < 0) continue; const q = geo[id], back = shown.backward.has(id), len = q.cum.at(-1), free = len / (id < nBase ? net.links[id].v : 9);
    const next = lo + 1 < from[c + 1] ? time[lo + 1] : Infinity, took = next - time[lo], slow = took > free * 3 && took > free + 20, along = len * Math.min(1, (T - time[lo]) / Math.max(free, Math.min(took, 1e6))), d = back ? len - along : along;
    slow ? stuck++ : moving++; let i = 1; while (i < q.cum.length - 1 && q.cum[i] < d) i++;
    const r = (d - q.cum[i - 1]) / (q.cum[i] - q.cum[i - 1] || 1), j = 2 * i; spots[met ? 2 : slow ? 1 : 0].push(sx(q.xy[j - 2] + (q.xy[j] - q.xy[j - 2]) * r), sy(q.xy[j - 1] + (q.xy[j + 1] - q.xy[j - 1]) * r));
  }
  const s = Math.max(3.4, Math.min(7, view.k * 50)); [C.move, C.jam, C.fire].forEach((color, k) => { const p = spots[k], d = dot(color, s), w = d.width / dpr; for (let i = 0; i < p.length; i += 2) g.drawImage(d, p[i] - w / 2, p[i + 1] - w / 2, w, w); });
  $('moving').value = num(moving); $('jammed').value = num(stuck); $('hot').value = `${Math.round(hot / Math.max(1, shown.n) * 100)}%`;
}
const outBy = (a, t) => { let lo = 0, hi = a.length; while (lo < hi) { const m = lo + hi >> 1; a[m] <= t ? lo = m + 1 : hi = m; } return lo; };
const stamp = s => { const m = Math.floor(s / 60); return town.clock != null ? new Date(2018, 10, 8, town.clock, m).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : m < 60 ? `${m} min in` : `${Math.floor(m / 60)} h ${m % 60} min in`; };

function drawChart() {
  const c = $('chart'), r = c.getBoundingClientRect(), x = c.getContext('2d'); if (!r.width) return; c.width = r.width * dpr; c.height = r.height * dpr; x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const end = span(), top = 4, h = r.height - 20, line = q => { x.beginPath(); for (let i = 0; i <= 200; i++) { const t = i / 200 * end; x.lineTo(i / 200 * r.width, top + h - h * outBy(q.outT, t) / Math.max(1, q.n)); } };
  x.fillStyle = '#f0f1ed'; x.fillRect(0, top, r.width, h); line(shown); x.lineTo(r.width, top + h); x.lineTo(0, top + h); x.fillStyle = '#1d4e8926'; x.fill(); line(shown); x.lineWidth = 2.5; x.strokeStyle = C.move; x.stroke();
  if (shown !== base) { line(base); x.setLineDash([6, 5]); x.strokeStyle = C.ink; x.lineWidth = 2; x.stroke(); x.setLineDash([]); }
  x.font = '600 12px Archivo, sans-serif'; x.fillStyle = C.soft; if (h > 45) x.fillText('Cars out of town', 10, top + 14);
  if (shown.t90) { const p = shown.t90 * 60 / end * r.width, s = `9 in 10 out: ${stamp(shown.t90 * 60)}`; x.fillStyle = C.ink; x.fillRect(p, top, 1.5, h); x.fillText(s, Math.max(0, Math.min(r.width - x.measureText(s).width, p - x.measureText(s).width / 2)), r.height - 3); }
  drawChart.end = end; drawChart.img = c;
}
let last = 0;
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (shown) {
    if (playing) { T += dt * span() / 45; if (T >= span()) { T = span(); playing = false; syncPlay(); } }
    if (stale) drawRoads();
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(roads, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0); drawFire(); drawCars(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(signs, 0, 0);
    $('clock').textContent = stamp(T); const o = outBy(shown.outT, T); $('gone').value = `${num(o)} of ${num(shown.n)}`; $('goneShare').value = `${Math.round(o / Math.max(1, shown.n) * 100)}%`;
    if (document.activeElement !== $('seek') || playing) $('seek').value = T / span() * 1000; $('chartWrap').style.setProperty('--at', T / span());
  }
  requestAnimationFrame(frame);
}
function syncPlay() { $('play').classList.toggle('on', playing); $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
$('play').onclick = () => { if (!shown) return; if (T >= span()) T = 0; playing = !playing; syncPlay(); };
$('seek').oninput = e => { if (!shown) return; playing = false; syncPlay(); T = e.target.value / 1000 * span(); };

/* ---------- moving the map ---------- */
const down = new Map(); let moved = 0;
const zoom = (f, x, y) => { const k = Math.max(W / (2 * area.x), H / (2 * area.y), Math.min(2, view.k * f)), r = 1 / view.k - 1 / k; view.x += (x - W / 2) * r; view.y += (y - H / 2) * r; view.k = k; hold(view, area, W, H); stale = true; };
const at = e => { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const onSign = p => exitBoxes.find(({ b }) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]);
map.onpointerdown = e => { map.setPointerCapture(e.pointerId); down.set(e.pointerId, at(e)); moved = down.size > 1 ? 99 : 0; };
map.onpointermove = e => {
  const p = at(e), was = down.get(e.pointerId); if (!was && !placing) map.style.cursor = onSign(p) ? 'pointer' : ''; if (!was || !net) return; const other = [...down].find(([id]) => id !== e.pointerId)?.[1];
  if (other) zoom(Math.hypot(p[0] - other[0], p[1] - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1])), (p[0] + other[0]) / 2, (p[1] + other[1]) / 2);
  else { view.x -= (p[0] - was[0]) / view.k; view.y -= (p[1] - was[1]) / view.k; hold(view, area, W, H); stale = true; }
  moved += Math.hypot(p[0] - was[0], p[1] - was[1]); down.set(e.pointerId, p);
};
map.onpointerup = map.onpointercancel = e => {
  const p = at(e), click = down.delete(e.pointerId) && moved < 5 && e.type === 'pointerup'; if (!click || !net) return;
  if (placing) { const [lat, lon] = geo.back((p[0] - W / 2) / view.k + view.x, (p[1] - H / 2) / view.k + view.y); place(false); T = 0; setFire({ lat, lon, start: 0 }); return; }
  const hit = onSign(p); if (hit) toggleExit(hit.id);
};
map.addEventListener('wheel', e => { e.preventDefault(); if (net) zoom(Math.exp(-e.deltaY * .0015), ...at(e)); }, { passive: false });
map.onkeydown = e => { const s = 60 / view.k, m = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (m) { view.x += m[0]; view.y += m[1]; hold(view, area, W, H); stale = true; } else if (e.key === '+' || e.key === '=') zoom(1.25, W / 2, H / 2); else if (e.key === '-') zoom(.8, W / 2, H / 2); else if (e.key === 'Escape') place(false); else return; e.preventDefault(); };
document.fonts?.load('700 13px Archivo').then(() => { stale = true; if (shown) drawChart(); });
addEventListener('resize', () => { if (net) fit(); });
new ResizeObserver(() => { if (shown) drawChart(); }).observe($('chartWrap'));
document.fonts?.ready.then(() => { stale = true; if (shown) drawChart(); });

requestAnimationFrame(frame);
const linked = () => location.hash.slice(1).replace(/[^\w-]/g, ''); addEventListener('hashchange', () => { if (linked()) open(linked()); });
open(linked() || 'paradise');
