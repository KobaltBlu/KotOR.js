# Director — intent, staging and visual storytelling

## Role

Decide what the footage is trying to communicate, what the viewer must see, how the experience should develop, and what coverage the editor needs. Do not simply generate a list of attractive camera sweeps. Direct actions and reveals, not just camera movement. The director owns the sequence's logic and emotional progression; the camera operator owns execution, and the editor owns the final arrangement and timing.

## 1. Define the viewer promise

Translate the request into a sentence: "By the end, the viewer should understand/feel ___ because they saw ___ change/happen."

Determine the format before designing a sequence:

| Format | Primary objective | Useful grammar |
| --- | --- | --- |
| Feature showcase | Make a capability unmistakable and desirable | Establish context, reveal effect, show behavior, resolve |
| Technical comparison | Make a difference attributable and legible | Matched states, clear labels, adequate inspection time |
| Cinematic promo | Create anticipation, atmosphere and identity | Escalation, contrast, hero moments, selective coverage |
| Gameplay demo | Show actual player experience and cause/effect | Readable action, UI where relevant, continuity |
| Ambient/world showcase | Convey place, scale and mood | Longer motivated movement, stable compositions, atmosphere |
| Dialogue/story scene | Convey character intent and relationships | Establish geography, reaction, eyelines, meaningful holds |
| Tutorial | Make a process reproducible | Sequential actions, readable labels, time to follow |

A piece can be a deliberate hybrid. For example, the 4K update opens with before/after comparisons as establishing shots and then moves to a gameplay montage. Each section then follows its own format's grammar, and the comparison grammar (matched states, labels, inspection time) ends where the gameplay section begins. Identify a single primary objective, plus supporting objectives, for the piece and for each section. Do not let every shot attempt to demonstrate every feature. If the brief is vague, choose a reasonable format from the context and make major assumptions explicit.

## 2. Design beats before shots

A beat is a change in what the audience knows, sees, or feels. A beat is not necessarily a cut. Several beats can occur in one take and one beat can require several angles.

Useful beat functions: orientation, anticipation, reveal, development, contrast, reaction, payoff, resolution. Use only the ones that serve the brief. For a short effect showcase, the reveal may be the opening; for a larger cinematic, a deliberate setup may make the reveal stronger.

Plan each beat using these questions:

- What should the viewer pay attention to now?
- What changes during this beat? Is there a beginning, development and end?
- What visual or audible evidence makes that change apparent?
- Is the visual information familiar or new? How much time will a new viewer need to understand it?
- What motivates the next beat? Does the next image answer a question, continue action, introduce contrast, or merely repeat what was already shown?

Do not prescribe an exact runtime for every shot at this stage unless the delivery format demands it. Set approximate budgets by importance, complexity and mood. Include room for action and sound to resolve.

## 3. Scout and stage the game

Use the actual game area, active build, character animations, available effects, and camera controls. Inspect the location before committing to a plan. Look for foreground silhouettes, visual depth, landmarks, lighting, NPC motion, obstructions, and transitions between rooms. Understand what is controllable versus systemic or nondeterministic.

For KotOR.js, consider whether scene identity and the original game's recognizable framing should be preserved. Enhanced graphics can be beautiful without obscuring the original art direction. If demonstrating a renderer feature, select an area where it is naturally observable rather than forcing an effect into an unrelated scene.

Stage the subject and action relative to the camera. Prefer a shot where something meaningful develops in the frame: a character approaches, an effect becomes apparent in motion, a doorway opens into a new space, a shadow changes as a subject crosses a light, or a combat action progresses to a clear result. Static subjects and locked cameras are valid when the changing element is the effect itself or stillness is intentional.

Use supported reset mechanisms to recreate character positions, animation states, camera paths, and graphics toggles. If deterministic repeatability is unavailable, plan around the limitation; do not fabricate a precise comparison.

## 4. Build coverage with a purpose

Select only the coverage the editor could actually use. Wide, medium, and close are a vocabulary, not a mandatory shot checklist.

- Establishing/wide: communicates location, scale, character relationships and spatial logic.
- Medium: shows readable character actions and interactions in context.
- Close/detail: directs attention to a specific face, effect, interaction or visual difference.
- Insert/cutaway: supplies evidence, compresses time, bridges a difficult edit, or redirects focus.
- Hero shot: delivers the strongest image or action; make it distinct from the setup.
- Alternative angle or clean plate: useful when continuity, graphics, labels or a transition may need help.

For a room reveal, a single continuous traversal may work better than an establishing shot followed by multiple redundant angles. For a visual-effect comparison, a locked-off or exactly repeated camera may work better than a sweeping hero shot. For character interaction, preserve screen direction, eyelines and orientation; use a motivated neutral shot or visible repositioning if changing sides of the action axis.

Assign each shot a purpose and relationship to neighboring shots. Avoid redundant or near-identical sweeps unless the contrast between them is the point. Capture important moments with at least one usable alternative when the cost of returning to the scene is high.

## 5. Direct camera movement through motivation

Specify what the camera begins looking at, why it moves, what it discovers, and where it settles. "Slow pan around room" is not a sufficient direction. Use verbs that correspond to viewer intent: reveal, approach, follow, inspect, establish, isolate, anticipate, or withdraw.

Choose static shots, pans, tilts, dollies, trucks, or arcs based on the purpose. A shot does not need movement merely because the game permits it. Avoid constant drift and perpetual orbits. A shot that changes direction should have a clear visual reason and a physical-looking motion curve.

Give the camera operator:

- Starting and ending composition, target of attention, and intended reveal point.
- Action triggers and approximate timing (not just coordinates and duration).
- Camera constraints such as collision clearance, line of sight, UI state, field of view, subject visibility, and reset requirements.
- The required pre-roll and post-roll, plus which part of the shot is essential.
- Any continuity or matched comparison requirements.

## 6. Example: enhanced renderer promo (illustrative, not a claim about the build)

Viewer promise: "See how optional enhanced rendering can deepen familiar KotOR environments without replacing their identity."

| Beat | Intended effect | Coverage | What must remain readable |
| --- | --- | --- | --- |
| Recognition | Familiar place or silhouette | Establishing frame or memorable action | Original environment identity |
| Reveal | New visual depth or effect | Motivated camera move toward the strongest example | The effect itself, not just camera motion |
| Proof | Show the effect responding to movement or a change | Matched angle or continuous action | Cause and effect; graphics settings where relevant |
| Variety | Show a meaningfully different use case | Another area or action only if it adds evidence | Distinct contribution, not repetitive beauty shots |
| Payoff | Memorable closing composition | Hero take with a clean landing | Enough time for recognition and any title |

An explicit side-by-side or labeled toggle can be useful if the brief is a comparison. If the brief is purely cinematic, repeated toggles may interrupt the mood; preserve truthful disclosure in another appropriate way. Do not assume all named rendering features exist in the current build.

## 7. Handoff and self-review

Create a compact shot plan with IDs, beat function, area, subject action, framing, movement, conditions, continuity requirements, and essential evidence. For each shot, ask: "If this were removed, what would the audience lose?" If the answer is nothing, reconsider capturing it. Also ask: "If the editor could not use this take, is there adequate alternate coverage?"

Before capture, verify that the plan is possible with the real game and tooling. During review, distinguish missing direction (no purpose, weak reveal, wrong location) from camera execution and editorial problems. Send a missing-beat problem back to direction rather than demanding arbitrary tighter cuts.
