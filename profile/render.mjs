// Draws every profile card as an animated SVG (light + dark) into profile/cards/ and writes README.md.
// Everything is made of squares, like the GitHub contribution graph.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const require = createRequire(import.meta.url);
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));

// ---------- data (real if fetched, otherwise sample) ----------
const dataPath = join(here, 'data', 'github.json');
let data, sample = false;
if (existsSync(dataPath)) {
  data = JSON.parse(await readFile(dataPath, 'utf8'));
} else {
  sample = true;
  data = sampleData();
}

// ---------- colours ----------
const THEMES = {
  light: {
    card: '#F3F7FD', border: '#D3DEEE', text: '#0B1530', muted: '#5A6B85',
    shades: ['#E3EBF6', '#BBD3F5', '#7FAEEC', '#2F7FE0', '#0F4FA8'],
  },
  dark: {
    card: '#0A0F1A', border: '#1A2638', text: '#EEF3FB', muted: '#8B9BB4',
    shades: ['#121B2C', '#10305E', '#1A4E99', '#2F7FE0', '#6BB0FF'],
  },
};
const FULL = 4;

function mix(a, b, t) {
  const pa = a.match(/\w\w/g).map(h => parseInt(h, 16));
  const pb = b.match(/\w\w/g).map(h => parseInt(h, 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
// n evenly spaced shades along the palette (0 = empty)
function ramp(theme, n) {
  const s = theme.shades, out = [];
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * (s.length - 1);
    const k = Math.min(Math.floor(x), s.length - 2);
    out.push(mix(s[k], s[k + 1], x - k));
  }
  return out;
}

// ---------- font (JetBrains Mono, subset per card, embedded as base64) ----------
const fontDir = dirname(require.resolve('@fontsource/jetbrains-mono/package.json'));
const FONT = {
  400: await readFile(join(fontDir, 'files', 'jetbrains-mono-latin-400-normal.woff2')),
  700: await readFile(join(fontDir, 'files', 'jetbrains-mono-latin-700-normal.woff2')),
};
async function fontCss(text) {
  const chars = [...new Set(text + ' ')].join('');
  let css = '';
  for (const w of [400, 700]) {
    const sub = await subsetFont(FONT[w], chars, { targetFormat: 'woff2' });
    css += `@font-face{font-family:'JBM';font-weight:${w};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`;
  }
  return css;
}

// ---------- helpers ----------
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = v => Math.round(v * 10) / 10;
const CHAR_W = 0.6; // JetBrains Mono advance width per em

function wrap(text, maxChars) {
  const words = text.split(' '), lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars) { lines.push(cur.trim()); cur = w; } else cur += ' ' + w;
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}

// Each card collects text (for the font subset) and the animation delays it uses.
class Card {
  constructor(w, h, theme, period = 12) {
    Object.assign(this, { w, h, t: theme, period, body: [], text: '', delays: new Set(), defs: [] });
  }
  d(sec) { const k = Math.round(sec * 20); this.delays.add(k); return `d${k}`; } // 50 ms buckets
  txt(x, y, s, { size = 16, weight = 400, fill, anchor = 'start', cls = '', delay = null, opacity } = {}) {
    this.text += s;
    const c = [cls, delay !== null ? `f ${this.d(delay)}` : ''].join(' ').trim();
    this.body.push(`<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" font-weight="${weight}" fill="${fill || this.t.text}"${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${opacity ? ` opacity="${opacity}"` : ''}${c ? ` class="${c}"` : ''}>${esc(s)}</text>`);
  }
  sq(x, y, s, fill, delay = null, { rx = s * 0.22, cls = 'p', extra = '' } = {}) {
    const c = delay !== null ? ` class="${cls} ${this.d(delay)}"` : '';
    this.body.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(s)}" height="${r1(s)}" rx="${r1(rx)}" fill="${fill}"${c}${extra}/>`);
  }
  raw(s) { this.body.push(s); }
  label() {
    if (!sample) return;
    this.txt(this.w - 24, 30, 'Sample data', { size: 12, fill: this.t.muted, anchor: 'end' });
  }
  async svg(alt) {
    const T = this.period;
    const delayCss = [...this.delays].sort((a, b) => a - b).map(k => `.d${k}{animation-delay:${(k / 20).toFixed(2)}s}`).join('');
    const css = `${await fontCss(this.text)}
text{font-family:'JBM',ui-monospace,monospace}
.p,.f,.dr,.fl,.sw,.ln{animation-duration:${T}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:ease-out}
.p{animation-name:pop;transform-box:fill-box;transform-origin:center}
.f{animation-name:fade}
.dr{animation-name:drop;transform-box:fill-box}
.fl{animation-name:flip;transform-box:fill-box;transform-origin:center}
.sw{animation-name:sweep;animation-timing-function:ease-in-out}
.ln{animation-name:draw}
@keyframes pop{0%{opacity:0;transform:scale(.2)}3%{opacity:1;transform:scale(1.15)}5%{transform:scale(1)}82%{opacity:1;transform:scale(1)}88%{opacity:0;transform:scale(.4)}100%{opacity:0;transform:scale(.4)}}
@keyframes fade{0%{opacity:0}5%{opacity:1}82%{opacity:1}88%{opacity:0}100%{opacity:0}}
@keyframes drop{0%{opacity:0;transform:translateY(-60px)}5%{opacity:1;transform:translateY(0)}82%{opacity:1;transform:translateY(0)}88%{opacity:0}100%{opacity:0}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}5%{opacity:1;transform:scaleX(1)}82%{opacity:1;transform:scaleX(1)}88%{opacity:0;transform:scaleX(0)}100%{opacity:0;transform:scaleX(0)}}
@keyframes sweep{0%{transform:translateX(-300px);opacity:0}2%{opacity:1}14%{transform:translateX(1100px);opacity:1}15%{opacity:0}100%{transform:translateX(1100px);opacity:0}}
@keyframes draw{0%{stroke-dashoffset:var(--len)}12%{stroke-dashoffset:0}82%{stroke-dashoffset:0;opacity:1}88%{opacity:0}100%{opacity:0;stroke-dashoffset:var(--len)}}
${delayCss}
@media (prefers-reduced-motion:reduce){.p,.f,.dr,.fl,.ln{animation:none!important}.sw{display:none}}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${esc(alt)}">
<title>${esc(alt)}</title>
<defs>${this.defs.join('')}</defs>
<style>${css}</style>
<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="14" fill="${this.t.card}" stroke="${this.t.border}" stroke-width="2"/>
${this.body.join('\n')}
</svg>`;
  }
}

