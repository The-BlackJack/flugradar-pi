'use strict';
/* Ablauf: Seitenwechsel, Bildschirmschoner, regelmäßige Abfragen und Start. */

function render() {
  if (mode === 'radar') return;
  const el = $('page'),
    top = el.scrollTop;
  el.innerHTML = pages[mode]();
  el.scrollTop = top;
  if (mode === 'soar' && soarView === 'map') drawSoarMap();
}
$('page').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.go) return setMode(d.go);
  if ('openSettings' in d) {
    location.href = 'settings.html';
    return;
  }
  if ('saver' in d) return changeSaver({ enabled: !cfg.screensaver.enabled });
  if (d.slide) {
    const on = cfg.screensaver.views;
    return changeSaver({ views: on.includes(d.slide) ? on.filter(v => v !== d.slide) : [...on, d.slide] });
  }
  if (d.ap) {
    airport = d.ap;
    store.set('airport', airport);
  } else if (d.soar) soarView = d.soar;
  else if (d.field) soarField = d.field;
  else if (d.day) soarDay = +d.day;
  else if (d.open) {
    soarDay = +d.open;
    soarView = 'detail';
  } else if ('layer' in d)
    SKY.layer = SKY.LAYERS[(SKY.LAYERS.findIndex(l => l[0] === SKY.layer) + 1) % SKY.LAYERS.length][0];
  else if (d.hour) SKY.hour = Math.min(SKY.HOURS.at(-1), Math.max(SKY.HOURS[0], SKY.hour + +d.hour));
  else if (d.sky) {
    if (d.sky === 'connect') SKY.connect();
    else if (d.sky === 'cancel') SKY.cancel();
    else SKY.disconnect();
  } else if ('metric' in d) soarMetric = soarMetric === 'climb' ? 'km' : 'climb';
  $('page').scrollTop = 0;
  render();
});

async function changeSaver(changes) {
  try {
    await saveSettings({ screensaver: changes });
  } catch (e) {
    $('page').insertAdjacentHTML('beforeend', `<p class="bad">${esc(e.message)}</p>`);
    return;
  }
  render();
}

/* ---------- Welche Seiten gibt es bei diesen Einstellungen? ---------- */
const soaringOn = () => cfg.soaring.enabled && cfg.fields.length > 0;
const available = page =>
  ({
    radar: cfg.source !== 'none',
    runway: cfg.fields.length > 0,
    clouds: cfg.fields.length > 0 || cfg.airports.some(a => a.clouds),
    metar: cfg.airports.length > 0,
    taf: cfg.airports.length > 0,
    density: cfg.airports.length > 0,
    soar: soaringOn(),
    skysight: soaringOn(),
  })[page] ?? page in pages;
const slideAvailable = id => available(['days', 'detail', 'map'].includes(id) ? 'soar' : id);

function setMode(m, keep = true) {
  mode = available(m) ? m : ['radar', 'metar', 'runway', 'menu'].find(available);
  if (keep) store.set('mode', mode);
  const nav = ['status', 'density', 'skysight', 'saver', 'settings'].includes(mode) ? 'menu' : mode;
  document.querySelectorAll('#nav button').forEach(b => {
    b.classList.toggle('on', b.dataset.mode === nav);
    b.setAttribute('aria-pressed', b.dataset.mode === nav);
  });
  $('radar').hidden = mode !== 'radar';
  $('page').hidden = mode === 'radar';
  $('page').scrollTop = 0;
  if (mode === 'radar') {
    resize();
    panel();
  } else render();
  if (mode === 'status') pollStatus();
  if (mode === 'settings' && cfg.local) loadSetup();
}
$('nav').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) setMode(b.dataset.mode);
});

/* ---------- Uhr in der Ecke und Bildschirmschoner ---------- */
let lastTouch = Date.now(),
  slide = -1,
  nextSlide = 0,
  turn = 0;
for (const ev of ['pointerdown', 'keydown', 'wheel'])
  addEventListener(
    ev,
    () => {
      lastTouch = Date.now();
      slide = -1;
    },
    { capture: true, passive: true },
  );
