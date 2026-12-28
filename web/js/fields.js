'use strict';
/* Eigene Plätze: Wind auf der Piste und Wolkenschichten.
   Gemessene Werte (METAR) haben Vorrang, sonst gilt das Wettermodell. */

/* ---------- Plätze: Pisten und Wolken ---------- */
// Tag anhand des Datums suchen: sonst wäre nach Mitternacht "morgen" der falsche
const dayIndex = n => {
  const i = soar.dates.indexOf(dateIn(n));
  return i < 0 ? Math.min(n, soar.dates.length - 1) : i;
};
const modelNow = id => soar?.fields[id]?.hours[dayIndex(0) * 24 + Number(localNow().slice(11, 13))];
const freshMetar = id => {
  const r = wx?.metar.data?.[id];
  return r && Date.now() / 1000 - r.obsTime < 5400 ? r : null;
};
const soarFail = () =>
  msg(soarError ? 'Vorhersage nicht erreichbar. Nächster Versuch in einer Minute.' : 'Vorhersage wird geladen …');

function fieldWind(f) {
  const r = freshMetar(f.id);
  if (r && r.wspd != null)
    return {
      dir: typeof r.wdir === 'number' ? r.wdir : null,
      spd: r.wspd,
      gust: r.wgst,
      src: `gemessen ${hhmm(r.obsTime)} Uhr`,
    };
  const m = modelNow(f.id);
  if (m?.wspd == null) return null;
  const spd = Math.round(m.wspd),
    g = Math.round(m.wgst);
  return {
    dir: Math.round(m.wdir / 10) * 10 || 360,
    spd,
    gust: g >= spd + 8 ? g : null,
    src: `Modell ${localNow().slice(11, 13)} Uhr`,
  };
}
function runwaySvg(f, w) {
  const len = 64 + 46 * Math.min(1, f.len / 2500),
    wide = f.grass ? 20 : 24,
    y = len / 2;
  const lab = (t, yy, flip) =>
    `<text class="hi" text-anchor="middle" transform="translate(0 ${yy}) rotate(${flip ? 180 : 0})" y="5">${esc(t)}</text>`;
  let s =
    `<svg viewBox="-115 -115 230 230"><circle r="96" fill="none" stroke="var(--line)" stroke-width="1.5"/><text text-anchor="middle" y="-101">N</text>` +
    `<g transform="rotate(${f.hdg})"><rect x="${-wide / 2}" y="${-y}" width="${wide}" height="${len}" rx="2" fill="${f.grass ? '#2f5b3b' : '#46535f'}" stroke="#93a4b3"/>` +
    `<path d="M0 ${y - 24}V${-y + 24}" stroke="#dfe7ed" stroke-width="2" stroke-dasharray="9 8"/>${lab(f.rwy[0], y - 11)}${lab(f.rwy[1], -y + 11, true)}</g>`;
  if (w && w.spd && w.dir != null)
    s += `<g transform="rotate(${w.dir})"><path d="M0-94V-76" stroke="var(--acc)" stroke-width="6" stroke-linecap="round"/><path d="M-12-78H12L0-58Z" fill="var(--acc)"/></g>`;
  return s + '</svg>';
}
function runwayPage() {
  return (
    '<div class="head"><h1>Wind und Pisten</h1><span class="dim small">Pfeil zeigt, wohin der Wind weht · Norden oben</span></div><div class="three">' +
    cfg.fields
      .map(f => {
        const w = fieldWind(f);
        let use = '–',
          cross = '';
        if (w && w.dir != null && w.spd) {
          const a = ((w.dir - f.hdg) * Math.PI) / 180,
            head = Math.cos(a) * w.spd,
            side = Math.abs(Math.round(Math.sin(a) * w.spd));
          use = `Piste ${f.rwy[head >= 0 ? 0 : 1]}`;
          cross = `gegen ${Math.abs(Math.round(head))} kt · quer ${side} kt`;
        } else if (w) {
          use = 'beide Richtungen';
          cross = w.spd ? 'Wind umlaufend' : 'windstill';
        }
        return (
          `<div class="field"><h2>${esc(f.name)}</h2><span class="dim small">${esc(f.glider ? 'Segelflug' : f.id)} · ${num(f.len, 'm')} ${f.grass ? 'Gras' : 'Asphalt'}</span>${runwaySvg(f, w)}` +
          `<b>${w ? esc(wind(w.dir, w.spd, w.gust)) : '–'}</b><span>${use}</span><span class="dim small">${cross || '&nbsp;'}</span><span class="dim small">${w ? w.src : 'keine Daten'}</span></div>`
        );
      })
      .join('') +
    '</div>'
  );
}