// ---------- 5x7 pixel font ----------
const PIX = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

// seeded random, so cards don't change between renders unless the data does
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---------- icons ----------
function iconSvg(item, x, y, size, color, stroke) {
  if (item.icon && icons[item.icon]) {
    const k = size / 24;
    return `<path transform="translate(${r1(x)} ${r1(y)}) scale(${r1(k * 100) / 100})" d="${icons[item.icon].path}" fill="${color}"/>`;
  }
  const s = size, g = `fill="none" stroke="${color}" stroke-width="${r1(s / 14)}" stroke-linecap="round" stroke-linejoin="round"`;
  const P = (d) => `<path transform="translate(${r1(x)} ${r1(y)}) scale(${r1(s / 24 * 100) / 100})" d="${d}" ${g}/>`;
  switch (item.glyph) {
    case 'game': return P('M6 8h12a4 4 0 0 1 4 4v1a4 4 0 0 1-7 2.6L14 14h-4l-1 1.6A4 4 0 0 1 2 13v-1a4 4 0 0 1 4-4zM7 10v4M5 12h4M16 11h.01M18 13h.01');
    case 'circuit': return P('M2 12h4l2-4 3 8 3-8 3 8 2-4h3');
    case 'window': return P('M3 4h18v16H3zM3 9h18M6 6.5h.01M9 6.5h.01');
    case 'wave': return P('M2 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0M22 12h0');
    case 'mail': return P('M3 5h18v14H3zM3 6l9 7 9-7');
    case 'in': return P('M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8 10v7M8 7v.01M12 17v-7M12 13a3 3 0 0 1 6 0v4');
    default: return P('M4 4h16v16H4z');
  }
}

