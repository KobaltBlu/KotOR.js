/**
 * Give every model a game ships each edit Forge offers, save it, and check
 * that what was asked changed and nothing else did. The game's folder is
 * only read.
 *
 *   node scripts/run-ts.mjs scripts/check-model-edits.ts <k1|tsl> <game folder> <output folder> [part] [parts] [every]
 *
 * `every` takes one model in that many, for a quick look. Writes
 * edits-<game>-<part>.json. Exits 1 when an edit fails.
 */
import * as fs from 'fs';
import * as path from 'path';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { load, mainModels, openGame } from './lib/stockModels';
import { readModelFile } from './lib/modelFileFields';
import { EDIT_CASES, EditContext, fieldEdits } from './lib/modelEditCases';

const open = (mdl: Uint8Array, mdx: Uint8Array) => OdysseyModel.FromBuffers(mdl.slice(), mdx.slice(), { preserveSourceBinary: false });
const save = (model: OdysseyModel) => OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

interface Tally { tried: number; passed: number; milliseconds: number; failures: { model: string; problems: string[] }[] }

async function main(): Promise<void> {
  const [game, directory, output, part = '0', parts = '1', every = '1'] = process.argv.slice(2);
  if (!['k1', 'tsl'].includes(game) || !directory || !output) throw new Error('Usage: check-model-edits.ts <k1|tsl> <game folder> <output folder> [part] [parts] [every]');
  await openGame(directory);
  const only = process.env.EDIT_CASE, cases = EDIT_CASES.filter((each) => !only || each.name === only);
  const tally: Record<string, Tally> = Object.fromEntries(cases.map((each) => [each.name, { tried: 0, passed: 0, milliseconds: 0, failures: [] }])), fields: Record<string, number> = {};
  const supermodels = new Map<string, Promise<EditContext['parent']>>();
  const supermodel = (name: string) => {
    if (!supermodels.has(name)) supermodels.set(name, (async () => {
      const mdl = await load(name, ResourceTypes.mdl);
      if (!mdl.length) return undefined;
      const mdx = await load(name, ResourceTypes.mdx);
      return { model: open(mdl, mdx), file: readModelFile(mdl, mdx) };
    })());
    return supermodels.get(name)!;
  };
  let donor: EditContext['donor'], count = 0;
  for await (const stock of mainModels(Number(part), Number(parts) * Number(every))) {
    const file = readModelFile(stock.mdl, stock.mdx), context: EditContext = { file, pick: Number(part) + count++ * Number(parts), donor, parent: await supermodel(String(file.fields.get('model/supermodel')).toLowerCase()) };
    for (const edit of fieldEdits(open(stock.mdl, stock.mdx), file.fields, file.tsl)) fields[edit.kind] = (fields[edit.kind] ?? 0) + 1;
    for (const each of cases) {
      const entry = tally[each.name], start = performance.now();
      try {
        const model = open(stock.mdl, stock.mdx), expected = each.run(model, context);
        if (!expected) continue;
        entry.tried++;
        const saved = save(model), problems = expected.problems(file.fields, readModelFile(saved.mdl, saved.mdx).fields);
        // Undo and redo go through a saved copy, so a saved copy must save the same again.
        const again = save(open(saved.mdl, saved.mdx));
        if (!same(again.mdl, saved.mdl) || !same(again.mdx, saved.mdx)) problems.push('saving the edited model again changes it');
        if (problems.length) entry.failures.push({ model: stock.name, problems: problems.slice(0, 12) }); else entry.passed++;
      } catch (error) {
        entry.tried++;
        entry.failures.push({ model: stock.name, problems: [`error: ${(error as Error).stack?.split('\n').slice(0, 3).join(' | ')}`] });
      } finally { entry.milliseconds += performance.now() - start; }
    }
    donor = { model: open(stock.mdl, stock.mdx), file };
  }
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, `edits-${game}-${part}.json`), JSON.stringify({ models: count, fields, tally }, null, 1));
  const failed = Object.values(tally).reduce((sum, each) => sum + each.failures.length, 0);
  console.log(`${game} part ${part}: ${count} models, ${failed} failed edits`);
  process.exitCode = failed ? 1 : 0;
}
main().catch((error) => { console.error(error); process.exitCode = 2; });
