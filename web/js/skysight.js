'use strict';
/* SkySight-Anbindung. Läuft nur im Browser: Laut Nutzungsbedingungen dürfen die Vorhersagen nicht
   über einen Zwischenserver laufen, nicht archiviert und nur 24 Stunden auf dem Geraet gehalten werden. */

const SKY = (() => {
  const SCOPE = 'forecast:tiles forecast:point:read';
  const OAUTH = 'https://skysight.io/oauth/',
    API = 'https://skysight.io/api/v2/';
  const DAY = 86400000,
    Z = 7,
    PFD = 'potential-flight-distance',
    TOP = 'thermal-height';
  const POINT_LIMIT = 16; // SkySight erlaubt 24 je Tag und Konto, der Rest bleibt für andere Apps
  const HOURS = [10, 11, 12, 13, 14, 15, 16, 17, 18];
  const load = (k, d) => {
    try {
      return JSON.parse(store.get('sky.' + k, 'null')) ?? d;
    } catch {
      return d;
    }
  };
  const save = (k, v) => store.set('sky.' + k, JSON.stringify(v));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const fail = (code, status, retry) => Object.assign(new Error(code), { code, status, retry });
  const s = { pairing: null, error: null, days: {}, layers: {}, layer: PFD, hour: 14 };
  let changed = () => {},
    grant = null,
    granting = null,
    refreshing = null,
    timer,
    running = false;

  // Ein Zugang gehört immer zu der Client-ID, mit der er geholt wurde
  s.connected = () => {
    const t = load('token', null),
      id = cfg.skysight.client_id;
    return !!t && !!id && (t.client ?? id) === id;
  };

  /* ----- Anmeldung ----- */
  async function form(path, fields) {
    const r = await fetch(OAUTH + path, {
      method: 'POST',
      body: new URLSearchParams({ client_id: cfg.skysight.client_id, ...fields }),
      signal: AbortSignal.timeout(20000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(d.error || 'http_' + r.status, r.status, +r.headers.get('Retry-After'));
    return d;
  }
  const keep = t =>
    save('token', {
      access: t.access_token,
      until: Date.now() + (t.expires_in - 60) * 1000,
      refresh: t.refresh_token,
      client: cfg.skysight.client_id,
    });
  const forget = () => {
    for (const k of ['token', 'points']) store.set('sky.' + k, 'null');
    save('pointDay', { ...load('pointDay', {}), done: false });
    s.days = {};
    grant = null;
    canvases.clear();
  };
  s.connect = async () => {
    if (s.pairing) return;
    const p = (s.pairing = {});
    s.error = null;
    changed();
    try {
      const d = await form('device', { scope: SCOPE }),
        end = Date.now() + d.expires_in * 1000;
      Object.assign(p, { code: d.user_code, uri: d.verification_uri, qr: qrSvg(d.verification_uri_complete), end });
      changed();
      let wait = d.interval || 5;
      while (Date.now() + wait * 1000 < end) {
        await sleep(wait * 1000);
        if (s.pairing !== p) return;
        try {
          const t = await form('token', {
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            device_code: d.device_code,
          });
          if (s.pairing !== p) {
            form('revoke', { token: t.refresh_token || t.access_token }).catch(() => {});
            return;
          }
          keep(t);
          s.pairing = null;
          changed();
          return s.update();
        } catch (e) {
          if (e.code === 'slow_down') wait += 5;
          else if (!e.status || e.status >= 500)
            wait = Math.min(wait * 2, 60); // Netz weg: seltener fragen
          else if (e.code !== 'authorization_pending') throw e;
        }
      }
      throw fail('expired_token');
    } catch (e) {
      if (s.pairing === p) {
        s.pairing = null;
        s.error = e.code || 'network';
        changed();
      }
    }
  };
  s.cancel = () => {
    s.pairing = null;
    changed();
  };
  s.disconnect = () => {
    const t = load('token', null);
    if (t) form('revoke', { token: t.refresh || t.access }).catch(() => {});
    clearTimeout(timer);
    forget();
    s.error = null;
    changed();
  };
  // Jeder Erneuerungsschlüssel gilt nur einmal: nie zwei Erneuerungen gleichzeitig
  function token() {
    const t = load('token', null);
    if (!t) return Promise.reject(fail('not_connected'));
    if (Date.now() < t.until) return Promise.resolve(t.access);
    return (refreshing ??= (async () => {
      try {
        const n = await form('token', { grant_type: 'refresh_token', refresh_token: t.refresh });
        keep({ refresh_token: t.refresh, ...n });
        return n.access_token;
      } catch (e) {
        if (e.code === 'invalid_grant' || e.code === 'invalid_client') {
          forget();
          s.error = 'reconnect';
          changed();
        }
        throw e;
      } finally {
        refreshing = null;
      }
    })());
  }
  async function api(path, method = 'GET', again = true) {
    const access = await token();
    const r = await fetch(API + path, {
      method,
      headers: { Authorization: 'Bearer ' + access },
      signal: AbortSignal.timeout(25000),
    });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && again) {
      const t = load('token', null);
      if (t && t.access === access) save('token', { ...t, until: 0 });
      return api(path, method, false);
    }
    if (!r.ok) throw fail(d.code || 'http_' + r.status, r.status, +r.headers.get('Retry-After'));
    return d.data;
  }

  /* ----- Kartenkacheln ----- */
  function access() {
    if (grant && Date.now() < grant.until) return Promise.resolve(grant);
    return (granting ??= api('tiles/session', 'POST')
      .then(d => (grant = { t: d.tileTemplates, until: Date.now() + d.refreshAfterSeconds * 1000 }))
      .finally(() => {
        granting = null;
      }));
  }
  const canvases = new Map();
  const stamp = iso => ({
    date: iso.slice(0, 10).replaceAll('-', ''),
    time: iso.length > 10 ? iso.slice(11, 13) + iso.slice(14, 16) : '',
  });
  function tileAt(layer, iso, x, y) {
    const day = s.days[iso.slice(0, 10)],
      key = [layer, iso, x, y, day?.updated].join('|');
    let t = canvases.get(key);
    if (t && (t.got + DAY < Date.now() || (t.failed && t.got + 60000 < Date.now()))) {
      canvases.delete(key);
      t = null;
    }
    if (t) {
      canvases.delete(key);
      canvases.set(key, t);
      return t;
    }
    t = { got: Date.now(), img: null, failed: false };
    t.done = (async () => {
      const g = await access(),
        v = { ...stamp(iso), style: layer, z: Z, x, y, model: 'global' };
      const r = await fetch(
        (v.time ? g.t.raster : g.t.rasterDaily).replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(v[k])),
        { signal: AbortSignal.timeout(25000) },
      );
      if (r.status === 204) return;
      if (r.status === 403) grant = null;
      if (!r.ok) throw fail('http_' + r.status, r.status);
      const b = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const c = document.createElement('canvas');
      c.width = b.width;
      c.height = b.height;
      c.getContext('2d', { willReadFrequently: true }).drawImage(b, 0, 0);
      b.close();
      // Kachel ohne einen einzigen Wert merken, damit die Karte das sagen kann
      const px = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < px.length; i += 4)
        if (px[i] > 127) {
          t.filled = true;
          break;
        }
      t.img = c;
    })();
    t.done.then(
      () => {
        t.settled = true;
      },
      () => {
        t.failed = true;
      },
    );
    canvases.set(key, t);
    while (canvases.size > 40) canvases.delete(canvases.keys().next().value);
    return t;
  }
  // Wert am Ort: Farbe der Kachel mit der Legende vergleichen; durchsichtig = kein Wert
  async function valueAt(layer, iso, f) {
    const [wx, wy] = project(f.lat, f.lon),
      n = 2 ** Z,
      x = Math.floor(wx * n),
      y = Math.floor(wy * n),
      t = tileAt(layer, iso, x, y);
    await t.done;
    if (!t.img) return null;
    const p = t.img
      .getContext('2d', { willReadFrequently: true })
      .getImageData(Math.floor((wx * n - x) * t.img.width), Math.floor((wy * n - y) * t.img.height), 1, 1).data;
    if (p[3] < 128) return null;
    let best = null,
      dist = Infinity;
    for (const c of s.layers[layer].legend.colorStops) {
      const q = (c.rgba[0] - p[0]) ** 2 + (c.rgba[1] - p[1]) ** 2 + (c.rgba[2] - p[2]) ** 2;
      if (c.rgba[3] && q < dist) {
        dist = q;
        best = c.value;
      }
    }
    return dist < 300 ? best : null;
  }

  /* ----- Vorhersage laden ----- */
  // Ortszeit eines Tages in UTC umrechnen
  s.utc = (date, hour) => {
    const guess = Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00Z`);
    const shown = Date.parse(
      new Date(guess).toLocaleString('sv-SE', { timeZone: cfg.timezone }).replace(' ', 'T') + 'Z',
    );
    return new Date(2 * guess - shown).toISOString().slice(0, 19) + 'Z';
  };
  // Punktwerte gibt es nur für den Hauptplatz
  const mainField = () => cfg.fields.find(f => f.id === cfg.soaring.field) || cfg.fields[0];
  const spot = () => {
    const f = mainField();
    return f ? f.lat + ',' + f.lon : '';
  };
  const points = () => {
    const all = load('points', {}) || {},
      here = spot();
    let old = false;
    // Zu alt oder von einem anderen Hauptplatz
    for (const k in all)
      if (all[k].got + DAY < Date.now() || (all[k].at ?? here) !== here) {
        delete all[k];
        old = true;
      }
    if (old) save('points', all);
    return all;
  };
  s.point = (field, date, hour) => (field === mainField()?.id ? points()[s.utc(date, hour)]?.d : null);
  async function loadPoints() {
    const now = new Date(),
      today = now.toISOString().slice(0, 10),
      used = load('pointDay', null) || {};
    if (used.day === today && (used.done || used.n >= POINT_LIMIT)) return;
    if (used.day && used.day !== today && now.getUTCHours() < 6 && Object.keys(points()).length) return; // erst mit den Morgenläufen erneuern
    const f = mainField(),
      count = { day: today, n: used.day === today ? used.n : 0 };
    if (!f) return;
    const want = [
      ...HOURS.map(h => [1, h]),
      ...[11, 13, 15, 17].map(h => [0, h]),
      ...[12, 14, 16].map(h => [2, h]),
    ].map(([d, h]) => s.utc(dateIn(d), h));
    for (const time of want) {
      const at = Date.parse(time);
      if (at < Date.now() || at > Date.now() + 3 * DAY || count.n >= POINT_LIMIT) continue;
      if (points()[time]?.got > Date.now() - 6 * 3600000) continue;
      count.n++;
      save('pointDay', count); // vorher zählen: SkySight zählt auch Fehlversuche
      try {
        const d = await api(`point?lat=${f.lat}&lon=${f.lon}&time=${time}`);
        save('points', { ...points(), [time]: { got: Date.now(), at: spot(), d } });
      } catch (e) {
        if (e.status === 404) continue;
        if (e.status === 429) {
          count.done = true;
          save('pointDay', count);
          return;
        }
        throw e;
      }
    }
    count.done = true;
    save('pointDay', count);
  }
  async function loadDay(date) {
    const home = mainField();
    const a = await api(`forecasts/latest?lat=${home.lat}&lon=${home.lon}&date=${date}`);
    const old = s.days[date],
      day = {
        got: Date.now(),
        updated: a.updatedAt,
        frames: new Set(a.frames.map(f => Date.parse(f.validTime))),
        daily: a.daily.some(d => d.layerId === PFD),
        km: {},
        top: {},
      };
    if (old && old.updated === day.updated) {
      day.km = old.km;
      day.top = old.top;
    }
    s.days[date] = day;
    await Promise.all(
      cfg.fields.map(async f => {
        if (day.daily && day.km[f.id] === undefined) day.km[f.id] = await valueAt(PFD, date, f);
        day.top[f.id] ??= {};
      }),
    );
    for (const h of HOURS) {
      const iso = s.utc(date, h);
      if (!day.frames.has(Date.parse(iso))) continue;
      await Promise.all(
        cfg.fields.map(async f => {
          if (day.top[f.id][h] === undefined) day.top[f.id][h] = await valueAt(TOP, iso, f);
        }),
      );
    }
    changed();
  }
  s.update = async () => {
    if (running || !s.connected() || !cfg.soaring.enabled || !cfg.fields.length) return;
    running = true;
    clearTimeout(timer);
    let wait = 3 * 3600000;
    try {
      if (!s.layers[PFD]) s.layers = Object.fromEntries((await api('layers?model=global')).map(l => [l.id, l]));
      for (const d in s.days) if (d < dateIn(0) || s.days[d].got + DAY < Date.now()) delete s.days[d];
      let bad = null;
      for (let i = 0; i < 4; i++)
        await loadDay(dateIn(i)).catch(e => {
          bad = e;
        });
      await loadPoints();
      if (bad) throw bad;
      s.error = null;
    } catch (e) {
      if (s.connected()) s.error = e.code || 'network';
      wait = Math.max(600000, (e.status === 429 || e.status === 503 ? e.retry || 0 : 0) * 1000);
    }
    running = false;
    // Kurz nach Mitternacht nachladen, damit der neue vierte Tag dazukommt
    const midnight = Date.parse(s.utc(dateIn(1), 0)) + 120000 - Date.now();
    if (s.connected()) timer = setTimeout(s.update, Math.min(wait, midnight));
    changed();
  };
  s.day = date => {
    const d = s.connected() && s.days[date];
    return d && d.got + DAY > Date.now() ? d : null;
  };
  s.busy = () => running;
  // Bildschirmschoner: ohne jede Strecke lieber die Thermikkarte am Mittag zeigen
  s.pick = date => {
    const d = s.day(date);
    if (!d) return;
    s.layer = Object.values(d.km).some(v => v != null) ? PFD : TOP;
    s.hour = 13;
  };
  s.start = fn => {
    changed = fn;
    s.update();
  };
  s.reason = e =>
    ({
      reconnect: 'Die Verbindung ist abgelaufen. Bitte neu verbinden.',
      access_denied: 'Der Zugriff wurde auf der SkySight-Seite abgelehnt.',
      expired_token: 'Der Code ist abgelaufen. Bitte neu verbinden.',
      insufficient_scope: 'SkySight meldet: kein aktives Abo oder keine Berechtigung.',
      subscription_required: 'SkySight meldet: kein aktives Abo.',
      network: 'SkySight ist gerade nicht erreichbar.',
    })[e] || `SkySight meldet einen Fehler (${e}).`;

  /* ----- Karte ----- */
  s.LAYERS = [
    [PFD, 'Strecke'],
    [TOP, 'Thermik'],
    ['xc-speed', 'Tempo'],
  ];
  s.draw = (g, at, bounds, date, redrawMap) => {
    const timed = s.layer !== PFD,
      iso = timed ? s.utc(date, s.hour) : date,
      day = s.day(date),
      n = 2 ** Z;
    if (!day || (timed ? !day.frames.has(Date.parse(iso)) : !day.daily)) return 'none';
    let state = 'empty';
    const [x0, y0, x1, y1] = bounds.map(q => Math.floor(q * n));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const t = tileAt(s.layer, iso, x, y);
        if (t.img) {
          const [a, b] = at(x / n, y / n),
            [c, d] = at((x + 1) / n, (y + 1) / n);
          g.drawImage(t.img, a, b, c - a, d - b);
          if (t.filled && state === 'empty') state = 'ok';
        } else if (t.failed) state = 'error';
        else if (!t.settled) {
          state = 'load';
          if (!t.waiting) {
            t.waiting = true;
            t.done.then(redrawMap, redrawMap);
          }
        }
      }
    return state;
  };
  s.PFD = PFD;
  s.HOURS = HOURS;
  return s;
})();
