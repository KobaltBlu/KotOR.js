# Machinima

Scripted camera tracks played over the live game, for recording promotional footage. A track is a row of camera shots plus cues: creature moves and animations, slow motion, fades, letterbox, and look-at-a-creature. Takes start after a countdown so the player can begin moving in time with the camera. Each take is either recorded straight from the game canvas to WebM, or only counted down and played so OBS can record it.

The engine side is `src/engine/machinima/`, exposed as **`KotOR.Machinima`**. The panel is `src/apps/game/components/machinima/`.

For how to direct, shoot, edit and review footage with these tools, see the production guides in [production/](production/README.md), starting with [production/KOTORJS_TOOLING.md](production/KOTORJS_TOOLING.md).

## The panel

- **Ctrl+Shift+M** shows or hides it, or open the game with `?machinima=1`.
- While it is open:
  - **F9** records
  - **Shift+F9** previews from the playhead (from the start, or the in point, when the playhead is at the end or outside the in and out points). A cue exactly on the playhead fires. Earlier ones do not, but the bars, fade, speed and aim they would have left are put on.
  - **Esc** stops, or with nothing running, leaves the fly camera
  - **N** adds a shot of the current view: 3 seconds long, after the selected shot, or at the end when none is selected
  - **K** adds a key from the current view at the playhead. On a shot's last key it goes at the end of the shot, so two keys in a row make a move that fills it; on another key it replaces that key's view (easing and roll kept). The playhead moves to the new key.
  - **Delete** removes what is selected
  - **Ctrl+D** duplicates what is selected (not a single key)
  - **Ctrl+C**, **Ctrl+X** and **Ctrl+V** copy, cut and paste shots, keys and cues, also into another track. Shots go after the selected one, or at the cut nearest to the playhead. A shot that was cut brings back the cues during it, and a copied one is only the camera, as with Duplicate; keys and cues go at the playhead with their spacing. Keys that do not fit in the shot there are left out, and a cast member a pasted cue names comes along.
  - **Ctrl+A** selects all keys and cues, or all shots when a shot is selected
  - **I** and **O** set the in and out points at the playhead, **Shift+I** and **Shift+O** go to them, and **Ctrl+Shift+X** clears them
  - **Ctrl+K** splits the shot at the playhead
  - **[** and **]** jump to the previous or next key and hold the camera there
  - **Ctrl+Z** undoes a track edit, **Ctrl+Y** (or Ctrl+Shift+Z) redoes it. A drag or slider undoes as one step, and opening or starting a track clears the history.
  - These editing keys do nothing while typing in a field or while a take or preview runs.
- The **Player / Fly / Track** switch in the transport bar says who has the camera:
  - **Player** is the game's chase camera, following your character.
  - **Fly** frames shots: W/A/S/D move, E/Q go up and down, hold the right mouse button to look, the arrows pan and tilt, Shift is fast, Alt is slow, and the mouse wheel sets the flying speed. A card over the game view lists these and shows the speed; it can be collapsed. The speed is kept for next time.
  - **Track** holds the camera on the track at the playhead. Fly from Track starts where the track camera was.
- **F8** (engine) also toggles the fly camera. Fly to a spot, then press **Shot** (N). Under **Add > Camera options** you choose whether that keeps you flying for the next one or hands the camera back to your character.
- The **inspector** shows the settings of whatever is selected on the timeline, and only those. With nothing selected it shows the track's own settings; click an empty part of the timeline, or **Track settings**, to get back to them.
- **Shots** play end to end, with no gaps, and the take ends with the last one:
  - A shot needs only one key: the camera holds that view for the shot's length. More keys make it move; it holds still before the first and after the last.
  - Click a shot to select it. The inspector has its **name**, its **length**, and how its movement eases.
  - Changing a shot's length, or adding or deleting one, moves the later shots and the cues there. Cues on a locked lane stay put. Making a shot shorter keeps the cues of the part cut off, just before its new end; the camera move past the end comes back if it is made longer again.
  - **Split** makes two shots that together play exactly as the one did. **Duplicate** copies the camera, not the cues. **Delete** takes the cues during the shot with it, except when it is the only shot.
