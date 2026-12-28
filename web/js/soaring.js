'use strict';
/* Segelflugwetter: Vorschau, Tagesansicht und Karte.
   Mit SkySight-Verbindung kommen die Werte von dort, sonst aus der eigenen Schätzung (server/soaring.py). */

let soarView = 'days',
  soarDay = 1,
  soarMetric = 'climb',
  soarField; // soarField wird beim Start gesetzt
const dayName = i => {
  const d = soar.dates[i];
  return d === dateIn(0)
    ? 'Heute'
    : d === dateIn(1)
      ? 'Morgen'
      : new Date(d + 'T12:00Z').toLocaleDateString('de-DE', { weekday: 'long', timeZone: 'UTC' });
};
const span = d => (d.from == null ? '–' : `${d.from}–${d.to} Uhr`);
const climbColor = c =>
  c == null || c < 0.3 ? '#51606c' : c < 0.8 ? '#4aa3d8' : c < 1.3 ? '#5fd38a' : c < 1.8 ? '#ffc24b' : '#ff7a4b';
const kmColor = k => (k < 50 ? '#51606c' : k < 200 ? '#4aa3d8' : k < 400 ? '#5fd38a' : k < 600 ? '#ffc24b' : '#ff7a4b');
const soarTabs = () =>
  '<div class="chips">' +
  [
    ['days', 'Vorschau'],
    ['detail', 'Tag genau'],
    ['map', 'Karte'],
  ]
    .map(([k, t]) => `<button data-soar="${k}" class="${k === soarView ? 'on' : ''}">${t}</button>`)
    .join('') +
  '</div>';
const fieldTabs = () =>
  '<div class="chips">' +
  cfg.fields
    .map(f => `<button data-field="${esc(f.id)}" class="${f.id === soarField ? 'on' : ''}">${esc(f.name)}</button>`)
    .join('') +
  '</div>';
const soarNote =
  '<p class="dim small">Eigene Schätzung aus DWD-Daten (Open-Meteo), keine SkySight-Werte. Nicht zur Flugvorbereitung verwenden.</p>';
// Uhrzeit der letzten SkySight-Veröffentlichung
const skyStamp = d => (d.updated ? `, Stand ${hhmm(Date.parse(d.updated) / 1000)}` : '');
const skyPoints = date => SKY.HOURS.map(h => [h, SKY.point(soarField, date, h)]).filter(p => p[1]);
const best = (list, k) => (list.length ? Math.max(...list.map(k)) : null);
const kt = v => (v == null ? null : v * 1.944);
const round50 = v => (v == null ? '–' : num(Math.round(v / 50) * 50, 'm'));
function skyDay(date) {
  const d = SKY.day(date);
  if (!d) return null;
  const pts = skyPoints(date),
    tops = Object.values(d.top[soarField] || {}).filter(v => v != null);
  return {
    d,
    pts,
    km: d.km[soarField],
    daily: d.daily,
    top: pts.length ? best(pts, p => p[1].thermalHeight) : best(tops, v => v),
    climb: best(pts, p => p[1].thermalStrength),
    base: best(pts, p => p[1].cloudBase),
    wind: pts.length ? kt(pts.reduce((a, p) => a + p[1].surfaceWind.speed, 0) / pts.length) : null,
  };
}
// Kartenwerte sind die Untergrenze ihrer Farbstufe, daher "ab"
const skyKm = q => (q.km != null ? 'ab ' + num(q.km, 'km') : 'keine');
const skyTop = q => (q?.top == null ? '–' : (q.pts.length ? '' : 'ab ') + round50(q.top));
const skyNote = (days, clouds) =>
  `<p class="dim small">SkySight${skyStamp(days[0])}. Strecke und Thermikhöhe aus der SkySight-Karte (Farbstufen)${soarField === cfg.soaring.field ? '' : `; Steigen, Basis und Wind gibt es nur für ${esc(cfg.fields.find(f => f.id === cfg.soaring.field).name)}`}.${clouds ? ' Wolken in %: DWD.' : ''}</p>`;
