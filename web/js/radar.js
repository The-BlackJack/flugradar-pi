'use strict';
/* Radaransicht: Karte, Flugzeuge, Bedienung mit dem Finger, Liste und Detailfeld. */

/* ---------- Karte ---------- */
const TILE = 256,
  MINZ = 5,
  MAXZ = 13;
const map = $('map'),
  ctx = map.getContext('2d');
const view = { x: 0, y: 0, z: 7.6 }; // Mittelpunkt in Weltkoordinaten 0..1
let W = 0,
  H = 0,
  dirty = false;
const planes = new Map(),
  tiles = new Map();
let selected = null,
  listOpen = false,
  lastData = 0,
  dataError = null;

const scale = () => TILE * 2 ** view.z;
const toScreen = ([x, y]) => [(x - view.x) * scale() + W / 2, (y - view.y) * scale() + H / 2];
const redraw = () => {
  if (dirty || (mode !== 'radar' && mode !== 'soar')) return;
  dirty = true;
  requestAnimationFrame(() => {
    dirty = false;
    mode === 'radar' ? draw() : drawSoarMap();
  });
};

// Kachel einmal beim Laden abdunkeln und fertig ablegen: das spart dem Pi viel Arbeit
function tile(z, x, y) {
  const n = 2 ** z;
  if (y < 0 || y >= n) return null;
  x = ((x % n) + n) % n;
  const key = `${z}/${x}/${y}`;
  let t = tiles.get(key);
  if (t) {
    tiles.delete(key);
    tiles.set(key, t);
    return t;
  }
  t = { img: null };
  tiles.set(key, t);
  if (tiles.size > 90) tiles.delete(tiles.keys().next().value);
  const im = new Image();
  im.onload = () => {
    const c = document.createElement('canvas');
    c.width = c.height = TILE;
    const g = c.getContext('2d');
    g.filter = 'invert(1) hue-rotate(180deg) saturate(.45) brightness(.8) contrast(.85)';
    g.drawImage(im, 0, 0);
    t.img = c;
    redraw();
  };
  im.onerror = () =>
    setTimeout(() => {
      if (tiles.get(key) === t) tiles.delete(key);
    }, 30000);
  im.src = cfg.map.tiles.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  return t;
}

const altColor = a =>
  a === 'ground'
    ? '#a9b4bd'
    : a == null
      ? '#cfd8df'
      : `hsl(${Math.round(25 + (Math.min(Math.max(a, 0), 42000) / 42000) * 265)} 90% 66%)`;
const PLANE = new Path2D(
  'M0-11C1.3-11 1.8-9 1.8-7V-3L11 3.2V5.4L1.8 2.6V7.4L4.6 9.6V11L0 9.8-4.6 11V9.6L-1.8 7.4V2.6L-11 5.4V3.2L-1.8-3V-7C-1.8-9-1.3-11 0-11Z',
);

function basemap(ctx, view, W, H) {
  ctx.fillStyle = '#0b1117';
  ctx.fillRect(0, 0, W, H);
  const z = Math.min(MAXZ, Math.max(MINZ, Math.round(view.z))),
    n = 2 ** z,
    size = (TILE * 2 ** view.z) / n;
  const x0 = view.x * n - W / 2 / size,
    y0 = view.y * n - H / 2 / size;
  for (let ty = Math.floor(y0); (ty - y0) * size < H; ty++)
    for (let tx = Math.floor(x0); (tx - x0) * size < W; tx++) {
      const t = tile(z, tx, ty);
      if (!t) continue;
      const box = [
        Math.floor((tx - x0) * size),
        Math.floor((ty - y0) * size),
        Math.ceil(size) + 1,
        Math.ceil(size) + 1,
      ];
      if (t.img) {
        ctx.drawImage(t.img, ...box);
        continue;
      }
      // Noch nicht geladen: solange den passenden Ausschnitt einer gröberen Kachel zeigen
      const wrapX = ((tx % n) + n) % n;
      for (let up = 1; up <= 4; up++) {
        const f = 2 ** up,
          q = tiles.get(`${z - up}/${Math.floor(wrapX / f)}/${Math.floor(ty / f)}`);
        if (q && q.img) {
          ctx.drawImage(q.img, ((wrapX % f) * TILE) / f, ((ty % f) * TILE) / f, TILE / f, TILE / f, ...box);
          break;
        }
      }
    }
}

