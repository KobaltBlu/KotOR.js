import { copyFunction } from "@apps/forge/combat-sim/copyMove";

export type MoveKind = 'attack' | 'power';
export type MoveShape = 'single' | 'area' | 'beam' | 'wave';

export const MOVE_SHAPES: Record<MoveShape, { name: string; about: string; likePower: string }> = {
  single: { name: 'One target', about: 'Hurts and stuns whoever it is aimed at.', likePower: 'FORCE_POWER_FORCE_PUSH' },
  area: { name: 'Around the caster', about: 'Hurts everyone near and knocks them down.', likePower: 'FORCE_POWER_FORCE_WAVE' },
  beam: { name: 'Beam over time', about: 'Holds a beam on one target and hurts it again and again.', likePower: 'FORCE_POWER_LIGHTNING' },
  wave: { name: 'Wave down a corridor', about: 'Runs ahead from the caster and hurts what it passes.', likePower: 'FORCE_POWER_FORCE_WAVE' },
};

export interface MoveNames {
  title: string;
  /** Script file, without its extension. */
  script: string;
  /** The function that starts it. */
  start: string;
  /** What its numbers begin with. */
  prefix: string;
}

/** Longest name the game can find a file by. */
const LONGEST = 16;

/** Names for the script, its function and its numbers, from what the move is called. */
export function namesFor(title: string): MoveNames {
  const words = title.normalize('NFKD').replace(/[^A-Za-z\d ]+/g, '').split(/ +/).filter(Boolean);
  if (words[0] && /^\d/.test(words[0])) words.unshift('Move');
  const joined = words.join('_').toLowerCase();
  return {
    title: title.trim(),
    script: (joined.length > LONGEST ? joined.replace(/_/g, '') : joined).slice(0, LONGEST),
    start: `Start${words.map((word) => word[0].toUpperCase() + word.slice(1)).join('')}`,
    prefix: words.join('_').toUpperCase(),
  };
}

const enemies = (middle: string, reach: string, inside: string, indent = '    ') => [
  `object oHit = GetFirstObjectInShape(SHAPE_SPHERE, ${reach}, ${middle});`,
  'while (GetIsObjectValid(oHit))',
  '{',
  ...inside.split('\n').map((line) => `    ${line}`),
  `    oHit = GetNextObjectInShape(SHAPE_SPHERE, ${reach}, ${middle});`,
  '}',
].map((line) => indent + line).join('\n');

/** How a script begins, for a boss's script to run it or for the game to when the power is used. */
function mainFor(kind: MoveKind, start: string, takesTarget: boolean): string {
  if (kind === 'power') return `void main()\n{\n    ${start}(${takesTarget ? 'GetSpellTargetObject()' : ''});\n}\n`;
  if (!takesTarget) return `void main()\n{\n    ${start}();\n}\n`;
  return `// Run it from another script with ExecuteScript(), on whoever is to do it.
void main()
{
    object oTarget = GetAttackTarget();
    if (!GetIsObjectValid(oTarget))
        oTarget = GetNearestCreature(CREATURE_TYPE_REPUTATION, REPUTATION_TYPE_ENEMY);
    if (GetIsObjectValid(oTarget)) ${start}(oTarget);
}
`;
}

