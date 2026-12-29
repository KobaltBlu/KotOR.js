# Machinima

Scripted sequences played over the live game, for recording promotional footage. A sequence is built from tracks, as in a video editor: a camera track with shots, a track for each actor (moves, animations, fights, conversations), overlay tracks (titles, a watermark, black bars, solid colours, fades), effects tracks (filters, slow motion) and sound tracks (music, effects, voice lines). Takes start after a countdown so the player can begin moving in time with the camera. Each take is either recorded straight from the game canvas to WebM, or only counted down and played so OBS can record it.

The engine side is `src/engine/machinima/`, exposed as **`KotOR.Machinima`**. The panel is `src/apps/game/components/machinima/`.

For how to direct, shoot, edit and review footage with these tools, see the production guides in [production/](production/README.md), starting with [production/KOTORJS_TOOLING.md](production/KOTORJS_TOOLING.md).

## The panel

- **Ctrl+Shift+M** shows or hides it, or open the game with `?machinima=1`.
- While it is open:
  - **F9** records
  - **Shift+F9** previews from the playhead (from the start, or the in point, when the playhead is at the end or outside the in and out points). What an actor is told exactly on the playhead happens. Earlier walks, fights and conversations do not: they are played live, so they cannot be picked up halfway. Overlays, filters and speed show as they are at the playhead, and a sound that is on there plays from that point in it.
  - **Esc** stops, or with nothing running, leaves the fly camera
  - **N** adds a shot of the current view: 3 seconds long, after the selected shot, or at the end when none is selected
  - **K** adds a key from the current view at the playhead. On a shot's last key it goes at the end of the shot, so two keys in a row make a move that fills it; on another key it replaces that key's view (easing and roll kept). The playhead moves to the new key.
  - **Delete** removes what is selected
  - **Ctrl+D** duplicates what is selected (not a single key)
  - **Ctrl+C**, **Ctrl+X** and **Ctrl+V** copy, cut and paste shots, keys and clips, also into another sequence. Shots go after the selected one, or at the cut nearest to the playhead. A shot that was cut brings back the clips during it, and a copied one is only the camera, as with Duplicate; keys and clips go at the playhead with their spacing. Keys that do not fit in the shot there are left out, and an actor a pasted clip needs gets a track.
  - **Ctrl+A** selects all keys and clips, or all shots when a shot is selected
  - **I** and **O** set the in and out points at the playhead, **Shift+I** and **Shift+O** go to them, and **Ctrl+Shift+X** clears them
  - **Ctrl+K** splits the shot at the playhead, or the selected clip when the playhead is on it (not what an actor does). The halves of a sound play on with no gap
  - **[** and **]** jump to the previous or next key and hold the camera there
  - **Ctrl+Z** undoes an edit, **Ctrl+Y** (or Ctrl+Shift+Z) redoes it. A drag or slider undoes as one step, and opening or starting a sequence clears the history.
  - These editing keys do nothing while typing in a field or while a take or preview runs.
- The **Player / Fly / Sequence** switch in the transport bar says who has the camera:
  - **Player** is the game's chase camera, following your character.
  - **Fly** frames shots: W/A/S/D move, E/Q go up and down, hold the right mouse button to look, the arrows pan and tilt, Shift is fast, Alt is slow, and the mouse wheel sets the flying speed. A card over the game view lists these and shows the speed; it can be collapsed. The speed is kept for next time.
  - **Sequence** holds the camera on the sequence at the playhead. Fly from Sequence starts where its camera was. It needs a shot of your own.
- **F8** (engine) also toggles the fly camera. Fly to a spot, then press **Shot** (N). Under **Add > Camera options** you choose whether that keeps you flying for the next one or hands the camera back to your character.
- The **inspector** shows the settings of whatever is selected on the timeline, and only those. With nothing selected it shows the sequence's own settings; click an empty part of the timeline, or **Sequence settings**, to get back to them.
- **Shots** play end to end, with no gaps, and the take ends with the last one:
  - A shot needs only one key: the camera holds that view for the shot's length. More keys make it move; it holds still before the first and after the last.
  - Click a shot to select it. The inspector has its **name**, its **length**, who films it, how its movement eases, what it is aimed at and its focus.
  - **Add > Shot from a placed camera** starts a shot where one of the area's own cameras is: the fixed ones its conversations and cutscenes use, by their numbers. Pointing at one in the list shows what it sees. The shot is a copy of its position, angle and lens, so add keys to move off from there. A key can take the view of one too (right-click it, or **Placed camera** in the inspector).
  - **Filmed by: Game camera** hands the shot to the game: the chase camera follows play, and a conversation or cutscene shows with its own camera. Such shots can be mixed with your own. The keys a shot had are kept, unused.
  - **Aim** keeps the camera on someone for the whole shot. With it off, each key looks its own way: fixed, at an object, or at a point.
  - **Focus** can be the sequence's, everything sharp, or the shot's own; a key can have its own too, and the camera pulls from one to the next.
  - Changing a shot's length, or adding or deleting one, moves the later shots and the clips there. Clips on a locked track, or one that does not follow the shots, stay put. Making a shot shorter keeps the clips of the part cut off, just before its new end; the camera move past the end comes back if it is made longer again.
  - **Split** makes two shots that together play exactly as the one did. **Duplicate** copies the camera, not the clips. **Delete** takes the clips during the shot with it, except when it is the only shot.
  - A **transition** gives way from one shot to the next: **Dissolve**, **Dip to black** or **white** (or any colour), **Wipe**, **Push**, **Clock** (either way round), **Iris** (opens on the new shot or closes on the old one) or **Blur**. A wipe, clock and iris have a **Soft edge**. Right-click a cut and pick one, then drag its far edge to set how long it lasts; click it for its settings. It belongs to the shot it leads into and moves with it. It starts at the cut and the shot before carries on underneath, its camera still moving if it has keys past its end, so nothing on the timeline shifts. A shot the game films has no camera of its own to carry on with, so the view it ended on holds still underneath while everyone in it goes on moving. Between two such shots a transition shows most where the game's view changes, as from a conversation back to play; it shows in previews and takes, and is a cut when you scrub to it (a dip or blur still shows).
