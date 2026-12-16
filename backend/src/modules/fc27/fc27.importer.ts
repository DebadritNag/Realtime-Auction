import { readFile } from 'node:fs/promises';
import type { Player } from '../../domain/types.js';
import { fc27BasePriceUnits } from '../../domain/pricing.js';
import { parseCsv } from '../players/player.service.js';
import { broadPosition, isKnownPosition, potForPosition } from '../fc26/fc26.positions.js';
import { FC27_SOURCES, type Fc27Config, type Fc27SourceCategory } from './fc27.config.js';
/** Runtime id of an FC27 player. The prefix keeps FC27 ids (which equal sofifa/FC26 ids) from ever colliding with FC26 or default-pool ids. */
export const FC27_ID_PREFIX = 'fc27:';
export const fc27PlayerId = (sourceId: string): string => FC27_ID_PREFIX + sourceId;
export const isFc27PlayerId = (id: string): boolean => id.startsWith(FC27_ID_PREFIX);
export interface Fc27InvalidRow { file: string; row: number; reason: string; name?: string }
export type Fc27FileStatus = 'READ' | 'MISSING' | 'UNREADABLE' | 'INVALID';
export interface Fc27FileReport {
  source: Fc27SourceCategory; file: string; status: Fc27FileStatus; message?: string;
  rows: number; valid: number; invalid: number; imported: number; skippedDuplicates: number;
}
export interface Fc27ImportReport {
  filesRead: number; missingFiles: string[]; rowsRead: number; imported: number; skippedDuplicates: number;
  invalidRows: Fc27InvalidRow[]; perFile: Record<Fc27SourceCategory, Fc27FileReport>;
}
export interface Fc27Entry { source: Fc27SourceCategory; player: Player }
const REQUIRED_HEADERS = ['name', 'info.playerid', 'info.overallrating', 'primary_position'];
const MAX_FILE_CHARS = 25_000_000;
const num = (value: string | undefined): number | undefined => {
  if (value === undefined || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};
/** Rating-like value: a whole number from 0 to 100. Anything else is treated as unavailable, never repaired. */
const stat = (value: string | undefined): number | undefined => { const n = num(value); return n !== undefined && Number.isInteger(n) && n >= 0 && n <= 100 ? n : undefined; };
const text = (value: string | undefined): string => (value ?? '').trim();
const OUTFIELD_FACE: readonly (readonly [short: string, long: string, column: string])[] = [
  ['pac', 'pace', 'card_attrs.pac'], ['sho', 'shooting', 'card_attrs.sho'], ['pas', 'passing', 'card_attrs.pas'],
  ['dri', 'dribbling', 'card_attrs.dri'], ['def', 'defending', 'card_attrs.def'], ['phy', 'physical', 'card_attrs.phy'],
];
/** Goalkeeper card attributes. SPD is the dataset's own speed composite (card_attrs.pac); the other card_attrs of a goalkeeper are not goalkeeper values and are never read. */
const GK_COLUMNS: readonly (readonly [key: string, column: string])[] = [
  ['div', 'attributes.gkdiving'], ['han', 'attributes.gkhandling'], ['kic', 'attributes.gkkicking'],
  ['ref', 'attributes.gkreflexes'], ['spd', 'card_attrs.pac'], ['pos', 'attributes.gkpositioning'],
];
/** Placeholder entries of the dataset (marketing clones, youth heads). They are not real players. */
function placeholderReason(row: Record<string, string>, id: string): string | null {
  const name = [row.name, row['info.name.knownas'], row['info.name.firstname'], row['info.name.lastname']].map(text).join(' ');
  if (/\bCLONE\b/i.test(name)) return 'placeholder/clone entry';
  if (/^marketing-team/i.test(text(row.slug))) return 'placeholder/clone entry';
  const head = text(row['info.headshot']);
  if (head && !new RegExp('/heads/p' + id + '\\.png$', 'i').test(head)) return 'placeholder/clone entry';
  return null;
}
const splitPositions = (value: string | undefined): string[] => text(value).split(/[|,;/]/).map(p => p.trim().toUpperCase()).filter(p => p && p !== '-');
/** Validate one CSV row. Returns the player or the reason it was rejected. Nothing is guessed or repaired. */
export function fc27PlayerFromRow(row: Record<string, string>, file: string): { player: Player } | { reason: string } {
  const sourceId = text(row['info.playerid']);
  if (!sourceId) return { reason: 'missing player id' };
  if (!/^\d{1,12}$/.test(sourceId)) return { reason: 'player id must be numeric' };
  const placeholder = placeholderReason(row, sourceId);
  if (placeholder) return { reason: placeholder };
  const name = text(row['info.name.knownas']) || text(row.name);
  if (!name) return { reason: 'name is required' };
  if (name.length > 100) return { reason: 'name is too long' };
  const overall = num(row['info.overallrating']);
  if (overall === undefined || !Number.isInteger(overall) || overall < 1 || overall > 99) return { reason: 'overall must be a whole number from 1 to 99' };
  const primary = text(row.primary_position).toUpperCase();
  if (!primary) return { reason: 'primary_position is required' };
  if (!isKnownPosition(primary)) return { reason: 'unrecognised primary_position ' + primary };
  const others = splitPositions(row.other_positions).filter(isKnownPosition);
  const positions = [...new Set([primary, ...others])];
  const goalkeeper = primary === 'GK';
  const stats: Record<string, number> = {};
  let gkStats: Record<string, number> | undefined;
  if (goalkeeper) {
    gkStats = {};
    for (const [key, column] of GK_COLUMNS) { const v = stat(row[column]); if (v !== undefined) gkStats[key] = v; }
  } else {
    for (const [short, long, column] of OUTFIELD_FACE) { const v = stat(row[column]); if (v !== undefined) { stats[short] = v; stats[long] = v; } }
  }
  const attributes: Record<string, number> = {};
  for (const [key, value] of Object.entries(row)) {
    if (!key.startsWith('attributes.')) continue;
    const v = stat(value);
    if (v !== undefined) attributes[key.slice('attributes.'.length)] = v;
  }
  const potential = num(row['info.potential']);
  const age = num(row['info.age']);
  const skillMoves = num(row['info.skillmoves']);
  const weakFoot = num(row['info.weafoot']);
  const image = text(row['info.headshot']);
  const fullName = [text(row['info.name.firstname']), text(row['info.name.lastname'])].filter(Boolean).join(' ');
  const traits = [...new Set([row['info.traits.trait1'], row['info.traits.trait2']].flatMap(t => text(t).split(',')).map(t => t.trim()).filter(Boolean))];
  const club = text(row['info.teams.club_team.name']);
  const nationality = text(row['info.nation.name']);
  const leagueId = text(row['info.league']);
  const birthdate = text(row['info.birthdate']);
  const foot = text(row['info.preferredfoot']);
  const pot = potForPosition(primary);
  const id = fc27PlayerId(sourceId);
  const player: Player = {
    id, externalId: id, sourceId, name, position: broadPosition(primary), ovr: overall, stats, basePriceUnits: fc27BasePriceUnits({ overall }), potId: pot,
    positions, subPosition: primary, draftPool: 'REGULAR', sourceCategory: file, sourceCategories: [file],
    database: 'FC27', attributeSet: goalkeeper ? 'GK' : 'OUTFIELD',
    ...(gkStats ? { gkStats } : {}),
    ...(Object.keys(attributes).length ? { attributes } : {}),
    ...(fullName && fullName !== name ? { fullName } : {}),
    ...(positions.length > 1 ? { secondaryPositions: positions.slice(1).join(', ') } : {}),
    ...(potential !== undefined && Number.isInteger(potential) && potential >= 1 && potential <= 99 ? { potential } : {}),
    ...(club ? { club } : {}), ...(nationality ? { nationality } : {}), ...(leagueId ? { leagueId } : {}),
    ...(age !== undefined && age >= 14 && age <= 60 ? { age: Math.round(age) } : {}),
    ...(birthdate ? { birthdate } : {}), ...(foot ? { preferredFoot: foot } : {}),
    ...(skillMoves !== undefined && skillMoves >= 1 && skillMoves <= 5 ? { skillMoves } : {}),
    ...(weakFoot !== undefined && weakFoot >= 1 && weakFoot <= 5 ? { weakFoot } : {}),
    ...(traits.length ? { traits } : {}),
    ...(/^https:\/\//i.test(image) ? { photoUrl: image } : {}),
  };
  return { player };
}
export interface Fc27ReadResult { entries: Fc27Entry[]; files: Fc27FileReport[]; missingFiles: string[]; invalidRows: Fc27InvalidRow[]; rowsRead: number }
/** Read every configured file. Missing, unreadable or malformed files and rows are reported, never thrown. */
export async function readFc27Files(config: Fc27Config, read: (path: string) => Promise<string> = p => readFile(p, 'utf8')): Promise<Fc27ReadResult> {
  const result: Fc27ReadResult = { entries: [], files: [], missingFiles: [], invalidRows: [], rowsRead: 0 };
  for (const file of config.files) {
    const report: Fc27FileReport = { source: file.source, file: file.name, status: 'READ', rows: 0, valid: 0, invalid: 0, imported: 0, skippedDuplicates: 0 };
    result.files.push(report);
    let content: string;
    try { content = await read(file.path); }
    catch (error) {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      report.status = missing ? 'MISSING' : 'UNREADABLE';
      report.message = missing ? 'File not found.' : 'File could not be read.';
      if (missing) result.missingFiles.push(file.name);
      continue;
    }
    if (content.length > MAX_FILE_CHARS) { report.status = 'INVALID'; report.message = 'File is too large.'; continue; }
    if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);
    let records: Record<string, string>[];
    try { records = parseCsv(content); } catch { report.status = 'INVALID'; report.message = 'File is not valid CSV.'; continue; }
    if (records.length === 0) { report.status = 'INVALID'; report.message = 'File has no data rows.'; continue; }
    const missingHeaders = REQUIRED_HEADERS.filter(h => !(h in records[0]!));
    if (missingHeaders.length) { report.status = 'INVALID'; report.message = 'Missing required columns: ' + missingHeaders.join(', ') + '.'; continue; }
    records.forEach((row, index) => {
      report.rows++; result.rowsRead++;
      const parsed = fc27PlayerFromRow(row, file.source);
      if ('reason' in parsed) {
        report.invalid++;
        const name = text(row.name);
        result.invalidRows.push({ file: file.name, row: index + 2, reason: parsed.reason, ...(name ? { name } : {}) });
        return;
      }
      report.valid++;
      result.entries.push({ source: file.source, player: parsed.player });
    });
  }
  return result;
}
/** The file whose category matches the player's own pot wins a duplicate; otherwise the first file by priority. */
const NATURAL_FILE: Record<string, Fc27SourceCategory> = { GK: 'gk', CB: 'def', FB: 'def', MID: 'mid', ATT: 'att' };
export function dedupeFc27(entries: readonly Fc27Entry[]): { players: Player[]; imported: Map<Fc27SourceCategory, number>; duplicates: Map<Fc27SourceCategory, number> } {
  const byId = new Map<string, Fc27Entry[]>();
  for (const entry of entries) { const list = byId.get(entry.player.id); if (list) list.push(entry); else byId.set(entry.player.id, [entry]); }
  const rank = (s: Fc27SourceCategory) => FC27_SOURCES.indexOf(s);
  const players: Player[] = [];
  const imported = new Map<Fc27SourceCategory, number>();
  const duplicates = new Map<Fc27SourceCategory, number>();
  for (const list of byId.values()) {
    const natural = NATURAL_FILE[list[0]!.player.potId];
    const winner = list.find(e => e.source === natural) ?? [...list].sort((a, b) => rank(a.source) - rank(b.source))[0]!;
    const sources = [...new Set(list.map(e => e.source))].sort((a, b) => rank(a) - rank(b));
    players.push({ ...winner.player, sourceCategory: winner.source, sourceCategories: sources });
    imported.set(winner.source, (imported.get(winner.source) ?? 0) + 1);
    for (const entry of list) if (entry !== winner) duplicates.set(entry.source, (duplicates.get(entry.source) ?? 0) + 1);
  }
  return { players, imported, duplicates };
}
export interface Fc27ImportResult { players: Player[]; report: Fc27ImportReport }
export async function importFc27(config: Fc27Config, read?: (path: string) => Promise<string>): Promise<Fc27ImportResult> {
  const result = await readFc27Files(config, read);
  const { players, imported, duplicates } = dedupeFc27(result.entries);
  const perFile = Object.fromEntries(result.files.map(f => [f.source, { ...f, imported: imported.get(f.source) ?? 0, skippedDuplicates: duplicates.get(f.source) ?? 0 }])) as Record<Fc27SourceCategory, Fc27FileReport>;
  const report: Fc27ImportReport = { filesRead: result.files.filter(f => f.status === 'READ').length, missingFiles: result.missingFiles,
    rowsRead: result.rowsRead, imported: players.length, skippedDuplicates: result.entries.length - players.length, invalidRows: result.invalidRows, perFile };
  return { players, report };
}
