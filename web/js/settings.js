'use strict';
/* Einstellungsseite (settings.html).
   Felder mit data-key="a.b" gehören zu cfg.a.b und werden automatisch gefüllt und gelesen.
   Geprüft wird auf dem Server (server/settings.py); dessen Fehlertext erscheint unten. */

const $ = id => document.getElementById(id);
const VIEWS = {
  radar: 'Radar',
  runway: 'Pisten',
  clouds: 'Wolken',
  metar: 'METAR',
  taf: 'TAF',
  days: 'Segelflug Vorschau',
  detail: 'Segelflug Tag',
  map: 'Segelflug Karte',
};
let cfg,
  pin = '';

async function api(path, body) {
  const headers = { 'X-Flugradar': '1', 'X-Pin': pin };
  const r = await fetch('/api/' + path, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const d = await r.json();
  if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status });
  return d;
}

/* ---------- kleine Helfer ---------- */
function element(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}
/** Text -> Zahl; auch mit Komma. Leer bleibt null, Unlesbares bleibt Text (der Server meldet es). */
function toNumber(s) {
  const t = String(s).trim().replace(',', '.');
  return t === '' ? null : Number.isNaN(Number(t)) ? t : Number(t);
}
const at = key => key.split('.').reduce((o, k) => o[k], cfg);
function put(key, value) {
  const path = key.split('.'),
    last = path.pop();
  path.reduce((o, k) => o[k], cfg)[last] = value;
}
function say(text, kind = '') {
  $('message').textContent = text;
  $('message').className = kind;
}

/* ---------- Formular füllen und lesen ---------- */
function show() {
  drawList('airports', cfg.airports, airportForm);
  drawList('fields', cfg.fields, fieldForm);
  drawMainField();
  for (const el of document.querySelectorAll('[data-key]')) {
    const v = at(el.dataset.key);
    if (el.type === 'checkbox') el.checked = v;
    else el.value = v ?? '';
  }
  $('views').replaceChildren(
    element('legend', { textContent: 'Ansichten' }),
    ...Object.entries(VIEWS).map(([id, name]) =>
      element(
        'label',
        { className: 'check' },
        element('input', { type: 'checkbox', value: id, checked: cfg.screensaver.views.includes(id) }),
        name,
      ),
    ),
  );
}
function read() {
  for (const el of document.querySelectorAll('[data-key]'))
    put(
      el.dataset.key,
      el.type === 'checkbox' ? el.checked : el.dataset.type === 'number' ? toNumber(el.value) : el.value,
    );
  cfg.screensaver.views = [...$('views').querySelectorAll('input:checked')].map(i => i.value);
}