- **Add**, beside Record, adds a shot, a key, a clip or a track; keys and clips go at the playhead. A **right click** on the timeline does the same at the time you clicked, and on a shot, key, clip or track name it lists what can be done with it. The menus work from the keyboard too (the menu key or Shift+F10, then the arrows, Enter and Esc).
- **Capture settings** (the gear beside Record) sets the size, frame rate, countdown and sound. Finished takes are in the Library under **Takes**.
- **Naming:** click the sequence name in the transport bar to rename it (Enter keeps it, Esc goes back). Saving a sequence that is still "Untitled" asks for a name first. In the library's Saved list, the pencil (or a double-click) renames a saved sequence. Renaming a saved one never leaves a copy under the old name; saving under a name another saved sequence already has asks before replacing it.
- The **timeline** has the tracks: overlays on top (the top one is drawn last, over the others), then effects, the camera, the actors and sound.
  - **Add track** adds an overlay, effects, sound or actor track. Click a track's name for its settings: its **name**, **Mute** (takes and previews skip it), **Lock** (what is on it stays as it is) and **Follow the shots**. The eye (a speaker on a sound track) and the padlock beside the name do the first two.
  - **Follow the shots** is on for new tracks, except sound: their clips move along when a shot gets longer, shorter or moves. Turn it off for what belongs to the whole sequence, such as bars; a pin marks the track.
  - Drag a track by its name to reorder it (or Alt and the up and down arrows). There is one camera track; the others can be deleted.
  - An actor's track is named after the character; hover it for the tag. With a **name** of its own, clips and shots can point at that part whoever plays it, and **Played by** gives it to another object in one place.
  - Clips that would cover each other drop to a second row.
  - Drag a **key** or **clip** to retime it. A key stays inside its shot. A clip can also be dragged up or down to another track of its kind.
  - Drag the **ruler** to move the playhead, or click an empty part of a track.
  - **Select several** keys and clips by dragging a box from an empty part of a track, or with **Ctrl** or **Shift** and a click (shots too, but not together with keys and clips). Drag one of them to move them all; they stop together at the first one that can go no further. Delete, copy and the right-click menu work on all of them. Clips on locked tracks are left alone.
  - Drag a **shot** to put it somewhere else in the order; a blue line shows where. A click on it moves the playhead.
  - Drag the **end of a shot** to change its length, or its **start** to cut off its beginning. The game view shows the picture at the edge as you drag. What was cut off comes back if you drag out again.
  - Drag the **start or end of a clip** to change when it starts or how long it lasts. Animations are drawn at their real length; the solid part is the length when a clip's name is wider than that. An animation dragged to its own length plays once again. A clip's fades are drawn as slopes at its ends.
  - Trimming the start of a **sound** cuts into it: what is left plays when it did. It cannot be made longer than its file, unless it loops. Lay one across a cut to have it start before the picture, or carry on after it.
  - The clips during a shot go along with it when it is moved or trimmed, except on tracks that are locked or do not follow. An overlay or effect that runs past a cut stays where it is when shots are put in another order. Hold **Alt** to change only the camera.
  - Drags **snap** to the playhead, cuts, keys, and the starts and ends of clips; the line turns amber when they do. The magnet beside the zoom buttons turns it off, and **Ctrl** while dragging does the other.
  - **In and out points** set the part that previews and takes play, for trying or re-recording one part of a sequence. Set them with I and O, from a right click on the ruler, or around a shot or selection from its menu. Drag their handles on the ruler to move them; what is outside is dimmed. They are saved with the sequence.
  - Ctrl and the wheel, or **+** and **-**, zoom in and out; **Fit** shows the whole sequence. It scrolls both ways, and dragging near a side scrolls it.
  - Drag the dock's top edge to make room for more tracks. The height is kept for next time.
  - In a shot the game films the playhead only sets the time and leaves the camera alone.
