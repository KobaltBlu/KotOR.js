import { expect, it } from '@jest/globals';
import { areaTopic, showArea } from '@engine/multiplayer/shared/sharedArea';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { GameState } from '@engine/runtime/GameState';

const game = (fog: number[]) => {
  const areaMap = {
    fogAlphaPixelData: fog, fogAlphaRevision: 0, mapNotes: [{ id: 4, mapNoteEnabled: true }, { id: 5, mapNoteEnabled: true }],
    revealFogAtArrayIndex(i: number){ const isNew = !!fog[i]; fog[i] = 0; return isNew; },
  };
  return { module: { area: { unescapable: false, disableTransit: false, areaMap } }, party: { ShowReturnToEbonHawk: true, ReturnStrRef: 1, ReturnQueryStrRef: 2, DisableMap: false } };
};
const play = ({ module, party }: ReturnType<typeof game>) => Object.assign(GameState as any, { module, PartyManager: party });

it('brings what scripts changed on the host to the guest, who keeps what they explored', () => {
  const host = game([255, 255, 0, 255, 255, 255, 255, 255, 255, 0]);
  const guest = game([0, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
  play(host);
  const before = areaTopic()[0].mark;
  host.module.area.unescapable = true;
  host.module.area.disableTransit = true;
  host.module.area.areaMap.mapNotes[1].mapNoteEnabled = false;
  Object.assign(host.party, { ShowReturnToEbonHawk: false, ReturnStrRef: 30, ReturnQueryStrRef: 40, DisableMap: true });
  const [topic] = areaTopic();
  expect(topic.mark).not.toBe(before);
  const body = decodeShared(SharedEvent.Area, topic.encode(new Map(), new Set()));
  play(guest);
  showArea(body);
  const { area } = guest.module;
  expect(area.unescapable).toBe(true);
  expect(area.disableTransit).toBe(true);
  expect(area.areaMap.mapNotes.map((n) => n.mapNoteEnabled)).toEqual([true, false]);
  expect(guest.party).toEqual({ ShowReturnToEbonHawk: false, ReturnStrRef: 30, ReturnQueryStrRef: 40, DisableMap: true });
  expect(area.areaMap.fogAlphaPixelData.flatMap((fog, i) => fog ? [] : [i])).toEqual([0, 2, 9]);
  expect(area.areaMap.fogAlphaRevision).toBe(1);
  showArea(body);
  expect(area.areaMap.fogAlphaRevision).toBe(1);
});
