import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
/** The FC27 dataset ships four CSV files. The file name is kept as the player's source category, never trusted as a pot. */
export type Fc27SourceCategory = 'att' | 'def' | 'gk' | 'mid';
export const FC27_SOURCES: readonly Fc27SourceCategory[] = ['gk', 'def', 'mid', 'att'];
export interface Fc27FileConfig { source: Fc27SourceCategory; /** Display name used in reports. */ name: string; path: string }
export interface Fc27Config { dir: string; files: Fc27FileConfig[] }
export interface Fc27EnvInput { FC27_DATA_DIR?: string; FC27_CSV_ATT?: string; FC27_CSV_DEF?: string; FC27_CSV_GK?: string; FC27_CSV_MID?: string }
/** Repo root + "FC 27 dataset", valid for both src/modules/fc27 and dist/modules/fc27. */
export const defaultFc27Dir = (): string => resolve(fileURLToPath(new URL('../../../../FC 27 dataset', import.meta.url)));
const DEFAULT_NAMES: Record<Fc27SourceCategory, string> = { att: 'att.csv', def: 'def.csv', gk: 'gk.csv', mid: 'mid.csv' };
const ENV_KEYS: Record<Fc27SourceCategory, keyof Fc27EnvInput> = { att: 'FC27_CSV_ATT', def: 'FC27_CSV_DEF', gk: 'FC27_CSV_GK', mid: 'FC27_CSV_MID' };
/** Resolve paths from server configuration only. An explicit per-file override wins over the default file name. */
export function resolveFc27Config(env: Fc27EnvInput = {}): Fc27Config {
  const dir = resolve(env.FC27_DATA_DIR ?? defaultFc27Dir());
  const files = FC27_SOURCES.map((source): Fc27FileConfig => {
    const override = env[ENV_KEYS[source]];
    if (override) return { source, name: override, path: isAbsolute(override) ? override : resolve(dir, override) };
    return { source, name: DEFAULT_NAMES[source], path: join(dir, DEFAULT_NAMES[source]) };
  });
  return { dir, files };
}
