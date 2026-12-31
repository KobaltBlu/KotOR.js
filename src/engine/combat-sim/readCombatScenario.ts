import type {
  CombatScenario, HeroAbility, HeroBuild, HeroSlot, HeroDriverKind, ScenarioCast, ScenarioChecks, ScenarioFoe,
  ScenarioHero, ScenarioMove, ScenarioSpot, ScenarioStartState,
} from "@engine/combat-sim/CombatScenario";

export interface ScenarioRead<T> {
  /** Unset when there are problems. */
  value?: T;
  /** What has to be put right first, each with where it is in the file. */
  problems: string[];
}

type Fields = Record<string, unknown>;

const ABILITIES: HeroAbility[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const SLOTS: HeroSlot[] = ['head', 'armor', 'gloves', 'righthand', 'lefthand', 'leftarm', 'rightarm', 'implant', 'belt'];
const DRIVERS: HeroDriverKind[] = ['fight', 'careful', 'clumsy'];
const SPOT_KEYS = ['at', 'position', 'offset', 'facing'];
const RESREF = /^[a-z0-9_-]{1,16}$/i;

/** Blank out comments, leaving strings and line numbers alone. */
export function stripJsonComments(text: string): string {
  return text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (match) =>
    (match[0] === '"' ? match : match.replace(/[^\n]/g, ' ')));
}

/** Reads values and notes what is wrong with them, so a file's mistakes are all told at once. */
class Reader {
  readonly problems: string[] = [];

  problem(where: string, message: string): void {
    this.problems.push(where ? `${where}: ${message}` : message);
  }

