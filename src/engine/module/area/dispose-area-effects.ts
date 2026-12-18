interface Disposable { dispose(): void; }

/**
 * Dispose an area's floating text and bolts in flight. They live under the
 * shared effects group, not the area, so on unload they would outlive it,
 * frozen mid-fade with no area left to update them.
 */
export function disposeAreaEffects(area: { textSprites?: Disposable[]; combatProjectiles?: Disposable[] }): void {
  for(const sprite of (area.textSprites ?? []).splice(0)){
    sprite?.dispose();
  }
  for(const projectile of (area.combatProjectiles ?? []).splice(0)){
    projectile?.dispose();
  }
}