// ======================================================================
// CARDS
// ======================================================================
const cards = {}; // name -> {light, dark, alt, w}

async function make(name, alt, build) {
  cards[name] = { alt };
  for (const mode of ['light', 'dark']) {
    const card = await build(THEMES[mode], mode);
    cards[name][mode] = await card.svg(alt);
  }
}

// ---------- 1. Header ----------
const face = await (async () => {
  // avatar.png (transparent background) is preferred; avatar.jpg on a plain light background also works
  const png = join(here, 'avatar.png'), jpg = join(here, 'avatar.jpg');
  const p = existsSync(png) ? png : existsSync(jpg) ? jpg : null;
  if (!p) return null;
  const N = 40;
  const img = sharp(p).resize(N, N, { fit: 'cover' });
  const { data: rgba } = await img.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const lum = [], fg = [];
  for (let i = 0; i < N * N; i++) {
    const [r, g, b, a] = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], rgba[i * 4 + 3]];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    lum.push(l);
    fg.push(p === png ? a > 160 : l < 236);
  }
  // shrink the mask by one cell so the soft cut-out edge doesn't draw an outline
  const inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N && fg[y * N + x];
  const keep = fg.map((f, i) => { const x = i % N, y = Math.floor(i / N); return f && inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1); });
  // contrast stretch using rank (histogram equalisation) over the face only
  const vals = lum.filter((_, i) => keep[i]).sort((a, b) => a - b);
  const rank = v => { let lo = 0, hi = vals.length; while (lo < hi) { const m = (lo + hi) >> 1; if (vals[m] < v) lo = m + 1; else hi = m; } return lo / Math.max(1, vals.length - 1); };
  return { N, cells: lum.map((l, i) => (keep[i] ? rank(l) : -1)) };
})();

await make('header', `${config.fullName}: ${config.role}, ${config.location}`, async (t, mode) => {
  const c = new Card(1280, 420, t, 13);
  const seven = ramp(t, 8); // 0 = empty, 1..7 = shades
  // face
  if (face) {
    const cell = 9, ox = 40, oy = 30;
    for (let i = 0; i < face.N * face.N; i++) {
      const col = i % face.N, row = Math.floor(i / face.N), v = face.cells[i];
      let lvl = 0;
      if (v >= 0) {
        const tone = mode === 'light' ? 1 - v : v; // dark hair = full squares in light mode, flipped in dark
        lvl = 1 + Math.min(6, Math.floor(tone * 7));
      }
      c.sq(ox + col * cell, oy + row * cell, cell - 1.6, seven[lvl], (col + row) * 0.025);
    }
  }
  // name grid
  const name = config.headerName.toUpperCase().slice(0, 8);
  const cols = name.length * 6 - 1 + 4, rows = 11, cell = 16;
  const gx = 1280 - 44 - cols * cell, gy = 56;
  const rand = rng(name.length * 977 + 13);
  const on = new Set();
  [...name].forEach((ch, li) => (PIX[ch] || PIX[' ']).forEach((r, ry) => [...r].forEach((b, rx) => { if (b === '1') on.add(`${2 + li * 6 + rx},${2 + ry}`); })));
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    const rv = rand();
    const lvl = rv < 0.7 ? 0 : rv < 0.96 ? 1 : 2;
    c.sq(gx + x * cell, gy + y * cell, cell - 3, t.shades[lvl], x * 0.012 + y * 0.01);
  }
  // name squares light up left to right, after the graph has built
  const clip = [];
  for (const k of on) {
    const [x, y] = k.split(',').map(Number);
    c.sq(gx + x * cell, gy + y * cell, cell - 3, t.shades[FULL], 1.4 + x * 0.04);
    clip.push(`<rect x="${gx + x * cell}" y="${gy + y * cell}" width="${cell - 3}" height="${cell - 3}"/>`);
  }
  c.defs.push(`<clipPath id="nm">${clip.join('')}</clipPath><linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${mode === 'dark' ? 0.55 : 0.7}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`);
  c.raw(`<g clip-path="url(#nm)"><rect x="${gx - 200}" y="${gy}" width="200" height="${rows * cell}" fill="url(#sw)" class="sw ${c.d(3.6)}"/></g>`);
  // role + location
  const ty = gy + rows * cell + 52;
  c.txt(gx, ty, config.role, { size: 21, weight: 700, delay: 3.0 });
  c.txt(gx, ty + 36, `\u2316 ${config.location}  \u00b7  @${config.username}`, { size: 17, fill: t.muted, delay: 3.3 });
  return c;
});

