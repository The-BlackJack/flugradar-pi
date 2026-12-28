'use strict';
/* Gemeinsame Grundlagen: Zustand, Hilfsfunktionen und Datumsrechnung.
   Alle Dateien in web/js teilen sich diese Namen. Die Reihenfolge steht in index.html. */

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const get = async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
};
const num = (v, unit = '', digits = 0) =>
  v == null ? '–' : v.toLocaleString('de-DE', { maximumFractionDigits: digits }) + (unit && ' ' + unit);
/** Speicher des Browsers: übersteht Neustarts, gilt nur für dieses Gerät */
const store = {
  get: (k, d) => {
    try {
      return localStorage.getItem(k) ?? d;
    } catch {
      return d;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ohne Speicher weiter */
    }
  },
};

// Während ein Finger aufliegt, wird nichts neu aufgebaut: sonst ginge das Antippen verloren
let touchUntil = 0;
addEventListener(
  'pointerdown',
  () => {
    touchUntil = Date.now() + 5000;
  },
  true,
);
for (const ev of ['pointerup', 'pointercancel'])
  addEventListener(
    ev,
    () => {
      touchUntil = Date.now() + 700;
    },
    true,
  );
const touching = () => Date.now() < touchUntil;

/* ---------- Zustand ---------- */
let cfg; // Einstellungen vom Server (/api/config)
let mode; // gerade gezeigte Seite, z. B. 'radar' oder 'metar'
let airport; // gewählter Flughafen für METAR und TAF
let wx = null,
  wxError = null; // Wettermeldungen
let status = null,
  statusError = null; // Empfang, FR24, Raspberry
let soar = null,
  soarError = null; // Vorhersage (Wolken, Wind, Segelflug)
const pages = {}; // Seitenname -> Funktion, die das HTML der Seite liefert
const kiosk = new URLSearchParams(location.search).has('kiosk');

const airportIds = () => cfg.airports.map(a => a.id);
/** Kurzer Name für enge Stellen: „Köln/Bonn“ -> „Köln“, „Bonn-Hangelar“ -> „Hangelar“ */
const shortName = s => s.split('/')[0].split('-').at(-1);
const msg = t => `<p class="msg">${t}</p>`;

/** Ändert Einstellungen. Ohne PIN geht das nur am Raspberry selbst. */
let saving = false;
async function saveSettings(changes) {
  saving = true;
  try {
    const r = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'X-Flugradar': '1' },
      body: JSON.stringify(changes),
    });
    if (!r.ok) throw new Error((await r.json()).error);
    cfg = await get('/api/config');
  } finally {
    saving = false;
  }
}

/* ---------- Karte und Zeit ---------- */
// Breite und Länge -> Weltkoordinaten 0..1 (Web-Mercator, wie bei OpenStreetMap)
const project = (lat, lon) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};
const distKm = (a, b) => {
  const r = Math.PI / 180,
    dl = (b.lat - a.lat) * r,
    dn = (b.lon - a.lon) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const hhmm = (t, tz) =>
  new Date(t * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: tz || cfg.timezone });
const localNow = () => new Date().toLocaleString('sv-SE', { timeZone: cfg.timezone });
const dateIn = n => {
  const d = new Date(localNow().slice(0, 10) + 'T12:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