function draw() {
  basemap(ctx, view, W, H);

  // Entfernungsringe
  const h = cfg.home,
    [hx, hy] = toScreen(project(h.lat, h.lon));
  const pxKm = scale() / (40075 * Math.cos((h.lat * Math.PI) / 180));
  const step = [5, 10, 25, 50, 100, 200].find(s => s * pxKm > 70) || 400;
  ctx.font = '12px system-ui,"DejaVu Sans",sans-serif';
  ctx.lineWidth = 1;
  ctx.textAlign = 'center';
  for (let i = 1; i <= 5; i++) {
    const r = i * step * pxKm;
    ctx.strokeStyle = '#4cc2ff55';
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, 7);
    ctx.stroke();
    ctx.fillStyle = '#8fd6fb';
    ctx.fillText(`${i * step} km`, hx, hy - r - 4);
  }
  ctx.fillStyle = '#4cc2ff';
  ctx.beginPath();
  ctx.arc(hx, hy, 4, 0, 7);
  ctx.fill();

  // Spuren zuerst, Flugzeuge darüber
  for (const p of planes.values()) {
    if (p.trail.length < 2) continue;
    ctx.strokeStyle = altColor(p.altitude);
    ctx.globalAlpha = p.hex === selected ? 1 : 0.45;
    ctx.lineWidth = p.hex === selected ? 2.5 : 1.5;
    ctx.beginPath();
    p.trail.forEach((q, i) => {
      const [x, y] = toScreen(q);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
  }
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  for (const p of planes.values()) {
    if (!p.pos) continue;
    const [x, y] = toScreen(p.pos);
    p.sx = x;
    p.sy = y;
    if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;
    const sel = p.hex === selected;
    ctx.globalAlpha = p.seen_pos > 30 ? 0.5 : 1;
    ctx.save();
    ctx.translate(x, y);
    if (sel) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, 7);
      ctx.stroke();
    }
    ctx.rotate(((p.track || 0) * Math.PI) / 180);
    ctx.scale(1.15, 1.15);
    ctx.fillStyle = altColor(p.altitude);
    ctx.strokeStyle = '#0b1117';
    ctx.lineWidth = 1.5;
    ctx.stroke(PLANE);
    ctx.fill(PLANE);
    ctx.restore();
    const lines = [name(p), altText(p.altitude)];
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0b1117';
    lines.forEach((s, i) => {
      ctx.fillStyle = i ? '#b9c6d0' : '#fff';
      ctx.strokeText(s, x + 17, y - 2 + i * 14);
      ctx.fillText(s, x + 17, y - 2 + i * 14);
    });
  }
  ctx.globalAlpha = 1;
}

const name = p => (p.flight || '').trim() || p.reg || p.hex.toUpperCase();
const altText = a =>
  a == null
    ? ''
    : a === 'ground'
      ? 'Boden'
      : a >= 5000
        ? 'FL' + String(Math.round(a / 100)).padStart(3, '0')
        : num(a, 'ft');

function resize() {
  const r = map.parentElement.getBoundingClientRect(),
    d = Math.min(devicePixelRatio || 1, 2);
  if (!r.width) return;
  W = r.width;
  H = r.height;
  map.width = W * d;
  map.height = H * d;
  ctx.setTransform(d, 0, 0, d, 0, 0);
  redraw();
}
function zoomAt(z, px = W / 2, py = H / 2) {
  const s0 = scale(),
    wx0 = view.x + (px - W / 2) / s0,
    wy0 = view.y + (py - H / 2) / s0;
  view.z = Math.min(MAXZ, Math.max(MINZ, z));
  view.x = wx0 - (px - W / 2) / scale();
  view.y = wy0 - (py - H / 2) / scale();
  redraw();
}
function center() {
  [view.x, view.y] = project(cfg.home.lat, cfg.home.lon);
  view.z = cfg.map.zoom;
  redraw();
}