/* ---------- Listen: Flughäfen und Plätze ---------- */
// Jede Eingabe schreibt sofort in das Listenelement
function input(label, obj, key, { numeric = false, ...props } = {}) {
  const el = element('input', { value: obj[key] ?? '', ...props });
  if (numeric) el.inputMode = 'decimal';
  el.oninput = () => {
    obj[key] = numeric ? toNumber(el.value) : el.value;
  };
  return element('label', {}, label, el);
}
function check(label, obj, key) {
  const el = element('input', { type: 'checkbox', checked: !!obj[key] });
  el.onchange = () => {
    obj[key] = el.checked;
  };
  return element('label', { className: 'check' }, el, label);
}
const two = (...c) => element('div', { className: 'two' }, ...c);
function drawList(id, list, form) {
  $(id).replaceChildren(
    ...list.map((obj, i) => {
      const remove = element('button', { type: 'button', textContent: 'Entfernen' });
      remove.onclick = () => {
        list.splice(i, 1);
        drawList(id, list, form);
        drawMainField();
      };
      return element('div', { className: 'item' }, ...form(obj), remove);
    }),
  );
}
const airportForm = a => [
  two(input('ICAO-Kennung', a, 'id', { maxLength: 4 }), input('Name', a, 'name', { maxLength: 40 })),
  check('Wolken', a, 'clouds'),
];
const fieldForm = f => {
  const runway = { a: f.rwy[0], b: f.rwy[1] };
  const ends = [
    input('Piste, z. B. 07', runway, 'a', { maxLength: 3 }),
    input('Gegenrichtung, z. B. 25', runway, 'b', { maxLength: 3 }),
  ];
  for (const el of ends)
    el.addEventListener('input', () => {
      f.rwy = [runway.a.trim(), runway.b.trim()];
    });
  const short = input('Kürzel oder ICAO', f, 'id', { maxLength: 12 });
  short.addEventListener('input', () => drawMainField());
  return [
    two(short, input('Name', f, 'name', { maxLength: 40 })),
    two(input('Breite', f, 'lat', { numeric: true }), input('Länge', f, 'lon', { numeric: true })),
    two(...ends),
    two(
      input('Genaue Richtung von Piste 1 (Grad)', f, 'hdg', { numeric: true }),
      input('Pistenlänge (m)', f, 'len', { numeric: true }),
    ),
    input('Platzhöhe (m, freiwillig)', f, 'elev', { numeric: true }),
    check('Graspiste', f, 'grass'),
    check('Segelflugplatz', f, 'glider'),
  ];
};
function drawMainField() {
  const el = $('mainField'),
    old = el.value || cfg.soaring.field;
  el.replaceChildren(
    ...cfg.fields.map(f => element('option', { value: f.id, textContent: f.name || f.id || 'neuer Platz' })),
  );
  if (!cfg.fields.length) el.append(element('option', { value: '', textContent: 'Zuerst einen Platz eintragen' }));
  el.value = cfg.fields.some(f => f.id === old) ? old : (cfg.fields[0]?.id ?? '');
}
function addAirport(a) {
  if (cfg.airports.length >= 6) return say('Es sind höchstens sechs Flughäfen möglich.', 'error');
  cfg.airports.push(a);
  drawList('airports', cfg.airports, airportForm);
}
function addField(f) {
  if (cfg.fields.length >= 4) return say('Es sind höchstens vier Plätze möglich.', 'error');
  cfg.fields.push({
    id: '',
    name: '',
    lat: null,
    lon: null,
    elev: null,
    rwy: ['', ''],
    hdg: null,
    len: null,
    grass: false,
    glider: false,
    ...f,
  });
  drawList('fields', cfg.fields, fieldForm);
  drawMainField();
}

