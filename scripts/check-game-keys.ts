/**
 * Run the KotOR / TSL detector over real chitin.key files, to check a release
 * the tests can't (Mac, Linux, mobile, Xbox, a new store build).
 *
 * Usage:
 *   npm run check-game-keys -- <install folder or chitin.key> [...more]
 *
 * Prints the detected game for each, and exits non-zero if any can't be read.
 */

import * as fs from 'fs';
import * as path from 'path';
import { detectGameFromKey } from '@core/filesystem/gameDetection';

const args = process.argv.slice(2);
if(!args.length || args.includes('-h') || args.includes('--help')){
  console.log('Usage: npm run check-game-keys -- <install folder or chitin.key> [...more]');
  process.exit(args.length ? 0 : 1);
}

function keyPath(target: string): string | undefined {
  if(fs.existsSync(target) && fs.statSync(target).isFile()) return target;
  if(!fs.existsSync(target)) return undefined;
  const name = fs.readdirSync(target).find((entry) => entry.toLowerCase() === 'chitin.key');
  return name ? path.join(target, name) : undefined;
}

let failed = false;
for(const target of args){
  const file = keyPath(target);
  if(!file){
    console.log(`missing     ${target}`);
    failed = true;
    continue;
  }
  const detection = detectGameFromKey(new Uint8Array(fs.readFileSync(file)));
  const detail = 'hits' in detection ? ` (${detection.hits}/5 markers)` : 'reason' in detection ? ` (${detection.reason})` : '';
  console.log(`${detection.game.padEnd(11)} ${target}${detail}`);
  if(detection.game === 'unreadable') failed = true;
}
process.exit(failed ? 1 : 0);
