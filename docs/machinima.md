# Machinima

Scripted camera tracks played over the live game, for recording promotional footage. A track is a set of timed camera keys plus cues: creature moves and animations, slow motion, fades, letterbox, and look-at-a-creature. Takes start after a countdown so the player can begin moving in time with the camera. Each take is either recorded straight from the game canvas to WebM, or only counted down and played so OBS can record it.

The engine side is `src/engine/machinima/`, exposed as **`KotOR.Machinima`**. The panel is `src/apps/game/components/machinima/`.

For how to direct, shoot, edit and review footage with these tools, see the production guides in [production/](production/README.md), starting with [production/KOTORJS_TOOLING.md](production/KOTORJS_TOOLING.md).

## The panel

- **Ctrl+Shift+M** shows or hides it, or open the game with `?machinima=1`.
- While it is open:
  - **F9** records
  - **Shift+F9** previews from the playhead (from the start when the playhead is at the end). A cue exactly on the playhead fires; earlier ones do not.
  - **Esc** stops, or with nothing running, leaves the fly camera
  - **K** adds a key from the current view at the playhead. With the playhead on the last key it goes **After** seconds later; on another key it replaces that key's view (easing and roll kept). The playhead moves to the new key.
  - **Delete** removes the selected key or cue
  - **[** and **]** jump to the previous or next key and hold the camera there
  - **Ctrl+Z** undoes a track edit, **Ctrl+Y** (or Ctrl+Shift+Z) redoes it. A drag or slider undoes as one step, and opening or starting a track clears the history.
  - These editing keys do nothing while typing in a field or while a take or preview runs.
- The **Player / Fly / Track** switch in the transport bar says who has the camera:
  - **Player** is the game's chase camera, following your character.
  - **Fly** frames shots: W/A/S/D move, E/Q go up and down, hold the right mouse button to look, the arrows pan and tilt, Shift is fast, Alt is slow, and the mouse wheel sets the flying speed. A card over the game view lists these and shows the speed; it can be collapsed. The speed is kept for next time.
  - **Track** holds the camera on the track at the playhead. Fly from Track starts where the track camera was.
- **F8** (engine) also toggles the fly camera. Fly to a spot, then click **Add key from view**. The **Then** setting under it either keeps you flying for the next key or hands the camera back to your character.
- **Naming:** click the track name in the transport bar to rename it (Enter keeps it, Esc goes back). Saving a track that is still "Untitled" asks for a name first. In the library's Saved list, the pencil (or a double-click) renames a saved track. Renaming a saved track never leaves a copy under the old name; saving under a name another saved track already has asks before replacing it.
- **Cues** are added under **New cue** in the Shot tab: pick a type and press **Add at**, and the cue lands at the playhead, set up for your character where it stands. Click a cue on the timeline to edit it:
  - Each type has its own form: the object's tag (suggested from the area: `pc`, `party1`, then creatures, doors and placeables), points with a **Character's spot** button, the animation by name, fade colour, bar shape, and so on.
  - The play button runs the cue now, to try it.
  - A cue that cannot play yet (a Use cue with no door, a Script cue with no script) is drawn dashed red on the timeline, and its form says what is missing.
  - Edits undo like any other track edit.
- The **Map** (the map button in the transport bar) shows the track from above:
  - the walkable floor
  - the camera path, dashed where it cuts
  - each key with where it looks
  - the camera at the playhead (blue) and the camera on screen now (green)
  - the party, with the controlled character in white
  Click a key to hold the camera on it, or drag it to move it; its height stays. Drag the white handle at the tip of the selected key's view to turn it; its tilt and roll stay, and a key aimed at an object can't be turned. The game view follows while you drag. The wheel zooms, dragging pans and a double-click fits the view. A drag undoes as one step.
- Every room is drawn while flying, not just the ones the player's room can see, so the fly camera can leave the player behind.
- **Set mark here** stores where the player character stands and which way the chase camera faces. Every take puts the character back on that mark before the countdown.
- During a take the panel shrinks to a strip. In OBS mode it hides completely.
- The countdown number and beeps are HTML and WebAudio, so they never end up in a built-in recording.

