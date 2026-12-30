import { isFloat } from "@apps/forge/combat-sim/sourceValues";

export type StepKind = 'animation' | 'visual' | 'beam' | 'sound' | 'damage' | 'knockdown' | 'stun' | 'heal';

/** A step as it is filled in. */
export interface ScriptStep {
  kind: StepKind;
  /** Who it happens to, as the script calls them. */
  on: string;
  /** Everyone hostile within this many metres of them instead, when it is more than 0. */
  near: number;
  /** Seconds to wait before it. */
  after: number;
  /** The animation, visual effect, beam, sound or kind of damage. */
  what: string;
  amount: number;
  seconds: number;
}

export interface StepForm {
  name: string;
  /** What the names it chooses from begin with. */
  choices?: string[];
  what?: string;
  amount?: number;
  seconds?: number;
  /** It can be done to everyone near. */
  spreads: boolean;
}

export const STEP_FORMS: Record<StepKind, StepForm> = {
  damage: { name: 'Damage', choices: ['DAMAGE_TYPE_'], what: 'DAMAGE_TYPE_UNIVERSAL', amount: 10, spreads: true },
  knockdown: { name: 'Knockdown', seconds: 3, spreads: true },
  stun: { name: 'Stun', seconds: 3, spreads: true },
  heal: { name: 'Heal', amount: 20, spreads: false },
  visual: { name: 'Visual effect', choices: ['VFX_IMP_', 'VFX_FNF_', 'VFX_DUR_'], what: 'VFX_IMP_STUN', seconds: 3, spreads: true },
  beam: { name: 'Beam', choices: ['VFX_BEAM_'], what: 'VFX_BEAM_LIGHTNING_DARK_L', seconds: 1, spreads: false },
  animation: { name: 'Animation', choices: ['ANIMATION_FIREFORGET_', 'ANIMATION_LOOPING_'], what: 'ANIMATION_FIREFORGET_THROW_HIGH', seconds: 2, spreads: false },
  sound: { name: 'Sound', what: 'v_useforce', spreads: false },
};

/** Whether how long it lasts makes a difference to it. */
export function takesSeconds({ kind, what }: Pick<ScriptStep, 'kind' | 'what'>): boolean {
  if (kind === 'visual') return what.startsWith('VFX_DUR_');
  if (kind === 'animation') return what.startsWith('ANIMATION_LOOPING_');
  return STEP_FORMS[kind].seconds !== undefined;
}

export const NEAR_HELPER = {
  name: 'ApplyToEnemiesNear',
  text: `// Puts an effect on every living enemy within some metres of someone.
void ApplyToEnemiesNear(object oMiddle, float fReach, int nDuration, effect eEffect, float fSeconds)
{
    location lMiddle = GetLocation(oMiddle);
    object oNear = GetFirstObjectInShape(SHAPE_SPHERE, fReach, lMiddle);
    while (GetIsObjectValid(oNear))
    {
        if (GetIsEnemy(oNear) && !GetIsDead(oNear)) ApplyEffectToObject(nDuration, eEffect, oNear, fSeconds);
        oNear = GetNextObjectInShape(SHAPE_SPHERE, fReach, lMiddle);
    }
}`,
};

const float = (value: number): string => {
  const text = String(Number(value.toFixed(3)));
  return isFloat(text) ? text : `${text}.0`;
};

/** Why a step can't be written as it is filled in. */
export function stepProblem(step: ScriptStep): string | undefined {
  const { choices, amount } = STEP_FORMS[step.kind];
  if (choices ? !/^\w+$/.test(step.what) : step.kind === 'sound' && !/^\w{1,16}$/.test(step.what)) {
    return step.kind === 'sound' ? 'A sound is the name of a file, without its extension: up to 16 letters, digits and underscores.' : 'Choose one first.';
  }
  if (amount !== undefined && !(step.amount >= 1)) return 'The amount has to be 1 or more.';
  if (takesSeconds(step) && !(step.seconds > 0)) return 'It has to last longer than 0 seconds.';
  if (step.after < 0 || step.near < 0) return 'Times and distances can’t be less than 0.';
  return undefined;
}

/** The step as a line of script, and the function it needs when it is done to everyone near. */
export function writeStep(step: ScriptStep): { line: string; helper?: typeof NEAR_HELPER } {
  const { kind, on, near, after, what, amount, seconds } = step;
  const lasting = takesSeconds(step);
  const effect = {
    damage: `EffectDamage(${Math.round(amount)}${what === 'DAMAGE_TYPE_UNIVERSAL' ? '' : `, ${what}`})`,
    knockdown: 'EffectKnockdown()',
    stun: 'EffectStunned()',
    heal: `EffectHeal(${Math.round(amount)})`,
    visual: `EffectVisualEffect(${what})`,
    beam: `EffectBeam(${what}, OBJECT_SELF, BODY_NODE_HAND)`,
    animation: '',
    sound: '',
  }[kind];
  let call: string;
  let helper: typeof NEAR_HELPER | undefined;
  if (effect) {
    const duration = lasting ? 'DURATION_TYPE_TEMPORARY' : 'DURATION_TYPE_INSTANT';
    if (near > 0 && STEP_FORMS[kind].spreads) {
      call = `${NEAR_HELPER.name}(${on}, ${float(near)}, ${duration}, ${effect}, ${lasting ? float(seconds) : '0.0'})`;
      helper = NEAR_HELPER;
    } else call = `ApplyEffectToObject(${duration}, ${effect}, ${on}${lasting ? `, ${float(seconds)}` : ''})`;
  } else {
    const own = kind === 'sound' ? `PlaySound("${what}")` : `PlayAnimation(${what}${lasting ? `, 1.0, ${float(seconds)}` : ''})`;
    call = on === 'OBJECT_SELF' ? own : `AssignCommand(${on}, ${own})`;
  }
  return { line: `${after > 0 ? `DelayCommand(${float(after)}, ${call})` : call};`, helper };
}