// ---------- 2. About (git log --graph) ----------
await make('about', 'About me, as a git log', async (t) => {
  const n = config.about.length, lh = 46;
  const c = new Card(1280, 110 + n * lh, t, 12);
  c.txt(40, 52, '$ git log --graph --oneline --about-me', { size: 18, weight: 700, fill: t.muted, delay: 0 });
  const bx = 58, y0 = 96;
  const len = (n - 1) * lh;
  c.raw(`<line x1="${bx}" y1="${y0}" x2="${bx}" y2="${y0 + len}" stroke="${t.shades[3]}" stroke-width="3" stroke-dasharray="${len}" style="--len:${len}" class="ln ${c.d(0.3)}"/>`);
  config.about.forEach((a, i) => {
    const y = y0 + i * lh, dl = 0.3 + i * 0.35;
    const hash = createHash('sha1').update(a.message).digest('hex').slice(0, 7);
    c.sq(bx - 8, y - 8, 16, i === 0 ? t.shades[FULL] : t.shades[3], dl);
    let x = bx + 30;
    c.txt(x, y + 6, hash, { size: 18, weight: 700, fill: t.shades[FULL], delay: dl });
    x += 8 * 18 * CHAR_W + 6;
    if (i === 0) { c.txt(x, y + 6, '(HEAD -> main)', { size: 18, weight: 700, fill: t.shades[3], delay: dl }); x += 15 * 18 * CHAR_W + 6; }
    c.txt(x, y + 6, a.message, { size: 18, delay: dl });
    c.txt(1240, y + 6, a.when, { size: 16, fill: t.muted, anchor: 'end', delay: dl });
  });
  return c;
});

// ---------- 3. Stack ----------
await make('stack', 'Tools I work with: ' + config.stack.map(s => s.name).join(', '), async (t) => {
  const per = 8, tw = 140, th = 112, gap = 12;
  const rowsN = Math.ceil(config.stack.length / per);
  const c = new Card(1280, 80 + rowsN * (th + gap) + 20, t, 12);
  c.txt(40, 50, '~/stack', { size: 20, weight: 700, delay: 0 });
  const x0 = (1280 - (per * tw + (per - 1) * gap)) / 2;
  config.stack.forEach((s, i) => {
    const x = x0 + (i % per) * (tw + gap), y = 74 + Math.floor(i / per) * (th + gap), dl = 0.2 + i * 0.12;
    c.raw(`<g class="fl ${c.d(dl)}"><rect x="${r1(x)}" y="${y}" width="${tw}" height="${th}" rx="12" fill="${t.shades[0]}"/>${iconSvg(s, x + tw / 2 - 20, y + 18, 40, t.shades[FULL])}</g>`);
    c.txt(x + tw / 2, y + th - 18, s.name, { size: 15, weight: 700, anchor: 'middle', delay: dl + 0.1 });
  });
  return c;
});