- **Clips** are added from the **Add** menu, or by right-clicking a track where the clip should start. Click a clip to edit it, or right-click it to run, duplicate, fit, move or delete it:
  - Each type has its own form: points with a **Character's spot** button, the animation by name, a colour, the shape of the bars, and so on.
  - Overlays, effects and sounds have a **Length**, a **Fade in** and a **Fade out**. **Fit to shot** sets their ends to the shot's. **Fit to sequence** makes one last from start to end, also when the shots change, until you give it a start or length of its own. **Fade out to black** and **Fade in from black** in the menus are solid colours with a fade.
  - The play button runs an actor's clip now, to try it.
  - A **title** starts as one of four: a title in the middle, a lower third (a name with a line under it), a subtitle, or an end card over black. All of it can be changed after: the words, font, size, colour, shadow, where it goes, and how it lines up. **Show safe margins** draws lines to keep it inside of while the camera is held; previews and takes never have them.
  - **Movement**, on titles and images, has a **way in** and a **way out**, each with its own length: **Slide** (from or to a side of the picture), **Rise**, **Zoom**, **Type** (letter by letter, titles only) and **Wipe**. The fades go along with them; Rise and Zoom add one when there is none. **While it is up**, it can also slowly zoom or move, by **How far**.
  - An **image** shows the logo, or a PNG, WebP, JPEG or SVG of yours. Images you add stay in this browser, and the sequence only names them, so an exported sequence needs the file added again elsewhere.
  - A **sound** is picked from the game's own **Music**, **Effects** and **Voices**. Search by name, by what the game calls a piece of music, and in K1 also by the words of a voice line (TSL does not say which file a line is). The play buttons let you listen first. A new clip lasts as long as its sound, up to the end of the sequence, and shows its loudness on the timeline. It has a **Volume**, where it **starts in the file**, and **Loop**. Sounds are silent while scrubbing.
  - **Yours**, beside those, has sound files of your own: MP3, WAV, OGG, M4A or FLAC. Add them there, or drop them on the timeline where they should start. They stay in this browser and the sequence only names them. When one is missing, its clip is drawn dashed red and asks for the file again. A ten-minute track takes about 230 MB of memory while it is in use.
  - The **volume line** changes how loud a sound is along the way. Select the clip and drag the line to add a point, drag a point to move it, and double-click one to delete it; the inspector has their times and levels. Points stay on the same moment of the sound when the clip is moved, trimmed or split.
  - **Dip under voices**, on a sound, adds points that turn it down wherever a voice on the sound tracks plays over it. Do it again after adding a voice. It knows the game's voice lines; turn on **Someone speaks in it** for a recording of yours. It does not know about lines the game speaks by itself, in a conversation or a fight.
  - A **game sound** clip turns the game's own music, ambience, effects or voices down, or off, while it lasts. Use it to put a piece of music in place of the area's.
  - A **room echo** clip gives the game's effects and voices another echo while it lasts: a kind of place (a cave, a hangar), that of a room of the area, or none. By itself the game uses the room your character is in, even when the camera is in another. **Use the camera's room** takes the echo of the room the camera is in at the playhead; it does not follow the camera, so use one clip for each room of a move, and fades for the way between. **Amount** is how loud the echo is. **Room echo** in the sequence settings does the same for the whole sequence. Music and sound tracks have no echo, and none is heard while the game's sound options have it off.
- The **watermark** has a switch in the sequence settings. It puts the KotOR.js logo at the bottom right at 50% opacity for the whole sequence, on a track of its own. **Change** opens its size, place, margin, opacity and image. **Add to new sequences** starts every new sequence with it. It stays inside black bars unless you turn that off.
  - A clip that cannot play yet (a Use clip with no door, a Script clip with no script) is drawn dashed red, and its form says what is missing.
- **Focus**, in the sequence settings, keeps one thing sharp and softens the rest, like a camera lens:
  - **Object** stays sharp wherever it and the camera go. **Distance** is fixed, in metres ahead of the camera.
  - **Blur** is how soft everything else goes, and **Sharp depth** is how much depth around the focus stays sharp.
  - A shot or a key can have a focus of its own, to pull to something else during the take.
  - **Show while editing** shows it in the game view while the studio is open. Previews and takes always show it.
- **Filter**, in the sequence settings, changes how the whole take looks:
  - **Look** is a ready-made style (black and white, sepia, hologram and so on). **Game effect** is one of the game's own screen effects. They can be used together, and **Strength** scales all of it.
  - **Save look** keeps the filter as it is now under a name, to pick in any sequence. The sequence gets a copy, so changing or deleting a saved look leaves sequences made with it alone. Saved looks stay in this browser.
  - **Colour file** uses a `.cube` file (a LUT) from another video editor, with a strength of its own. It is added to this browser, and the sequence only names it, so an exported sequence needs the file added again elsewhere. Files made for a camera's flat log footage look too strong here, because the game's picture is already finished.
  - **Compare** shows the picture **Before** the filter, or a **Split** with a line to drag across the game view. **B** goes between before and after. Takes never show either.
  - **Advanced** has a slider for each part of the look.
  - A **Filter** clip on an effects track replaces it while the clip lasts, easing over the clip's fades.
  - **Show while editing** shows the filter in the game view while the studio is open. Previews always show it.
  - **Record clean** leaves the filter out of takes, for adding one later in a video editor.