/* ---------- Suche ---------- */
// Führt eine Suche aus und zeigt Treffer als Knöpfe
async function search(button, box, path, toButton, nothing) {
  button.disabled = true;
  box.replaceChildren('Suche läuft …');
  try {
    const rows = await api('search?' + new URLSearchParams(path));
    box.replaceChildren(
      ...(rows.length
        ? rows.map(r => {
            const [text, use] = toButton(r),
              b = element('button', { type: 'button', textContent: text });
            b.onclick = () => {
              use();
              b.remove();
            };
            return b;
          })
        : [nothing]),
    );
  } catch (e) {
    box.replaceChildren(e.status === 403 ? e.message : 'Die Suche ist gerade nicht erreichbar.');
  }
  button.disabled = false;
}
const field = key => document.querySelector(`[data-key="${key}"]`);
$('placeSearch').onclick = () => {
  if (!$('placeName').value.trim()) return;
  search(
    $('placeSearch'),
    $('placeResults'),
    { place: $('placeName').value },
    r => [
      `${r.name} (${r.region})`,
      () => {
        field('home.name').value = r.name;
        field('home.lat').value = r.lat;
        field('home.lon').value = r.lon;
        if (r.timezone) field('timezone').value = r.timezone;
        $('placeResults').replaceChildren();
      },
    ],
    'Kein Ort gefunden.',
  );
};
$('stationSearch').onclick = () => {
  const lat = toNumber(field('home.lat').value),
    lon = toNumber(field('home.lon').value);
  if (typeof lat !== 'number' || typeof lon !== 'number') {
    $('stationResults').textContent = 'Bitte zuerst oben den Standort eintragen.';
    return;
  }
  search(
    $('stationSearch'),
    $('stationResults'),
    { lat, lon },
    r => [
      `${r.id} ${r.name}, ${r.km} km${r.taf ? '' : ' (ohne TAF)'}`,
      () => {
        if (!cfg.airports.some(a => a.id === r.id)) addAirport({ id: r.id, name: r.name, clouds: false });
      },
    ],
    'Im Umkreis gibt es keinen Flughafen mit Wettermeldungen.',
  );
};
$('airportAdd').onclick = () => addAirport({ id: '', name: '', clouds: false });
$('fieldAdd').onclick = () => addField({});
$('fieldSearch').onclick = async () => {
  const code = $('fieldCode').value.trim().toUpperCase();
  if (!code) return;
  $('fieldNote').textContent = 'Suche läuft …';
  try {
    const f = await api('search?' + new URLSearchParams({ airfield: code }));
    if (!f) {
      $('fieldNote').textContent = `${code} ist nicht in der Datenbank. Bitte den Platz selbst eintragen.`;
      return;
    }
    addField(f);
    $('fieldCode').value = '';
    $('fieldNote').textContent = f.rwy
      ? 'Übernommen. Bitte Pistenrichtung und Länge kurz prüfen.'
      : 'Übernommen, aber ohne Pistendaten. Bitte ergänzen.';
  } catch (e) {
    $('fieldNote').textContent = e.status === 403 ? e.message : 'Die Suche ist gerade nicht erreichbar.';
  }
};
// Eingabetaste im Suchfeld soll suchen, nicht das Formular speichern
for (const [box, button] of [
  ['placeName', 'placeSearch'],
  ['fieldCode', 'fieldSearch'],
])
  $(box).addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $(button).click();
    }
  });

/* ---------- Anmelden und Speichern ---------- */
$('form').onsubmit = async e => {
  e.preventDefault();
  read();
  say('Wird gespeichert …');
  try {
    await api('settings', cfg);
    cfg = await api('settings');
    show();
    say('Gespeichert. Der Bildschirm lädt neu.', 'ok');
  } catch (err) {
    if (err.status === 403) return login(err.message);
    say(err.status ? err.message : 'Der Raspberry ist nicht erreichbar.', 'error');
  }
};
// Ein Pflichtfeld im zugeklappten Bereich könnte der Browser sonst nicht anzeigen
$('form').addEventListener(
  'invalid',
  e => {
    const d = e.target.closest('details');
    if (d) d.open = true;
  },
  true,
);
$('login').onsubmit = e => {
  e.preventDefault();
  pin = $('pin').value.trim();
  open();
};
function login(message = '') {
  $('form').hidden = true;
  $('login').hidden = false;
  $('loginError').textContent = message;
  $('pin').focus();
}
async function open() {
  try {
    const fresh = await api('settings');
    cfg ??= fresh; // nach erneuter PIN-Eingabe bleiben die Eingaben stehen
    if (!cfg.home.name && cfg.home.lat == null)
      cfg.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || cfg.timezone;
  } catch (e) {
    return login(e.status ? (pin ? e.message : '') : 'Der Raspberry ist nicht erreichbar.');
  }
  show();
  $('login').hidden = true;
  $('form').hidden = false;
}

(function start() {
  try {
    $('zones').append(...Intl.supportedValuesOf('timeZone').map(value => element('option', { value })));
  } catch {
    /* dann ohne Vorschläge */
  }
  pin = location.hash.slice(1); // aus dem QR-Code; danach aus der Adresszeile entfernen
  if (pin) history.replaceState(null, '', location.pathname);
  open();
})();
