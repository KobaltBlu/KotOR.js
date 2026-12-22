import { Vector3 } from "@math";
import type { Trigger } from '@engine/module/Trigger';

export const TRAP_GROUND_HALF_EXTENT = 2.0;

export function applyTrapGroundGeometry(
  trigger: Trigger,
  halfExtent: number = TRAP_GROUND_HALF_EXTENT,
): void {
  if(!trigger) return;
  const h = Math.max(0.1, Number(halfExtent) || TRAP_GROUND_HALF_EXTENT);
  // Corners go round the square in order; a crossed order makes a bow-tie
  // polygon whose top and bottom quarters read as outside.
  trigger.vertices = [
    new Vector3(-h,  h, 0),
    new Vector3(-h, -h, 0),
    new Vector3( h, -h, 0),
    new Vector3( h,  h, 0),
  ];
}

export function trapKitResRefFromRow(trapRow: any): string {
  if(!trapRow) return '';
  const resref = (trapRow.resref || '').toString().trim();
  if(!resref || resref === '****') return '';
  return resref;
}
