# KotOR.js
![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-323330?style=for-the-badge&logo=javascript&logoColor=F7DF1E)
![WebGPU](https://img.shields.io/badge/WebGPU-005A9C?style=for-the-badge&logo=webgpu&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-2B2E3A?style=for-the-badge&logo=electron&logoColor=9FEAF9)
![Node JS](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![NPM](https://img.shields.io/badge/npm-CB3837?style=for-the-badge&logo=npm&logoColor=white)
![Webpack](https://img.shields.io/badge/Webpack-8DD6F9?style=for-the-badge&logo=Webpack&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)

![KotOR.js](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/src/assets/icons/icon.png)

**A remake of the Odyssey Game Engine that powered KotOR I &amp; II written in JS (TypeScript)**

KotOR.js is a TypeScript reimplementation of the Odyssey Game Engine behind Star Wars: Knights of the Old Republic (KotOR) and KotOR II: The Sith Lords (TSL). It runs both games from your own copy, in a browser or as a desktop app.

The project also includes KotOR Forge, a modding suite built on the same engine.

## Project Status

Both games are playable, new versions come out as [regular releases](https://github.com/KobaltBlu/KotOR.js/releases), and the work now is matching the original games more closely and fixing bugs found in play.

These parts of the games are in place:

- Character creation, levelling, feats, skills and Force powers
- Round-based combat, party members and their AI
- Conversations with voice-over, lip sync and cutscene cameras
- Inventory, equipment, stores, item upgrades and the journal
- Saving and loading, including saves made by the original games
- Pazaak, swoop racing and the turret minigame
- Mouse and keyboard, controller and touch controls

KotOR I has had more play testing than KotOR II, so expect more rough edges in KotOR II. Keep a backup of any save you care about, and please [report bugs](https://github.com/KobaltBlu/KotOR.js/issues) with the game, the area and what you were doing.

### Beyond the original games

These are optional:

- Enhanced Graphics settings, with presets from Original to Ultra. They cover ambient occlusion, reflections, water, grass, volumetric fog, anti-aliasing and AI upscaling for textures and movies.
- Sharper menu text and scaled menus for high-resolution screens.
- A machinima studio for filming in the game, with camera tracks, titles, sound and 4K recording.

### KotOR Forge

- Module editor for areas, walkmeshes, paths and the objects placed in them
- Model editor that saves binary MDL/MDX files
- Script editor with an NWScript compiler and decompiler
- Editors for dialogue, lip sync, 2DA, TLK, GFF, blueprints, journals, archives, GUIs and save games
- Combat Simulator, Spell Builder and Spell Designer

## Technologies
- The code is written in TypeScript and compiles to JavaScript.
- The engine has its own WebGPU renderer. There is no WebGL fallback, so your browser and graphics card must support WebGPU.
- React is used for the launcher, Forge and the script debugger. The in-game menus are drawn by the engine.
- Electron is used to package the desktop application.
- Tauri (`src-tauri/`) builds the same desktop app on the system webview, as a much smaller download.

[Discussion Thread](https://deadlystream.com/topic/6608-wip-kotor-js-a-game-engine-for-k1-k2-written-in-javascript/)  
[KotOR.js Youtube Channel](https://www.youtube.com/channel/UC7b4RL2mj0WJ7fEvbJePDbA)

[![OpenKotOR Discord](https://discordapp.com/api/guilds/739590575359262792/widget.png?style=banner2)](https://discord.gg/cxuF4xRD66)

## Supported Games
The following games are supported:
- [x] [Star Wars: Knights of the Old Republic (PC)](https://en.wikipedia.org/wiki/Star_Wars:_Knights_of_the_Old_Republic)
- [x] [Star Wars: Knights of the Old Republic II The Sith Lords (PC)](https://en.wikipedia.org/wiki/Star_Wars_Knights_of_the_Old_Republic_II:_The_Sith_Lords)

## Requirements
You will need a valid copy of either KotOR I or KotOR II installed on your system if you want to use KotOR.js to interface with the files of either game. No game files are distributed with this project.

## Web Compatibility

KotOR.js runs in current desktop versions of Chrome, Edge, Firefox and Safari that have WebGPU. The game checks your browser when it starts and tells you if something is missing.

Chrome and Edge can use your game folder directly, so saves go in that folder. Firefox and Safari can only read the folder, so saves are kept in the browser's own storage. The [browser compatibility table](https://github.com/KobaltBlu/KotOR.js/wiki/Browser-Support) has the details.

To host it yourself, run `npm run build:web` and upload the contents of the `dist` folder to a web server. The site must be served over HTTPS (or from `localhost`).

[![Demo Icon]][Demo Link]

[Demo Link]: https://play.swkotor.net/ 'Play in your browser'
[Demo Icon]: https://img.shields.io/badge/Play_in_your_browser-37a779?style=for-the-badge&logoColor=white&logo=google-chrome

## Desktop App

Windows builds are attached to the [GitHub releases](https://github.com/KobaltBlu/KotOR.js/releases): a portable Electron `.exe`, and a Tauri installer plus portable `.exe`. See the [code signing policy](#code-signing-policy) for how they are signed. Releases up to 3.6.2 are not signed. If SmartScreen shows "Windows protected your PC", choose **More info**, then **Run anyway**.

macOS and Linux builds are not provided. Build the app from source instead: follow [Getting Started](#getting-started-developer), then run `npm run electron:build` (Electron) or `npm run tauri:build` (Tauri, needs [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/)).

## Getting Started (Developer)

### Prerequisites
1. Download and install [Node.js / npm](https://www.npmjs.com/get-npm).
2. Clone the KotOR.js repository.
3. Install dependencies:

```bash
npm install
```

---

### Running the App

#### Option A — Desktop app (Electron) — most common
This compiles the TypeScript and launches the Electron desktop window. Run this if you just want to play/test the game locally.

```bash
npm run start
```

> **Hot-reload variant:** Watches for TypeScript changes and auto-restarts Electron on save:
> ```bash
> npm run start-watch
> ```

#### Option A2 — Desktop app (Tauri)
The same desktop app on the operating system's webview (WebView2 on Windows, WebKit on macOS and Linux) instead of a bundled Chromium. Needs [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform.

```bash
npm run tauri:start
```

This makes a development build of the pages into `dist-tauri/` and opens the launcher. The pages get the same desktop bridge (`window.fs`, `window.dialog`, `window.electron`) as under Electron, from `src-tauri/bridge.js`. Rebuild the pages with `cross-env NODE_ENV=development BUILD_TARGET=tauri webpack --watch` and press Ctrl+R in a window to reload it.

---

#### Option B — Browser / web dev (HMR dev server)
Use this when you're working on the web frontend (Launcher, Game, Forge, Debugger views) and want to open them in Chrome.

**Start the dev server** (builds, serves, and hot-reloads on save):

```bash
npm run dev
```

This runs webpack-dev-server on **http://localhost:8080** with HMR and React Fast Refresh. It compiles five bundles in parallel:
- `KotOR.js` — core engine library
- `dist/launcher/` — game launcher UI
- `dist/game/` — in-browser game client
- `dist/forge/` — KotOR Forge modding tool
- `dist/debugger/` — script debugger

React app code hot-updates without a full page reload. Changes to the engine bundle (`KotOR.js`) trigger a targeted page reload.

| URL | What it is |
|---|---|
| http://localhost:8080 | Redirects to Launcher |
| http://localhost:8080/launcher/ | Game Launcher |
| http://localhost:8080/game/?key=kotor | KotOR I in-browser |
| http://localhost:8080/game/?key=tsl | KotOR II in-browser |
| http://localhost:8080/game/?key=kotor&forget-folder | Forget the saved game folder and choose it again (works with either key) |
| http://localhost:8080/game/?key=kotor&skip-intro | Start at the main menu, without the intro movies and legal screen (`skip-intro=0` always plays them) |
| http://localhost:8080/game/?key=kotor&focus-pause=0 | Keep the game running while its window is not the active one |
| http://localhost:8080/forge/ | KotOR Forge modding tool |
| http://localhost:8080/debugger/ | Script debugger |

For build-to-disk without a server (CI, quick compiles):

```bash
npm run webpack:dev-watch
```

---

#### Option C — VS Code launch configurations
If you're using VS Code, press **F5** (Run & Debug) and pick a configuration. VS Code will automatically start the HMR dev server and open Chrome pointed at the right URL:

- **KotOR Launcher** — opens the launcher at localhost:8080
- **KotOR** — opens the KotOR I game client
- **TSL** — opens the KotOR II game client
- **KotOR Forge** — opens the Forge modding tool
- **KotOR Debugger** — opens the script debugger
- **Dev: HMR (Launcher)** — starts the dev server and opens the launcher

> Or run `npm run dev` manually, then open any of the URLs above in Chrome.

---

### Docker

This project can be containerized as a static web app.

Build the image:

```bash
docker build -t kotor-js-web .
```

Run it:

```bash
docker run --rm -p 8080:80 kotor-js-web
```

Then open:

- `http://localhost:8080/` (Launcher)

Notes:

- The Docker image uses a multi-stage build (`node:alpine` -> `nginx:alpine`).
- It runs the same production build as the hosted site: `npm run build:web`.

---

### Other Commands

| Command | What it does |
|---|---|
| `npm run dev` | HMR dev server on http://localhost:8080 |
| `npm run webpack:dev` | One-shot development build (no watch) |
| `npm run webpack:dev-watch` | Watch-mode development build (no dev server) |
| `npm run build:web` | Hosted-site production build into `dist/` (also `npm run webpack:prod`) |
| `npm run build:electron` | Desktop-app production build into `dist-electron/` |
| `npm run electron:preview` | Desktop build, then run it unpackaged |
| `npm run electron:build` | Desktop build, then package it into `release/<version>/` |
| `npm run electron:compile` | Compile only the Electron main process TypeScript |
| `npm run build:tauri` | Tauri desktop-app production build of the pages into `dist-tauri/` |
| `npm run tauri:build` | Tauri pages build, then package the app into `src-tauri/target/release/bundle/` |
| `npm run tauri:test` | Run the Tauri shell's Rust tests |
| `npm run test` | Run the full Jest suite under `src/tests/` |
| `npm run test:pathing` | Pathfinding / follow-leader suite |
| `npm run test:audio` | Audio / minigame audio suite |
| `npm run nwscript:refresh-oracle` | Re-record the compiler tests' expected bytes with nwnnsscomp; needs `nwnnsscomp.exe` and both games' `nwscript.nss` under `exports/` |
| `npm run typedoc` | Generate API docs into the `wiki/` folder |

## Screenshots

<div align="center">

| **KotOR - Dantooine** | **KotOR - Tatooine: Anchorhead** | **KotOR - Taris: Undercity** |
|:---:|:---:|:---:|
| ![KotOR - Dantooine](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/K1-Screen-003.jpg) | ![KotOR - Tatooine: Anchorhead](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/K1-Screen-002.jpg) | ![KotOR - Taris: Undercity](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/K1-Screen-001.jpg) |
| **KotOR II - Dantooine** | **KotOR II - Telos: Restoration Zone** | **KotOR II - Onderon** |
| ![KotOR II - Dantooine](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/K2-Screen-001.jpg) | ![KotOR II - Telos: Restoration Zone](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/K2-Screen-002.jpg) | ![KotOR II - Onderon](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/K2-Screen-003.jpg) |
| **KotOR Forge - Module Editor** | **KotOR Forge - Model Editor** | **KotOR Forge - Dialog Editor** |
| ![KotOR Forge - Module Editor](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/Forge-Screen-001.jpg) | ![KotOR Forge - Model Editor](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/Forge-Screen-002.jpg) | ![KotOR Forge - Dialog Editor](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/Forge-Screen-003.jpg) |
| **Launcher - KotOR** | **Launcher - KotOR II** | **Launcher - KotOR Forge** |
| ![Launcher - KotOR](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/KotOR-js-Launcher-001.jpg) | ![Launcher - KotOR II](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/KotOR-js-Launcher-002.jpg) | ![Launcher - KotOR Forge](https://raw.githubusercontent.com/KobaltBlu/KotOR.js/master/images/screenshots/KotOR-js-Launcher-003.jpg) |

</div>

## Videos

<div align="center">

| **KotOR.js (2023) - In Browser Demo** | **KotOR JS - Combat Animations Progress Jan 2021** | **KotOR Forge - WIP: Lip Sync Editor Jan 2019** |
|:---:|:---:|:---:|
| [![KotOR.js (2023) - In Browser Demo](https://img.youtube.com/vi/ZT_9vKRC1t8/0.jpg)](https://www.youtube.com/watch?v=ZT_9vKRC1t8) | [![KotOR JS - Combat Animations Progress Jan 2021](https://img.youtube.com/vi/4oQ8nj_zO-w/0.jpg)](https://www.youtube.com/watch?v=4oQ8nj_zO-w) | [![KotOR Forge - WIP: Lip Sync Editor Jan 2019](https://img.youtube.com/vi/4s4uTyP5yqA/0.jpg)](https://www.youtube.com/watch?v=4s4uTyP5yqA) 
| **KotOR JS - Lighting & Lipsync Progress Nov 2018** | **KotOR JS : TSL - Gameplay Compilation Sep 2018** | **KotOR JS: The Endar Spire Sep 2018** 
| [![KotOR JS - Lighting & Lipsync Progress Nov 2018](https://img.youtube.com/vi/2SATn5W2sb4/0.jpg)](https://www.youtube.com/watch?v=2SATn5W2sb4) | [![KotOR JS : TSL - Gameplay Compilation Sep 2018](https://img.youtube.com/vi/IpP6BQJ5ZBQ/0.jpg)](https://www.youtube.com/watch?v=IpP6BQJ5ZBQ) | [![KotOR JS: The Endar Spire](https://img.youtube.com/vi/y2UzOH5bcAQ/0.jpg)](https://www.youtube.com/watch?v=y2UzOH5bcAQ)

</div>

## Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).

Signed Windows builds show **SignPath Foundation** as the publisher. They are built from this repository by GitHub Actions, and each release is approved by hand before it is signed.

- Committers and reviewers: [KobaltBlu](https://github.com/KobaltBlu)
- Approvers: [KobaltBlu](https://github.com/KobaltBlu)

### Privacy

KotOR.js has no analytics or accounts. Your game files and saves stay on your computer. The desktop app does contact other services to load content, and each of them sees your IP address as any website would:

- The launcher loads the project's latest videos from swkotor.net, community details from Discord ([privacy policy](https://discord.com/privacy)), and game artwork from Steam ([privacy policy](https://store.steampowered.com/privacy_agreement/)).
- Store pages for buying the games come from Steam and GOG ([GOG privacy policy](https://support.gog.com/hc/en-us/articles/212632109-Privacy-Policy)).
- Playing a video in the launcher loads it from YouTube ([privacy policy](https://policies.google.com/privacy)).
- Forge's lip sync editor may download its speech model from unpkg or jsDelivr ([jsDelivr privacy policy](https://www.jsdelivr.com/terms/privacy-policy-jsdelivr-net)).

## Influences & Credits

Without these people below I couldn't have gotten this far.  
[xoreos](https://xoreos.org/)  
[The KotOR Modding Community](https://deadlystream.com/)   
[Science Gothic](https://github.com/googlefonts/science-gothic) and [Arimo](https://github.com/googlefonts/arimo), the Sharp Text fonts, cut down to the characters the games use and with the foot taken off Arimo's 1 (SIL Open Font License)  
  
And many many more!

## License

[GPL 3.0 (GNU General Public License)](LICENSE.md)
