/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import { SWHead } from '@engine/rules/SWHead';
import { APPEARANCE_BODY_MAX_K1, APPEARANCE_BODY_MAX_K2, SWCreatureAppearance } from '@engine/rules/SWCreatureAppearance';

describe('head skins', () => {
  const none = { headtexe: '****', headtexve: '****', headtexvve: '****', headtexvvve: '****', headtexg: '****', headtexvg: '****' };
  const head = SWHead.From2DA({ ...none, __index: 1, head: 'PMHC01', headtexe: 'pmhc01d1', headtexve: 'pmhc01d2', headtexvve: 'pmhc01d3', headtexvvve: 'pmhc01d4' });

  it('darken at 40, 30, 20 and 10', () => {
    expect([0, 10, 11, 20, 21, 30, 31, 40, 41, 100].map((v) => head.getTextureGoodEvil(v))).toEqual([
      'pmhc01d4', 'pmhc01d4', 'pmhc01d3', 'pmhc01d3', 'pmhc01d2', 'pmhc01d2', 'pmhc01d1', 'pmhc01d1', 'pmhc01', 'pmhc01',
    ]);
  });

  it('come from the ALTTEXTURE column for heads that share a model', () => {
    const twilek = SWHead.From2DA({ ...none, __index: 63, head: 'twilek_f', alttexture: 'twilek_f02' });
    expect([5, 50].map((v) => twilek.getTextureGoodEvil(v))).toEqual(['twilek_f02', 'twilek_f02']);
  });
});

it('dark side body skins show at 30 or less in K1, 40 or less in TSL', () => {
  const body = SWCreatureAppearance.From2DA({ __index: 1, modela: 'pmbam', texa: 'pmbam', texaevil: 'pmbamd' });
  const at = (v: number, max: number) => body.getBodyModelInfo('', 1, max, v, false).texture;
  expect([30, 31].map((v) => at(v, APPEARANCE_BODY_MAX_K1))).toEqual(['pmbamd01', 'pmbam01']);
  expect([40, 41].map((v) => at(v, APPEARANCE_BODY_MAX_K2))).toEqual(['pmbamd01', 'pmbam01']);
});
