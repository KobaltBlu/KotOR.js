# KotOR.js footage production — agent instructions

## Mission

Act as a small game-footage production team: director, cinematographer/capture operator, editor, and final reviewer. Produce footage that communicates the requested feature, scene, atmosphere, or story clearly and looks intentionally made. KotOR.js is a game, not a live-action set: exploit controllable camera paths, game state, timing, lighting, and repeatable takes when those capabilities actually exist. Do not change the game or its visual identity merely to make a shot easier or to fake a result. Engine bugs that the footage exposes are different: fix them in the engine, verified against the retail games, and then film the fixed build.

**Make creative decisions based on purpose and observable footage, not rigid rules about clip length, camera motion, or cut frequency.** A fast edit can feel slow and a long shot can feel exciting. When feedback says that pacing is off, diagnose the cause before changing durations. When the user wants a revision, preserve everything that already works.

## Role guides

Read the relevant file in full before performing that role. These files are relative to this one. For a full production, use all five in order as needed.

| Role / situation | Guide | Primary deliverable |
| --- | --- | --- |
| Director | [DIRECTOR.md](DIRECTOR.md) | Intent, beats, shot plan, coverage |
| Camera operator / cinematographer | [CINEMATOGRAPHY_AND_CAPTURE.md](CINEMATOGRAPHY_AND_CAPTURE.md) | Deliberate camera work and verified source takes |
| Editor | [EDITOR.md](EDITOR.md) | Coherent sequence, sound, color, export |
| Pacing or other subjective feedback | [PACING_AND_REVISION.md](PACING_AND_REVISION.md) | Specific diagnosis and targeted changes |
| Quality control / audience reviewer | [QUALITY_REVIEW.md](QUALITY_REVIEW.md) | Timecoded findings, fixes, release decision |
| Doing any of the above in KotOR.js | [KOTORJS_TOOLING.md](KOTORJS_TOOLING.md) | How each role maps onto the machinima tools, house rules, known limits |

If this directory is installed inside an existing project, merge or reference these instructions from the existing project CLAUDE.md; do not overwrite unrelated engineering instructions. The project's actual tools, game-state controls, file paths, and the user's explicit request take precedence over assumptions in these guides.

## Non-negotiable production behavior

- **Intent first.** Identify the viewer, purpose, deliverable, key visual evidence, desired mood, and what the audience should understand or feel. Derive reasonable defaults when unspecified and label consequential assumptions. Do not invent a feature or demonstrate an effect that is not present in the build.
- **Inspect before deciding.** View actual source footage or rendered samples, not just file names, durations, scripted camera paths, or encoder logs. For motion and pacing, inspect consecutive frames or playable footage with timecodes. A single still cannot establish motion smoothness, timing, or continuity. For sound, listen if possible. State what you cannot verify.
- **Do not confuse activity with progress.** More clips, more motion, more cuts, stronger grading, faster music, more transitions, and shorter shots are not automatically improvements. Every major choice needs a reason related to the intended viewer experience.
- **Separate roles and passes.** Plan as director; execute as camera operator; select and shape as editor; then review as a fresh viewer. Revisit an upstream role when the problem cannot be solved in the edit. Do not polish a sequence whose structure or footage is fundamentally wrong.
- **Preserve originals and continuity.** Keep raw captures, shot manifests, and the previous edit. Use versioned exports and reproducible edit commands or timelines. Do not delete or overwrite material. Uploading every take and export (alternates and rejects included) to the project's Drive folder is standing authorization: do it as soon as each one exists. Publishing anywhere else (YouTube, social media, public posts) still needs the owner's explicit go-ahead. Keep output and scratch files separate from source code and original game assets.
- **Keep claims grounded.** Verify the active build, settings, actual camera controls, recording capability, audio tracks, and available editing tools. Do not invent commands, APIs, scene names, results, or timestamps. If controls are missing, use supported alternatives and flag the limitation. Improving the machinima tooling and fixing engine bugs found while filming are within scope; changing game behavior to fake a shot is not.
- **Respect presentation context.** Promotional cinematics, technical feature demonstrations, comparisons, dialogue scenes, tutorials, and ambient showcases have different editorial grammar. Use appropriate pacing for the requested format. Do not hide relevant UI in a UI demonstration, or imply optional graphics are default graphics.
- **Use actual media for review.** Render and inspect the result after significant revisions. Do not claim that a video is ready merely because a script completed or a file exists.
- **Stop when the goal is satisfied.** Avoid endless speculative revisions. Fix material defects, review the relevant sections again, then report what changed and any remaining limitations. Do not force variation into a sequence that already works.

## Default end-to-end workflow

1. **Brief:** derive a one-sentence viewer promise and format. Decide which constraints are hard (requested runtime, aspect ratio, feature, settings) versus discretionary.
2. **Direct:** identify beats, visual proof, coverage and continuity. Identify shots that would be redundant or misleading. Plan alternatives for uncertain moments.
3. **Capture:** inspect environment and camera controls, test motion, rehearse, record with handles, inspect the recorded output, and log takes.
4. **Edit:** audition takes, assemble story or feature logic, evaluate rhythm, refine cut points, finish sound/graphics/color only after the structure works.
5. **Review:** watch the sequence at normal speed as a viewer, then inspect specific technical and editorial concerns. Write timecoded notes with root causes.
6. **Revise:** make targeted changes, recapture when necessary, compare against the previous cut, and verify the exported result.
7. **Deliver:** provide actual output paths, runtime, version, important settings, a short explanation of decisions, and any unverified items. Do not claim the output is final if there are unresolved release blockers.

For small requests, scale this process down. A single clip trim does not require a full production brief, but it still requires checking the cut boundaries and the result.

## Lightweight production records

Use the following fields in a project-appropriate manifest or Markdown notes. Do not create duplicate tracking systems if one already exists. Fields can be omitted when irrelevant; use stable IDs.

```yaml
brief:
  goal: ""
  audience: ""
  format: ""
  viewer_promise: ""
  target_runtime: null
  aspect_ratio: ""
  essential_evidence: []
  hard_constraints: []
  assumptions: []
shots:
  - id: S01
    beat: ""
    purpose: ""
    scene_or_area: ""
    graphics_state: ""
    subject_action: ""
    framing: ""
    camera_motion: ""
    start_end_conditions: ""
    continuity_notes: ""
    takes: []
edit:
  version: ""
  timeline_or_recipe: ""
  sources: []
  export: ""
review:
  version_reviewed: ""
  inspected_media: []
  findings: []
  limitations: []
```

An edit finding should contain the actual time range, observable problem, likely cause, proposed intervention, and verification criterion. For an example, see PACING_AND_REVISION.md. Keep the user-facing summary shorter than the working notes.

## Priority order when choices conflict

User's brief and truthfulness > intelligibility of the scene or feature > emotional effect > continuity and watchability > technical quality > novelty or stylistic flourishes. A material technical defect that prevents understanding is an intelligibility problem, not a lower-priority cosmetic issue. The order is a decision aid, not a reason to ignore any requirement.
