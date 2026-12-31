import { TwoDAObject } from "@core/resource/TwoDAObject";

export class SWPortrait {
  static portraits: any[] = [];
  id: number;
  appearancenumber: number;
  baseresref: string;
  sex: number;
  race: number;
  inanimatetype: any;
  plot: number;
  lowgore: number;
  appearance_s: number;
  appearance_l: number;
  forpc: number;
  baseresrefe: string;
  baseresrefve: string;
  baseresrefvve: string;
  baseresrefvvve: string;

  /** The further to the dark side, the worse it looks: from 40 down, then 30, 20 and 10. */
  getPortraitGoodEvil(nGoodEvil: number): string {
    let darker = '';
    if(nGoodEvil <= 10) darker = this.baseresrefvvve;
    else if(nGoodEvil <= 20) darker = this.baseresrefvve;
    else if(nGoodEvil <= 30) darker = this.baseresrefve;
    else if(nGoodEvil <= 40) darker = this.baseresrefe;
    return darker || this.baseresref;
  }

  static From2DA(row: any = {}){
    const portrait = new SWPortrait();

    if(row.hasOwnProperty('__index'))
      portrait.id = TwoDAObject.normalizeValue(row.__index, 'number', 0);

    if(row.hasOwnProperty('appearancenumber'))
      portrait.appearancenumber = TwoDAObject.normalizeValue(row.appearancenumber, 'number', 0);

    if(row.hasOwnProperty('baseresref'))
      portrait.baseresref = TwoDAObject.normalizeValue(row.baseresref, 'string', '');

    if(row.hasOwnProperty('sex'))
      portrait.sex = TwoDAObject.normalizeValue(row.sex, 'number', 0);

    if(row.hasOwnProperty('race'))
      portrait.race = TwoDAObject.normalizeValue(row.race, 'number', 0);

    if(row.hasOwnProperty('inanimatetype'))
      portrait.inanimatetype = TwoDAObject.normalizeValue(row.inanimatetype, 'number', 0);

    if(row.hasOwnProperty('plot'))
      portrait.plot = TwoDAObject.normalizeValue(row.plot, 'number', 0);

    if(row.hasOwnProperty('lowgore'))
      portrait.lowgore = TwoDAObject.normalizeValue(row.lowgore, 'number', 0);

    if(row.hasOwnProperty('appearance_s'))
      portrait.appearance_s = TwoDAObject.normalizeValue(row.appearance_s, 'number', 0);

    if(row.hasOwnProperty('appearance_l'))
      portrait.appearance_l = TwoDAObject.normalizeValue(row.appearance_l, 'number', 0);

    if(row.hasOwnProperty('forpc'))
      portrait.forpc = TwoDAObject.normalizeValue(row.forpc, 'number', 0);

    if(row.hasOwnProperty('baseresrefe'))
      portrait.baseresrefe = TwoDAObject.normalizeValue(row.baseresrefe, 'string', '');

    if(row.hasOwnProperty('baseresrefve'))
      portrait.baseresrefve = TwoDAObject.normalizeValue(row.baseresrefve, 'string', '');

    if(row.hasOwnProperty('baseresrefvve'))
      portrait.baseresrefvve = TwoDAObject.normalizeValue(row.baseresrefvve, 'string', '');

    if(row.hasOwnProperty('baseresrefvvve'))
      portrait.baseresrefvvve = TwoDAObject.normalizeValue(row.baseresrefvvve, 'string', '');

    return portrait;
  }
}