const fingers = new Map();
let moved = 0;
const local = e => {
  const r = map.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
map.addEventListener('pointerdown', e => {
  map.setPointerCapture(e.pointerId);
  if (!fingers.size) moved = 0;
  fingers.set(e.pointerId, local(e));
  if (fingers.size > 1) moved = 99; // Zwei Finger sind nie ein Antippen
});
map.addEventListener('pointermove', e => {
  const old = fingers.get(e.pointerId);
  if (!old) return;
  const cur = local(e),
    other = [...fingers].find(([id]) => id !== e.pointerId);
  moved += Math.hypot(cur[0] - old[0], cur[1] - old[1]);
  if (other) {
    const o = other[1],
      d0 = Math.hypot(old[0] - o[0], old[1] - o[1]),
      d1 = Math.hypot(cur[0] - o[0], cur[1] - o[1]);
    if (d0 > 10 && d1 > 10) zoomAt(view.z + Math.log2(d1 / d0), (cur[0] + o[0]) / 2, (cur[1] + o[1]) / 2);
  } else if (moved > 8) {
    view.x -= (cur[0] - old[0]) / scale();
    view.y -= (cur[1] - old[1]) / scale();
    redraw();
  }
  fingers.set(e.pointerId, cur);
});
map.addEventListener('pointerup', e => {
  if (fingers.delete(e.pointerId) && moved <= 8) {
    const [x, y] = local(e);
    let best = null,
      bd = 34;
    for (const p of planes.values()) {
      if (!p.pos) continue;
      const d = Math.hypot(p.sx - x, p.sy - y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    select(best && best.hex);
  }
});
map.addEventListener('pointercancel', e => fingers.delete(e.pointerId));
map.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    zoomAt(view.z - Math.sign(e.deltaY) * 0.4, ...local(e));
  },
  { passive: false },
);

function select(hex) {
  selected = hex;
  listOpen = false;
  const p = hex && planes.get(hex);
  if (p) loadDetails(p);
  panel();
  redraw();
}
async function loadDetails(p) {
  const call = (p.flight || '').trim(),
    hex = p.reg ? '' : p.hex;
  if (!cfg.routes || p.routeFor === call) return;
  p.routeFor = call;
  p.route = undefined;
  let d = null;
  try {
    d = await get('/api/details?' + new URLSearchParams({ cs: call, hex }));
  } catch {
    /* unten: Route unbekannt */
  }
  p = planes.get(p.hex); // inzwischen kann ein neuerer Stand da sein
  if (!p) return;
  p.route = d?.route || null;
  if (d?.aircraft) Object.assign(p, d.aircraft);
  if (selected === p.hex) panel();
}

function panel() {
  const el = $('panel'),
    p = planes.get(selected),
    top = el.scrollTop;
  if (selected && !p) selected = null;
  el.hidden = !(p || listOpen);
  if (el.hidden) return;
  const close = '<button class="close" data-close aria-label="Schließen">×</button>';
  if (listOpen) {
    const all = [...planes.values()].sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9));
    el.innerHTML =
      close +
      '<h2>Flugzeuge</h2>' +
      (all
        .map(
          q =>
            `<button class="row" data-hex="${esc(q.hex)}"><span>${esc(name(q))}</span><span>${esc(altText(q.altitude))}</span><span>${esc(q.type || 'Typ unbekannt')}</span><span>${q.km == null ? 'keine Position' : num(q.km, 'km')}</span></button>`,
        )
        .join('') || '<p class="dim">Zurzeit kein Empfang.</p>');
  } else {
    const r = p.route,
      vs = p.vert_rate;
    const rows = [
      ['Kennzeichen', p.reg],
      ['Typ', p.type],
      ['Höhe', p.altitude === 'ground' ? 'Boden' : p.altitude != null ? num(p.altitude, 'ft') : null],
      ['Steigen/Sinken', vs == null ? null : (vs > 0 ? '+' : '') + num(vs, 'ft/min')],
      ['Tempo', p.speed == null ? null : `${num(p.speed)} kt · ${num(p.speed * 1.852)} km/h`],
      ['Kurs', p.track == null ? null : num(p.track, '°')],
      ['Entfernung', p.km == null ? null : num(p.km, 'km')],
      ['Squawk', p.squawk],
      ['Signal', p.rssi == null ? null : num(p.rssi, 'dB', 1)],
      ['ICAO', p.hex.toUpperCase()],
    ];
    el.innerHTML =
      close +
      `<h2>${esc(name(p))}</h2>` +
      (r
        ? `<p class="route">${esc(r.from.city)} (${esc(r.from.iata)}) → ${esc(r.to.city)} (${esc(r.to.iata)})</p><p class="dim small">${esc(r.airline || '')}</p>`
        : p.routeFor && r === undefined
          ? '<p class="route dim">Route wird gesucht …</p>'
          : cfg.routes
            ? '<p class="route dim">Route unbekannt</p>'
            : '') +
      '<dl>' +
      rows.map(([k, v]) => `<dt>${k}</dt><dd>${v == null ? '–' : esc(v)}</dd>`).join('') +
      '</dl>';
  }
  el.scrollTop = top;
}
$('panel').addEventListener('click', e => {
  if (e.target.closest('[data-close]')) {
    listOpen = false;
    select(null);
    return;
  }
  const row = e.target.closest('[data-hex]');
  if (row) {
    $('panel').scrollTop = 0;
    select(row.dataset.hex);
  }
});
$('zin').onclick = () => zoomAt(view.z + 0.7);
$('zout').onclick = () => zoomAt(view.z - 0.7);
$('center').onclick = center;
$('listbtn').onclick = () => {
  listOpen = !listOpen;
  selected = null;
  $('panel').scrollTop = 0;
  panel();
  redraw();
};