function skyDays() {
  const q = soar.dates.map(skyDay);
  if (!q.some(Boolean)) return null;
  return (
    soarTabs() +
    fieldTabs() +
    '<div class="days">' +
    soar.dates
      .map((_, i) => {
        const d = q[i],
          noon = soar.fields[soarField].hours.slice(i * 24 + 11, i * 24 + 17),
          cover = noon.length ? noon.reduce((a, h) => a + (h.cover ?? 0), 0) / noon.length : null;
        return (
          `<button data-open="${i}"><span>${dayName(i)}</span>` +
          (!d || !d.daily
            ? '<span><b class="dim">–</b><br><span class="dim small">' +
              (SKY.busy() ? 'wird geladen …' : 'noch keine Vorhersage') +
              '</span></span>'
            : `<span><b style="color:${d.km ? kmColor(d.km) : 'var(--dim)'}">${d.km != null ? num(d.km, 'km') : 'keine'}</b><br><span class="dim small">${d.km ? 'mindestens möglich' : 'mögliche Strecke'}</span></span>`) +
          `<dl><dt>Steigen</dt><dd>${num(d?.climb, 'm/s', 1)}</dd><dt>Höhe</dt><dd>${skyTop(d)}</dd><dt>Basis</dt><dd>${round50(d?.base)}</dd><dt>Wind</dt><dd>${num(d?.wind, 'kt')}</dd><dt>Wolken</dt><dd>${num(cover, '%')}</dd></dl></button>`
        );
      })
      .join('') +
    '</div>' +
    skyNote(
      q.filter(Boolean).map(x => x.d),
      true,
    )
  );
}
function skyDetail() {
  const date = soar.dates[soarDay],
    q = skyDay(date);
  if (!q) return null;
  const elev = soar.fields[soarField].elev,
    X0 = 80,
    CW = 600 / SKY.HOURS.length,
    T = 12,
    B = 168,
    tops = q.d.top[soarField] || {};
  const max = Math.max(1500, Math.ceil(Math.max(q.top || 0, q.base || 0) / 500) * 500),
    y = m => B - ((B - T) * m) / max;
  let s = '<svg class="wide" viewBox="0 0 680 262">';
  for (let m = 500; m <= max; m += max > 2000 ? 1000 : 500)
    s += `<path d="M${X0} ${y(m)}H680" stroke="var(--line)"/><text x="${X0 - 8}" y="${y(m) + 4}" text-anchor="end">${num(m)} m</text>`;
  s += `<path d="M${X0} ${y(elev)}H680" stroke="#5a7d4a" stroke-width="3"/>`;
  ['Uhr', 'm/s', 'Wind kt', 'Böen kt', 'Basis m'].forEach((t, i) => {
    s += `<text x="0" y="${B + 18 + i * 18}">${t}</text>`;
  });
  SKY.HOURS.forEach((h, i) => {
    const x = X0 + i * CW,
      cx = x + CW / 2,
      p = SKY.point(soarField, date, h),
      top = p ? p.thermalHeight : tops[h];
    if (top > elev)
      s += `<rect x="${x + 5}" y="${y(top)}" width="${CW - 10}" height="${y(elev) - y(top)}" fill="${p ? climbColor(p.thermalStrength) : '#3f7ea6'}" opacity=".85"/>`;
    if (p)
      s += `<path d="M${x + 3} ${y(Math.min(p.cloudBase, max))}h${CW - 6}" stroke="#e8eef3" stroke-width="2.5" stroke-dasharray="6 4"/>`;
    [
      [h, 1],
      [num(p?.thermalStrength, '', 1), 1],
      [num(kt(p?.surfaceWind.speed))],
      [num(kt(p?.surfaceGust))],
      [p ? num(Math.round(p.cloudBase / 50) * 50) : '–'],
    ].forEach(([t, hi], k) => {
      s += `<text ${hi ? 'class="hi"' : ''} x="${cx}" y="${B + 18 + k * 18}" text-anchor="middle">${t}</text>`;
    });
  });
  return (
    soarTabs() +
    `<div class="head"><h1>${dayName(soarDay)}, ${esc(cfg.fields.find(x => x.id === soarField).name)}</h1><span class="dim small">Balken: Thermikhöhe · gestrichelt: Basis</span></div>` +
    `<div class="facts"><span>Mögliche Strecke<b>${q.daily ? skyKm(q) : '–'}</b></span><span>Bestes Steigen<b>${num(q.climb, 'm/s', 1)}</b></span><span>Thermikhöhe<b>${skyTop(q)}${q.top == null ? '' : ' MSL'}</b></span><span>Wolkenbasis<b>${q.base == null ? '–' : round50(q.base) + ' MSL'}</b></span></div>` +
    s +
    '</svg>' +
    skyNote([q.d])
  );
}
function soarPage() {
  if (!soar) return soarFail();
  soarDay = Math.min(soarDay, soar.dates.length - 1);
  const f = soar.fields[soarField],
    name = esc(cfg.fields.find(x => x.id === soarField).name);
  if (soarView === 'map') {
    if (SKY.day(soar.dates[soarDay])) {
      const timed = SKY.layer !== SKY.PFD;
      return `<div class="chips"><button data-soar="days">Zurück</button>${soar.dates.map((_, i) => `<button data-day="${i}" class="${i === soarDay ? 'on' : ''}">${dayName(i)}</button>`).join('')}<button data-layer>${SKY.LAYERS.find(l => l[0] === SKY.layer)[1]} ⇄</button></div><div class="mapbox"><canvas id="soarmap"></canvas>${timed ? `<div class="hour"><button data-hour="-1" aria-label="Eine Stunde früher">−</button><b>${SKY.hour} Uhr</b><button data-hour="1" aria-label="Eine Stunde später">+</button></div>` : ''}</div>`;
    }
    return `<div class="chips"><button data-soar="days">Zurück</button>${soar.dates.map((_, i) => `<button data-day="${i}" class="${i === soarDay ? 'on' : ''}">${dayName(i)}</button>`).join('')}<button data-metric>${soarMetric === 'climb' ? 'Steigen' : 'Strecke'} ⇄</button></div><canvas id="soarmap"></canvas>`;
  }
  const sky = soarView === 'detail' ? skyDetail() : skyDays();
  if (sky) return sky;
  if (soar.stub) return soarFail();
  if (soarView === 'detail')
    return (
      soarTabs() +
      `<div class="head"><h1>${dayName(soarDay)}, ${name}</h1><span class="dim small">Platz und Tag über „Vorschau“ wählen</span></div>` +
      soarDetail(f) +
      soarNote
    );
  return (
    soarTabs() +
    fieldTabs() +
    '<div class="days">' +
    soar.dates
      .map((_, i) => {
        const d = f.days[i],
          noon = f.hours.slice(i * 24 + 11, i * 24 + 17),
          avg = k => noon.reduce((a, h) => a + (h[k] ?? 0), 0) / noon.length;
        return (
          `<button data-open="${i}"><span>${dayName(i)}</span><span><b style="color:${d.km ? kmColor(d.km) : 'var(--dim)'}">${d.km ? num(Math.round(d.km / 10) * 10, 'km') : 'keine'}</b><br><span class="dim small">${d.km ? 'mögliche Strecke' : 'nutzbare Thermik'}</span></span>` +
          `<dl><dt>Steigen</dt><dd>${num(d.climb, 'm/s', 1)}</dd><dt>Höhe</dt><dd>${d.km ? num(Math.round(d.top / 50) * 50, 'm') : '–'}</dd><dt>Zeit</dt><dd>${span(d)}</dd><dt>Wolken</dt><dd>${num(avg('cover'), '%')}</dd><dt>Wind</dt><dd>${num(avg('wspd'), 'kt')}</dd></dl></button>`
        );
      })
      .join('') +
    '</div>' +
    soarNote
  );
}
function soarDetail(f) {
  const d = f.days[soarDay],
    hrs = f.hours.slice(soarDay * 24 + 8, soarDay * 24 + 21),
    X0 = 80,
    CW = (680 - X0) / 13,
    T = 12,
    B = 168;
  const max = Math.max(1500, Math.ceil((d.top || 0) / 500) * 500),
    y = m => B - ((B - T) * m) / max;
  let s = '<svg class="wide" viewBox="0 0 680 262">';
  for (let m = 500; m <= max; m += max > 2000 ? 1000 : 500)
    s += `<path d="M${X0} ${y(m)}H680" stroke="var(--line)"/><text x="${X0 - 8}" y="${y(m) + 4}" text-anchor="end">${num(m)} m</text>`;
  s += `<path d="M${X0} ${y(f.elev)}H680" stroke="#5a7d4a" stroke-width="3"/>`;
  ['Uhr', 'm/s', 'Wind kt', 'Wolken %', 'Regen mm'].forEach((t, i) => {
    s += `<text x="0" y="${B + 18 + i * 18}">${t}</text>`;
  });
  hrs.forEach((h, i) => {
    const x = X0 + i * CW,
      cx = x + CW / 2;
    if (h.top && h.climb >= 0.3) {
      s += `<rect x="${x + 3}" y="${y(h.top)}" width="${CW - 6}" height="${Math.max(0, y(f.elev) - y(h.top))}" fill="${climbColor(h.climb)}" opacity=".85"/>`;
      if (h.cu)
        s += `<path transform="translate(${cx - 14} ${y(h.top) - 17})" d="M6 18h15a6 6 0 0 0 .5-12A8 8 0 0 0 6 7 5.5 5.5 0 0 0 6 18z" fill="#e8eef3"/>`;
    }
    [
      [i + 8, 1],
      [num(h.climb, '', 1), 1],
      [num(h.wspd)],
      [num(h.cover)],
      [h.rain >= 0.1 ? num(h.rain, '', 1) : '–'],
    ].forEach(([t, hi], k) => {
      s += `<text ${hi ? 'class="hi"' : ''} x="${cx}" y="${B + 18 + k * 18}" text-anchor="middle">${t}</text>`;
    });
  });
  return (
    `<div class="facts"><span>Mögliche Strecke<b>${d.km ? num(Math.round(d.km / 10) * 10, 'km') : 'keine'}</b></span><span>Bestes Steigen<b>${num(d.climb, 'm/s', 1)}</b></span><span>Obergrenze<b>${d.km ? num(Math.round(d.top / 50) * 50, 'm') + ' MSL' : '–'}</b></span><span>Streckenthermik<b>${span(d)}</b></span></div>` +
    s +
    '</svg>'
  );
}
/* ---------- Karten ---------- */
function outlined(g, t, x, y) {
  g.lineJoin = 'round';
  g.lineWidth = 4;
  g.strokeStyle = '#0b1117';
  g.strokeText(t, x, y);
  g.fillStyle = '#fff';
  g.fillText(t, x, y);
}
/** Eigene Plätze mit Beschriftung. Jede Schrift weicht den anderen Plätzen und Schriften aus. */
function drawPlaces(g, at, label) {
  g.font = '600 14px system-ui,"DejaVu Sans",sans-serif';
  g.textAlign = 'left';
  const dots = cfg.fields.map(f => at(f.lat, f.lon)),
    taken = dots.map(([x, y]) => [x - 7, y - 7, 14, 14]);
  cfg.fields.forEach((f, i) => {
    const [x, y] = dots[i],
      t = label(f),
      w = g.measureText(t).width;
    const boxOf = ([a, b]) => [a - 2, b - 14, w + 4, 18];
    const free = spot => {
      const [a, b, c, d] = boxOf(spot);
      return !taken.some(([p, q, r, s], k) => k !== i && a < p + r && p < a + c && b < q + s && q < b + d);
    };
    const spots = [
      [x + 10, y + 5],
      [x - 10 - w, y + 5],
      [x + 10, y + 20],
      [x - w / 2, y - 12],
      [x - w / 2, y + 24],
    ];
    const spot = spots.find(free) || spots[0];
    taken.push(boxOf(spot));
    g.beginPath();
    g.arc(x, y, 5, 0, 7);
    g.fillStyle = '#fff';
    g.fill();
    g.strokeStyle = '#0b1117';
    g.lineWidth = 2;
    g.stroke();
    outlined(g, t, ...spot);
  });
}
function drawSoarMap() {
  const c = $('soarmap');
  if (!c || !soar) return;
  const w = c.clientWidth,
    h = c.clientHeight,
    g = c.getContext('2d'),
    m = soar.map,
    box = cfg.area;
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const [xa, ya] = project(box.lat[1], box.lon[0]),
    [xb, yb] = project(box.lat[0], box.lon[1]);
  const v = { x: (xa + xb) / 2, y: (ya + yb) / 2, z: Math.log2(Math.max(w / (xb - xa), h / (yb - ya)) / TILE) },
    S = TILE * 2 ** v.z;
  const at = (lat, lon) => {
    const [x, y] = project(lat, lon);
    return [(x - v.x) * S + w / 2, (y - v.y) * S + h / 2];
  };
  basemap(g, v, w, h);
  if (SKY.day(soar.dates[soarDay])) return drawSkyMap(g, v, S, at, w, h);
  if (!m) return;
  const vals = m[soarMetric][soarDay],
    col = soarMetric === 'climb' ? climbColor : kmColor;
  const o = document.createElement('canvas');
  o.width = m.nx;
  o.height = m.ny;
  const og = o.getContext('2d');
  vals.forEach((q, i) => {
    og.fillStyle = col(q ?? 0);
    og.fillRect(i % m.nx, m.ny - 1 - Math.floor(i / m.nx), 1, 1);
  });
  const dx = (m.lon[1] - m.lon[0]) / (m.nx - 1) / 2,
    dy = (m.lat[1] - m.lat[0]) / (m.ny - 1) / 2;
  const [x0, y0] = at(m.lat[1] + dy, m.lon[0] - dx),
    [x1, y1] = at(m.lat[0] - dy, m.lon[1] + dx);
  g.globalAlpha = 0.5;
  g.imageSmoothingQuality = 'high';
  g.drawImage(o, x0, y0, x1 - x0, y1 - y0);
  g.globalAlpha = 1;
  drawPlaces(g, at, f => {
    const d = soar.fields[f.id].days[soarDay];
    return `${f.id} ${soarMetric === 'climb' ? num(d.climb, 'm/s', 1) : num(Math.round(d.km / 10) * 10, 'km')}`;
  });
  const L =
    soarMetric === 'climb'
      ? [
          ['kaum', 0],
          ['ab 0,3', 0.5],
          ['0,8', 1],
          ['1,3', 1.5],
          ['1,8 m/s', 2],
        ]
      : [
          ['kaum', 0],
          ['ab 50', 100],
          ['200', 300],
          ['400', 500],
          ['600 km', 700],
        ];
  g.fillStyle = '#0b1117d9';
  g.fillRect(8, h - 40, 372, 32);
  g.textAlign = 'left';
  g.font = '13px system-ui,"DejaVu Sans",sans-serif';
  L.forEach(([t, q], i) => {
    g.fillStyle = col(q);
    g.fillRect(16 + i * 72, h - 31, 13, 13);
    g.fillStyle = '#e8eef3';
    g.fillText(t, 33 + i * 72, h - 20);
  });
  g.textAlign = 'right';
  g.font = '10px system-ui,"DejaVu Sans",sans-serif';
  outlined(g, cfg.map.attribution + ' · Open-Meteo/DWD · eigene Schätzung', w - 4, h - 4);
}