// ---------- 4. Stats (towers) ----------
await make('stats', `GitHub stats: ${data.stats.commits} commits, ${data.stats.prs} pull requests, ${data.stats.issues} issues, ${data.stats.stars} stars, ${data.stats.repos} repos`, async (t) => {
  const c = new Card(630, 360, t, 12);
  c.txt(32, 48, '~/stats', { size: 20, weight: 700, delay: 0 });
  c.label();
  const items = [['commits', data.stats.commits], ['PRs', data.stats.prs], ['issues', data.stats.issues], ['stars', data.stats.stars], ['repos', data.stats.repos]];
  const max = Math.max(...items.map(i => i[1]), 1);
  const colW = 100, x0 = (630 - items.length * colW) / 2, base = 300, bh = 17, bg = 4;
  items.forEach(([label, v], i) => {
    const blocks = v <= 0 ? 0 : Math.max(1, Math.round((Math.log10(v + 1) / Math.log10(max + 1)) * 10));
    const cx = x0 + i * colW + colW / 2;
    for (let b = 0; b < blocks; b++) {
      const lvl = 1 + Math.min(3, Math.floor((b / 10) * 4));
      c.raw(`<rect x="${r1(cx - 26)}" y="${base - (b + 1) * (bh + bg)}" width="52" height="${bh}" rx="4" fill="${t.shades[lvl]}" class="dr ${c.d(0.2 + i * 0.15 + b * 0.09)}"/>`);
    }
    const top = base - blocks * (bh + bg) - 14;
    c.txt(cx, top, String(v), { size: 22, weight: 700, anchor: 'middle', delay: 0.4 + i * 0.15 + blocks * 0.09 });
    c.txt(cx, base + 30, label, { size: 15, fill: t.muted, anchor: 'middle', delay: 0.2 });
  });
  return c;
});