- The **Map** (the map button in the transport bar) shows the sequence from above:
  - the walkable floor
  - the camera path, dashed where it cuts
  - each key with where it looks
  - the camera at the playhead (blue) and the camera on screen now (green)
  - the area's own cameras, as grey numbered squares: click one for a new shot from it, or to use it for the selected key
  - the party, with the controlled character in white
  Click a key to hold the camera on it, or drag it to move it across the floor; its height stays. The scale on its right has every key at its height, beside a person and the floor under them: drag one up or down to raise or lower the camera there (**Shift** for fine steps, or the arrow keys), or type **Z (height)** in the inspector, which also shows how far above the floor it is. Drag the white handle at the tip of the selected key's view to turn it; its tilt and roll stay, and a key aimed at an object can't be turned. The game view follows while you drag. The wheel zooms, dragging pans and a double-click fits the view. A drag undoes as one step.
- Every room is drawn while flying, not just the ones the player's room can see, so the fly camera can leave the player behind.
- **Set mark here** stores where the player character stands and which way the chase camera faces. Every take puts the character back on that mark before the countdown.
- During a take the panel shrinks to a strip. In OBS mode it hides completely.
- The countdown number and beeps are HTML and WebAudio, so they never end up in a built-in recording.

**Controls during a take:** W/A/S/D stay relative to the hidden chase camera, the same as when the character was lined up on the mark. The scripted camera does not change which way "forward" is.

## Sequence format (JSON)

World units are metres with Z up. Times are seconds from the start of the take, after the countdown, except a key's, which is from the start of its shot. Angles are degrees unless marked radians.

```jsonc
{
  "version": 2,
  "name": "Dantooine flyover",
  "description": "What the shot shows",  // optional, shown in the panel
  "module": "danm14aa",              // optional; travel() / "Go there" loads it
  "graphics": { "waterReflections": 1, "toneMapping": 2 },  // optional, for the take only
  "interp": "catmullrom",            // or "linear"
  "range": { "in": 2, "out": 6 },    // optional: previews and takes play only this part
  "mark": { "pos": [x, y, z], "facing": 1.57, "cameraFacing": 0.0,   // radians
            "equip": { "rightHand": "g_w_lghtsbr01", "leftHand": null } },  // optional props
  "filter": { "preset": "fadedFilm", "amount": 0.8 },         // optional: how the picture looks
  "focus": { "tag": "pc", "amount": 0.5, "range": 1.5 },      // optional: what the camera keeps sharp
  "echo": { "type": 8 },                                      // optional: the echo of the game's sound (left out: the character's room)
  "options": { "hideHud": true, "countdown": 5, "fps": 60, "tail": 0.5 },
  "tracks": [
    { "kind": "overlay", "follow": false, "clips": [
      { "type": "bars", "t": 0, "length": 12, "aspect": 2.39 }
    ] },
    { "kind": "overlay", "name": "Fades", "clips": [
      { "type": "solid", "t": 10, "length": 2, "fadeIn": 1, "color": [0, 0, 0] }
    ] },
    { "kind": "effects", "clips": [
      { "type": "speed", "t": 5, "length": 2, "value": 0.3, "fadeIn": 0.5, "fadeOut": 0.5 },
      { "type": "filter", "t": 8, "length": 2, "fadeIn": 0.5, "filter": { "effect": "security_camera" } }
    ] },
    { "kind": "camera", "shots": [
      { "length": 4, "name": "Opening", "keys": [
        { "t": 0, "pos": [x, y, z], "look": { "tag": "pc", "offset": [0, 0, 0.2] }, "fov": 45, "ease": "inOut" },
        { "t": 4, "pos": [x, y, z], "look": { "point": [x, y, z] }, "fov": 55, "roll": 5 }
      ] },
      { "length": 3, "transition": { "type": "dissolve", "length": 1 }, "aim": { "tag": "@Door guard" }, "focus": { "tag": "@Door guard" }, "keys": [
        { "t": 0, "pos": [x, y, z], "look": { "quat": [x, y, z, w] } }
      ] },
      { "length": 5, "camera": "game", "keys": [] }
    ] },
    { "kind": "actor", "tag": "n_bastila", "clips": [
      { "type": "walkTo", "t": 1, "pos": [x, y, z], "run": false },
      { "type": "anim", "t": 2, "anim": 10, "speed": 1, "length": 2 },
      { "type": "face", "t": 2.5, "toward": "pc" }
    ] },
    { "kind": "sound", "follow": false, "clips": [
      { "type": "sound", "t": 0, "length": 12, "sound": "mus_theme_cult", "volume": 0.8, "from": 4, "fadeOut": 2 },
      { "type": "gameSound", "t": 0, "length": 12, "music": 0, "ambience": 0.5 }
    ] },
    { "kind": "actor", "tag": "SithPatrol023#1", "name": "Door guard", "muted": true, "clips": [
      { "type": "attack", "t": 7, "target": "pc" }
    ] }
  ]
}
```

Tracks, shots, keys and clips also have an `id`. Leave it out when writing one by hand; it is given one when it is loaded.