const OKTA = c => (c >= 88 ? 'OVC' : c >= 50 ? 'BKN' : c >= 30 ? 'SCT' : 'FEW');
function cloudColumns() {
  const cols = cfg.fields.map(f => {
    const r = freshMetar(f.id),
      m = modelNow(f.id);
    if (r) return metarColumn(f.id, f.name, r);
    return {
      name: f.name,
      src: m ? `Modell ${localNow().slice(11, 13)} Uhr` : 'keine Daten',
      layers: m ? m.layers.map(([ft, c]) => [OKTA(c), Math.max(100, Math.round(ft / 100) * 100)]) : null,
    };
  });
  for (const a of cfg.airports)
    if (a.clouds && !cfg.fields.some(f => f.id === a.id))
      cols.push(metarColumn(a.id, a.name || a.id, freshMetar(a.id)));
  return cols;
}
/** Wolkenschichten einer Meldung: [] heißt wolkenfrei, null heißt keine Angabe */
function metarLayers(r) {
  if (r.clouds?.length) return r.clouds.filter(c => COVER[c.cover] && c.base != null).map(c => [c.cover, c.base]);
  return /\b(CAVOK|NSC|NCD|SKC|CLR)\b/.test(r.rawOb) ? [] : null;
}
const metarColumn = (id, n, r) => ({
  name: n,
  src: r ? `gemessen ${hhmm(r.obsTime)}` : wx ? 'keine Meldung' : 'wird geladen',
  layers: r ? metarLayers(r) : null,
});
function cloudsPage() {
  const cols = cloudColumns(),
    X0 = 58,
    CW = (680 - X0) / cols.length,
    B = 318,
    T = 26;
  // Wurzel-Skala: unten, wo es fürs Fliegen zählt, ist mehr Platz
  const y = ft => B - (B - T) * Math.sqrt(Math.min(ft, 25000) / 25000);
  let s = '<svg class="wide" viewBox="0 0 680 372">';
  for (const ft of [500, 1000, 2000, 5000, 10000, 20000])
    s += `<path d="M${X0} ${y(ft)}H680" stroke="var(--line)"/><text x="${X0 - 6}" y="${y(ft) + 4}" text-anchor="end">${num(ft)}</text>`;
  s += `<text x="${X0 - 6}" y="12" text-anchor="end">ft</text><path d="M${X0} ${B}H680" stroke="#5a7d4a" stroke-width="4"/>`;
  cols.forEach((c, i) => {
    const cx = X0 + CW * (i + 0.5);
    let last = 1e9;
    (c.layers || [])
      .slice()
      .sort((a, b) => a[1] - b[1])
      .forEach(([cover, ft]) => {
        const n = { FEW: 1, SCT: 2, BKN: 3, OVC: 4 }[cover],
          yy = Math.min(y(ft), last - 32);
        last = yy;
        const step = (CW - 14) / 4,
          x = cx - (n * step) / 2;
        for (let k = 0; k < n; k++)
          s += `<path transform="translate(${x + k * step} ${yy - 14}) scale(${step / 27} .8)" d="M6 18h15a6 6 0 0 0 .5-12A8 8 0 0 0 6 7 5.5 5.5 0 0 0 6 18z" fill="${n > 2 ? '#8b9aa7' : '#d5dee5'}"/>`;
        s += `<text class="hi" x="${cx}" y="${yy + 14}" text-anchor="middle">${cover} ${num(ft)}</text>`;
      });
    if (!c.layers && c.src.startsWith('gemessen'))
      s += `<text x="${cx}" y="170" text-anchor="middle">keine Angabe</text>`;
    if (c.layers && !c.layers.length) s += `<text x="${cx}" y="170" text-anchor="middle">wolkenfrei</text>`;
    s += `<text class="hi" x="${cx}" y="${B + 22}" text-anchor="middle">${esc(shortName(c.name))}</text><text x="${cx}" y="${B + 41}" text-anchor="middle">${esc(c.src)}</text>`;
  });
  return (
    '<div class="head"><h1>Wolkenschichten</h1><span class="dim small">Untergrenze in Fuß über Grund</span></div>' +
    s +
    '</svg><p class="dim small">FEW gering · SCT aufgelockert · BKN aufgebrochen · OVC bedeckt</p>'
  );
}

Object.assign(pages, { runway: runwayPage, clouds: cloudsPage });
