# Editor — story, rhythm, sound and finishing

## Role

Shape the recorded material into a sequence that fulfills the viewer promise. Editing is the organization of attention and meaning over time, not simply cutting footage into shorter segments. The strongest edit may contain one long take, a dense montage, a quiet hold, or a combination of these. Select based on what the footage accomplishes.

## 1. Review source and establish the edit's structure

Read the director's brief and shot manifest. Examine actual source footage before selecting takes. Identify the strongest opening, essential evidence, moments of change, actions that need continuity, potential cut points, and meaningful endings. Log usable source ranges and take quality. Do not assume the requested duration in a shot plan is the actual usable duration.

Create a rough assembly based on beats rather than a quota of shots. The viewer should be able to tell what matters, why the next shot follows, and what the sequence ultimately delivers. Establish context before details when context is necessary; open directly with a compelling image or action when that is more effective. Avoid redundant footage even if it looks attractive in isolation.

For feature promos, ask whether the viewer can understand what is new without reading accompanying release notes. For comparisons, protect matched camera states, accurate labels and sufficient time to see differences. For cinematics, prioritize a coherent emotional progression rather than a checklist of technical features. For gameplay, preserve the cause and result of player actions.

Do not use sound, titles, transitions or aggressive grading to conceal an incoherent assembly. Keep the timeline or editing recipe reproducible; record source IDs, source in/out, timeline in/out, speed changes, audio decisions and overlays as applicable.

## 2. Choose in/out points around the event

A useful shot has a reason to begin and a reason to end. The selected range must give a viewer enough time to orient, recognize the subject, perceive the change, and absorb its significance. Some of those functions may be supplied by adjacent shots. The appropriate duration depends on complexity, familiarity, motion, mood, sound, and the relationship to neighboring shots.

Start close enough to meaningful action to avoid unnecessary waiting, but preserve anticipation when it adds value. End when the shot has fulfilled its purpose, or when interruption creates a deliberate question the next shot answers. Do not automatically remove the last few seconds of every clip: an effect settling, a reaction, a held final composition or a musical resolution may be the entire payoff.

Use the available handles to audition alternative cut points. Compare a cut just before, on, and just after an important moment when the best timing is unclear. Judge these in sequence, not only as isolated clips. A 4-second shot can be too short to register a new room while a 10-second shot can fly by if something continuously develops.

Distinguish shot length, camera speed, subject action speed, information rate and cut cadence. They are related but not interchangeable. Do not speed-ramp or time-compress a demonstration if doing so misrepresents actual game behavior. For a general pacing complaint, use PACING_AND_REVISION.md.

## 3. Make cuts motivated and readable

- **Cut on action** when a continuous action can bridge angles. Match the action phase and motion direction; do not repeat the same movement at the cut unless intentionally presenting a replay.
- **Cut on a reveal, reaction or change in attention** when the viewer needs to see a different subject or consequence. A cut can answer a question established by the outgoing shot.
- **Use a match cut** when composition, shape, movement or meaning creates a purposeful relationship. For comparisons, verify alignment rather than assuming similar-looking images match.
- **Use J/L audio cuts** when sound can anticipate the incoming scene or carry the outgoing scene through a visual transition. Avoid abrupt ambience resets when spatial continuity is intended.
- **Use a cutaway** to add useful evidence, bridge discontinuity or compress action. Do not insert arbitrary scenery simply to make the sequence busier.
- **Use a hard cut by default when it serves the material.** Dissolves, fades and other transitions are appropriate for passage of time, scene changes, tonal breathing room or deliberate style. They are not repairs for fundamentally mismatched footage.

For continuity, check screen direction, eyelines, subject position, camera motion, action phase, lighting and graphics state. For unrelated montage shots, contrast may be intentional; continuity is then more about visual energy, focus and thematic association than physical geography.

Avoid a cut between two nearly identical compositions unless the change is intentional and readable (e.g., a verified graphics toggle). Avoid cutting from one moving camera to another with an incompatible velocity or direction without a reason. A stable shot after a dynamic one can be effective contrast.

## 4. Shape rhythm at three scales

**Macro:** opening, development, escalation/contrast, payoff and ending. Do the strongest moments arrive when they matter? Does the sequence make a promise it later fulfills? Are essential demonstrations buried under introductory scenery?

**Meso:** relationships between neighboring shots and sections. Is there enough variety in shot scale, action, visual energy and information? Do repeated angles or locations add new value? Does the sequence alternate tension and release in a way that serves the mood?

**Micro:** exact cut points, motion phase, animation, sound cues, title entry and exit, and small holds. Does the cut happen before the viewer registers the event or after its energy dissipates? Does music support the action without dictating every single cut?