**Tracks**
- `kind` is `overlay`, `effects`, `camera`, `actor` or `sound`. There is at most one `camera` track; the others can be there any number of times, but each actor has one track.
- `muted`, `locked` and `follow: false` are the switches of the timeline; `name` is optional.
- Overlays are drawn in the order of the list, the first one last, so it is on top. On one track they are drawn from the earliest start to the latest, bars before the rest.
- An actor's `tag` is an object in the area. `pc` (or `player`) is the controlled character. When several share a tag, `tag#n` picks the nth one, counting from 0 (`"SithPatrol023#1"` is the second guard of a patrol pair).
- An actor with a `name` can be pointed at as `@name`, in a clip's `target`, `toward` or `listener`, a camera's aim, and a focus. A name no track has is refused when the sequence loads. Capitals do not matter.
- Each named part is looked up once, as a take or preview starts, and keeps that object to the end. A plain `tag#n` is counted again for every clip, so it can change to someone else when an object with that tag is removed. A part nobody plays yet, such as a creature a script brings in, is looked up when a clip needs it.

**Shots**
- They play in order from the start, each for `length` seconds.
- `aim` keeps the camera on an object for the whole shot, whatever its keys' `look` says. `focus` is the shot's own focus; `null` keeps everything sharp, and left out it is the sequence's.
- `transition` is how the shot before gives way to this one, starting where this one does: `{ "type": "dissolve", "length": 1 }`. Left out, it is a cut. `type` is `dissolve`, `dip` (through `color`, RGB 0-1, default black), `wipe`, `push`, `clock`, `iris` or `blur`; `reverse` turns a clock anticlockwise and makes an iris close on the old shot; `softness` is how soft the edge of a wipe, clock or iris is (0 to 1, default 0.02); `from` is the side a wipe or push brings the new shot in from (`left`, `right`, `top` or `bottom`; by default a wipe comes from the left and a push from the right). It lasts no longer than its shot. The filter, overlays and HUD go over both shots.
- `camera: "game"` leaves the camera alone: the chase camera films play, and a cutscene's own cameras film the cutscene. Use it with `"options": { "hideHud": false }` for shots that look like playing, HUD and all.
  - A module that opens on a cutscene has it ended by `travel()`. Start it again on "go" with a `conversation` clip.
  - Combat runs differently every take, so these shots are filmed as one pass, not a before/after pair.

**Camera keys**
- **`t`** is from the start of the shot. A key past the shot's end is trimmed: it does not show, but still shapes the move.
- **`look`** is one of:
  - `{point}` aims at a world point.
  - `{tag, offset?}` aims at an object by tag. Tags aim **1.5 m above the object's origin**, and `offset` is added to that.
  - `{quat}` is a fixed rotation. Keys made by "Key from view" use this. Two quat keys in a row slerp; any other pair blends aim points.
- **`ease`** controls the move from this key to the next. It is one of `linear`, `in`, `out`, `inOut`, `smooth` or `hold`. `hold` stays on the key, then jumps to the next.
- **`fov`** is the vertical field of view in degrees (default 55). **`roll`** is in degrees.
- **`focus`** is the key's own, as on a shot. The camera pulls from one key's to the next.

**Overlay clips**
- They have a `length`, and an optional `fadeIn` and `fadeOut` in seconds. They are drawn inside the canvas, so they show in every recording.
- `whole: true` makes one last the whole sequence: its `t` and `length` are kept in step with the shots.
- **`title`** draws `text`, and `second` smaller under it. `size` is the height of the letters as a part of the picture's height. `font` is `trajan` (the default), `oldRepublic` or `clean`; `color`, `align` (`left`, `center`, `right`) and `shadow: false` are optional. Long lines wrap.
- **`image`** draws `image`: `logo`, or the name of one added in the studio. `size` is its width as a part of the picture's width.
- Titles and images go at `place`: `center` (the default), `top`, `bottomRight` and so on. `margin` is the room to the edges as a part of the picture's height (default 0.05), `offset` moves it `[right, down]` by parts of the picture, and `opacity` is from 0 to 1. `insideBars: true` places it in the picture that black bars leave. They are drawn at the size of the output, so they are sharp in 4K.
- `moveIn` and `moveOut` move a title or image as it comes and goes: `{ "type": "slide", "length": 0.6 }`. `type` is `slide`, `rise`, `zoom`, `wipe` or, for a title, `type`. `side` is the side a slide or wipe comes from (`left` by default) or goes to (`right` by default). `drift` moves it slowly for as long as it is up: `{ "type": "zoomIn", "amount": 0.06 }`, with `zoomIn`, `zoomOut`, `left`, `right`, `up` or `down`, and an `amount` of its size for a zoom or of the picture for the others (0 to 0.5).
- **`bars`** draws letterbox bars for a picture of the shape `aspect`; a fade slides them in.
- **`solid`** covers the picture with `color` (default black) at `opacity` (default 1). A fade to black is a black one with a `fadeIn`.

**Effects clips**
- They have a `length` and fades as well; the fades ease the effect in and out.
- **`speed`** sets the world's speed to `value`: 1 is normal, 0.3 is slow motion. The camera and the clips keep real time.
- **`filter`** replaces the sequence's filter with its own (below).

