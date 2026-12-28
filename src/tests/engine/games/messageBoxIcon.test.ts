/**
 * A script can put a picture in a message box; the next box has none again.
 * @jest-environment node
 */
import '@engine/module';
import { expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { InGameConfirm } from '@engine/games/kotor/menu/InGameConfirm';
import { GameMenu } from '@engine/gui';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { GameState } from '@engine/runtime/GameState';

it("shows a script's picture in that box only", () => {
  jest.spyOn(GameMenu.prototype, 'open').mockImplementation(() => {});
  const pictures: string[] = [];
  const box: any = Object.assign(Object.create(InGameConfirm.prototype), {
    tutorialRow: -1, LB_MESSAGE: { setItem(){} }, BTN_OK: { setText(){} },
    resizeModal(this: any){ pictures.push(this.icon); },
  });
  Object.assign(GameState as any, {
    TLKManager: { GetStringById: () => ({ Value: 'text' }) }, MenuManager: { InGameConfirm: box },
  });
  const show = (NWScriptDefK2.Actions as any)[864].action;
  show.call({}, [1, 'lbl_idside']);
  show.call({}, [1, '']);
  box.fromStringRef(1);
  expect(pictures).toEqual(['lbl_idside', '', '']);
});
