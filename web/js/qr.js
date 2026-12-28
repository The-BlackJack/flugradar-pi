'use strict';
/* QR-Code (Byte-Modus, Fehlerstufe L, Version 5 oder 6, bis 134 Zeichen) als Matrix aus 0/1 */
function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)],
    v = bytes.length <= 106 ? 5 : 6;
  if (bytes.length > 134) return null;
  const size = 17 + 4 * v,
    [blocks, dataLen, eccLen] = v === 5 ? [1, 108, 26] : [2, 68, 18],
    total = blocks * dataLen;
  const bits = [],
    put = (x, n) => {
      for (let i = n - 1; i >= 0; i--) bits.push((x >> i) & 1);
    };
  put(4, 4);
  put(bytes.length, 8);
  bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let p = 0xec; data.length < total; p ^= 0xec ^ 0x11) data.push(p);
  // Reed-Solomon im Körper GF(256), Polynom 0x11d
  const mul = (a, b) => {
    let r = 0;
    for (; b; b >>= 1) {
      if (b & 1) r ^= a;
      a = (a << 1) ^ (a & 128 ? 0x11d : 0);
    }
    return r;
  };
  let gen = [1];
  for (let i = 0, root = 1; i < eccLen; i++, root = mul(root, 2)) {
    const next = [...gen, 0];
    gen.forEach((c, k) => {
      next[k + 1] ^= mul(c, root);
    });
    gen = next;
  }
  const parts = [],
    eccs = [];
  for (let b = 0; b < blocks; b++) {
    const d = data.slice(b * dataLen, (b + 1) * dataLen),
      r = [...d, ...Array(eccLen).fill(0)];
    for (let i = 0; i < dataLen; i++) {
      const f = r[i];
      if (f)
        gen.forEach((c, k) => {
          r[i + k] ^= mul(c, f);
        });
    }
    parts.push(d);
    eccs.push(r.slice(dataLen));
  }
  const words = [];
  for (let i = 0; i < dataLen; i++) parts.forEach(d => words.push(d[i]));
  for (let i = 0; i < eccLen; i++) eccs.forEach(e => words.push(e[i]));
  const m = Array.from({ length: size }, () => Array(size).fill(null));
  const set = (x, y, q) => {
    if (x >= 0 && y >= 0 && x < size && y < size) m[y][x] = q ? 1 : 0;
  };
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ])
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const r = Math.max(Math.abs(x), Math.abs(y));
        set(cx + x, cy + y, r !== 2 && r !== 4);
      }
  for (let y = -2; y <= 2; y++)
    for (let x = -2; x <= 2; x++) set(size - 7 + x, size - 7 + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  for (let i = 8; i < size - 8; i++) {
    m[6][i] = m[i][6] = 1 - (i % 2);
  }
  // Formatangabe: Fehlerstufe L, Maske 0
  const f = 0b111011111000100,
    fb = i => (f >> i) & 1;
  for (let i = 0; i <= 5; i++) set(8, i, fb(i));
  set(8, 7, fb(6));
  set(8, 8, fb(7));
  set(7, 8, fb(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, fb(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, fb(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, fb(i));
  set(8, size - 8, 1);
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let n = 0; n < size; n++)
      for (let j = 0; j < 2; j++) {
        const x = right - j,
          y = ((right + 1) & 2) === 0 ? size - 1 - n : n;
        if (m[y][x] !== null) continue;
        const bit = k < words.length * 8 ? (words[k >> 3] >> (7 - (k & 7))) & 1 : 0;
        k++;
        m[y][x] = bit ^ ((x + y) % 2 === 0 ? 1 : 0);
      }
  }
  return m;
}
function qrSvg(text) {
  const m = qrMatrix(text);
  if (!m) return '';
  const n = m.length + 8;
  let p = '';
  m.forEach((row, y) =>
    row.forEach((q, x) => {
      if (q) p += `M${x + 4} ${y + 4}h1v1h-1z`;
    }),
  );
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR-Code"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${p}"/></svg>`;
}