**Sound clips**
- They have a `length` and fades, and play in real time whatever the world's speed.
- **`sound`** plays the game sound named `sound` (its file name without the extension). `volume` is from 0 to 2 (default 1), `from` is the seconds into the file it starts at, and `loop: true` starts it over when the file ends. When it is shorter than its clip, the rest is silent. A `sound` with an extension (`"theme.mp3"`) is a file added to this browser. `points` is a list of `{ "at", "level" }` in order: `at` is seconds into the file (counting on past its end for a loop), and `level` is the part of `volume` there, 0 to 1. The volume goes in a straight line between them. `voice: true` marks a file somebody speaks in. One that lasts to the end of the sequence without a fade out plays on through `options.tail`.
- **`gameSound`** sets how loud the game's own `music`, `ambience`, `effects` and `voices` are, from 0 to 1; what is left out stays as it is. The fades ease it. It does not touch movies. When several overlap, the track nearest the top counts.
- **`roomEcho`** gives the game's effects and voices the echo `echo: { "type", "amount", "room" }`. `type` is `"none"` or a row of `soundeax.2da` (rooms have the same numbers), `amount` is from 0 to 2 (default 1, as the game plays it), and `room` only says which room it was taken from. The fades ease it from and to what is under it: lower tracks, the sequence's `echo`, then the game's own.
- A sound the game does not have is skipped, with a warning in the console.