let skyRedraw = false;
function drawSkyMap(g, v, S, at, w, h) {
  const date = soar.dates[soarDay],
    L = SKY.layers[SKY.layer];
  g.globalAlpha = 0.6;
  g.imageSmoothingEnabled = false;
  const state = SKY.draw(
    g,
    (x, y) => [(x - v.x) * S + w / 2, (y - v.y) * S + h / 2],
    [v.x - w / 2 / S, v.y - h / 2 / S, v.x + w / 2 / S, v.y + h / 2 / S],
    date,
    () => {
      if (skyRedraw) return;
      skyRedraw = true;
      requestAnimationFrame(() => {
        skyRedraw = false;
        if (mode === 'soar' && soarView === 'map') drawSoarMap();
      });
    },
  );
  g.globalAlpha = 1;
  g.imageSmoothingEnabled = true;
  const d = SKY.day(date),
    unit = ' ' + (L?.units || '');
  drawPlaces(g, at, f => {
    const q = SKY.layer === SKY.PFD ? d.km[f.id] : SKY.layer === 'thermal-height' ? d.top[f.id]?.[SKY.hour] : null;
    return f.id + (q == null ? '' : ' ab ' + num(q) + unit);
  });
  g.textAlign = 'center';
  const note = {
    none: 'Für diese Zeit noch keine SkySight-Karte',
    load: 'Karte wird geladen …',
    empty: 'SkySight zeigt hier für diese Zeit nichts Nutzbares an',
    error: 'SkySight-Karte nicht erreichbar',
  }[state];
  if (note) outlined(g, note, w / 2, h * 0.27);
  const stops = (L?.legend.colorStops || []).filter(c => c.rgba[3]);
  if (stops.length) {
    const cw = Math.min(26, 420 / stops.length),
      step = Math.ceil(42 / cw),
      W1 = stops.length * cw;
    g.fillStyle = '#0b1117d9';
    g.fillRect(8, h - 44, W1 + 60, 36);
    g.textAlign = 'center';
    g.font = '11px system-ui,"DejaVu Sans",sans-serif';
    stops.forEach((c, i) => {
      g.fillStyle = `rgb(${c.rgba.slice(0, 3)})`;
      g.fillRect(18 + i * cw, h - 38, cw, 11);
      if (i % step === 0) {
        g.fillStyle = '#e8eef3';
        g.fillText(num(c.value, '', 1), 18 + (i + 0.5) * cw, h - 14);
      }
    });
    g.textAlign = 'left';
    g.fillStyle = '#e8eef3';
    g.fillText(L.units, 24 + W1, h - 28);
  }
  g.textAlign = 'right';
  g.font = '10px system-ui,"DejaVu Sans",sans-serif';
  outlined(g, '© SkySight · ' + cfg.map.attribution, w - 4, h - 4);
}

// Ohne DWD-Daten: Gerüst, damit die SkySight-Werte trotzdem erscheinen
const soarStub = () =>
  SKY.connected()
    ? {
        stub: true,
        dates: [0, 1, 2, 3].map(dateIn),
        map: null,
        fields: Object.fromEntries(cfg.fields.map(f => [f.id, { elev: f.elev ?? 0, hours: [], days: [] }])),
      }
    : null;
const soarReady = () => soar && (!soar.stub || SKY.day(dateIn(1)));

pages.soar = soarPage;
