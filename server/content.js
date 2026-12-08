// Loads every markdown file under /content into memory and builds a simple
// search index. Re-run load() to pick up new files (the server does this
// automatically when the folder changes).

import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { render, frontMatter } from './markdown.js';

const CONTENT_DIR = new URL('../content/', import.meta.url).pathname;

export const SECTIONS = {
  water:         { title: 'Water',          icon: '💧', blurb: 'Finding, storing, filtering and purifying water.' },
  food:          { title: 'Food',           icon: '🥫', blurb: 'Stocking, rationing, cooking without power, preserving.' },
  medical:       { title: 'Medical',        icon: '🩹', blurb: 'First aid, common illnesses, medications, hygiene.' },
  shelter:       { title: 'Shelter & Heat', icon: '🏠', blurb: 'Staying warm or cool, sanitation, waste, fire safety.' },
  power:         { title: 'Power & Light',  icon: '🔋', blurb: 'Batteries, solar, generators, running this box.' },
  communication: { title: 'Communication',  icon: '📻', blurb: 'Radio, frequencies, signalling, staying informed.' },
  security:      { title: 'Security',       icon: '🔒', blurb: 'Home hardening, situational awareness, de-escalation.' },
  skills:        { title: 'Skills',         icon: '🔧', blurb: 'Fire, navigation, tools, repairs, vehicles. Things to practise before you need them.' },
  reference:     { title: 'Reference',      icon: '📚', blurb: 'Checklists, conversions, knots, and quick lookups.' },
};

let pages = [];   // { section, slug, title, description, html, toc, text, mtime }

export function all() { return pages; }
export function bySection(section) { return pages.filter(p => p.section === section); }
export function get(section, slug) { return pages.find(p => p.section === section && p.slug === slug); }

export async function load() {
  const next = [];
  let sections = [];
  try { sections = await readdir(CONTENT_DIR); } catch { /* no content yet */ }
  for (const section of sections) {
    const dir = path.join(CONTENT_DIR, section);
    if (!SECTIONS[section] || !(await stat(dir)).isDirectory()) continue;   // recipes/, stray folders: not guide sections
    for (const file of await readdir(dir)) {
      if (!file.endsWith('.md')) continue;
      const full = path.join(dir, file);
      const raw = await readFile(full, 'utf8');
      const { meta, body } = frontMatter(raw);
      const { html, toc } = render(body);
      const slug = file.replace(/\.md$/, '');
      const h1 = /^#\s+(.*)$/m.exec(body);
      next.push({
        section, slug,
        title: meta.title || (h1 ? h1[1] : slug),
        description: meta.description || '',
        order: Number(meta.order ?? 100),
        html, toc,
        body,                      // raw markdown, for the Ask page's passages
        text: body.toLowerCase(),
        mtime: (await stat(full)).mtime,
      });
    }
  }
  next.sort((a, b) => a.section.localeCompare(b.section) || a.order - b.order || a.title.localeCompare(b.title));
  pages = next;
  return pages.length;
}

// Plain-text search: ranks by term hits in title (weighted) and body,
// returns short snippets around the first match.
export function search(query) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const results = [];
  for (const p of pages) {
    let score = 0;
    let firstIdx = -1;
    for (const t of terms) {
      if (p.title.toLowerCase().includes(t)) score += 10;
      const idx = p.text.indexOf(t);
      if (idx >= 0) {
        score += 1;
        // count occurrences, capped
        let n = 0, k = idx;
        while (k >= 0 && n < 20) { n++; k = p.text.indexOf(t, k + 1); }
        score += n * 0.25;
        if (firstIdx < 0 || idx < firstIdx) firstIdx = idx;
      }
    }
    if (score > 0) {
      const start = Math.max(0, (firstIdx < 0 ? 0 : firstIdx) - 80);
      const snippet = p.text.slice(start, start + 220).replace(/[#*`>|\n]+/g, ' ').trim();
      results.push({ section: p.section, slug: p.slug, title: p.title, score, snippet: (start > 0 ? '…' : '') + snippet + '…' });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 30);
}

export { CONTENT_DIR };