/** A working script to begin a new move from. */
export function moveFromTemplate(kind: MoveKind, shape: MoveShape, { title, start, prefix }: MoveNames): string {
  const power = kind === 'power';
  const base = start.replace(/^Start/, '');
  // The game's own casting is the wind-up of a power.
  const windUp = power ? '' : `float ${prefix}_WIND_UP = 1.5;  // Seconds before it lands\n`;
  const save = power ? '' : `int ${prefix}_SAVE = 15;  // What a saving throw has to reach\n`;
  const difficulty = power ? 'GetSpellSaveDC()' : `${prefix}_SAVE`;
  const raise = power ? '' : '    PlayAnimation(ANIMATION_FIREFORGET_THROW_HIGH);\n';
  const land = (call: string) => (power ? `    ${call};` : `    DelayCommand(${prefix}_WIND_UP, ${call});`);
  const tell = (who: string) => (power ? `    SignalEvent(${who}, EventSpellCastAt(OBJECT_SELF, GetSpellId()));\n` : '');
  const stopped = power ? '' : '    if (GetIsDead(OBJECT_SELF)) return;\n';
  const head = `// ${title}: ${MOVE_SHAPES[shape].about[0].toLowerCase()}${MOVE_SHAPES[shape].about.slice(1)}\n\n`;
  const main = mainFor(kind, start, true);

  if (shape === 'single') {
    return `${head}${windUp}int ${prefix}_DAMAGE = 20;
float ${prefix}_STUN = 3.0;  // Seconds
${save}
void ${base}Hits(object oTarget, int nDC)
{
${stopped}    ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_IMP_STUN), oTarget);
    ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectDamage(${prefix}_DAMAGE), oTarget);
    if (!WillSave(oTarget, nDC))
        ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectStunned(), oTarget, ${prefix}_STUN);
}

void ${start}(object oTarget)
{
${raise}${tell('oTarget')}${land(`${base}Hits(oTarget, ${difficulty})`)}
}

${main}`;
  }

  if (shape === 'area') {
    return `${head}${windUp}float ${prefix}_REACH = 5.0;  // Metres
int ${prefix}_DAMAGE = 20;
float ${prefix}_DOWN = 3.0;  // Seconds
${save}
void ${base}Lands(int nDC)
{
${stopped}    ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_FNF_FORCE_WAVE), OBJECT_SELF);
${enemies('GetLocation(OBJECT_SELF)', `${prefix}_REACH`, `if (GetIsEnemy(oHit) && !GetIsDead(oHit))
{
${tell('oHit')}    ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectDamage(${prefix}_DAMAGE), oHit);
    if (!FortitudeSave(oHit, nDC))
        ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectKnockdown(), oHit, ${prefix}_DOWN);
}`)}
}

void ${start}(object oTarget)
{
${raise}${land(`${base}Lands(${difficulty})`)}
}

${main}`;
  }

  if (shape === 'beam') {
    return `${head}${windUp}float ${prefix}_REACH = 12.0;  // Metres. Further away than this, and it breaks
int ${prefix}_DAMAGE = 6;  // Each time
int ${prefix}_TIMES = 4;
float ${prefix}_PACE = 1.0;  // Seconds from one to the next

void ${base}Burns(object oTarget, int nLeft)
{
    if (GetIsDead(OBJECT_SELF) || GetIsDead(oTarget) || GetDistanceBetween(OBJECT_SELF, oTarget) > ${prefix}_REACH) return;
    ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectBeam(VFX_BEAM_LIGHTNING_DARK_L, OBJECT_SELF, BODY_NODE_HAND), oTarget, ${prefix}_PACE);
    ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectDamage(${prefix}_DAMAGE, DAMAGE_TYPE_ELECTRICAL), oTarget);
    if (nLeft > 1) DelayCommand(${prefix}_PACE, ${base}Burns(oTarget, nLeft - 1));
}

void ${start}(object oTarget)
{
${raise}${tell('oTarget')}${land(`${base}Burns(oTarget, ${prefix}_TIMES)`)}
}

${main}`;
  }

  return `${head}${windUp}int ${prefix}_BURSTS = 5;
float ${prefix}_STEP = 2.0;  // Metres from one burst to the next
float ${prefix}_PACE = 0.25;  // Seconds from one burst to the next
float ${prefix}_WIDTH = 2.0;  // Metres to each side
int ${prefix}_DAMAGE = 20;
float ${prefix}_DOWN = 2.0;  // Seconds
${save}
void ${base}Bursts(vector vFrom, vector vAhead, int nBurst, int nDC)
{
${stopped}    float fFar = ${prefix}_STEP * IntToFloat(nBurst);
    location lFrom = Location(vFrom, 0.0);
    location lHere = Location(vFrom + vAhead * fFar, 0.0);
    ApplyEffectAtLocation(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_FNF_FORCE_WAVE), lHere);
${enemies('lHere', `${prefix}_WIDTH`, `// Two bursts cover some of the same ground. Only the nearer one counts.
float fAway = GetDistanceBetweenLocations(lFrom, GetLocation(oHit)) - fFar;
float fHalf = ${prefix}_STEP / 2.0;
if (GetIsEnemy(oHit) && !GetIsDead(oHit) && fAway >= -fHalf && fAway < fHalf)
{
    ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectDamage(${prefix}_DAMAGE), oHit);
    if (!ReflexSave(oHit, nDC))
        ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectKnockdown(), oHit, ${prefix}_DOWN);
}`)}
    if (nBurst < ${prefix}_BURSTS) DelayCommand(${prefix}_PACE, ${base}Bursts(vFrom, vAhead, nBurst + 1, nDC));
}

void ${start}(object oTarget)
{
    vector vAhead = AngleToVector(GetFacing(OBJECT_SELF));
    if (oTarget != OBJECT_SELF) vAhead = VectorNormalize(GetPosition(oTarget) - GetPosition(OBJECT_SELF));
${raise}${land(`${base}Bursts(GetPosition(OBJECT_SELF), vAhead, 1, ${difficulty})`)}
}

${main}`;
}

/** A script of its own that does what a function of another one does. */
export function moveFromFunction(kind: MoveKind, source: string, name: string, { title, start }: MoveNames): string | undefined {
  const copy = copyFunction(source, name, start);
  return copy && `// ${title}: copied from ${name}.\n\n${copy.text}\n\n${mainFor(kind, start, copy.takesTarget)}`;
}
