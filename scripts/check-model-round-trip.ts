/**
 * Open every model a game ships, write it again from what was read, and check
 * the copy against the original. The game's folder is only read.
 *
 *   node scripts/run-ts.mjs scripts/check-model-round-trip.ts <k1|tsl> <game folder> <output folder> [part] [parts]
 *
 * Writes files-<game>-<part>.json and .csv, one row a model. Exits 1 when a
 * model fails.
 */
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { archiveModels, mainModels, modelUses, openGame, StockModel } from './lib/stockModels';
import { changedFields, compareBytes, HARMLESS, ModelFile, readModelFile } from './lib/modelFileFields';

const CLASSES: Record<number, string> = { 0: 'other', 1: 'effect', 2: 'tile', 4: 'creature', 8: 'door', 16: 'lightsaber', 32: 'placeable', 64: 'flyer' };
const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

/** Write a model from what was read, and make sure that is what happened. */
function rewrite(mdl: Uint8Array, mdx: Uint8Array): { mdl: Uint8Array; mdx: Uint8Array } {
  const model = OdysseyModel.FromBuffers(mdl.slice(), mdx.slice(), { preserveSourceBinary: false });
  if ((model as any).sourceMdl || (model as any).sourceMdx) throw new Error('The model kept its source bytes, so this would only copy them');
  return OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
}

/** Spoil a good copy in ways that must be noticed; returns those that weren't. */
function unnoticedDamage(model: StockModel, file: ModelFile, copy: { mdl: Uint8Array; mdx: Uint8Array }, tried: Record<string, number>): string[] {
  const missed: string[] = [];
  const body = copy.mdl.subarray(12);
  const attempt = (kind: string, spoil: (mdl: Uint8Array, mdx: Uint8Array) => boolean) => {
    const mdl = copy.mdl.slice(), mdx = copy.mdx.slice();
    if (!spoil(mdl, mdx)) return;
    tried[kind] = (tried[kind] ?? 0) + 1;
    if (!compareBytes(model.mdl, model.mdx, mdl, mdx, file).failures.length) missed.push(`${kind} (bytes)`);
    try { if (!changedFields(file.fields, readModelFile(mdl, mdx).fields).length) missed.push(`${kind} (fields)`); } catch { /* unreadable counts as noticed */ }
  };
  const at = file.find;
  attempt('moved vertex', (_mdl, mdx) => { const mesh = file.meshes[file.meshes.length - 1]; if (!mesh) return false; mdx[mesh.at + (mesh.count - 1) * mesh.stride + 2] ^= 0x10; return true; });
  attempt('wrong key marker', (mdl) => { const i = at('clip key+13') >= 0 ? at('clip key+13') : at('key+13'); if (i < 0) return false; mdl[12 + i] ^= 0x10; return true; });
  attempt('missing child', (mdl) => { const i = at('node+48'); if (i < 0 || !body[i]) return false; mdl[12 + i]--; return true; });
  attempt('name in other case', (mdl) => {
    for (const { at: from, size, label } of file.texts) if (label === 'node name') for (let i = 0; i < size; i++) if (/[a-z]/i.test(String.fromCharCode(body[from + i]))) { mdl[12 + from + i] ^= 0x20; return true; }
    return false;
  });
  attempt('NULL emptied', (mdl) => {
    const found = file.texts.find((each) => each.label === 'mesh texture 1' && Buffer.from(body.subarray(each.at, each.at + 5)).toString('latin1').toUpperCase() === 'NULL\0');
    if (!found) return false;
    mdl.fill(0, 12 + found.at, 12 + found.at + 4);
    return true;
  });
  return missed;
}

async function main(): Promise<void> {
  const [game, directory, output, part = '0', parts = '1'] = process.argv.slice(2);
  if (!['k1', 'tsl'].includes(game) || !directory || !output) throw new Error('Usage: check-model-round-trip.ts <k1|tsl> <game folder> <output folder> [part] [parts]');
  await openGame(directory);
  const uses = await modelUses();
  const rows: Record<string, unknown>[] = [], tried: Record<string, number> = {};
  const check = (model: StockModel) => {
    const row: Record<string, unknown> = { game, name: model.name, from: model.from, use: '', class: '', kinds: '', clips: 0, mdlSize: model.mdl.length, mdxSize: model.mdx.length, mdl: hash(model.mdl), mdx: hash(model.mdx), savedMdl: '', savedMdx: '', harmless: '', pass: false, failures: '' };
    const failures: string[] = [];
    try {
      const file = readModelFile(model.mdl, model.mdx);
      const kind = CLASSES[file.fields.get('model/class') as number] ?? `class ${file.fields.get('model/class')}`;
      const clips = String(file.fields.get('model/clips') ?? '').split(' ').filter(Boolean).length;
      Object.assign(row, { class: kind, kinds: [...file.kinds].sort().join(' '), clips, use: uses.get(model.name) ?? (clips && !file.meshes.length ? 'animations only' : 'not in a table') });
      const copy = rewrite(model.mdl, model.mdx);
      Object.assign(row, { savedMdl: hash(copy.mdl), savedMdx: hash(copy.mdx) });
      const result = compareBytes(model.mdl, model.mdx, copy.mdl, copy.mdx, file);
      failures.push(...result.failures);
      for (const key of changedFields(file.fields, readModelFile(copy.mdl, copy.mdx).fields).slice(0, 10)) failures.push(`field ${key}`);
      row.harmless = [...result.harmless].sort().join(' ');
      const again = rewrite(copy.mdl, copy.mdx);
      if (hash(again.mdl) !== row.savedMdl || hash(again.mdx) !== row.savedMdx) failures.push('a second save differs from the first');
      for (const missed of unnoticedDamage(model, file, copy, tried)) failures.push(`damage not noticed: ${missed}`);
    } catch (error) { failures.push(`error: ${(error as Error).message}`); }
    row.pass = !failures.length;
    row.failures = failures.join('; ');
    rows.push(row);
  };
  for await (const model of mainModels(Number(part), Number(parts))) check(model);
  for await (const model of archiveModels(directory, Number(part), Number(parts))) check(model);

  fs.mkdirSync(output, { recursive: true });
  const stem = path.join(output, `files-${game}-${part}`), columns = Object.keys(rows[0] ?? {});
  const cell = (value: unknown) => /[",\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value);
  fs.writeFileSync(`${stem}.json`, JSON.stringify({ rules: HARMLESS, damageTried: tried, rows }, null, 1));
  fs.writeFileSync(`${stem}.csv`, [columns.join(','), ...rows.map((row) => columns.map((column) => cell(row[column])).join(','))].join('\n'));
  const failed = rows.filter((row) => !row.pass);
  console.log(`${game} part ${part}: ${rows.length} models, ${failed.length} failed`);
  for (const row of failed.slice(0, 8)) console.log(`  ${row.name} (${row.from}): ${String(row.failures).slice(0, 300)}`);
  process.exitCode = failed.length ? 1 : 0;
}
main().catch((error) => { console.error(error); process.exitCode = 2; });
