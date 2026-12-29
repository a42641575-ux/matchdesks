/* The picture a chat shows when somebody sends a link: 1200 x 630, one flat colour, the answer and a hundred dots.
   Drawn here without any outside program: letters from the outlines in glyphs.json (League Gothic, OFL), written as a small PNG with 16 shades. */
import fs from 'node:fs'; import zlib from 'node:zlib';
const F = JSON.parse(fs.readFileSync(new URL('./glyphs.json', import.meta.url), 'utf8')), W = 1200, H = 630, A = new Float32Array(W * H + 4), memo = {};
function edge(x0, y0, x1, y1) { // adds one straight edge: signed area per pixel, summed up later from left to right
  if (y0 === y1) return; let dir = 1; if (y0 > y1) { [x0, y0, x1, y1] = [x1, y1, x0, y0]; dir = -1 } const k = (x1 - x0) / (y1 - y0); let x = x0; if (y0 < 0) x -= y0 * k;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) {
    const dy = Math.min(y + 1, y1) - Math.max(y, y0), xn = x + k * dy, d = dy * dir, a = Math.max(0, Math.min(x, xn)), b = Math.min(W - 1.01, Math.max(x, xn)), l = y * W, i = Math.floor(a), j = Math.ceil(b);
    if (j <= i + 1) { const m = .5 * (a + b) - i; A[l + i] += d - d * m; A[l + i + 1] += d * m }
    else { const s = 1 / (b - a), f = a - i, a0 = .5 * s * (1 - f) * (1 - f), g = b - j + 1, am = .5 * s * g * g; A[l + i] += d * a0; if (j === i + 2) A[l + i + 1] += d * (1 - a0 - am); else { const a1 = s * (1.5 - f); A[l + i + 1] += d * (a1 - a0); for (let q = i + 2; q < j - 1; q++) A[l + q] += d * s; const a2 = a1 + (j - i - 3) * s; A[l + j - 1] += d * (1 - a2 - am) } A[l + j] += d * am }
    x = xn;
  }
}
const outline = ch => memo[ch] || (memo[ch] = (F.g[ch] || F.g[ch.normalize('NFD')[0]] || F.g[' '])[1].match(/[A-Z][^A-Z]*/g)?.map(c => [c[0], ...c.slice(1).split(' ').map(Number)]) || []);
const adv = ch => (F.g[ch] || F.g[ch.normalize('NFD')[0]] || F.g[' '])[0];
export const wide = (s, size) => [...s].reduce((w, c) => w + adv(c), 0) * size / F.em;
function text(s, x, y, size) { // y = the line the letters stand on
  const k = size / F.em; for (const ch of s) {
    let px = 0, py = 0, sx = 0, sy = 0; const X = v => x + v * k, Y = v => y - v * k;
    for (const c of outline(ch)) {
      if (c[0] === 'M') { px = sx = X(c[1]); py = sy = Y(c[2]) } else if (c[0] === 'L') { const q = X(c[1]), r = Y(c[2]); edge(px, py, q, r); px = q; py = r } else if (c[0] === 'Z') { edge(px, py, sx, sy); px = sx; py = sy }
      else { const P = c.length === 5 ? [[px, py], [X(c[1]), Y(c[2])], [X(c[3]), Y(c[4])]] : [[px, py], [X(c[1]), Y(c[2])], [X(c[3]), Y(c[4])], [X(c[5]), Y(c[6])]], n = Math.max(3, Math.min(12, Math.ceil(size / 22))); for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t, [q, r] = P.length === 3 ? [0, 1].map(d => u * u * P[0][d] + 2 * u * t * P[1][d] + t * t * P[2][d]) : [0, 1].map(d => u * u * u * P[0][d] + 3 * u * u * t * P[1][d] + 3 * u * t * t * P[2][d] + t * t * t * P[3][d]); edge(px, py, q, r); px = q; py = r } }
    } x += adv(ch) * k;
  }
}
const dot = (cx, cy, r) => { const n = r > 9 ? 28 : 14; let a = cx + r, b = cy; for (let i = 1; i <= n; i++) { const q = cx + r * Math.cos(i / n * 2 * Math.PI), s = cy + r * Math.sin(i / n * 2 * Math.PI); edge(a, b, q, s); a = q; b = s } };
export function wrap(s, size, max, lines) { const out = ['']; for (const w of s.split(' ')) { const t = out[out.length - 1]; if (t && wide(t + ' ' + w, size) > max) out.push(w); else out[out.length - 1] = t ? t + ' ' + w : w } return out.length <= lines ? out : null }
const crc = (() => { const T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; return c }); return b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0 } })();
const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b };
function png(bg, ink) {
  const raw = Buffer.alloc((W / 2 + 1) * H); for (let y = 0; y < H; y++) { let s = 0; const o = y * (W / 2 + 1) + 1; for (let x = 0; x < W; x++) { s += A[y * W + x]; const v = Math.min(15, Math.round(Math.min(1, Math.abs(s)) * 15)); raw[o + (x >> 1)] |= x & 1 ? v : v << 4 } }
  const h = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), a = h(bg), b = h(ink), pal = Buffer.from(Array.from({ length: 16 }, (_, i) => a.map((v, k) => Math.round(v + (b[k] - v) * i / 15))).flat()), ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 4; ih[9] = 3;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('PLTE', pal), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
export const COLOURS = { soccer: ['#37b75b', '#06160c'], basketball: ['#f57f26', '#17100b'], hockey: ['#bfe0f1', '#081a26'], nfl: ['#7a3f1e', '#ffffff'], '': ['#ffffff', '#14110e'] };
/* title: the question. line: the answer. p: chance out of 1000, or nothing (then the title gets the whole width) */
export function picture({ title, line = '', p, chance = '', skin = '' }) {
  A.fill(0); const has = p !== undefined, max = has ? 610 : 1060; let T, L = [], size, s;
  for (size = 112; size >= 50; size -= 4) { s = Math.min(66, Math.max(42, size * .62)); T = wrap(title, size, max, has ? 4 : 3); L = line ? wrap(line, s, max, 2) : []; if (T && L && T.length * size * 1.02 + (line ? 14 + L.length * s * 1.08 : 0) <= 440) break }
  if (!T) T = wrap(title, 50, max, 20).slice(0, 5); if (!L) L = wrap(line, 42, max, 20).slice(0, 2);
  let y = 56 + size * .82; for (const l of T) { text(l, 60, y, size); y += size * 1.02 } y += 14 - size * .82 + s * .82; for (const l of L) { text(l, 60, y, s); y += s * 1.08 }
  text('Matchdesks.com', 60, H - 52, 50);
  if (has) { const k = Math.round(p / 10), d = 42, x0 = W - 60 - d * 10; for (let i = 0; i < 100; i++) dot(x0 + (i % 10 + .5) * d, 60 + (Math.floor(i / 10) + .5) * d, i < k ? 17.5 : 4.5); const w = wide(chance, 92); text(chance, x0 + 3 + Math.max(0, (d * 10 - 6 - w) / 2), H - 52, 92) }
  return png(...COLOURS[skin]);
}