  object(value: unknown, where: string, keys?: readonly string[]): Fields {
    if (value === undefined) return {};
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      this.problem(where, 'this should be { ... }.');
      return {};
    }
    if (keys) {
      for (const key of Object.keys(value)) {
        if (!keys.includes(key)) this.problem(where, `"${key}" is not known here. Known: ${keys.join(', ')}.`);
      }
    }
    return value as Fields;
  }

  list(value: unknown, where: string): unknown[] {
    if (value === undefined) return [];
    if (Array.isArray(value)) return value;
    this.problem(where, 'this should be [ ... ].');
    return [];
  }

  text(value: unknown, where: string): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value === 'string' && value.trim()) return value.trim();
    this.problem(where, 'this should be text.');
    return undefined;
  }

  resref(value: unknown, where: string): string | undefined {
    const text = this.text(value, where);
    if (text === undefined || RESREF.test(text)) return text;
    this.problem(where, `"${text}" is not a file name the game can use (16 letters, digits or _ at most).`);
    return undefined;
  }

  number(value: unknown, where: string, min = -Infinity, max = Infinity): number | undefined {
    if (value === undefined) return undefined;
    if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) return value;
    this.problem(where, Number.isFinite(min) ? `this should be a number from ${min} to ${max}.` : 'this should be a number.');
    return undefined;
  }

  whole(value: unknown, where: string, min: number, max: number): number | undefined {
    const number = this.number(value, where, min, max);
    if (number === undefined || Number.isInteger(number)) return number;
    this.problem(where, 'this should be a whole number.');
    return undefined;
  }

  numbers(value: unknown, where: string, length: number): number[] | undefined {
    if (value === undefined) return undefined;
    if (Array.isArray(value) && value.length === length && value.every((n) => Number.isFinite(n))) return value;
    this.problem(where, `this should be ${length} numbers.`);
    return undefined;
  }

  texts(value: unknown, where: string): string[] {
    return this.list(value, where)
      .map((entry, i) => this.text(entry, `${where}[${i}]`))
      .filter((entry): entry is string => entry !== undefined);
  }

  /** One of a few words, or undefined. */
  choice<T extends string>(value: unknown, where: string, choices: readonly T[]): T | undefined {
    if (value === undefined) return undefined;
    if (choices.includes(value as T)) return value as T;
    this.problem(where, `this should be one of: ${choices.join(', ')}.`);
    return undefined;
  }

  each<T>(value: unknown, where: string, read: (entry: unknown, where: string) => T | undefined): Record<string, T> {
    const out: Record<string, T> = {};
    for (const [key, entry] of Object.entries(this.object(value, where))) {
      const read1 = read(entry, `${where}.${key}`);
      if (read1 !== undefined) out[key] = read1;
    }
    return out;
  }

  spot(fields: Fields, where: string): ScenarioSpot {
    const at = this.text(fields.at, `${where}.at`);
    const position = this.numbers(fields.position, `${where}.position`, 3) as [number, number, number] | undefined;
    if (at && position) this.problem(where, 'give "at" or "position", not both.');
    return {
      at,
      position,
      offset: this.numbers(fields.offset, `${where}.offset`, 2) as [number, number] | undefined,
      facing: this.number(fields.facing, `${where}.facing`),
    };
  }

  build(value: unknown, where: string): HeroBuild {
    const at = (key: string) => (where ? `${where}.${key}` : key);
    const fields = this.object(value, where, [
      'name', 'gender', 'class', 'level', 'classes', 'abilities', 'raise', 'feats', 'powers', 'alignment', 'equip', 'items',
    ]);
    const classes: HeroBuild['classes'] = [];
    if (fields.classes !== undefined) {
      if (fields.class !== undefined || fields.level !== undefined) {
        this.problem(where, 'give "class" and "level", or "classes", not both.');
      }
      this.list(fields.classes, at('classes')).forEach((entry, i) => {
        const place = `${at('classes')}[${i}]`;
        const { class: name, levels } = this.object(entry, place, ['class', 'levels']);
        if (name === undefined || levels === undefined) this.problem(place, '"class" and "levels" are both needed.');
        classes.push({
          class: this.text(name, `${place}.class`) ?? '',
          levels: this.whole(levels, `${place}.levels`, 1, 50) ?? 1,
        });
      });
    } else {
      classes.push({
        class: this.text(fields.class, at('class')) ?? '',
        levels: this.whole(fields.level, at('level'), 1, 50) ?? 1,
      });
      if (fields.class === undefined) this.problem(where, 'the hero needs a "class" and a "level".');
    }
    if (!classes.length) this.problem(at('classes'), 'the hero needs at least one class.');
    if (classes.length > 2) this.problem(at('classes'), 'a hero has two classes at most.');

    const picks = (key: 'feats' | 'powers') => this.list(fields[key], at(key)).filter((entry, i): entry is string | number => {
      if ((typeof entry === 'string' && !!entry.trim()) || (Number.isInteger(entry) && (entry as number) >= 0)) return true;
      this.problem(`${at(key)}[${i}]`, 'this should be a name or a row number.');
      return false;
    });
    const abilities = this.object(fields.abilities, at('abilities'), ABILITIES);
    const equip = this.object(fields.equip, at('equip'), SLOTS);
    return {
      name: this.text(fields.name, at('name')),
      gender: this.choice(fields.gender, at('gender'), ['male', 'female'] as const) ?? 'male',
      classes,
      abilities: this.each(abilities, at('abilities'), (entry, place) => this.whole(entry, place, 1, 100)),
      raise: this.choice(fields.raise, at('raise'), ABILITIES),
      feats: picks('feats'),
      powers: picks('powers'),
      alignment: this.whole(fields.alignment, at('alignment'), 0, 100),
      equip: this.each(equip, at('equip'), (entry, place) => this.resref(entry, place)),
      items: this.each(fields.items, at('items'), (entry, place) => this.whole(entry, place, 1, 1000)),
    };
  }

  hero(value: unknown, where: string): ScenarioHero {
    const fields = this.object(value, where, ['build', 'driver', ...SPOT_KEYS]);
    if (fields.build === undefined) this.problem(where, 'the hero needs a "build": a file, or the build itself.');
    const build = typeof fields.build === 'string'
      ? this.text(fields.build, `${where}.build`) ?? ''
      : this.build(fields.build, `${where}.build`);
    return { build, driver: this.choice(fields.driver, `${where}.driver`, DRIVERS), ...this.spot(fields, where) };
  }

  foe(value: unknown, where: string): ScenarioFoe {
    const fields = this.object(value, where, ['template', 'hostile', 'still', 'count', 'arrange', 'spacing', ...SPOT_KEYS]);
    if (fields.template === undefined) this.problem(where, 'the foe needs a "template".');
    return {
      template: this.resref(fields.template, `${where}.template`) ?? '',
      hostile: this.flag(fields.hostile, `${where}.hostile`) ?? true,
      still: this.flag(fields.still, `${where}.still`) ?? false,
      count: this.whole(fields.count, `${where}.count`, 1, 20) ?? 1,
      arrange: this.choice(fields.arrange, `${where}.arrange`, ['line', 'ring', 'group'] as const) ?? 'line',
      spacing: this.number(fields.spacing, `${where}.spacing`, 0.5, 20) ?? 2,
      ...this.spot(fields, where),
    };
  }

  cast(value: unknown, where: string): ScenarioCast {
    const fields = this.object(value, where, ['name', 'by', 'at', 'power', 'script', 'call', 'apart']);
    const { power } = fields;
    if ((power === undefined) === (fields.script === undefined)) this.problem(where, 'give a "power", or a "script" and its "call".');
    if ((fields.script === undefined) !== (fields.call === undefined)) this.problem(where, '"script" and "call" go together.');
    if (power !== undefined && typeof power !== 'string' && !Number.isInteger(power)) {
      this.problem(`${where}.power`, 'this should be a name or a row number.');
    }
    return {
      name: this.text(fields.name, `${where}.name`),
      by: this.text(fields.by, `${where}.by`) ?? 'hero',
      at: this.text(fields.at, `${where}.at`) ?? 'hero',
      power: power as string | number | undefined,
      script: this.resref(fields.script, `${where}.script`),
      call: this.text(fields.call, `${where}.call`),
      apart: this.number(fields.apart, `${where}.apart`, 0.5, 40),
    };
  }

  move(value: unknown, where: string): ScenarioMove {
    const fields = this.object(value, where, ['by', 'visual', 'marker', 'lasts', 'answer', 'reach']);
    const { visual } = fields;
    if ((visual === undefined) === (fields.marker === undefined)) this.problem(where, 'give a "visual" or a "marker" to know it by.');
    if (visual !== undefined && typeof visual !== 'string' && !Number.isInteger(visual)) {
      this.problem(`${where}.visual`, 'this should be a name or a row number.');
    }
    if (fields.answer === undefined || fields.reach === undefined) this.problem(where, '"answer" and "reach" are both needed.');
    return {
      by: this.text(fields.by, `${where}.by`),
      visual: visual as string | number | undefined,
      marker: this.text(fields.marker, `${where}.marker`),
      lasts: this.number(fields.lasts, `${where}.lasts`, 0.1, 60),
      answer: this.choice(fields.answer, `${where}.answer`, ['away', 'close', 'stop', 'hurt'] as const) ?? 'away',
      reach: this.number(fields.reach, `${where}.reach`, 0.5, 40) ?? 1,
    };
  }

  /** The least and the most of something. */
  range(value: unknown, where: string, max: number): [number, number] | undefined {
    const range = this.numbers(value, where, 2) as [number, number] | undefined;
    if (!range || (range[0] >= 0 && range[1] <= max && range[0] <= range[1])) return range;
    this.problem(where, `this should be the least and the most, from 0 to ${max}.`);
    return undefined;
  }

  checks(value: unknown, where: string): ScenarioChecks {
    const fields = this.object(value, where, ['helplessSeconds', 'idleSeconds', 'fightSeconds', 'wins']);
    return {
      helplessSeconds: this.number(fields.helplessSeconds, `${where}.helplessSeconds`, 0, 600),
      idleSeconds: this.number(fields.idleSeconds, `${where}.idleSeconds`, 0, 600),
      fightSeconds: this.range(fields.fightSeconds, `${where}.fightSeconds`, 600),
      wins: fields.wins === undefined ? undefined
        : this.each(this.object(fields.wins, `${where}.wins`, DRIVERS), `${where}.wins`, (entry, place) => this.range(entry, place, 100)),
    };
  }

  flag(value: unknown, where: string): boolean | undefined {
    if (value === undefined) return undefined;
    if (typeof value === 'boolean') return value;
    this.problem(where, 'this should be true or false.');
    return undefined;
  }

  /** Script variables by creature, then by index. */
  locals<T>(
    value: unknown, where: string, last: number, read: (entry: unknown, where: string) => T | undefined,
  ): Record<string, Record<string, T>> {
    return this.each(value, where, (entry, place) => {
      for (const index of Object.keys(this.object(entry, place))) {
        if (!/^\d+$/.test(index) || Number(index) > last) this.problem(place, `"${index}" should be an index from 0 to ${last}.`);
      }
      return this.each(entry, place, read);
    });
  }

  start(value: unknown, where: string): ScenarioStartState {
    const fields = this.object(value, where, [
      'place', 'health', 'localBooleans', 'localNumbers', 'globals', 'hostile', 'armed', 'remove',
    ]);
    return {
      place: this.each(fields.place, `${where}.place`, (entry, place) => {
        // A tag alone is the usual case.
        if (typeof entry === 'string') return { at: this.text(entry, place) };
        const spot = this.object(entry, place, SPOT_KEYS);
        if (spot.at === undefined && spot.position === undefined) this.problem(place, 'this needs "at" or "position".');
        return this.spot(spot, place);
      }),
      health: this.each(fields.health, `${where}.health`, (entry, place) => this.number(entry, place, 1, 100)),
      localBooleans: this.locals(fields.localBooleans, `${where}.localBooleans`, 255, (entry, place) => this.flag(entry, place)),
      localNumbers: this.locals(fields.localNumbers, `${where}.localNumbers`, 31, (entry, place) => this.whole(entry, place, 0, 255)),
      globals: this.each(fields.globals, `${where}.globals`, (entry, place) => {
        if (['boolean', 'string'].includes(typeof entry)) return entry as boolean | string;
        return this.whole(entry, place, -128, 127);
      }),
      hostile: this.texts(fields.hostile, `${where}.hostile`),
      armed: this.texts(fields.armed, `${where}.armed`),
      remove: this.texts(fields.remove, `${where}.remove`),
    };
  }
}

