// Shortest list of Switch cartridges that covers every missing entry a Switch
// can reach. Read-only: SELECTs only. Uses what the next seed would write
// (mirror + applyPokepc), then a greedy set cover over cartridges (releases),
// counting cartridges you already own first.
//
//   $env:CHECK_DB_URL = "<read-only database url>"; npx tsx scripts/switch-shortlist.ts
import pg from 'pg';
import type { Obtainability } from '../src/types.js';
import { RELEASES, RELEASE_BY_ID } from '../src/obtainability/games.js';
import { obtainabilityWithFormsFromMirror } from '../src/obtainability/from-mirror.js';
import { applyPokepc } from '../src/obtainability/pokepc.js';

if (!process.env.CHECK_DB_URL) throw new Error('usage: CHECK_DB_URL=... tsx scripts/switch-shortlist.ts');
const client = new pg.Client({ connectionString: process.env.CHECK_DB_URL });
await client.connect();
const rows = (await client.query<{ entry_key: string; dex: number; form_slug: string; caught: boolean | null }>(
  `select e.entry_key, e.dex, e.form_slug, s.caught from entries e left join status s using (entry_key)`,
)).rows;
const owned = new Set((await client.query<{ game_id: string }>(
  `select game_id from game_ownership where methods && array['cartridge','emulator','digital']::text[]`,
)).rows.map((r) => r.game_id));
const { byDex, byForm } = await obtainabilityWithFormsFromMirror(client, process.env.MIRROR_SCHEMA ?? 'pokeapi');
await client.end();

const switchReleases = RELEASES.filter((r) => r.platform === 'switch');
const switchIds = new Set(switchReleases.map((r) => r.releaseId));

/** Switch cartridges that can supply this entry. */
function cartridges(ob: Obtainability): Set<string> {
  const out = new Set<string>();
  for (const a of ob.availability) {
    const rels = a.versions?.length ? a.versions : switchReleases.filter((r) => r.versionGroup === a.gameId).map((r) => r.releaseId);
    for (const r of rels) if (switchIds.has(r)) out.add(r);
  }
  if (ob.keptIn) for (const r of [...out]) if (!ob.keptIn.releases.includes(r)) out.delete(r);
  return out;
}

const need = new Map<string, Set<string>>();
for (const r of rows) {
  if (r.caught) continue;
  const mirror = byForm.get(`${r.dex}:${r.form_slug}`) ?? byDex.get(r.dex);
  if (!mirror) continue;
  const c = cartridges(applyPokepc(r.dex, r.form_slug, mirror));
  if (c.size) need.set(r.entry_key, c);
}
console.log(`missing entries a Switch cartridge can supply: ${need.size}`);

const left = new Map(need);
const take = (rel: string, show = false) => {
  const got: string[] = [];
  for (const [k, c] of left) if (c.has(rel)) { left.delete(k); got.push(k); }
  return show && got.length <= 10 ? `${got.length} (${got.join(', ')})` : got.length;
};
console.log('\nalready owned:');
for (const r of switchReleases) if (owned.has(r.releaseId)) console.log(`  ${r.label}: ${take(r.releaseId)}`);
console.log('\nto buy, in order:');
while (left.size) {
  let best = '', n = 0;
  for (const r of switchReleases) {
    const k = [...left.values()].filter((c) => c.has(r.releaseId)).length;
    if (k > n) { best = r.releaseId; n = k; }
  }
  console.log(`  ${RELEASE_BY_ID.get(best)!.label}: +${take(best, true)}`);
}