- **Add**, beside Record, adds a shot, a key, a cue or an actor; keys and cues go at the playhead. A **right click** on the timeline does the same at the time you clicked, and on a shot, key, cue or lane name it lists what can be done with it. The menus work from the keyboard too (the menu key or Shift+F10, then the arrows, Enter and Esc).
- **Capture settings** (the gear beside Record) sets the size, frame rate, countdown and sound. Finished takes are in the Library under **Takes**.
- **Naming:** click the track name in the transport bar to rename it (Enter keeps it, Esc goes back). Saving a track that is still "Untitled" asks for a name first. In the library's Saved list, the pencil (or a double-click) renames a saved track. Renaming a saved track never leaves a copy under the old name; saving under a name another saved track already has asks before replacing it.
- The **timeline** has the camera on top, then a lane for each actor with cues, and lanes for the camera's aim and focus, the picture (speed, fade, bars, filters) and the scene (scripts, conversations):
  - An actor's lane is named after the character; hover it for the tag. Cues that would cover each other drop to a second row.
  - Drag a **key** or **cue** to retime it. A key stays inside its shot.
  - Drag the **ruler** to move the playhead, or click an empty part of a lane.
  - **Select several** keys and cues by dragging a box from an empty part of a lane, or with **Ctrl** or **Shift** and a click (shots too, but not together with keys and cues). Drag one of them to move them all; they stop together at the first one that can go no further. Delete, copy and the right-click menu work on all of them. Cues on locked lanes are left alone.
  - Drag a **shot** to put it somewhere else in the order; a blue line shows where. A click on it moves the playhead.
  - Drag the **end of a shot** to change its length, or its **start** to cut off its beginning. The game view shows the picture at the edge as you drag. What was cut off comes back if you drag out again.
  - Drag the **end of a cue** to change how long it lasts. Animations, fades, bars, filters, focus pulls, speed changes and aims are drawn at their real length; the solid part is the length when a cue's name is wider than that. An animation dragged to its own length plays once again.
  - The cues during a shot go along with it when it is moved or trimmed, except on locked lanes. Hold **Alt** to change only the camera.
  - Drags **snap** to the playhead, cuts, keys, and the starts and ends of cues; the line turns amber when they do. The magnet beside the zoom buttons turns it off, and **Ctrl** while dragging does the other.
  - **In and out points** set the part that previews and takes play, for trying or re-recording one part of a track. Set them with I and O, from a right click on the ruler, or around a shot or selection from its menu. Drag their handles on the ruler to move them; what is outside is dimmed. They are saved with the track.
  - Ctrl and the wheel, or **+** and **-**, zoom in and out; **Fit** shows the whole track. It scrolls both ways, and dragging near a side scrolls it.
  - Drag the dock's top edge to make room for more lanes. The height is kept for next time.
  - The eye on a lane mutes it: takes and previews skip its cues, and nothing else moves. The padlock locks it, so its cues cannot be changed by accident.
  - Drag a lane by its name to reorder it (or Alt and the up and down arrows).
  - A track filmed by the game's camera, or with no keys yet, has a playhead too. It only sets the time and leaves the camera alone.
- The **cast** gives names to the objects a track uses:
  - Click an actor's lane name to open it in the inspector. **Name** adds it to the cast, and every cue, target and camera aim that used its tag follows. **Played by** gives the part to another object, in one place.
  - **Add actor**, under the lanes, adds a named part before it has any cues.
  - **Remove from cast** keeps the cues; they use the object's tag again.
- **Cues** are added from the **Add** menu, or by right-clicking a lane where the cue should start. A new cue is set up for that actor where it stands. Click a cue on the timeline to edit it, or right-click it to run, duplicate (Ctrl+D) or delete it:
  - Each type has its own form: the object's tag (suggested from the area: `pc`, `party1`, then creatures, doors and placeables), points with a **Character's spot** button, the animation by name, fade colour, bar shape, and so on.
  - The play button runs the cue now, to try it.
  - A cue that cannot play yet (a Use cue with no door, a Script cue with no script) is drawn dashed red on the timeline, and its form says what is missing.
  - Edits undo like any other track edit.
- **Focus**, in the track settings, keeps one thing sharp and softens the rest, like a camera lens:
  - **Object** stays sharp wherever it and the camera go. **Distance** is fixed, in metres ahead of the camera.
  - **Blur** is how soft everything else goes, and **Sharp depth** is how much depth around the focus stays sharp.
  - A **Focus** cue pulls to something else during the take, or back to the track's own.
  - **Show while editing** shows it in the game view while the studio is open. Previews and takes always show it.