function readFile<T>(text: string, read: (reader: Reader, value: unknown) => T): ScenarioRead<T> {
  let json: unknown;
  try {
    json = JSON.parse(stripJsonComments(text.replace(/^\uFEFF/, '')));
  } catch (e) {
    return { problems: [`The file can't be read: ${(e as Error).message}`] };
  }
  const reader = new Reader();
  const value = read(reader, json);
  return reader.problems.length ? { problems: reader.problems } : { value, problems: [] };
}

/** Reads a scenario file: JSON, which may have comments in it. */
export function readCombatScenario(text: string): ScenarioRead<CombatScenario> {
  return readFile(text, (reader, value) => {
    const fields = reader.object(value, 'scenario', ['name', 'game', 'module', 'scripts', 'heroes', 'foes', 'start', 'casts', 'moves', 'checks', 'longest']);
    if (fields.game === undefined) reader.problem('game', 'this is needed: "k1" or "k2".');
    if (fields.module === undefined) reader.problem('module', 'this is needed: the module the fight is in.');
    const heroes = reader.list(fields.heroes, 'heroes').map((hero, i) => reader.hero(hero, `heroes[${i}]`));
    if (!heroes.length) reader.problem('heroes', 'the fight needs a hero.');
    if (heroes.length > 2) reader.problem('heroes', 'a fight has two heroes at most.');
    return {
      name: reader.text(fields.name, 'name'),
      game: reader.choice(fields.game, 'game', ['k1', 'k2'] as const) ?? 'k1',
      module: reader.resref(fields.module, 'module') ?? '',
      scripts: reader.texts(fields.scripts, 'scripts'),
      heroes,
      foes: reader.list(fields.foes, 'foes').map((foe, i) => reader.foe(foe, `foes[${i}]`)),
      start: reader.start(fields.start, 'start'),
      casts: reader.list(fields.casts, 'casts').map((cast, i) => reader.cast(cast, `casts[${i}]`)),
      moves: reader.each(fields.moves, 'moves', (move, where) => reader.move(move, where)),
      checks: reader.checks(fields.checks, 'checks'),
      longest: reader.number(fields.longest, 'longest', 1, 600) ?? 180,
    };
  });
}

/** Reads a hero file on its own. */
export function readHeroBuild(text: string): ScenarioRead<HeroBuild> {
  return readFile(text, (reader, value) => reader.build(value, ''));
}
