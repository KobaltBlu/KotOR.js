/** @type {import('ts-jest').JestConfigWithTsJest} **/
const base = require('./jest.config.js');

module.exports = {
  ...base,
  testMatch: [
    '<rootDir>/src/tests/engine/audio/**/*.test.ts',
    '<rootDir>/src/tests/engine/module/minigame/MiniGamePlayer.swoop-start.test.ts',
    '<rootDir>/src/tests/engine/module/minigame/MiniGame.swoop-steer.test.ts',
    '<rootDir>/src/tests/engine/module/minigame/MiniGame.swoop-render.test.ts',
    '<rootDir>/src/tests/engine/module/minigame/MiniGame.turret-m12ab.test.ts',
    '<rootDir>/src/tests/core/nwscript/compiler/NWScriptVectorStack.test.ts',
    '<rootDir>/src/tests/engine/minigames/pazaakSfx.test.ts',
    '<rootDir>/src/tests/engine/module/Sound.audio.test.ts',
    '<rootDir>/src/tests/engine/module/animation/resolvePlaybackMode.test.ts',
    '<rootDir>/src/tests/engine/module/minigame/MGTrackFollowerAudio.test.ts',
    '<rootDir>/src/tests/engine/module/minigame/MGTrackFollowerSounds.test.ts',
    '<rootDir>/src/tests/engine/module/minigame/MiniGame.music.test.ts',
  ],
};
