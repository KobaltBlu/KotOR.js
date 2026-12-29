import * as path from "path";
import * as KotOR from "@apps/forge/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { normalizeProjectRel } from "@apps/forge/helpers/editorFileProjectPath";

export interface LoadedScenario {
  scenario?: KotOR.CombatScenario;
  build?: KotOR.HeroBuild;
  /** The hero's own file, when the scenario names one. */
  heroPath?: string;
  problems: string[];
}

/** Reads a scenario and the hero it names, as saved in the project. */
export async function loadScenario(scenarioPath: string): Promise<LoadedScenario> {
  const read = async (file: string) => new TextDecoder().decode(await ProjectFileSystem.readFile(file));
  let text: string;
  try {
    text = await read(scenarioPath);
  } catch {
    return { problems: [`"${scenarioPath}" can't be read.`] };
  }
  const { value: scenario, problems } = KotOR.readCombatScenario(text);
  if (!scenario) return { problems };

  const { build } = scenario.heroes[0];
  if (typeof build !== 'string') return { scenario, build, problems: [] };

  const heroPath = normalizeProjectRel(path.posix.normalize(path.posix.join(path.posix.dirname(normalizeProjectRel(scenarioPath)), build)));
  try {
    const hero = KotOR.readHeroBuild(await read(heroPath));
    return { scenario, build: hero.value, heroPath, problems: hero.problems.map((problem) => `${heroPath}: ${problem}`) };
  } catch {
    return { scenario, heroPath, problems: [`The hero's file "${heroPath}" can't be read.`] };
  }
}
