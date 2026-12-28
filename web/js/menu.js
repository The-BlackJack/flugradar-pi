'use strict';
/* Menü und seine Unterseiten: Status, Bildschirmschoner, Einstellungen, SkySight. */

pages.menu = () => {
  const on = SKY.connected(),
    sky = !cfg.skysight.client_id
      ? ['dim', 'nicht eingerichtet']
      : !on
        ? ['dim', 'nicht verbunden']
        : SKY.error
          ? ['warn', 'Störung']
          : ['ok', 'verbunden'];
  const button = (page, title, note) => `<button data-go="${page}">${title}<small>${note}</small></button>`;
  return (
    '<div class="head"><h1>Menü</h1></div><div class="menu">' +
    button('settings', 'Einstellungen', 'Standort, Plätze und alles andere') +
    button(
      'saver',
      `Bildschirmschoner: <span class="${saver() ? 'ok' : 'dim'}">${saver() ? 'an' : 'aus'}</span>`,
      'Ansichten einzeln an- und ausschalten',
    ) +
    (cfg.airports.length ? button('density', 'Dichtehöhe', 'Aus der letzten Meldung berechnet') : '') +
    button('status', 'Status', 'Empfang und Raspberry') +
    (soaringOn()
      ? button('skysight', `SkySight: <span class="${sky[0]}">${sky[1]}</span>`, 'Segelflugwetter aus deinem Konto')
      : '') +
    '</div>'
  );
};

/* ---------- Einstellungen und Ersteinrichtung ---------- */
let setup = null; // PIN und Adressen, nur am Raspberry selbst abrufbar
async function loadSetup() {
  try {
    setup = await get('/api/setup');
  } catch {
    setup = {};
  }
  if (['settings', 'welcome'].includes(mode)) render();
}
function phoneHelp() {
  if (!cfg.local)
    return '<p>Hier änderst du Standort, Flughäfen, Plätze und alles andere. Du brauchst die PIN vom Bildschirm des Raspberry (Menü → Einstellungen).</p><div class="menu"><button data-open-settings>Einstellungen öffnen</button></div>';
  if (!setup) return msg('Wird geladen …');
  if (!setup.urls?.length)
    return '<p>Dieses Gerät ist nur für sich selbst erreichbar.</p><div class="menu"><button data-open-settings>Einstellungen hier öffnen</button></div>';
  return (
    `<div class="pair">${qrSvg(setup.urls[0] + '#' + setup.pin)}<div><p>QR-Code mit dem Handy scannen. Das Handy muss im selben WLAN sein.</p><p>Oder am Laptop öffnen:</p>` +
    `<b>${setup.urls.map(u => esc(u.replace('http://', ''))).join('<br>')}</b><p>PIN:</p><b class="code">${esc(setup.pin)}</b></div></div>`
  );
}
pages.settings = () => '<div class="head"><h1>Einstellungen</h1></div>' + phoneHelp();
pages.welcome = () =>
  '<div class="head"><h1>Willkommen beim Flugradar</h1><span class="dim small">Jetzt noch den Standort einstellen</span></div>' +
  phoneHelp();

/* ---------- Bildschirmschoner ---------- */
const saver = () => kiosk && cfg.screensaver.enabled;
pages.saver = () => {
  const s = cfg.screensaver,
    views = SLIDES.filter(([id]) => slideAvailable(id)),
    n = views.filter(([id]) => s.views.includes(id)).length;
  const state = on => `<span class="${on ? 'ok' : 'dim'}">${on ? 'an' : 'aus'}</span>`;
  const head = '<div class="head"><h1>Bildschirmschoner</h1>';
  if (!cfg.local)
    return (
      head +
      '</div><p>Der Bildschirmschoner läuft nur auf dem Bildschirm des Raspberry. Ändern kannst du ihn dort oder in den Einstellungen.</p><div class="menu"><button data-open-settings>Einstellungen öffnen</button><button data-go="menu">Zurück</button></div>'
    );
  return (
    head +
    `<span class="${n ? 'dim' : 'warn'} small">${n ? `${n} von ${views.length} Ansichten im Wechsel` : 'Keine Ansicht gewählt: Es wird nicht gewechselt'}</span></div><div class="menu">` +
    `<button data-saver>Wechsel: ${state(s.enabled)}<small>Nach ${num(s.idle_seconds)} Sekunden ohne Berührung alle ${num(s.step_seconds)} Sekunden</small></button><button data-go="menu">Zurück</button></div>` +
    `<div class="views${s.enabled ? '' : ' pale'}">${views
      .map(([id, label]) => {
        const on = s.views.includes(id);
        return `<button data-slide="${id}" aria-pressed="${on}" class="${on ? 'on' : ''}">${label}${state(on)}</button>`;
      })
      .join('')}</div>` +
    '<p class="dim small">Ausgeschaltete Ansichten erreichst du weiter über die Leiste links.</p>'
  );
};