**Controls during a take:** W/A/S/D stay relative to the hidden chase camera, the same as when the character was lined up on the mark. The scripted camera does not change which way "forward" is.

## Track format (JSON)

World units are metres with Z up. Times are seconds from the start of the take, after the countdown. Angles are degrees unless marked radians.

```jsonc
{
  "version": 1,
  "name": "Dantooine flyover",
  "description": "What the shot shows",  // optional, shown in the panel
  "module": "danm14aa",              // optional; travel() / "Go there" loads it
  "graphics": { "waterReflections": 1, "toneMapping": 2 },  // optional, for the take only
  "camera": "track",                 // or "game": the game's own camera films it (see below)
  "interp": "catmullrom",            // or "linear"
  "duration": 12,                    // optional; default = last key / cue time
  "mark": { "pos": [x, y, z], "facing": 1.57, "cameraFacing": 0.0,   // radians
            "equip": { "rightHand": "g_w_lghtsbr01", "leftHand": null } },  // optional props
  "options": { "hideHud": true, "countdown": 5, "fps": 60, "tail": 0.5 },
  "cameraKeys": [
    { "t": 0, "pos": [x, y, z], "look": { "tag": "pc", "offset": [0, 0, 0.2] }, "fov": 45, "ease": "inOut" },
    { "t": 4, "pos": [x, y, z], "look": { "point": [x, y, z] }, "fov": 55, "roll": 5 },
    { "t": 8, "pos": [x, y, z], "look": { "quat": [x, y, z, w] } }
  ],
  "cues": [
    { "t": 0,   "type": "letterbox", "aspect": 2.39, "duration": 1 },
    { "t": 1,   "type": "walkTo", "tag": "n_bastila", "pos": [x, y, z], "run": false },
    { "t": 2,   "type": "anim", "tag": "n_bastila", "anim": 10, "speed": 1, "duration": 2 },
    { "t": 2.5, "type": "face", "tag": "n_bastila", "toward": "pc" },
    { "t": 2.8, "type": "flourish", "tag": "pc", "hold": 5 },
    { "t": 3,   "type": "move", "tag": "n_droid", "pos": [x, y, z], "facing": 0 },
    { "t": 5,   "type": "timeScale", "value": 0.3, "ramp": 0.5 },
    { "t": 6,   "type": "lookAtTag", "tag": "n_bastila", "offset": [0, 0, 0.2], "blend": 1 },
    { "t": 9,   "type": "lookAtTag", "tag": null, "blend": 1 },
    { "t": 11,  "type": "fade", "dir": "out", "duration": 1, "color": [0, 0, 0] },
    { "t": 12,  "type": "script", "tag": "end_comp02", "script": "k_pend_comp09" },
    { "t": 13,  "type": "cast", "tag": "pc", "spell": 25, "target": "end_sith04" },
    { "t": 14,  "type": "use", "tag": "pc", "target": "end_door05" },
    { "t": 15,  "type": "attack", "tag": "pc", "target": "end_sith2" },
    { "t": 16,  "type": "conversation", "tag": "DarthMalak", "dialog": "m40ab_c01" }
  ]
}
```

**Camera keys**
- **`look`** is one of:
  - `{point}` aims at a world point.
  - `{tag, offset?}` aims at an object by tag. `pc` (or `player`) is the controlled character. Tags aim **1.5 m above the object's origin**, and `offset` is added to that.
  - `{quat}` is a fixed rotation. Keys made by "Key from view" use this. Two quat keys in a row slerp; any other pair blends aim points.
- **`ease`** controls the move from this key to the next. It is one of `linear`, `in`, `out`, `inOut`, `smooth` or `hold`. `hold` stays on the key, so a `hold` key followed by a key at the same time as the next one gives a **cut**.
- **`fov`** is the vertical field of view in degrees (default 55). **`roll`** is in degrees.

