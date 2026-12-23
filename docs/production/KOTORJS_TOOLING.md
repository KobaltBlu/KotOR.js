# KotOR.js tooling for the production guides

The role guides in this folder are deliberately tool-agnostic. This page says what KotOR.js actually has for each role, so a plan is built on real controls. The engine reference is [../machinima.md](../machinima.md). Where the two disagree, the code and that reference win.

## House rules (from the project owner)

These are hard constraints in every brief:

- **Retail accuracy first.**
  - Weather, effects and behaviour match the original game.
  - A rendering bug seen while filming gets fixed in the engine, checked against the retail binaries. It is never hidden with framing.
- **Honest footage:**
  - no AI upscaling
  - no touch HUD
  - no Forge (the editor app) in shot
- **Health:** the party is at full health unless the shot is about injury. Poison is fine in combat.
- **Enhanced vs original:**
  - "Enhanced" shots use the real renderer options (`KotOR.ALL_ENHANCED` or a subset).
  - "Original" shots use the game's defaults.
  - A comparison changes nothing but the graphics state.
- **Keep every take:**
  - Every take is uploaded to the project's Drive folder as soon as it is made: preferred takes, alternates and rejects.
  - Takes are never overwritten; a re-take gets a new name.
- **Game UI:** UI stays in the canvas. A shot that shows play shows the real HUD.

## Director → what can be staged

| Need | KotOR.js control |
|---|---|
| Location | `travel(sequence)` / `loadPreset(name, {travel:true})`, or load a save at the right moment (`KotOR.SaveGame.saves[i].load()`, with `ModuleLoadCoordinator.skipAutoSave = true`) |
| Subject placement | `mark` (PC position, facing, chase-camera facing, `equip` props); `move` / `walkTo` / `face` clips on the track of any tag (`tag#n` for duplicates) |
| Action | `attack`, `cast` (spells.2da row, no Force cost), `use` (doors, placeables), `anim`, `flourish`, `script`, `conversation` clips on an actor's track |
| Time | `speed` clip on an effects track (world only; the camera stays real time) |
| Repeatability | A sequence's own shots and scripted clips repeat exactly; AI combat does not. Plan combat as single played takes (shots with `camera: "game"`), not matched pairs |
| Scouting | `evaluate_script` to read positions, tags and hostiles; `scrub(t)` + screenshot to check framing before recording |

Before committing to a plan, scout with real reads and screenshots, not coordinates from memory. Cutscene cameras take over `camera: "game"` shots, so pick saves where no conversation fires (or set `skipConversations`).

## Camera operator → how shots are made and checked

- **Paths:**
  - A shot's `keys` interpolate with centripetal Catmull-Rom, eased per key segment.
  - Per-key `inOut` easing on interior keys causes the slow-and-surge the guide warns about. For a single sweep, build it with `MachinimaShots` (`dolly`, `orbit`, `crane`, `flyThrough`), which ease the move as a whole.
- **Look:**
  - `look.tag` aims 1.5 m above the object's origin.
  - Quaternion keys slerp.
  - A shot's `aim` keeps the camera on an object for the whole shot.
  - A shot's `transition` dissolves, dips, wipes or pushes in from the shot before, with both cameras live. It is drawn into the take, so leave it out of takes that will be cut together in an edit.
- **Output:**
  - `options.resolution: [3840, 2160]` with `frameStep: true` renders every frame at exactly 1/fps of game time, encoded as VP9 IVF.
  - This is **frame-stepped footage**: smooth at 4K with everything on, but slower than real time to make.
  - The game's sound is rendered in step with the frames and saved beside the IVF as a WAV that starts on the first frame, so effects, voices, ambience and music line up with the picture.
  - Never present it as a real-time performance demonstration. Disclose it if a viewer could take it as one.
- **Validate takes:** a contact sheet (sampled frames) checks composition. For motion and timing, inspect consecutive frames around the key action and cut points, and confirm 3840×2160 with `ffprobe`. A still does not prove smooth motion.
- **Cursor:** takes don't draw the cursor (`options.cursor`), but it still acts. Park it mid-screen on an empty spot, never off-screen: within 2% of the left or right edge it turns the camera, as in retail, and the chase/combat camera spins for the whole take.
- **Combat camera:** played fights use the retail combat camera, which re-aims at each new attack target. For a steady fight, use a shot of your own on a slow orbit or dolly.
- **Handles:** record roughly 1–3 s before and after the action. Played takes start on "go", so give the action at least 0.2–0.5 s before the first clip.
- **Known engine traps found while filming:**
  - Saved games restore a lightsaber already lit.
  - Cutscene cameras hijack game-camera takes.
  - The chargen and menus render at native pixel size at 4K, as retail does, so crop them in the edit.
  - Room effects only run while their room is visible.

## Editor → how the cut is built

- **Takes:**
  - Takes are logged by ID (`NN-place-subject[-A|-B]`); the raw IVFs live under the project's `raw/` folder.
  - A/B (Original/Enhanced) passes of a scripted track match frame for frame. That is what makes the before/after wipes truthful.
- **The cut:** it is a reproducible Python recipe (FFmpeg filter graphs) that lists each source in/out, captions, and the music bed. Re-render from the raw sources; don't re-encode exports.
- **Titles and watermark:** the studio draws both into the take (an overlay track; see `docs/machinima.md`). Leave them out of a take that will be cut with others, and add them once in the edit instead.
- **Titles:** location lower-thirds must be readable over both halves of a before/after, from the start of the shot.
- **Music:** the bed is the game's own audio (currently the credits theme). Using it in KotOR.js footage is fair use, so it needs no licensing check.
- **Sound:**
  - Each frame-stepped take has its own engine sound (the WAV beside the IVF): hits, blaster fire, saber hums, voices, ambience, area music and reverb, all in sync.
  - Mux each take's WAV with its IVF before trimming. A take's audio and video cut together, so J/L cuts and sound-led cut points work.
  - Area and battle music arrive in each take mid-track. Duck or cut them under a music bed, rather than letting the track restart at every cut. A `gameSound` clip in the sequence (`"music": 0`) leaves it out of the take altogether.
  - Sound is heard from the camera, facing the way it faces. The echo stays that of the room the character is in; a `roomEcho` clip changes it where the camera goes to another room.
  - The studio can also lay music, effects and voice lines from the game under a take (a sound track; see `docs/machinima.md`). For a take that will be cut with others, add the music bed in the edit instead.

## Reviewer → what can actually be checked here

- **Can do:** frame-accurate stills, contact sheets, dense frame runs around cuts, `ffprobe` / `ffmpeg -f null` decode checks, scene and black-frame detection, and loudness measurement.
- **Can't do:**
  - Watch at normal speed, or listen.
  - So pacing and audio findings are hypotheses from frames and timing data.
  - Say so in every review, and ask the owner to watch before calling a cut final.
- **Format:** use the QC finding format in [QUALITY_REVIEW.md](QUALITY_REVIEW.md) (timecode range, observation, cause, owner, fix, acceptance).

## Applying the pacing guide to owner feedback

"Pacing is slow" and "tighten it" are not instructions to shorten every shot (see [PACING_AND_REVISION.md](PACING_AND_REVISION.md)). Before re-cutting:

1. Keep the current export as the baseline.
2. Mark the ranges where the cut stalls.
3. Name the cause for each one: a repeated beat, a dead tail, a weak shot, or no new information.

Then make the smallest change that fixes that cause. Sometimes that means recording a stronger take rather than trimming.
