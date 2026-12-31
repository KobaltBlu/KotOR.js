import * as path from "path";
import * as KotOR from "@apps/forge/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { normalizeProjectRel } from "@apps/forge/helpers/editorFileProjectPath";

export interface LoadedScenario {
  scenario?: KotOR.CombatScenario;
  /** One for each of its heroes, when all of them can be read. */
  builds?: KotOR.HeroBuild[];
  /** The files the heroes are in, when the scenario names any. */
  heroPaths: string[];
  problems: string[];
}

/** Reads a scenario and the heroes it names, as saved in the project. */
export async function loadScenario(scenarioPath: string): Promise<LoadedScenario> {
  const read = async (file: string) => new TextDecoder().decode(await ProjectFileSystem.readFile(file));
  let text: string;
  try {
    text = await read(scenarioPath);
  } catch {
    return { heroPaths: [], problems: [`"${scenarioPath}" can't be read.`] };
  }
  const { value: scenario, problems } = KotOR.readCombatScenario(text);
  if (!scenario) return { heroPaths: [], problems };

  const folder = path.posix.dirname(normalizeProjectRel(scenarioPath));
  const heroPaths = new Set<string>();
  const found = new Set<string>();
  const builds: KotOR.HeroBuild[] = [];
  for (const { build } of scenario.heroes) {
    if (typeof build !== 'string') {
      builds.push(build);
      continue;
    }
    const heroPath = normalizeProjectRel(path.posix.normalize(path.posix.join(folder, build)));
    heroPaths.add(heroPath);
    try {
      const hero = KotOR.readHeroBuild(await read(heroPath));
      if (hero.value) builds.push(hero.value);
      for (const problem of hero.problems) found.add(`${heroPath}: ${problem}`);
    } catch {
      found.add(`The hero's file "${heroPath}" can't be read.`);
    }
  }
  return { scenario, builds: found.size ? undefined : builds, heroPaths: [...heroPaths], problems: [...found] };
}
