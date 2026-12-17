// A very small PDF writer: Letter pages, Helvetica / Helvetica-Bold (built into every PDF reader, nothing to embed),
// word-wrapped text, rules, boxes, and vector paths for the Project 52 mark. Enough for a branded, printable plan.
// Node built-ins only, like the rest of the project.
import { deflateSync } from 'node:zlib';

export const PAGE = { w: 612, h: 792 };

// Helvetica glyph widths (per 1000 em) for the printable ASCII range, from the standard AFM.
const W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const WB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,333,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
// Characters outside ASCII that WinAnsiEncoding can show, with their code and a width guess.
const EXTRA = { '‘': [0x91, 222], '’': [0x92, 222], '“': [0x93, 333], '”': [0x94, 333], '–': [0x96, 556], '—': [0x97, 1000], '•': [0x95, 350], '…': [0x85, 1000], '·': [0xb7, 278], '°': [0xb0, 400], 'é': [0xe9, 556], 'è': [0xe8, 556], 'à': [0xe0, 556], 'ü': [0xfc, 556], 'ö': [0xf6, 556], 'ä': [0xe4, 556], 'ñ': [0xf1, 556], 'ç': [0xe7, 500], '×': [0xd7, 584], '½': [0xbd, 834], '¼': [0xbc, 834], '£': [0xa3, 556], '€': [0x80, 556], 'á': [0xe1, 556], 'í': [0xed, 278], 'ó': [0xf3, 556], 'ú': [0xfa, 556] };

export function width(str, size, bold = false) {
  const t = bold ? WB : W; let w = 0;
  for (const ch of String(str)) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? t[c - 32] : EXTRA[ch] ? EXTRA[ch][1] : 556; }
  return w * size / 1000;
}
function encode(str) {   // to WinAnsi bytes, escaped for a PDF string
  let out = '';
  for (const ch of String(str).replace(/\r\n?/g, '\n')) {
    const c = ch.charCodeAt(0);
    let b = c >= 32 && c <= 126 ? c : EXTRA[ch] ? EXTRA[ch][0] : c === 0x2192 ? 0x3e /* → as > */ : c === 0x2713 || c === 0x2714 ? 0x2b /* ✓ as + */ : 0x3f;
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += '\\' + String.fromCharCode(b);
    else if (b < 32 || b > 126) out += '\\' + b.toString(8).padStart(3, '0');
    else out += String.fromCharCode(b);
  }
  return out;
}

export function wrap(text, size, maxW, bold = false) {
  const lines = [];
  for (const para of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean); let line = '';
    if (!words.length) { lines.push(''); continue; }
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (width(test, size, bold) <= maxW || !line) line = test; else { lines.push(line); line = w; }
    }
    lines.push(line);
  }
  return lines;
}