function merge(d) {
  const live = new Set();
  for (const a of d.aircraft) {
    live.add(a.hex);
    const old = planes.get(a.hex),
      p = {
        ...a,
        reg: a.reg ?? old?.reg,
        type: a.type ?? old?.type,
        trail: old?.trail || [],
        route: old?.route,
        routeFor: old?.routeFor,
      };
    if (a.lat != null) {
      p.pos = project(a.lat, a.lon);
      p.km = distKm(cfg.home, a);
      const q = p.trail.at(-1);
      if (!q || q[0] !== p.pos[0] || q[1] !== p.pos[1]) p.trail.push(p.pos);
      if (p.trail.length > 400) p.trail.shift();
    }
    planes.set(a.hex, p);
  }
  for (const k of planes.keys()) if (!live.has(k)) planes.delete(k);
}
async function pollAircraft() {
  try {
    const d = await get('/api/aircraft');
    // Einstellungen wurden geändert: neu laden, aber nicht mitten in der SkySight-Anmeldung
    if (d.version !== cfg.version && !saving && !SKY.pairing) return location.reload();
    dataError = d.error;
    if (!d.error) {
      merge(d);
      lastData = Date.now();
    }
  } catch {
    dataError = 'Server nicht erreichbar';
  }
  if (dataError && Date.now() - lastData > 30000) planes.clear(); // keine alten Flugzeuge vortäuschen
  const list = [...planes.values()],
    c = $('count');
  c.className = dataError ? 'bad' : '';
  c.textContent = dataError
    ? cfg.source === 'internet'
      ? 'Keine Flugzeugdaten aus dem Internet'
      : 'Keine Daten vom Empfänger'
    : `${list.length} Flugzeuge, ${list.filter(p => p.pos).length} auf der Karte`;
  if (mode === 'radar') {
    if (!touching()) panel();
    redraw();
  }
  setTimeout(pollAircraft, mode === 'radar' ? 1000 : 5000);
}
