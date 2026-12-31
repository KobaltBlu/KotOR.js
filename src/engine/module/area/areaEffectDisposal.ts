interface Disposable { dispose(): void; }

/**
 * Dispose an area's floating text, bolts in flight and powers being cast. They
 * live under shared groups, not the area, so on unload they would outlive it,
 * frozen mid-fade with no area left to update them.
 */
export function disposeAreaEffects(area: { textSprites?: Disposable[]; combatProjectiles?: Disposable[]; spellInstances?: Disposable[] }): void {
  for(const sprite of (area.textSprites ?? []).splice(0)){
    sprite?.dispose();
  }
  for(const projectile of (area.combatProjectiles ?? []).splice(0)){
    projectile?.dispose();
  }
  for(const cast of (area.spellInstances ?? []).splice(0)){
    cast?.dispose();
  }
}