export class Pdf {
  constructor({ margin = 54, header = null, footer = null } = {}) {
    this.pages = []; this.margin = margin; this.header = header; this.footer = footer; this.y = 0; this.addPage();
  }
  get page() { return this.pages[this.pages.length - 1]; }
  get maxW() { return PAGE.w - this.margin * 2; }
  addPage() { this.pages.push({ ops: [] }); this.y = PAGE.h - this.margin; if (this.header) this.header(this, this.pages.length); return this; }
  op(s) { this.page.ops.push(s); return this; }
  color(c) { const [r, g, b] = hex(c); return `${r} ${g} ${b}`; }
  // Low-level drawing; y is from the bottom, as PDF likes it.
  text(x, y, str, { size = 10, bold = false, color = '#1d2126' } = {}) {
    return this.op(`BT /${bold ? 'FB' : 'F'} ${size} Tf ${this.color(color)} rg ${x.toFixed(2)} ${y.toFixed(2)} Td (${encode(str)}) Tj ET`);
  }
  rect(x, y, w, h, { fill = null, stroke = null, lw = .5 } = {}) {
    let s = `${lw} w `; if (fill) s += `${this.color(fill)} rg `; if (stroke) s += `${this.color(stroke)} RG `;
    return this.op(`${s}${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
  }
  line(x1, y1, x2, y2, { color = '#d4cdbf', lw = .5 } = {}) { return this.op(`${lw} w ${this.color(color)} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`); }
  // Project 52 mark: a diamond, a corner, a dot. Drawn at (x, y) = bottom-left of a size×size box.
  mark(x, y, size, { color = '#2f6b9a', lw = 5 } = {}) {
    const s = size / 64, X = v => (x + v * s).toFixed(2), Y = v => (y + (64 - v) * s).toFixed(2), w = (lw * s).toFixed(2);
    const c = this.color(color), r = 5 * s, k = .5523 * r, cx = x + 32 * s, cy = y + 32 * s;
    this.op(`${w} w 1 j 1 J ${c} RG ${X(32)} ${Y(6)} m ${X(58)} ${Y(32)} l ${X(32)} ${Y(58)} l ${X(6)} ${Y(32)} l h S`);
    this.op(`${w} w ${c} RG ${X(32)} ${Y(6)} m ${X(32)} ${Y(32)} l ${X(58)} ${Y(32)} l S`);
    return this.op(`${c} rg ${(cx + r).toFixed(2)} ${cy.toFixed(2)} m ${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + r).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c ${(cx - k).toFixed(2)} ${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c ${(cx - r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - r).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c ${(cx + k).toFixed(2)} ${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c f`);
  }
  // Flowing layout: a cursor that moves down the page and breaks pages when it runs out.
  need(h) { if (this.y - h < this.margin + 30) { if (this.footer) this.footer(this, this.pages.length); this.addPage(); } return this; }
  space(h) { this.y -= h; return this; }
  para(str, { size = 10, bold = false, color = '#1d2126', x = this.margin, w = this.maxW, lead = 1.35, after = 4 } = {}) {
    const lines = wrap(str, size, w, bold), lh = size * lead;
    for (const l of lines) { this.need(lh); this.y -= lh; this.text(x, this.y + size * .28, l, { size, bold, color }); }
    this.y -= after; return this;
  }
  // Two columns on one row: a muted label and its value, wrapping the value.
  field(label, value, { labelW = 120, size = 10 } = {}) {
    const lines = wrap(value || '—', size, this.maxW - labelW, false), lh = size * 1.35;
    this.need(lh * Math.max(1, lines.length) + 6);
    const top = this.y;
    this.text(this.margin, top - size, label.toUpperCase(), { size: 7, color: '#6b7279' });
    let y = top;
    for (const l of lines) { y -= lh; this.text(this.margin + labelW, y + size * .28, l, { size, color: value ? '#1d2126' : '#9aa1a8' }); }
    this.y = y - 6; return this;
  }
  end() {
    if (this.footer) this.footer(this, this.pages.length);
    const objs = []; const add = s => { objs.push(s); return objs.length; };
    const fontN = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const fontB = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const pagesN = objs.length + 1 + this.pages.length * 2;   // reserve: content+page per page, then the Pages node
    const kids = [];
    for (const p of this.pages) {
      const stream = deflateSync(Buffer.from(p.ops.join('\n'), 'latin1'));
      const cN = add(Buffer.concat([Buffer.from(`<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`), stream, Buffer.from('\nendstream')]));
      kids.push(add(`<< /Type /Page /Parent ${pagesN} 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << /F ${fontN} 0 R /FB ${fontB} 0 R >> >> /Contents ${cN} 0 R >>`));
    }
    const pN = add(`<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`);
    const catN = add(`<< /Type /Catalog /Pages ${pN} 0 R >>`);
    const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]; const offsets = []; let len = parts[0].length;
    objs.forEach((o, i) => { offsets.push(len); const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o, 'latin1'), Buffer.from('\nendobj\n')]); parts.push(b); len += b.length; });
    const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catN} 0 R >>\nstartxref\n${len}\n%%EOF\n`;
    parts.push(Buffer.from(xref, 'latin1'));
    return Buffer.concat(parts);
  }
}
function hex(c) { const m = /^#?([0-9a-f]{6})$/i.exec(c) || ['', '1d2126']; const n = parseInt(m[1], 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map(v => v.toFixed(3)); }
