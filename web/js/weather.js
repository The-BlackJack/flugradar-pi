'use strict';
/* Flugwetter: METAR, TAF und Dichtehöhe im Klartext. */

/* ---------- Wetter ---------- */
const COVER = { FEW: 'gering', SCT: 'aufgelockert', BKN: 'aufgebrochen', OVC: 'bedeckt' };
const WXT = {
  DZ: 'Sprühregen',
  RA: 'Regen',
  SN: 'Schnee',
  SG: 'Schneegriesel',
  PL: 'Eiskörner',
  GR: 'Hagel',
  GS: 'Graupel',
  BR: 'feuchter Dunst',
  FG: 'Nebel',
  HZ: 'trockener Dunst',
  FU: 'Rauch',
  TS: 'Gewitter',
  SQ: 'Böen',
  DU: 'Staub',
  SA: 'Sand',
  UP: 'Niederschlag',
};
const wxText = s =>
  !s
    ? ''
    : s
        .split(/\s+/)
        .map(w => {
          const m = w.match(/^([-+]|VC)?(MI|BC|PR|DR|BL|SH|FZ)?((?:TS|[A-Z]{2})*)$/);
          if (!m) return w;
          const parts = (m[3].match(/../g) || []).map(c => WXT[c] || c).join(' mit ');
          const pre = { '-': 'leichter ', '+': 'starker ', VC: 'in der Nähe: ' }[m[1]] || '';
          const d = {
            SH: 'Schauer',
            FZ: 'gefrierend',
            MI: 'flach',
            BC: 'Schwaden',
            PR: 'teilweise',
            DR: 'fegend',
            BL: 'treibend',
          }[m[2]];
          return pre + (d ? (parts ? `${parts} (${d})` : d) : parts);
        })
        .join(', ');
const wind = (d, s, g) =>
  s == null
    ? null
    : s === 0
      ? 'windstill'
      : (d === 'VRB' || d == null ? 'umlaufend' : String(d).padStart(3, '0') + '°') + ` ${s}${g ? '–' + g : ''} kt`;
const cloudText = c =>
  (c || [])
    .map(k => (COVER[k.cover] ? `${COVER[k.cover]} ${num(k.base, 'ft')}${k.type ? ' ' + k.type : ''}` : ''))
    .filter(Boolean);
const tafVis = v =>
  v == null || v === ''
    ? null
    : String(v).endsWith('+')
      ? 'über 10 km'
      : v * 1609 >= 5000
        ? num(v * 1.609, 'km')
        : num(Math.round(v * 16.09) * 100, 'm');
function metarVis(raw) {
  const body = raw.split(/ (?:TEMPO|BECMG|NOSIG|RMK)\b/)[0];
  if (/\bCAVOK\b/.test(body)) return 'über 10 km';
  const m = body.match(/(?:KT|MPS)(?: \d{3}V\d{3})? (\d{4})(?:NDV)?\b/);
  return !m ? null : m[1] === '9999' ? 'über 10 km' : +m[1] >= 5000 ? num(m[1] / 1000, 'km', 1) : num(+m[1], 'm');
}
const chips = () =>
  '<div class="chips">' +
  airportIds()
    .map(a => `<button data-ap="${esc(a)}" class="${a === airport ? 'on' : ''}">${esc(a)}</button>`)
    .join('') +
  '</div>';
// Ein Kästchen mit Überschrift, Wert und Zusatzzeile
const tile2 = (label, value, sub = '', cls = '') =>
  `<div class="tile"><small>${label}</small><b class="${cls}">${value == null ? '–' : esc(value)}</b>${sub ? `<i>${esc(sub)}</i>` : ''}</div>`;
// Meldung des gewählten Flughafens: { r } oder { fail: Begründung }
const report = kind => {
  if (!wx) return { fail: wxError ? 'Wetterdaten nicht erreichbar.' : 'Wetter wird geladen …' };
  const k = wx[kind];
  if (!k.data) return { fail: 'Wetterdaten nicht erreichbar. Nächster Versuch in einer Minute.' };
  return k.data[airport] ? { r: k.data[airport] } : { fail: `Für ${esc(airport)} liegt gerade keine Meldung vor.` };
};
const age = r => {
  const min = Math.max(0, Math.round((Date.now() / 1000 - r.obsTime) / 60));
  return `<span class="${min > 90 ? 'bad' : 'dim'}">${hhmm(r.obsTime)} Uhr, vor ${min} min</span>`;
};
const airportName = id => cfg.airports.find(a => a.id === id)?.name;
const place = r => esc(airportName(r.icaoId) || r.name.split(/,| Arpt| Intl/)[0]);