**Cues**
- Each cue fires once, when the take reaches its time.
- `walkTo`, `move`, `anim` and `face` act on any tag, or on `pc`. When several objects share a tag, `tag#n` picks the nth one, counting from 0 (`"SithPatrol023#1"` is the second guard of a patrol pair).
- Background extras: a `move` cue at `t: 0` followed by a `walkTo` puts each walker on a start mark and sends it to an end mark. Both passes of a before/after then show the same crowd, which the module's own wandering would not.
- **`anim`** takes NWScript `ANIMATION_*` numbers, or engine ids from 10000 up. A looping animation plays for `duration` seconds (default one cycle), then the object goes back to standing. Stopping or ending a preview or take stops it at once, and a second `anim` cue on the same object replaces the first.
- **`flourish`** draws the creature's weapons with their flourish, which ignites a lightsaber. `hold` keeps them drawn for that many seconds; without it the blade powers down after the game's own short combat stance.
- **`facing`** values are radians in the engine's yaw (`rotation.z`). `face` can instead take `toward`, a point or a tag.
- **`timeScale`** is the world speed: 1 is normal, 0.3 is slow motion. The camera itself always runs in real time.
- **`letterbox`** draws bars inside the canvas, so they show in every recording. `aspect: null` removes them.
- **`script`** runs one of the game's scripts with the tagged object as its caller. **`cast`** has a creature use a Force power (a `spells.2da` row) on a tag or a point, without knowing it or spending Force points.
- **`use`** walks a creature to a door and opens it, or to a placeable and uses it, as a click on it would. **`attack`** orders an attack on a creature; combat carries on from there under the game's AI.
- **`conversation`** starts a conversation or cutscene: `dialog` (a `.dlg` resref; by default the owner's own) spoken by `tag` to `listener` (by default the player).

**Game camera (`"camera": "game"`)**
- The director leaves the camera alone: the chase camera films play, and a cutscene's own cameras film the cutscene. Use it with `"options": { "hideHud": false }` for shots that look like playing, HUD and all.
- Such a track needs no keys but needs a `duration`.
- A module that opens on a cutscene has it ended by `travel()`. Start it again on "go" with a `conversation` cue.
- Combat runs differently every take, so these shots are filmed as one pass, not a before/after pair.

**Mark**
- `equip` puts items in the character's hands when it goes to the mark, by item template (`g_w_lghtsbr01` is a blue lightsaber). `null` empties a hand, and a hand left out keeps what it holds. These are props, so any character can hold them, whatever their feats.

**Graphics**
- `graphics` turns renderer options on for the take, and for preview and scrub too. When the take ends the player's own settings come back, and options they never set are removed again.
- Names: `ambientOcclusion`, `lightCount` (3, 6, 9, or 0 for every light in reach), `contactShadows`, `volumetricFog`, `screenSpaceReflections`, `roomReflections`, `waterReflections`, `glassReflections` (0 off, 1 the nearest window, 2 up to three), `enhancedWater`, `toneMapping` (0–2), `autoExposure`, `temporalAA`, `bloom`, `lensFlares`, `grass`, `grassQuality`, `grassDistance`.
- `KotOR.ALL_ENHANCED` is the full set the presets use.

**Output resolution**
- `options.resolution` is `[width, height]` in pixels (16–8192 each), e.g. `[3840, 2160]`. Previews, scrubs and takes render at that size, and the recording comes out at that size. `null`, the default, renders at the window's size.
- The frame is fitted into the window with black bars, so the camera's aspect matches the video's. The Output tab offers Window, 720p, 1080p, 1440p, 4K and Custom.
- The HUD is laid out for the window, so in a shot that shows it, an output with a different aspect from the window squashes or stretches it.

**Frame by frame**
- `options.frameStep: true` (or `play({frameStep: true})`) records frame by frame. Once the countdown ends, the game steps exactly 1/fps per frame and draws every frame. Each frame is encoded with WebCodecs (VP9) at its exact timestamp.
- The video plays smoothly at any size, even when the game can't draw that size in real time (4K with every enhanced option on). The take itself runs slower than real time.
- The game's sound is rendered in step with the frames (`audio: false` turns it off):
  - At "go" every bus, the EAX reverb and each playing sound move onto an `OfflineAudioContext`. After each frame it renders exactly the next 1/fps of audio, then waits.
  - A sound the game starts on a tick begins on that tick's frame, up to one 128-sample render block (2.7 ms at 48 kHz) late.
  - When the take ends, everything moves back to the live context, carrying on from where it was.
  - The take's sound is a 48 kHz stereo 16-bit WAV that starts on the first frame, saved beside the IVF with the same name. Mux the two with `ffmpeg -i take.ivf -i take.wav -c:v copy -c:a aac take.mp4` (or keep them apart in the edit).
  - Movies (Bink) are captured too, whether one is already playing at "go" or starts during the take. The movie keeps to the take's clock, and the take waits for the movie decoder, so no movie frame or sound is dropped.
- The file is IVF. Browsers can't play it, but VLC and ffmpeg can (`ffmpeg -i take.ivf -c:v libx264 take.mp4`).
- `play({resolution})` overrides the track's output size for one take.

**Speed blur**
- The Force Speed / swoop speed blur is off during previews and takes, because its accumulation smears every recorded frame. `options.speedBlur: true` keeps it.

**Cursor**
- The mouse cursor is not drawn during previews and takes; `options.cursor: true` draws it.
- Hidden, it still counts: it picks what it is over, and within 2% of the screen's left or right edge it turns the chase and combat camera, as in retail. A cursor parked off-screen turns the camera for the whole take. Leave it mid-screen (an empty spot, not over a creature).

When a take ends, the time scale, HUD, letterbox and output size go back to how they were before it. A screen faded out by a cue fades back in.

## Console / devtools API (`KotOR.Machinima`)

| Call | Does |
|---|---|
| `create(name)` | New empty track |
| `load(trackOrJson)` | Validate and load. Throws with every problem listed |
| `edit(t => { ... })` | Change the loaded track in place |
| `keyFromView(t?, ease?)` | Add a key from the current camera |
| `addKeyAtPlayhead(gap?)` | Add a key from the current camera at the playhead (as **K** does); returns `{ key, replaced }` |
| `setMarkFromPlayer()` / `placeOnMark()` | Store or restore the start mark |
| `addCue(type, t?)` | Add a cue at a time (default the playhead), set up for the controlled character. Returns its index |
| `runCue(cue)` | Run one cue now |
| `sceneTags()` / `playerSpot()` | Tags a cue can name in this area, and where the controlled character stands |
| `preview({from?, cues?, hideHud?})` | Play now with no countdown or recording. Resolves at the end |
| `scrub(t)` / `release()` | Hold the camera at a time / give it back |
| `cameraMode` / `setCameraMode('player'\|'fly'\|'track', t?)` | Who has the camera, and hand it over. Returns `false` while a take or preview runs, outside the open world, or for Track with no keys |
| `undo()` / `redo()` | Step track edits back or forward; `status()` has `canUndo` / `canRedo`. `edit(fn, group)` merges edits in the same group made within a moment of each other |
| `flySpeed` | The fly camera's base speed in metres a second (read or set) |
| `planFloor()` / `planPlayhead(t?)` / `planView()` / `planParty()` | The map's data: walkable floor triangles, and the playhead camera, screen camera and party seen from above |
| `play({mode:'builtin'\|'external', record?, countdown?, audio?, placeOnMark?})` | Countdown, then the take. Resolves with the recorded take (or `null`) |
| `stop()` | Abort. A recording in progress is kept as an `-aborted` take |
| `save()` / `list()` / `open(name)` / `remove(name)` | Saved tracks, kept in IndexedDB (`machinima_tracks`) |
| `rename(from, to)` / `renameTrack(name)` / `savedName` | Rename a saved track (the loaded one follows), name the loaded track (renaming its saved copy too), and the name it was last opened or saved under |
| `exportJson()` / `importJson(json)` | JSON in and out |
| `takes`, `download(take?)`, `discardTake(id)` | Recorded takes (Blob, object URL, seconds) |
| `presets()` / `loadPreset(name, {travel?})` | Built-in tracks for this game. `travel` goes to the preset's module first |
| `travel(track?)` | Load the track's module if it isn't the current one, end any entry conversation, then put the PC on the mark. Autosaves stay off from then on (module entry, scripts, a cutscene loading the next module) until a save is loaded |
| `status()`, `onChange(cb)` | State: `idle`, `countdown`, `playing`, `preview` or `scrub` |
| `findObject(tag)`, `resolveTag(tag)` | Look up an object, or its aim point |

## Presets

The panel's **Presets** list holds built-in tracks that show off the renderer (`src/engine/machinima/presets.ts`). **Go there** takes you to the preset's module and stands the character on the mark. Then press **F9** to record.

Each preset's `description` says what it shows; the panel lists them with their location and tags. Most are slow dollies built for a before/after wipe. Three are played shots (`camera: "game"`, HUD up):

| Preset | Module | Notes |
|---|---|---|
| Endar Spire firefight | `end_m01aa` | Load a save in the corridor before `end_door05` (the PC and Trask, two Sith behind it). No mark: the take opens the door and the party fights |
| Taris upper city run | `tar_m02ab` | The party runs down the south side of the street, clear of the conversation triggers |
| Leviathan bridge cutscene | `stunt_03a` | Malak orders Taris destroyed. `travel()` ends the opening cutscene; a `conversation` cue starts it again on "go" |

Travel needs a loaded game. The party comes along, as on any module change.

## Shot builders (`KotOR.MachinimaShots`)

These are pure functions that return `{duration, keys}`. Angles are compass degrees around Z (0 = +X, 90 = +Y). `look` is a point, or any key `look`.

| Call | Shot |
|---|---|
| `dolly({from, to, look, lookEnd?, duration, fov?, fovEnd?, ease?, roll?, rollEnd?})` | Straight move |
| `orbit({center, radius, radiusEnd?, height, heightEnd?, fromDeg, sweepDeg, duration, look?, lookHeight?, fov?, fovEnd?, ease?})` | Arc around a point |
| `crane({from, rise, travel?, look, lookEnd?, duration, fov?, fovEnd?})` | Rise, with optional drift |
| `dollyZoom({subject, deg, fromDistance, toDistance, frameHeight, height?, duration, steps?})` | Vertigo: the FOV changes but the subject keeps its size |
| `flyThrough({path, duration, look?, fov?, bank?})` | Spline through points, looking ahead and banking into turns |
| `hold({pos, look, duration, fov?, drift?})` | Still shot, with optional drift |
| `sequence(...shots)` | Hard cuts between shots |
| `buildTrack({name, description?, module?, mark?, shot, cues?, graphics?, options?})` | A Catmull-Rom track from a shot |
| `around(center, deg, distance, z)`, `fovFor(frameHeight, distance)` | Helpers |

```js
const S = KotOR.MachinimaShots, P = [76, 96, 0];
KotOR.Machinima.load(S.buildTrack({ name: 'test', graphics: KotOR.ALL_ENHANCED, mark: { pos: P, facing: 0 },
  shot: S.sequence(
    S.dollyZoom({ subject: [76, 96, 1.45], deg: 180, fromDistance: 2.6, toDistance: 14, frameHeight: 1.6, duration: 6 }),
    S.orbit({ center: P, radius: 10, height: 6, fromDeg: 180, sweepDeg: 180, duration: 10, look: { tag: 'pc' } })) }));
```

`KotOR.Maths` holds the math classes (`Vector3`, `Quaternion`, …) for console work.

## Building a track from devtools (Claude workflow)

1. Open the game, load a save, then call `KotOR.GpuAreaView.enable()`. It is usually already on.
2. Read the scene with `evaluate_script`:
   ```js
   const pc = KotOR.GameState.PartyManager.getCurrentPlayer();
   ({ pc: pc.position.toArray(), facing: pc.rotation.z, area: KotOR.GameState.module.filename,
      cam: KotOR.GameState.currentCamera.position.toArray(),
      npcs: KotOR.GameState.module.area.creatures.map(c => ({ tag: c.getTag?.() ?? c.tag, pos: c.position.toArray() })) })
   ```
3. Build the track around those positions. Keep the camera 2–8 m from its subject and 1–3 m above the walkmesh. Then:
   ```js
   KotOR.Machinima.load(track); KotOR.Machinima.setMarkFromPlayer(); await KotOR.Machinima.preview();
   ```
   Take screenshots partway through (`scrub(t)`, screenshot, `release()`) to check framing.
4. `await KotOR.Machinima.save()`. Then tell the user the track name: they position the character and press **F9** when ready.