- **Filter**, in the track settings, changes how the whole take looks:
  - **Look** is a ready-made style (black and white, sepia, hologram and so on). **Game effect** is one of the game's own screen effects. They can be used together, and **Strength** scales both.
  - **Advanced** has a slider for each part of the look.
  - A **Filter** cue eases to another filter during the take, or back to the track's own.
  - **Show while editing** shows the filter in the game view while the studio is open. Previews always show it.
  - **Record clean** leaves the filter out of takes, for adding one later in a video editor.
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
  "range": { "in": 2, "out": 6 },    // optional: previews and takes play only this part
  "duration": 12,                    // only for a "game" camera track; others are as long as their shots
  "mark": { "pos": [x, y, z], "facing": 1.57, "cameraFacing": 0.0,   // radians
            "equip": { "rightHand": "g_w_lghtsbr01", "leftHand": null } },  // optional props
  "filter": { "preset": "fadedFilm", "amount": 0.8 },         // optional: how the picture looks
  "focus": { "tag": "pc", "amount": 0.5, "range": 1.5 },      // optional: what the camera keeps sharp
  "options": { "hideHud": true, "countdown": 5, "fps": 60, "tail": 0.5 },
  "shots": [{ "length": 4, "name": "Opening" }, { "length": 3 }],  // optional (see below)
  "cameraKeys": [
    { "t": 0, "shot": 0, "pos": [x, y, z], "look": { "tag": "pc", "offset": [0, 0, 0.2] }, "fov": 45, "ease": "inOut" },
    { "t": 4, "shot": 0, "pos": [x, y, z], "look": { "point": [x, y, z] }, "fov": 55, "roll": 5 },
    { "t": 4, "shot": 1, "pos": [x, y, z], "look": { "quat": [x, y, z, w] } }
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
    { "t": 16,  "type": "conversation", "tag": "DarthMalak", "dialog": "m40ab_c01" },
    { "t": 17,  "type": "attack", "tag": "@Door guard", "target": "pc" },
    { "t": 18,  "type": "filter", "filter": { "effect": "security_camera" }, "duration": 0.5 },
    { "t": 20,  "type": "filter", "filter": null },
    { "t": 21,  "type": "focus", "focus": { "tag": "n_bastila" }, "duration": 1.5 },
    { "t": 24,  "type": "focus", "focus": null }
  ],
  "actors": [{ "name": "Door guard", "tag": "SithPatrol023#1" }],     // optional: the cast
  "lanes": [{ "id": "actor:@door guard", "muted": true }]             // optional: lanes changed in the timeline
}
```

**Shots**
- `shots` play in order from the start, each for `length` seconds. A key's `shot` is the shot it is in, from 0; its `t` is still seconds from the start of the take.
- A key outside its shot's time is trimmed: it does not show, but still shapes the move.
- Both can be left out. A track with no `shots` gets them when it is loaded, with the same timing and movement: a new shot starts where two keys share a time, and the last one runs to `duration` (or the last key or cue). A key with no `shot` goes in the one at its time.

**Camera keys**
- **`look`** is one of:
  - `{point}` aims at a world point.
  - `{tag, offset?}` aims at an object by tag. `pc` (or `player`) is the controlled character. Tags aim **1.5 m above the object's origin**, and `offset` is added to that.
  - `{quat}` is a fixed rotation. Keys made by "Key from view" use this. Two quat keys in a row slerp; any other pair blends aim points.
- **`ease`** controls the move from this key to the next. It is one of `linear`, `in`, `out`, `inOut`, `smooth` or `hold`. `hold` stays on the key, then jumps to the next.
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

**Focus**
- `focus` on the track is the camera's focus for the whole take. Left out, everything is sharp. A `focus` cue pulls to another over `duration` seconds (default 1), and `null` pulls back to the track's own.
  - `tag`: an object to keep sharp, measured again every frame. Or `distance`: metres straight ahead of the camera.
  - `range`: metres of depth that stay sharp around it (default 1.5, enough for a whole person).
  - `amount`: how soft the rest goes, 0 to 1 (default 0.5). A cue with 0 makes everything sharp.
- It works on the depth of the solid scene, so glass and particles go as soft as what is behind them.
- It is part of the shot, so `options.recordClean` keeps it.
- An object that is not in the area leaves everything sharp.

**Filters**
- `filter` on the track is the look of the whole take. A `filter` cue eases to another over `duration` seconds (default 1), and `null` eases back to the track's own. All of its fields are optional:
  - `preset`: `blackAndWhite`, `sepia`, `warm`, `cool`, `fadedFilm`, `noir`, `vivid`, `bleached`, `hologram`, `nightVision` or `dream`.
  - `effect`: one of the game's own screen effects (below).
  - `amount`: the strength of all of it, 0 to 1 (default 1).
  - `adjust`: sliders in place of the preset's values. `exposure` is in stops, -2 to 2. `contrast`, `saturation`, `temperature` and `tint` go from -1 to 1. `colorize`, `fade`, `vignette`, `grain`, `blur`, `sharpen`, `scanlines` and `fringe` go from 0 to 1. 0 leaves the picture alone. `color` is the `[r, g, b]` that `colorize` paints with.
- The game's effects are the rows of its `videoeffects.2da`, named by their label without `VIDEO_EFFECT_`, so rows a mod adds work too:
  - Both games: `security_camera`, `freelook_hk47`.
  - TSL only: `clairvoyance`, `clairvoyancefull`, `forcesight`, `fury_1` to `fury_3`, `freelook_b4d4`, `freelook_senball`.
  - Two more come from the engine and work in both: `speed_blur` (the Force Speed blur) and `overbrighten`.
  - An effect the loaded game lacks is skipped, with a warning in the console.
  - `forcesight` and `overbrighten` are on or off: they switch on at an `amount` of 0.5.
- A filter's game effect replaces any the game is running, and the game's own comes back afterwards.
- Filters are drawn under the letterbox, screen fades and the HUD, so black stays black and the HUD stays readable.
- `options.recordClean: true` leaves the filter out of takes. Previews and scrubs still show it.

**Cast and lanes**
- `actors` names objects. A cue's `tag`, `target`, `toward` or `listener`, a camera key's `look.tag` and a focus's `tag`, can then be `@name`. A name that is not in `actors` is refused when the track loads. Capitals do not matter.
- Each part is looked up once, as a take or preview starts, and keeps that object to the end. A plain `tag#n` is counted again for every cue, so it can change to someone else when an object with that tag is removed.
- A part nobody plays yet, such as a creature a script brings in, is looked up when a cue needs it.
- `lanes` holds what was changed on the timeline: `muted`, `locked`, and the order, which is the order of the list. The ids are `look`, `picture`, `scene`, and `actor:` with the tag or `@name` in lower case.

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
- The frame is fitted into the window with black bars, so the camera's aspect matches the video's. The capture settings offer Window, 720p, 1080p, 1440p, 4K and Custom.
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
- The Force Speed / swoop speed blur is off during previews and takes, because its accumulation smears every recorded frame. `options.speedBlur: true` keeps it. The `speed_blur` filter turns it on as part of the look, whatever this option says.

