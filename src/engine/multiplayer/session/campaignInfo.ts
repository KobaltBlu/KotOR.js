import type { CampaignInfo, HeroLook } from "@engine/multiplayer/wire/messages";

/** What the host is about to start. Sent, so never renumber one. */
export enum CampaignKind {
  None = 0,
  NewGame = 1,
  Save = 2,
}

export const NO_CAMPAIGN: CampaignInfo = { kind: CampaignKind.None, place: '', title: '', secondsPlayed: 0, savedAt: 0, art: '', picture: 0 };
export const NO_HERO: HeroLook = { name: '', classId: 0, level: 0, portrait: '', isReturning: false };