**Actor clips**
- Each happens once, when the take reaches its time.
- **`walkTo`** and **`move`** (a jump) go to `pos`. Background extras: a `move` at `t: 0` followed by a `walkTo` puts each walker on a start mark and sends it to an end mark. Both passes of a before/after then show the same crowd, which the module's own wandering would not.
- **`anim`** takes NWScript `ANIMATION_*` numbers, or engine ids from 10000 up. A looping animation plays for `length` seconds (default one cycle), then the object goes back to standing. Stopping or ending a preview or take stops it at once, and a second `anim` replaces the first.
- **`face`** turns to `facing`, or `toward` a point or a tag. Facings are radians in the engine's yaw (`rotation.z`).
- **`flourish`** draws the creature's weapons with their flourish, which ignites a lightsaber. `length` keeps them drawn for that many seconds; without it the blade powers down after the game's own short combat stance.
- **`script`** runs one of the game's scripts with the actor as its caller. **`cast`** has a creature use a Force power (a `spells.2da` row) on a tag or a point, without knowing it or spending Force points.
- **`use`** walks a creature to a door and opens it, or to a placeable and uses it, as a click on it would. **`attack`** orders an attack on a creature; combat carries on from there under the game's AI.
- **`useItem`** has a creature use an item it carries on a target, as picking it from the action menu does: `{ "type": "useItem", "t": 1, "item": "g_w_fraggren01", "target": "tar04_alphaghoul" }` throws a frag grenade and uses one up. `item` is its tag or resref, and without a `target` they use it on themselves. Party members share the party's inventory.
- **`conversation`** starts a conversation or cutscene: `dialog` (a `.dlg` resref; by default the actor's own) spoken by the actor to `listener` (by default the player).

**Focus**
- `focus` on the sequence is the camera's focus for the whole take. Left out, everything is sharp. Shots and keys can have their own.
  - `tag`: an object to keep sharp, measured again every frame. Or `distance`: metres straight ahead of the camera.
  - `range`: metres of depth that stay sharp around it (default 1.5, enough for a whole person).
  - `amount`: how soft the rest goes, 0 to 1 (default 0.5).
- It works on the depth of the solid scene, so glass and particles go as soft as what is behind them. Clothes and hair stay as sharp as who wears them.
- It is part of the shot, so `options.recordClean` keeps it.
- An object that is not in the area leaves everything sharp.

**Filters**
- `filter` on the sequence is the look of the whole take, and a `filter` clip's replaces it while the clip lasts. All of its fields are optional:
  - `preset`: `blackAndWhite`, `sepia`, `warm`, `cool`, `fadedFilm`, `film1977`, `noir`, `vivid`, `bleached`, `hologram`, `nightVision` or `dream`.
  - `effect`: one of the game's own screen effects (below).
  - `amount`: the strength of all of it, 0 to 1 (default 1).
  - `lut`: the file name of a colour file added to the studio, for example `"Teal.cube"`. `lutAmount` is how much of it shows, 0 to 1 (default 1). It comes after the sliders, and before scan lines, vignette and grain. One this browser does not have is left out, with a warning in the console.
  - `adjust`: sliders in place of the preset's values. `exposure` is in stops, -2 to 2. `contrast`, `saturation`, `temperature` and `tint` go from -1 to 1. `colorize`, `fade`, `vignette`, `grain`, `blur`, `sharpen`, `scanlines`, `fringe`, `halation` and `diffusion` go from 0 to 1. `halation` and `diffusion` are the film glow around bright things, and `fringe` is chromatic aberration, which grows toward the corners. These three are drawn before tone mapping and the other sliders; where the player has Film Glow or Chromatic Aberration on too, the stronger shows. 0 leaves the picture alone. `color` is the `[r, g, b]` that `colorize` paints with.
- The game's effects are the rows of its `videoeffects.2da`, named by their label without `VIDEO_EFFECT_`, so rows a mod adds work too:
  - Both games: `security_camera`, `freelook_hk47`.
  - TSL only: `clairvoyance`, `clairvoyancefull`, `forcesight`, `fury_1` to `fury_3`, `freelook_b4d4`, `freelook_senball`.
  - Two more come from the engine and work in both: `speed_blur` (the Force Speed blur) and `overbrighten`.
  - An effect the loaded game lacks is skipped, with a warning in the console.
  - `forcesight` and `overbrighten` are on or off: they switch on at an `amount` of 0.5.
- A filter's game effect replaces any the game is running, and the game's own comes back afterwards.
- Filters are drawn under the overlays and the HUD, so black stays black and the HUD stays readable.
- `options.recordClean: true` leaves the filter out of takes. Previews and scrubs still show it.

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
- The sound, the game's and that of the sound tracks, is rendered in step with the frames (`audio: false` turns it off):
  - At "go" every bus, the EAX reverb and each playing sound move onto an `OfflineAudioContext`. After each frame it renders exactly the next 1/fps of audio, then waits.
  - A sound the game starts on a tick begins on that tick's frame, up to one 128-sample render block (2.7 ms at 48 kHz) late.
  - When the take ends, everything moves back to the live context, carrying on from where it was.
  - The take's sound is a 48 kHz stereo 32-bit float WAV that starts on the first frame. Float keeps peaks above full scale (a loud fight), so turn it down in the edit instead of living with clipping. It is saved beside the IVF with the same name. Mux the two with `ffmpeg -i take.ivf -i take.wav -c:v copy -c:a aac take.mp4` (or keep them apart in the edit).
  - Movies (Bink) are captured too, whether one is already playing at "go" or starts during the take. The movie keeps to the take's clock, and the take waits for the movie decoder, so no movie frame or sound is dropped.
- The file is IVF. Browsers can't play it, but VLC and ffmpeg can (`ffmpeg -i take.ivf -c:v libx264 take.mp4`).
- `play({resolution})` overrides the sequence's output size for one take.

**Speed blur**
- The Force Speed / swoop speed blur is off during previews and takes, because its accumulation smears every recorded frame. `options.speedBlur: true` keeps it. The `speed_blur` filter turns it on as part of the look, whatever this option says.

**Cursor**
- The mouse cursor is not drawn during previews and takes; `options.cursor: true` draws it.
- Hidden, it still counts: it picks what it is over, and within 2% of the screen's left or right edge it turns the chase and combat camera, as in retail. A cursor parked off-screen turns the camera for the whole take. Leave it mid-screen (an empty spot, not over a creature).

When a take ends, the time scale, HUD and output size go back to how they were before it, and the overlays go.

## Console / devtools API (`KotOR.Machinima`)

| Call | Does |
|---|---|
| `create(name)` | New empty sequence |
| `addShotFromView(after?, length?, game?, view?)` | Add a shot of the current view (or one the game films, or one that holds `view`) after shot `after` (default the last), 3 seconds long. Returns its id |
| `load(sequenceOrJson)` | Validate and load. Throws with every problem listed |
| `edit(s => { ... })` | Change the open sequence in place |
| `keyFromView(t?, ease?)` | Add a key from the current camera, in the shot at its time. The last shot grows to reach one past the end |
| `addKeyAtPlayhead(time?)` | Add a key from the current camera at the playhead (as **K** does); returns `{ key, replaced }` |
| `updateKeyFromView(id, view?)` | Give a key the current camera's position, aim and lens, or those of `view` |
| `placedCameras()` | The area's own cameras: each `id`, and its `view` as a key for `addShotFromView` and `updateKeyFromView` |
| `peek(view)` | Show a view in the game for now, without adding it (`null` to stop) |
| `setMarkFromPlayer()` / `placeOnMark()` | Store or restore the start mark |
| `addClip(type, t?, on?)` | Add a clip at a time (default the playhead) on a track, by id (default one of its kind, or the controlled character's). Returns its id |
| `placeClip(clip, on?)` | Add a clip you made yourself. Returns its id |
| `runClip(clip, track?)` | Have an actor do one clip now |
| `sceneTags()` / `playerSpot()` / `spotOf(tag)` | Tags that can be named in this area, and where the controlled character or another object stands |
| `preview({from?, hideHud?})` | Play now with no countdown or recording. Resolves at the end |
| `scrub(t)` / `release()` | Hold the camera at a time / give it back |
| `seek(t)` | Move the playhead: as `scrub` when the sequence places the camera, else only the time |
| `cameraMode` / `setCameraMode('player'\|'fly'\|'sequence', t?)` | Who has the camera, and hand it over. Returns `false` while a take or preview runs, outside the open world, or for the sequence with no shot of your own |
| `undo()` / `redo()` | Step edits back or forward; `status()` has `canUndo` / `canRedo`. `edit(fn, group)` merges edits in the same group made within a moment of each other |
| `flySpeed` | The fly camera's base speed in metres a second (read or set) |
| `planFloor()` / `planPlayhead(t?)` / `planView()` / `planParty()` | The map's data: walkable floor triangles, and the playhead camera, screen camera and party seen from above |
| `play({mode:'builtin'\|'external', record?, countdown?, audio?, placeOnMark?})` | Countdown, then the take. Resolves with the recorded take (or `null`) |
| `stop()` | Abort. A recording in progress is kept as an `-aborted` take |
| `save()` / `list()` / `open(name)` / `remove(name)` | Saved sequences, kept in IndexedDB (`machinima_sequences`) |
| `rename(from, to)` / `renameSequence(name)` / `savedName` | Rename a saved sequence (the open one follows), name the open one (renaming its saved copy too), and the name it was last opened or saved under |
| `exportJson()` / `importJson(json)` | JSON in and out |
| `takes`, `download(take?)`, `discardTake(id)` | Recorded takes (Blob, object URL, seconds) |
| `presets()` / `loadPreset(name, {travel?})` | Built-in sequences for this game. `travel` goes to the preset's module first |
| `travel(sequence?)` | Load the sequence's module if it isn't the current one, end any entry conversation, then put the PC on the mark. Autosaves stay off from then on (module entry, scripts, a cutscene loading the next module) until a save is loaded |
| `status()`, `onChange(cb)` | State: `idle`, `countdown`, `playing`, `preview` or `scrub` |
| `gameEffects()` | The game's own screen effects a filter can use here |
| `liveFocus` | The same as `liveFilter`, for the focus |
| `compare` / `splitAt` | Leave the filter out (`'before'`), or show it only right of `splitAt` (`'split'`, 0 to 1 across the picture). Takes ignore it |
| `liveFilter` | Show the filter at the playhead while nothing plays (the studio sets it) |
| `KotOR.gameSounds()` / `KotOR.listenTo(name)` / `KotOR.stopListening()` | Every sound there is to pick, and listening to one |
| `KotOR.addSound(file)` / `KotOR.ownSounds()` / `KotOR.removeSound(name)` | Your own sound files in this browser |
| `KotOR.dipUnderVoices(sequence, clipId, { isVoice: KotOR.isVoiceClip, durationOf })` | Add points that turn a sound down under voices; use it inside `Machinima.edit` |
| `cameraEcho(t)` | The echo of the room the sequence's camera is in at `t`, or null |
| `KotOR.gameEchoes()` / `KotOR.roomEchoes()` | The game's kinds of echo, and those of the area's rooms |
| `findObject(tag)`, `resolveTag(tag)` | Look up an object, or its aim point |

## Presets

The panel's **Presets** list holds built-in sequences that show off the renderer (`src/engine/machinima/presets.ts`). **Go there** takes you to the preset's module and stands the character on the mark. Then press **F9** to record.

Each preset's `description` says what it shows; the panel lists them with their location and tags. Most are slow dollies built for a before/after wipe. Three are filmed by the game's camera, HUD up:

| Preset | Module | Notes |
|---|---|---|
| Endar Spire firefight | `end_m01aa` | Load a save in the corridor before `end_door05` (the PC and Trask, two Sith behind it). No mark: the take opens the door and the party fights |
| Taris upper city run | `tar_m02ab` | The party runs down the south side of the street, clear of the conversation triggers |
| Leviathan bridge cutscene | `stunt_03a` | Malak orders Taris destroyed. `travel()` ends the opening cutscene; a `conversation` clip starts it again on "go" |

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
| `gameCamera(duration)` | Filmed by the game's camera |
| `buildSequence({name, description?, module?, mark?, shots, actors?, graphics?, options?})` | A Catmull-Rom sequence from one shot, or several with cuts between them. `actors` is what each does: a list of clips by tag |
| `around(center, deg, distance, z)`, `fovFor(frameHeight, distance)` | Helpers |

```js
const S = KotOR.MachinimaShots, P = [76, 96, 0];
KotOR.Machinima.load(S.buildSequence({ name: 'test', graphics: KotOR.ALL_ENHANCED, mark: { pos: P, facing: 0 },
  shots: [
    S.dollyZoom({ subject: [76, 96, 1.45], deg: 180, fromDistance: 2.6, toDistance: 14, frameHeight: 1.6, duration: 6 }),
    S.orbit({ center: P, radius: 10, height: 6, fromDeg: 180, sweepDeg: 180, duration: 10, look: { tag: 'pc' } })] }));
```

`KotOR.Maths` holds the math classes (`Vector3`, `Quaternion`, …) for console work.

## Building a sequence from devtools

1. Open the game, load a save, then call `KotOR.GpuAreaView.enable()`. It is usually already on.
2. Read the scene with `evaluate_script`:
   ```js
   const pc = KotOR.GameState.PartyManager.getCurrentPlayer();
   ({ pc: pc.position.toArray(), facing: pc.rotation.z, area: KotOR.GameState.module.filename,
      cam: KotOR.GameState.currentCamera.position.toArray(),
      npcs: KotOR.GameState.module.area.creatures.map(c => ({ tag: c.getTag?.() ?? c.tag, pos: c.position.toArray() })) })
   ```
3. Build the sequence around those positions. Keep the camera 2–8 m from its subject and 1–3 m above the walkmesh. Then:
   ```js
   KotOR.Machinima.load(sequence); KotOR.Machinima.setMarkFromPlayer(); await KotOR.Machinima.preview();
   ```
   Take screenshots partway through (`scrub(t)`, screenshot, `release()`) to check framing.
4. `await KotOR.Machinima.save()`. Then tell the user the sequence's name: they position the character and press **F9** when ready.
