/**
 * TSL's party screen has ten places for twelve companions: Mira and Hanharr
 * share one, the Handmaiden and the Disciple another. Only one of each pair is
 * ever shown, so the other's empty frame does not cover them.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const available = new Set<number>();

jest.mock('@engine/gui', () => ({
  GameMenu: class GameMenu {
    controls: Record<string, unknown> = {};
    getControlByName(name: string){ return this.controls[name]; }
  },
  GUIControl: class GUIControl {
    shown = true;
    fill = '';
    value = 0;
    setValue(value: unknown){ this.value = value ? 1 : 0; }
    show(){ this.shown = true; }
    hide(){ this.shown = false; }
    getFillTextureName(){ return this.fill; }
    async setFillTextureName(name: string){ this.fill = name; }
    setChromeOpacity(){}
    showBorder(){} hideBorder(){} enableBorder(){} setBorderColor(){}
    setHighlightColor(){} enableHighlight(){} disableHighlight(){} setPulsingAlpha(){}
    getMoveToControl(){ return undefined as unknown; }
  },
  LBL_3DView: class {},
}));
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: {
      MaxPartyCount: 12,
      IsAvailable: (id: number) => available.has(id),
      IsSelectable: () => true,
      GetPortraitByIndex: (id: number) => 'po_' + id,
    },
  },
}));
jest.mock('@core/managers/KEYManager', () => ({ KEYManager: {} }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {}, MDLLoader: {} }));
jest.mock('@engine/module/creature/Creature', () => ({ Creature: class {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));
jest.mock('@core/resource/ResourceTypes', () => ({ ResourceTypes: {} }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/render/gpu/GameModels', () => ({ GameModels: {} }));
jest.mock('@engine/odyssey', () => ({ OdysseyModel: class {} }));
jest.mock('@engine/gui/guiTextPalette', () => ({
  guiTextPalette: () => ({}),
  TSL_TEXT_PALETTE: { highlight: {}, selectBorder: {}, standard: {} },
}));

import { GUIControl } from '@engine/gui';
import { MenuPartySelection } from '@engine/games/tsl/menu/MenuPartySelection';

const HANDMAIDEN = 4, MIRA = 7, HANHARR = 10, DISCIPLE = 11;

async function openWith(...npcs: number[]){
  available.clear();
  npcs.forEach((id) => available.add(id));
  const menu: any = new MenuPartySelection();
  for(let i = 0; i < 12; i++){
    for(const prefix of ['BTN_NPC', 'LBL_CHAR', 'LBL_NA']){
      menu.controls[prefix + i] = new (GUIControl as any)();
    }
  }
  menu.slotState = Array.from({ length: 12 }, () => ({ canToggle: true, pendingSelected: false }));
  await menu.initPortraits();
  menu.updateSelectionHighlight();
  const shown = (id: number) => ['BTN_NPC', 'LBL_CHAR', 'LBL_NA']
    .filter((prefix) => menu.controls[prefix + id].shown);
  return { menu, shown };
}

describe('TSL party screen, companions who share a place', () => {
  beforeEach(() => available.clear());

  it('shows the Handmaiden without the Disciple\'s empty frame over her', async () => {
    const { shown } = await openWith(HANDMAIDEN);
    expect(shown(HANDMAIDEN)).toEqual(['BTN_NPC', 'LBL_CHAR']);
    expect(shown(DISCIPLE)).toEqual([]);
  });

  it('shows the Disciple and Hanharr once they have joined', async () => {
    const { shown } = await openWith(HANHARR, DISCIPLE);
    expect(shown(DISCIPLE)).toEqual(['BTN_NPC', 'LBL_CHAR']);
    expect(shown(HANHARR)).toEqual(['BTN_NPC', 'LBL_CHAR']);
    expect(shown(HANDMAIDEN)).toEqual([]);
    expect(shown(MIRA)).toEqual([]);
  });

  it('shows one empty frame when neither has joined', async () => {
    const { shown } = await openWith();
    expect(shown(MIRA)).toEqual(['BTN_NPC', 'LBL_NA']);
    expect(shown(HANHARR)).toEqual([]);
  });

  it('keeps the picked frame after a click flips the checkbox', async () => {
    const { menu } = await openWith(HANDMAIDEN);
    const portrait = menu.controls['BTN_NPC' + HANDMAIDEN];
    portrait.setValue(true);
    menu.slotState[HANDMAIDEN].pendingSelected = true;
    menu.updateSelectionHighlight();
    expect(portrait.value).toBe(0);
  });

  it('never focuses a hidden companion', async () => {
    const { menu } = await openWith(HANDMAIDEN, DISCIPLE);
    expect(menu.findFirstAvailableNPC()).toBe(DISCIPLE);
  });
});