const nextAirport = () => {
  airport = airportIds()[turn++ % cfg.airports.length];
};
// Ansichten des Bildschirmschoners: Kennung, Beschriftung und Funktion, die die Seite vorbereitet.
// Gibt die Funktion null zurück, wird die Ansicht übersprungen (z. B. weil Daten fehlen).
const SLIDES = [
  ['radar', 'Radar', () => 'radar'],
  ['runway', 'Pisten', () => 'runway'],
  ['clouds', 'Wolken', () => 'clouds'],
  [
    'metar',
    'METAR',
    () => {
      nextAirport();
      return 'metar';
    },
  ],
  [
    'taf',
    'TAF',
    () => {
      const now = Date.now() / 1000,
        ok = airportIds().filter(a => wx?.taf.data?.[a]?.validTimeTo > now);
      if (!ok.length) return null;
      airport = ok[turn % ok.length];
      return 'taf';
    },
  ],
  [
    'days',
    'Segelflug Vorschau',
    () => {
      if (!soarReady()) return null;
      soarView = 'days';
      return 'soar';
    },
  ],
  [
    'detail',
    'Segelflug Tag',
    () => {
      if (!soarReady()) return null;
      soarView = 'detail';
      soarDay = dayIndex(1);
      return 'soar';
    },
  ],
  [
    'map',
    'Segelflug Karte',
    () => {
      if (!soarReady()) return null;
      soarView = 'map';
      soarDay = dayIndex(1);
      SKY.pick(soar.dates[soarDay]);
      return 'soar';
    },
  ],
];
function tick() {
  const now = Date.now(),
    t = z => new Date(now).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: z });
  $('time').firstElementChild.textContent = t(cfg.timezone);
  $('time').lastElementChild.textContent = t('UTC') + ' UTC';
  if (SKY.pairing) lastTouch = now; // Code stehen lassen, bis er bestätigt ist
  if (saver() && now - lastTouch >= cfg.screensaver.idle_seconds * 1000 && now >= nextSlide) {
    if (slide < 0) {
      selected = null;
      listOpen = false;
    }
    let m = null;
    for (let i = 0; i < SLIDES.length && !m; i++) {
      slide = (slide + 1) % SLIDES.length;
      if (cfg.screensaver.views.includes(SLIDES[slide][0]) && slideAvailable(SLIDES[slide][0])) m = SLIDES[slide][2]();
    }
    nextSlide = now + cfg.screensaver.step_seconds * 1000 - 200;
    if (m) setMode(m, false);
  }
  setTimeout(tick, 1000 - (Date.now() % 1000));
}

/* ---------- Abfragen beim Server ---------- */
async function pollSoar() {
  let wait = 600000;
  try {
    const d = await get('/api/soar');
    if (d.data) soar = d.data;
    else if (!soar || soar.stub) soar = soarStub();
    soarError = d.data ? null : d.error;
    if (!d.data) wait = 60000;
  } catch (e) {
    soarError = e;
    wait = 30000;
  }
  if (['runway', 'clouds', 'soar'].includes(mode) && !touching()) render();
  setTimeout(pollSoar, wait);
}

async function pollWeather() {
  try {
    wx = await get('/api/weather');
    wxError = null;
  } catch (e) {
    wxError = e;
  }
  if (mode !== 'status' && !touching()) render();
  setTimeout(pollWeather, 60000);
}
let statusTimer;
async function pollStatus() {
  clearTimeout(statusTimer);
  try {
    status = await get('/api/status');
    statusError = null;
  } catch (e) {
    status = null;
    statusError = e;
  }
  if (mode !== 'status') return;
  render();
  clearTimeout(statusTimer);
  statusTimer = setTimeout(pollStatus, 5000);
}

// Noch kein Standort: Anleitung zeigen und warten, bis am Handy gespeichert wurde
function welcome() {
  if (!cfg.local) {
    location.replace('settings.html');
    return;
  }
  $('nav').hidden = $('radar').hidden = true;
  $('page').hidden = false;
  mode = 'welcome';
  render();
  loadSetup();
  setInterval(async () => {
    try {
      if ((await get('/api/config')).version !== cfg.version) location.reload();
    } catch {
      /* Server startet neu */
    }
  }, 3000);
}

(async function start() {
  document.body.classList.toggle('kiosk', kiosk);
  while (!cfg) {
    try {
      cfg = await get('/api/config');
    } catch {
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  if (cfg.home.lat == null) return welcome();
  $('attr').textContent = cfg.map.attribution;
  for (const b of document.querySelectorAll('#nav button')) b.hidden = !available(b.dataset.mode);
  airport = store.get('airport', '');
  if (!airportIds().includes(airport)) airport = airportIds()[0];
  soarField = cfg.soaring.field;
  center();
  setMode(store.get('mode', 'radar'));
  addEventListener('resize', resize);
  pollAircraft();
  pollWeather();
  pollSoar();
  SKY.start(function show() {
    if (touching()) return setTimeout(show, 800);
    if (['soar', 'skysight', 'menu'].includes(mode)) render();
  });
  tick();
})();