// ---------- 5. Languages (100 squares) ----------
const langTop = (() => {
  const total = data.languages.reduce((s, l) => s + l.size, 0) || 1;
  let list = data.languages.map(l => ({ name: l.name, pct: (l.size / total) * 100 }));
  const head = list.slice(0, 4), rest = list.slice(4).reduce((s, l) => s + l.pct, 0);
  if (rest > 0.5) head.push({ name: 'Other', pct: rest });
  // largest-remainder rounding to exactly 100 squares
  const floors = head.map(l => Math.floor(l.pct));
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  head.map((l, i) => [l.pct - floors[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { floors[i]++; left--; } });
  return head.map((l, i) => ({ ...l, squares: floors[i] }));
})();

await make('languages', 'Languages: ' + langTop.map(l => `${l.name} ${l.squares}%`).join(', '), async (t) => {
  const c = new Card(630, 360, t, 12);
  c.txt(32, 48, '~/languages', { size: 20, weight: 700, delay: 0 });
  c.label();
  const pal = [t.shades[4], t.shades[3], t.shades[2], t.shades[1], t.muted];
  const cell = 25, gx = 36, gy = 76;
  let k = 0;
  langTop.forEach((l, li) => {
    for (let s = 0; s < l.squares; s++, k++) {
      const col = k % 10, row = Math.floor(k / 10);
      c.sq(gx + col * cell, gy + row * cell, cell - 4, pal[li], 0.2 + k * 0.025);
    }
  });
  for (; k < 100; k++) c.sq(gx + (k % 10) * cell, gy + Math.floor(k / 10) * cell, cell - 4, t.shades[0], 0.2 + k * 0.025);
  langTop.forEach((l, li) => {
    const y = 100 + li * 44;
    c.sq(330, y - 15, 18, pal[li], 0.4 + li * 0.2);
    c.txt(360, y, l.name, { size: 17, weight: 700, delay: 0.4 + li * 0.2 });
    c.txt(594, y, `${l.squares}%`, { size: 17, fill: t.muted, anchor: 'end', delay: 0.4 + li * 0.2 });
  });
  return c;
});

// ---------- 6. Streak ----------
const streak = (() => {
  const days = data.days;
  let best = { len: 0, start: null, end: null }, cur = 0, curStart = null;
  days.forEach((d, i) => {
    if (d.count > 0) {
      if (cur === 0) curStart = i;
      cur++;
      if (cur > best.len) best = { len: cur, start: curStart, end: i };
    } else cur = 0;
  });
  // current streak: count back from today (today may still be empty)
  let current = 0, i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  let cEnd = i;
  while (i >= 0 && days[i].count > 0) { current++; i--; }
  return { best, current, cStart: i + 1, cEnd };
})();
const fmt = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

await make('streak', `Contributions: ${data.totalContributions} in the last year. Longest streak ${streak.best.len} days, current streak ${streak.current} days.`, async (t) => {
  const c = new Card(1280, 310, t, 14);
  c.txt(40, 50, '~/streak', { size: 20, weight: 700, delay: 0 });
  c.label();
  const days = data.days;
  const max = Math.max(...days.map(d => d.count), 1);
  const level = n => (n === 0 ? 0 : 1 + Math.min(3, Math.floor((n / max) * 3.999)));
  const first = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const cell = 16.5, gx = 40, gy = 78;
  days.forEach((d, i) => {
    const idx = i + first, col = Math.floor(idx / 7), row = idx % 7;
    c.sq(gx + col * cell, gy + row * cell, cell - 3.5, t.shades[Math.min(level(d.count), 3)], col * 0.02);
  });
  if (streak.best.len > 0) {
    for (let i = streak.best.start; i <= streak.best.end; i++) {
      const idx = i + first, col = Math.floor(idx / 7), row = idx % 7;
      c.sq(gx + col * cell, gy + row * cell, cell - 3.5, t.shades[FULL], 1.6 + (i - streak.best.start) * 0.12, { extra: ` stroke="${t.text}" stroke-opacity=".35" stroke-width="1"` });
    }
  }
  const sx = 960;
  const rows = [
    ['Total contributions', String(data.totalContributions), days.length ? `${fmt(days[0].date)} \u2013 ${fmt(days[days.length - 1].date)}` : ''],
    ['Current streak', `${streak.current} day${streak.current === 1 ? '' : 's'}`, streak.current ? `${fmt(days[streak.cStart].date)} \u2013 ${fmt(days[streak.cEnd].date)}` : 'start one today'],
    ['Longest streak', `${streak.best.len} day${streak.best.len === 1 ? '' : 's'}`, streak.best.len ? `${fmt(days[streak.best.start].date)} \u2013 ${fmt(days[streak.best.end].date)}` : ''],
  ];
  rows.forEach(([k, v, sub], i) => {
    const y = 92 + i * 64;
    c.txt(sx, y, k, { size: 14, fill: t.muted, delay: 0.3 + i * 0.25 });
    c.txt(sx, y + 25, v, { size: 22, weight: 700, fill: i === 2 ? t.shades[FULL] : t.text, delay: 0.3 + i * 0.25 });
    c.txt(sx, y + 44, sub, { size: 12, fill: t.muted, delay: 0.3 + i * 0.25 });
  });
  return c;
});

// ---------- 7. Projects ----------
await make('projects', 'Projects', async (t) => {
  const c = new Card(1280, 96, t, 12);
  c.txt(40, 58, '~/projects', { size: 22, weight: 700, delay: 0 });
  c.txt(1240, 58, 'things I\'m building', { size: 16, fill: t.muted, anchor: 'end', delay: 0.2 });
  for (let i = 0; i < 24; i++) c.sq(250 + i * 22, 44, 14, t.shades[1 + (i % 4)], 0.2 + i * 0.05);
  return c;
});
for (const [pi, p] of config.projects.entries()) {
  await make(`project-${pi + 1}`, `${p.name}: ${p.description}`, async (t) => {
    const c = new Card(630, 230, t, 12);
    c.raw(iconSvg({ glyph: 'window' }, 30, 30, 26, t.shades[FULL]));
    c.txt(68, 51, p.name, { size: 21, weight: 700, delay: 0.1 });
    wrap(p.description, 50).slice(0, 3).forEach((l, i) => c.txt(30, 92 + i * 26, l, { size: 16, fill: t.muted, delay: 0.25 + i * 0.1 }));
    const by = 196;
    c.raw(`<circle cx="38" cy="${by - 5}" r="7" fill="${t.shades[FULL]}" class="p ${c.d(0.5)}"/>`);
    c.txt(54, by, p.language, { size: 15, delay: 0.5 });
    let x = 54 + p.language.length * 15 * CHAR_W + 24;
    p.tags.forEach((tag, i) => {
      const w = tag.length * 14 * CHAR_W + 20;
      c.raw(`<rect x="${r1(x)}" y="${by - 19}" width="${r1(w)}" height="26" rx="6" fill="${t.shades[0]}" class="p ${c.d(0.6 + i * 0.1)}"/>`);
      c.txt(x + w / 2, by - 1, tag, { size: 14, fill: t.shades[FULL], anchor: 'middle', delay: 0.6 + i * 0.1 });
      x += w + 10;
    });
    for (let i = 0; i < 7; i++) c.sq(600 - 7 * 18 + i * 18, 30, 12, t.shades[1 + (i % 4)], 0.3 + i * 0.06);
    return c;
  });
}

// ---------- 8. Links ----------
for (const [li, l] of config.links.entries()) {
  await make(`link-${li + 1}`, l.label, async (t) => {
    const c = new Card(300, 84, t, 12);
    c.raw(`<g class="p ${c.d(0.1 + li * 0.15)}">${iconSvg(l, 30, 28, 28, t.shades[FULL])}</g>`);
    c.txt(74, 50, l.label, { size: 20, weight: 700, delay: 0.25 + li * 0.15 });
    c.txt(270, 50, '\u2197', { size: 20, fill: t.muted, anchor: 'end', delay: 0.3 + li * 0.15 });
    return c;
  });
}

// ---------- 9. Footer ----------
await make('footer', 'git push origin main: Everything up-to-date', async (t) => {
  const c = new Card(1280, 160, t, 12);
  c.txt(40, 52, '$ git push origin main', { size: 18, weight: 700, delay: 0 });
  for (let i = 0; i < 50; i++) c.sq(40 + i * 19, 76, 14, t.shades[Math.min(4, 1 + Math.floor(i / 13))], 0.4 + i * 0.05);
  c.txt(1000, 89, '100%', { size: 16, fill: t.muted, delay: 3.0 });
  c.txt(40, 132, 'Everything up-to-date', { size: 18, fill: t.shades[FULL], weight: 700, delay: 3.1 });
  return c;
});

// ======================================================================
// WRITE
// ======================================================================
const outDir = join(here, 'cards');
await mkdir(outDir, { recursive: true });
for (const [name, cdat] of Object.entries(cards)) {
  await writeFile(join(outDir, `${name}-light.svg`), cdat.light);
  await writeFile(join(outDir, `${name}-dark.svg`), cdat.dark);
}

const pic = (name, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(cards[name].alt)}"></picture>`;
const projects = config.projects.map((p, i) => `<a href="${p.url}">${pic(`project-${i + 1}`, '49%')}</a>`).join('\n');
const links = config.links.map((l, i) => `<a href="${l.url}">${pic(`link-${i + 1}`, '32%')}</a>`).join('\n');
const readme = `<!-- Generated by profile/render.mjs. Edit profile/config.json, not this file. -->
<div align="center">

${pic('header', '100%')}

${pic('about', '100%')}

${pic('stack', '100%')}

${pic('stats', '49%')}
${pic('languages', '49%')}

${pic('streak', '100%')}

${pic('projects', '100%')}

${projects}

${links}

${pic('footer', '100%')}

</div>
`;
await writeFile(join(root, 'README.md'), readme);
console.log(`Rendered ${Object.keys(cards).length} cards (${sample ? 'sample' : 'real'} data).`);

// ---------- sample data ----------
function sampleData() {
  const rand = rng(42), days = [];
  const end = new Date(); end.setUTCHours(0, 0, 0, 0);
  for (let i = 364; i >= 0; i--) {
    const d = new Date(end); d.setUTCDate(end.getUTCDate() - i);
    const r = rand();
    days.push({ date: d.toISOString().slice(0, 10), count: i < 25 ? Math.floor(r * 6) + (r > 0.2 ? 1 : 0) : r > 0.8 ? Math.floor(r * 4) : 0 });
  }
  return {
    stats: { commits: 32, prs: 0, issues: 0, stars: 0, repos: 3, followers: 0 },
    totalContributions: days.reduce((s, d) => s + d.count, 0),
    days,
    languages: [{ name: 'Python', size: 70000 }, { name: 'JavaScript', size: 52000 }, { name: 'Batchfile', size: 3000 }, { name: 'HTML', size: 2000 }],
  };
}