/* ---------- Status ---------- */
pages.status = () => {
  if (!status) return msg(statusError ? 'Status nicht erreichbar.' : 'Status wird geladen …');
  const f = status.fr24,
    rx = status.rx,
    pi = status.pi,
    hours = pi.uptime == null ? null : pi.uptime / 3600;
  let tiles = '';
  if (cfg.fr24) {
    const on = f && f.feed_status === 'connected';
    tiles +=
      tile2(
        'FR24-Feed',
        on ? 'verbunden' : status.fr24_error ? 'nicht erreichbar' : 'getrennt',
        f?.feed_alias || '',
        on ? 'ok' : 'bad',
      ) + tile2('An FR24 gemeldet', f?.feed_num_ac_tracked ?? null, 'Flugzeuge');
  }
  if (cfg.source === 'receiver') {
    const noisy = rx && rx.noise > -15;
    tiles +=
      tile2(
        'Nachrichten',
        status.rx_error ? 'keine Daten' : rx ? num(rx.accepted) : null,
        'in der letzten Minute',
        rx && !status.rx_error && rx.accepted ? '' : 'bad',
      ) +
      tile2(
        'Rauschen',
        rx ? num(rx.noise, 'dB', 1) : null,
        noisy ? 'zu hoch, SDR-Stick prüfen' : rx ? 'normal' : '',
        noisy ? 'bad' : '',
      );
  } else
    tiles += tile2(
      'Flugzeugdaten',
      cfg.source === 'internet' ? 'Internet' : 'aus',
      cfg.source === 'internet' ? 'adsb.lol' : '',
    );
  tiles +=
    tile2(
      'Stromversorgung',
      pi.undervoltage == null ? null : pi.undervoltage ? 'zu schwach' : 'in Ordnung',
      pi.undervoltage ? 'Netzteil prüfen' : pi.undervoltage == null ? 'nur am Raspberry messbar' : '',
      pi.undervoltage ? 'bad' : '',
    ) +
    tile2(
      'Raspberry',
      pi.temp == null ? null : num(pi.temp, '°C'),
      hours == null ? '' : hours < 48 ? `läuft seit ${num(hours)} Stunden` : `läuft seit ${num(hours / 24)} Tagen`,
      pi.temp > 75 ? 'warn' : '',
    );
  return `<div class="head"><h1>Status</h1></div><div class="grid">${tiles}</div>`;
};

/* ---------- SkySight ---------- */
function skysightPage() {
  const p = SKY.pairing,
    back = '<div class="head"><h1>SkySight</h1></div>';
  if (!cfg.skysight.client_id)
    return (
      back +
      '<p>SkySight ist noch nicht eingerichtet. Du brauchst ein SkySight-Abo und eine eigene Client-ID. Wie du sie bekommst, steht in der Anleitung (docs/SKYSIGHT.md).</p><p class="dim">Ohne SkySight zeigt „Segelflug“ eine eigene Schätzung aus DWD-Daten.</p><div class="menu"><button data-go="settings">Einstellungen</button><button data-go="menu">Zurück</button></div>'
    );
  if (p?.code)
    return (
      back +
      `<div class="pair">${p.qr}<div><p>QR-Code mit dem Handy scannen oder diese Seite öffnen:</p><b>${esc(p.uri.replace('https://', ''))}</b><p>Code:</p><b class="code">${esc(p.code)}</b><p class="dim small">Dort mit deinem SkySight-Konto anmelden, den Code vergleichen und zustimmen. Gültig bis ${hhmm(p.end / 1000)} Uhr. Die Anzeige geht dann von selbst weiter.</p></div></div><div class="menu"><button data-sky="cancel">Abbrechen</button></div>`
    );
  if (p) return back + msg('Code wird geholt …');
  const err = SKY.error ? `<p class="warn">${esc(SKY.reason(SKY.error))}</p>` : '';
  if (!SKY.connected())
    return (
      back +
      err +
      '<p>Mit deinem SkySight-Konto verbinden. Danach zeigt „Segelflug“ die Werte von SkySight statt der eigenen Schätzung.</p><div class="menu"><button data-sky="connect">Verbinden<small>Zeigt einen QR-Code für dein Handy</small></button><button data-go="menu">Zurück</button></div>'
    );
  const d = SKY.day(dateIn(0)) || SKY.day(dateIn(1));
  return (
    back +
    err +
    `<p class="ok">Verbunden${d ? skyStamp(d) : ''}</p><p class="dim small">Die Werte sind nur für dich bestimmt. Sie liegen höchstens 24 Stunden auf diesem Gerät.</p><div class="menu"><button data-go="menu">Zurück</button><button data-sky="off">Verbindung trennen<small>Löscht Zugang und Werte auf diesem Gerät</small></button></div>`
  );
}

pages.skysight = skysightPage;
