// Native reader for ZIM archives (the Kiwix offline format used for Wikipedia,
// WikiMed, WikiHow, Appropedia, etc). Zero dependencies: Node's built-in zstd.
// Supports ZIM major version 5/6 with zstd or uncompressed clusters.
// Full-text (Xapian) indexes inside the file are not used; we build a fast
// in-memory title index instead, which is what people actually type.

import { openSync, readSync, fstatSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { zstdDecompressSync } from 'node:zlib';

const LIBRARY_DIR = new URL('../files/library/', import.meta.url).pathname;

// "Where_There_Is_No_Doctor_2019.pdf" -> "Where There Is No Doctor 2019"
function prettyName(url) {
  let last = url.split('/').pop();
  try { last = decodeURIComponent(last); } catch {}
  return last.replace(/\.(pdf|html?|epub)$/i, '').replace(/[_-]+/g, ' ').trim();
}
// Appropedia-style translated copies ("Water_filter/ar") — keep them reachable, don't rank them.
const TRANSLATED = /\/[a-z]{2,3}(?:-[a-z]{2,4})?$/i;

export class Zim {
  constructor(file) {
    this.file = file;
    this.name = path.basename(file, '.zim');
    this.fd = openSync(file, 'r');
    this.size = fstatSync(this.fd).size;
    this.clusterCache = new Map();
    this._readHeader();
    this._readMimes();
    this._readEntries();
    this._readMeta();
  }

  _read(pos, len) { const b = Buffer.alloc(len); readSync(this.fd, b, 0, len, pos); return b; }

  _readHeader() {
    const h = this._read(0, 80);
    if (h.readUInt32LE(0) !== 0x044D495A) throw new Error('Not a ZIM file: ' + this.file);
    this.major = h.readUInt16LE(4);
    this.entryCount = h.readUInt32LE(24);
    this.clusterCount = h.readUInt32LE(28);
    this.urlPtrPos = Number(h.readBigUInt64LE(32));
    this.clusterPtrPos = Number(h.readBigUInt64LE(48));
    this.mimeListPos = Number(h.readBigUInt64LE(56));
    this.mainPage = h.readUInt32LE(64);
    this.checksumPos = Number(h.readBigUInt64LE(72));
    if (this.checksumPos + 16 > this.size) throw new Error('incomplete file (still downloading?)');
  }

  _readMimes() {
    // null-terminated strings until an empty one
    let pos = this.mimeListPos; const mimes = [];
    let buf = this._read(pos, Math.min(65536, this.urlPtrPos - pos));
    let off = 0;
    for (;;) {
      const end = buf.indexOf(0, off);
      if (end < 0) break;
      const s = buf.toString('utf8', off, end);
      if (!s) break;
      mimes.push(s); off = end + 1;
    }
    this.mimes = mimes;
  }

  _readEntries() {
    const ptrs = this._read(this.urlPtrPos, this.entryCount * 8);
    const offsets = new Array(this.entryCount);
    let min = Infinity, max = 0;
    for (let i = 0; i < this.entryCount; i++) { const o = Number(ptrs.readBigUInt64LE(i * 8)); offsets[i] = o; if (o < min) min = o; if (o > max) max = o; }
    // Directory entries are normally one contiguous region; read it in one go.
    const regionEnd = Math.min(this.urlPtrPos, max + 65536);
    const region = this._read(min, regionEnd - min);
    this.entries = new Array(this.entryCount);
    this.index = new Map();          // "ns/url" -> entry idx
    this.titles = [];                // searchable html articles
    const cstr = (buf, start) => { const end = buf.indexOf(0, start); return [buf.toString('utf8', start, end), end + 1]; };
    for (let i = 0; i < this.entryCount; i++) {
      const b = offsets[i] - min; let p = b;
      const mimeIdx = region.readUInt16LE(p); p += 2;
      p += 1; // parameter length (always 0)
      const ns = String.fromCharCode(region[p]); p += 1;
      p += 4; // revision
      let e;
      if (mimeIdx === 0xFFFF) { const redirect = region.readUInt32LE(p); p += 4; e = { ns, redirect }; }
      else { const cluster = region.readUInt32LE(p); const blob = region.readUInt32LE(p + 4); p += 8; e = { ns, mime: this.mimes[mimeIdx] || 'application/octet-stream', cluster, blob }; }
      let url, title; [url, p] = cstr(region, p); [title, p] = cstr(region, p);
      e.url = url;
      this.entries[i] = e;
      this.index.set(ns + '/' + url, i);
      const isDoc = (ns === 'C' || ns === 'A') && e.mime && /^(text\/html|application\/pdf|application\/epub)/.test(e.mime) && !/^(home|index)(\.html?)?$/i.test(url);
      // keep title strings only where they're needed (documents, metadata); saves ~100 MB on WikiMed
      if (isDoc || ns === 'M' || ns === 'W') e.title = title || prettyName(url);
      if (isDoc && !TRANSLATED.test(url)) this.titles.push({ i, t: e.title, l: e.title.toLowerCase() });
    }
    this.articleCount = this.titles.length;
  }

  _meta(name) {
    const i = this.index.get('M/' + name);
    if (i === undefined) return '';
    try { return this.getEntry(i).data.toString('utf8'); } catch { return ''; }
  }
  _readMeta() {
    this.title = this._meta('Title') || this.name;
    this.description = this._meta('Description');
    this.date = this._meta('Date');
    this.hasIcon = this.index.has('M/Illustration_48x48@1');
  }

  _clusterRange(n) {
    const p = this._read(this.clusterPtrPos + n * 8, 16);
    const start = Number(p.readBigUInt64LE(0));
    const end = n + 1 < this.clusterCount ? Number(p.readBigUInt64LE(8)) : this.checksumPos;
    return [start, end];
  }

  getCluster(n) {
    const hit = this.clusterCache.get(n);
    if (hit) { this.clusterCache.delete(n); this.clusterCache.set(n, hit); return hit; }
    const [start, end] = this._clusterRange(n);
    const raw = this._read(start, end - start);
    const comp = raw[0] & 0x0f, extended = !!(raw[0] & 0x10);
    let data;
    if (comp === 5) data = zstdDecompressSync(raw.subarray(1));
    else if (comp <= 1) data = raw.subarray(1);
    else if (comp === 4) throw new Error('This ZIM uses xz/LZMA clusters, which this reader does not support. Prefer a recent (zstd) build of the archive.');
    else throw new Error('Unknown cluster compression ' + comp);
    const osz = extended ? 8 : 4;
    const first = extended ? Number(data.readBigUInt64LE(0)) : data.readUInt32LE(0);
    const count = first / osz;
    const offs = new Array(count);
    for (let i = 0; i < count; i++) offs[i] = extended ? Number(data.readBigUInt64LE(i * osz)) : data.readUInt32LE(i * osz);
    const cluster = { data, offs };
    this.clusterCache.set(n, cluster);
    if (this.clusterCache.size > 24) this.clusterCache.delete(this.clusterCache.keys().next().value);
    return cluster;
  }

  // Resolve redirects and return { entry, mime, data, path }
  getEntry(i, depth = 0) {
    const e = this.entries[i];
    if (!e) return null;
    if (e.redirect !== undefined) return depth > 8 ? null : this.getEntry(e.redirect, depth + 1);
    const c = this.getCluster(e.cluster);
    const data = c.data.subarray(c.offs[e.blob], c.offs[e.blob + 1]);
    return { entry: e, mime: e.mime, data, path: e.ns + '/' + e.url };
  }
  get(ns, url) { const i = this.index.get(ns + '/' + url); return i === undefined ? null : this.getEntry(i); }
  mainPath() { const e = this.entries[this.mainPage]; if (!e) return null; const r = e.redirect !== undefined ? this.entries[e.redirect] : e; return r ? r.ns + '/' + r.url : null; }
  titleOf(i) { const e = this.entries[i]; return e ? (e.title || prettyName(e.url)) : ''; }
  icon() { return this.get('M', 'Illustration_48x48@1'); }

  search(q, limit = 20) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const out = [];
    for (const t of this.titles) {
      let score = 0;
      for (const term of terms) {
        const idx = t.l.indexOf(term);
        if (idx < 0) { score = 0; break; }
        score += idx === 0 ? 3 : (t.l[idx - 1] === ' ' || /\W/.test(t.l[idx - 1])) ? 2 : 1;
      }
      if (score) { score -= t.l.length / 200; out.push({ score, title: t.t, i: t.i }); }
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit).map(r => { const e = this.entries[r.i]; return { score: r.score, title: r.title, path: e.ns + '/' + e.url, zim: this.name, zimTitle: this.title, pdf: e.mime === 'application/pdf' }; });
  }
}

export const library = new Map();  // name -> Zim

export async function loadLibrary() {
  let files = [];
  try { files = (await readdir(LIBRARY_DIR)).filter(f => f.endsWith('.zim')); } catch { return library; }
  for (const f of files) {
    const name = path.basename(f, '.zim');
    if (library.has(name)) continue;
    try {
      const t0 = Date.now();
      const z = new Zim(path.join(LIBRARY_DIR, f));
      library.set(name, z);
      console.log(`[p52] library: ${z.title} — ${z.articleCount.toLocaleString()} articles (${Date.now() - t0} ms)`);
    } catch (e) { console.warn(`[p52] library: skipping ${f}: ${e.message}`); }
  }
  for (const name of [...library.keys()]) if (!files.includes(name + '.zim')) library.delete(name);
  return library;
}

export function searchLibrary(q, limit = 12) {
  const all = [];
  for (const z of library.values()) all.push(...z.search(q, 6));
  return all.sort((a, b) => b.score - a.score).slice(0, limit);
}

export { LIBRARY_DIR };
