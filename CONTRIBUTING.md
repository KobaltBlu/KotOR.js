# Contributing to KotOR.js

KotOR.js is a browser-based reimplementation of the Odyssey engine used in *Star Wars: Knights of the Old Republic*. The goal is to build a stable, accurate, and usable engine—but this is first and foremost a passion project.

We are very open to contributions.

If you have an idea, question, or want to get involved, you can:
- Open a PR or Issue directly on GitHub  
- Join the OpenKotOR Discord and chat in the `#kotor-js` channel  

There’s no expectation that you need to be an expert to contribute. Whether you’re fixing a bug, experimenting, or just getting started, you’re welcome here.

Don’t overthink it—jump in and build.

## File names

A file's name says what kind of thing it exports:

| The file exports | Name | Example |
|---|---|---|
| A class, enum, interface or React component | PascalCase, matching the export | `CombatRound.ts` |
| Functions and constants | camelCase, named after the subject rather than one action | `attackRange.ts` |
| Tests | `<subject>.test.ts` or `<subject>.<behaviour>.test.ts` | `nearestEnemy.cleave.test.ts` |
| Folders | lowercase, kebab-case for more than one word | `mobile-hud/` |

Game acronyms are upper case in PascalCase names: `GFFObject`, `GpuGUIRenderer`. A test sits in the same folder under `src/tests/` as the file it tests does under `src/`.

A file that exports a class is PascalCase even if it also exports functions, unless the class is just an error those functions throw. A file and a folder next to each other can't differ only by letter case: a class with its own folder goes inside it, like `creature/Creature.ts`.

`npm run check:names` enforces this.

To rename files and update everything that imports them, use `scripts/codemods/rename-modules.mjs`.