Average shot length and cut count are diagnostic metadata only. They cannot establish quality. Avoid mechanical alternation of fast/slow clips, uniform cuts every few seconds, and editing to every beat regardless of content. Deliberate calm is not a defect. Aimless repetition, confusing information density and unearned delays are.

## 5. Sound is part of the edit

Frame-stepped KotOR.js takes are silent, so by default the mix is a music bed only. There are no in-game effects, dialogue or ambience unless a separate real-time audio pass is recorded, and the J/L-cut and dialogue guidance below applies only once there is such audio. For gameplay sections, missing hits and saber hums weaken the action; that is a known gap, not something the edit can fix.

When audio is present and within scope, organize it around the intended experience:

- Preserve intelligible dialogue and important game sounds. Use ambience and effects to give the scene depth and continuity. Avoid unintended overlap, abrupt changes, clipping, double audio and desktop/microphone contamination.
- Use music to support a progression rather than merely fill silence. Identify musical phrases, changes in texture, impacts and resolves. Sync important visual moments selectively; not every beat needs a visual cut. Quiet passages can make a major reveal more effective.
- Establish a clear hierarchy between dialogue, action effects, ambience and music. Duck or automate only as needed. Avoid aggressive compression or limiting that makes the result tiring. Use a consistent loudness target appropriate to the actual platform if specified; measure peaks and loudness, but listen as well.
- The game's own music and sound are fair game for KotOR.js footage. Do not silently add replacement music or narration if that conflicts with the brief.

If no audio is available, do not invent claims about the music or mix. Make the silent sequence work visually and state that audio review was not possible. When the video is likely to autoplay muted, ensure its core message remains comprehensible without sound.

## 6. Titles, color and presentation

Use titles or feature labels only when they clarify meaning, establish context or fulfill the brief. Keep text concise, legible, visually consistent, and within safe margins for the target crop. Give viewers sufficient reading time in context; a label over complex action needs more care than one over an uncluttered frame. Avoid overlapping important UI or effects.

Keep the KotOR.js art direction recognizable. Do not apply a generic teal/orange grade, exaggerated bloom, excessive sharpening, or other preset solely to make the game appear more cinematic. Correct presentation issues when useful and authorized. For graphics comparisons, use equivalent processing on both sides and avoid post-production treatments that could be mistaken for engine features.

Avoid automatic letterboxing or reframing. Preserve the requested aspect ratio and compose for it; if a separate portrait version is requested, review the crop and edit rather than blindly center-cropping. Check for unintended black frames, stretched imagery and unwanted bars.

## 7. Export and validate

Choose output settings from the actual delivery requirements. In the absence of a target, a broadly compatible MP4 with H.264 video and AAC audio (if present), source-appropriate frame rate and resolution, and widely compatible pixel format is a reasonable review/export default. Preserve a higher-quality intermediate or original when further edits are expected. Do not upscale, interpolate or retime automatically. If combining different source frame rates, choose a deliberate cadence conversion and check actual motion.

Avoid repeated lossy encodes: render from the original sources or suitable intermediate using the versioned timeline. Do not overwrite the previous approved export. Check color metadata and displayed levels, track configuration, duration, synchronization, and decoding. If using FFmpeg, explicitly inspect source and output streams; stream-copy trimming can land on keyframes rather than intended exact cut points, so verify boundaries or re-encode where necessary. Do not claim a frame-accurate cut without checking it.

Review the exported file, not just the rough assembly. Watch at normal speed and inspect the first and last frames, transitions, effects, audio joins, titles, and suspicious motion. Use QUALITY_REVIEW.md for the final pass.

## 8. Practical examples

- A 12-second camera reveal spends 5 seconds staring at a wall, then reveals a room and an effect. If the wall contributes nothing, remove or redesign the lead-in; retain enough reveal and settling time. If the entire movement lacks a focal point, recapture rather than trimming indiscriminately.
- A montage of six attractive but nearly identical 3-second orbit shots feels repetitive. Remove redundant angles, add a meaningful action or contrasting framing, and let the strongest image develop. Cutting all six to 1.5 seconds increases activity, not necessarily engagement.
- A two-second effect comparison changes before the viewer sees the difference. Extend the matched comparison, reduce surrounding clutter or add a precise label. Shorter clips would make the problem worse.
- A lightsaber exchange cuts before impact and resumes after the opponent reacts. Rebuild the action using longer coverage or a correctly matched cut on action. Music cannot substitute for the missing visual event.

These are illustrative examples, not observations of current KotOR.js footage.
