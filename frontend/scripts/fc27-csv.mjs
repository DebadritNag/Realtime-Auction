// Minimal FC27 dataset reader for image scripts and tests. The backend importer is authoritative for the game;
// this applies the same player validity rules (numeric id, not a placeholder/clone row) only to find faces.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

function parse(t) {
  const rows = []; let r = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { r.push(c); c = ''; }
    else if (ch === '\n') { r.push(c.replace(/\r$/, '')); rows.push(r); r = []; c = ''; }
    else c += ch;
  }
  if (c || r.length) { r.push(c.replace(/\r$/, '')); rows.push(r); }
  return rows;
}

export const FC27_FILES = ['att.csv', 'def.csv', 'gk.csv', 'mid.csv'];

/** Dataset folder: FC27_DATA_DIR or <repo>/FC 27 dataset. */
export function fc27Dir(root) { return process.env.FC27_DATA_DIR || join(root, 'FC 27 dataset'); }

/** Returns valid unique players: {id, name, position, headshot, file}. Rows without an id or with placeholder data are dropped. */
export function loadFc27(root) {
  const dir = fc27Dir(root);
  const out = new Map();
  for (const f of FC27_FILES) {
    const path = join(dir, f);
    if (!existsSync(path)) continue;
    const rows = parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    const h = rows[0];
    for (const v of rows.slice(1)) {
      if (!v.length || !v[0]) continue;
      const o = Object.fromEntries(h.map((k, i) => [k, v[i]]));
      const id = (o['info.playerid'] ?? '').trim();
      if (!/^\d+$/.test(id)) continue;
      const name = o['info.name.knownas'] || o.name || '';
      const headshot = o['info.headshot'] ?? '';
      const slug = o.slug ?? '';
      const placeholder = /clone/i.test(name) || /^marketing-team/.test(slug) || !new RegExp(`/heads/p${id}\\.png$`).test(headshot);
      if (placeholder || out.has(id)) continue;
      out.set(id, { id, name, position: o.primary_position ?? '', headshot, file: f });
    }
  }
  return [...out.values()];
}
