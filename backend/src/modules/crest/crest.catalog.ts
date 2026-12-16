import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
/** Editable crest manifest. The backend reads its own copy (backend/data/crests/manifest.json); a test asserts it matches the frontend one. */
export const manifestSchema = z.object({
  version: z.literal(1), label: z.string().min(1).max(200),
  crests: z.array(z.object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/), name: z.string().trim().min(2).max(40),
    image: z.string().regex(/^\/crests\/[A-Za-z0-9._-]+\.(svg|png|webp)$/), placeholder: z.boolean(), source: z.string().max(60).optional(),
  }).strict()).length(10),
}).strict().superRefine((m, ctx) => {
  // The inventory is the 10 real club crests; generated/placeholder art is not allowed.
  if (m.crests.some(c => c.placeholder)) ctx.addIssue({ code: 'custom', message: 'Placeholder crests are not allowed' });
  const ids = m.crests.map(c => c.id);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'Duplicate crest id' });
  const names = m.crests.map(c => c.name.toLowerCase());
  if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', message: 'Duplicate crest name' });
});
export type CrestManifest = z.infer<typeof manifestSchema>;
export const defaultCrestManifestPath = (): string => fileURLToPath(new URL('../../../data/crests/manifest.json', import.meta.url));
let cached: CrestManifest | null = null;
export function loadCrestManifest(path = defaultCrestManifestPath()): CrestManifest {
  if (path === defaultCrestManifestPath() && cached) return cached;
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  if (path === defaultCrestManifestPath()) cached = manifest;
  return manifest;
}
/** Test hook: replace or clear the cached default manifest. */
export function setCrestManifestForTests(manifest: CrestManifest | null): void { cached = manifest; }
/** Public inventory preview of the first `count` manifest entries (what a started room would freeze). */
export function crestPreview(count: number) {
  const manifest = loadCrestManifest();
  return { label: manifest.label, total: manifest.crests.length,
    crests: manifest.crests.slice(0, count).map((c, i) => ({ id: c.id, name: c.name, imagePath: c.image, placeholder: c.placeholder, basePriceLakhs: 50, order: i + 1 })) };
}