**Cursor**
- The mouse cursor is not drawn during previews and takes; `options.cursor: true` draws it.
- Hidden, it still counts: it picks what it is over, and within 2% of the screen's left or right edge it turns the chase and combat camera, as in retail. A cursor parked off-screen turns the camera for the whole take. Leave it mid-screen (an empty spot, not over a creature).

When a take ends, the time scale, HUD, letterbox and output size go back to how they were before it. A screen faded out by a cue fades back in.

## Console / devtools API (`KotOR.Machinima`)

| Call | Does |
|---|---|
| `create(name)` | New empty track |
| `addShotFromView(after?, length?)` | Add a shot of the current view after shot `after` (default the last), 3 seconds long. Returns its index |
| `load(trackOrJson)` | Validate and load. Throws with every problem listed |
| `edit(t => { ... })` | Change the loaded track in place |
| `keyFromView(t?, ease?)` | Add a key from the current camera, in the shot at its time. The last shot grows to reach one past the end |
| `addKeyAtPlayhead(time?)` | Add a key from the current camera at the playhead (as **K** does); returns `{ key, replaced }` |
| `updateKeyFromView(index)` | Give a key the current camera's position, aim and lens |
| `setMarkFromPlayer()` / `placeOnMark()` | Store or restore the start mark |
| `addCue(type, t?, tag?)` | Add a cue at a time (default the playhead), set up for an object (default the controlled character). Returns its index |
| `runCue(cue)` | Run one cue now |
| `sceneTags()` / `playerSpot()` / `spotOf(tag)` | Tags a cue can name in this area, and where the controlled character or another object stands |
| `preview({from?, cues?, hideHud?})` | Play now with no countdown or recording. Resolves at the end |
| `scrub(t)` / `release()` | Hold the camera at a time / give it back |
| `seek(t)` | Move the playhead: as `scrub` when the track places the camera, else only the time |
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
| `gameEffects()` | The game's own screen effects a filter can use here |
| `liveFocus` | The same as `liveFilter`, for the focus |
| `liveFilter` | Show the filter at the playhead while nothing plays (the studio sets it) |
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

## Building a track from devtools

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