/* ---------- Seiten ---------- */
Object.assign(pages, {
  metar() {
    const { r, fail } = report('metar');
    if (fail) return chips() + msg(fail);
    const cl = cloudText(r.clouds),
      cav = /\bCAVOK\b/.test(r.rawOb);
    const cat = { VFR: 'ok', MVFR: 'warn', IFR: 'bad', LIFR: 'bad' }[r.fltCat];
    return (
      chips() +
      `<div class="head"><h1>${place(r)}</h1>${age(r)}</div><div class="grid">` +
      tile2('Wind', wind(r.wdir, r.wspd, r.wgst), r.wspd ? num(r.wspd * 1.852, 'km/h') : '') +
      tile2('Sicht', metarVis(r.rawOb)) +
      tile2('QNH', r.altim == null ? null : Math.floor(r.altim) + ' hPa') +
      tile2('Temperatur / Taupunkt', r.temp == null ? null : `${num(r.temp)}° / ${num(r.dewp)}°`) +
      tile2(
        'Wolken',
        cl[0] || (cav || /\b(NSC|NCD|SKC|CLR)\b/.test(r.rawOb) ? 'keine relevanten' : null),
        cl.slice(1).join(', '),
      ) +
      tile2('Flugregeln (US-Einstufung)', r.fltCat, wxText(r.wxString) || 'kein besonderes Wetter', cat) +
      `</div><p class="raw">${esc(r.rawOb)}</p>`
    );
  },
  taf() {
    const { r, fail } = report('taf');
    if (fail) return chips() + msg(fail);
    const day = t => new Date(t * 1000).toLocaleDateString('de-DE', { weekday: 'short', timeZone: cfg.timezone });
    const now = Date.now() / 1000;
    if (r.validTimeTo < now)
      return (
        chips() +
        msg(
          `${place(r)}: Zurzeit gibt es keine gültige Vorhersage. Die letzte galt bis ${new Date(r.validTimeTo * 1000).toLocaleDateString('de-DE')}.`,
        )
      );
    return (
      chips() +
      `<div class="head"><h1>${place(r)}</h1><span class="dim">ausgegeben ${hhmm(Date.parse(r.issueTime) / 1000)} Uhr</span></div>` +
      r.fcsts
        .filter(f => f.timeTo > now)
        .map(f => {
          const temp = f.fcstChange === 'TEMPO' || f.probability;
          const what =
            f.fcstChange === 'TEMPO'
              ? 'zeitweise'
              : f.fcstChange === 'BECMG'
                ? `Übergang bis ${hhmm(f.timeBec || f.timeTo)}`
                : f.fcstChange === 'FM'
                  ? 'ab dann'
                  : f.probability
                    ? 'möglich'
                    : 'Grundlage';
          const bits = [
            wind(f.wdir, f.wspd, f.wgst),
            tafVis(f.visib) && 'Sicht ' + tafVis(f.visib),
            wxText(f.wxString),
            ...cloudText(f.clouds),
          ].filter(Boolean);
          return `<div class="period ${temp ? 'temp' : ''}"><div>${day(f.timeFrom)} ${hhmm(f.timeFrom)} – ${hhmm(f.timeTo)}<br><span class="dim small">${what}${f.probability ? `, ${esc(f.probability)} %` : ''}</span></div><div>${esc(bits.join(' · ')) || '–'}</div></div>`;
        })
        .join('') +
      `<p class="raw">${esc(r.rawTAF)}</p>`
    );
  },
  density() {
    const { r, fail } = report('metar');
    if (fail) return chips() + msg(fail);
    if (r.temp == null || r.altim == null) return chips() + msg('Temperatur oder Luftdruck fehlen in der Meldung.');
    const elev = r.elev * 3.28084,
      pa = elev + (1013.25 - r.altim) * 27.3,
      isa = 15 - (1.98 * pa) / 1000,
      da = pa + 118.8 * (r.temp - isa);
    const diff = da - elev,
      sign = v => (v > 0 ? '+' : '') + num(v);
    return (
      chips() +
      `<div class="head"><h1>${place(r)}</h1>${age(r)}</div><div class="grid">` +
      tile2(
        'Dichtehöhe',
        num(Math.round(da / 10) * 10, 'ft'),
        `${sign(Math.round(diff / 10) * 10)} ft gegenüber Platzhöhe`,
        diff > 2000 ? 'warn' : '',
      ) +
      tile2('Druckhöhe', num(Math.round(pa / 10) * 10, 'ft')) +
      tile2('Platzhöhe', num(elev, 'ft')) +
      tile2('Temperatur', num(r.temp, '°C')) +
      tile2('Abweichung von ISA', sign(Math.round(r.temp - isa)) + ' °C') +
      tile2('QNH', Math.floor(r.altim) + ' hPa') +
      '</div><p class="dim small">Näherung ohne Luftfeuchte. Nicht zur Flugvorbereitung verwenden.</p>'
    );
  },
});
