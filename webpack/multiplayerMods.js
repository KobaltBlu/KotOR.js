const fs = require('fs');
const path = require('path');

/** The folders of packed mods, and the game each is for. */
const GAMES = { k1: 'KOTOR', k2: 'TSL' };

/**
 * Ships the multiplayer mods with the build. They are kept outside this
 * repository: MULTIPLAYER_MODS names the folder with the packed ones.
 * Without it the build has none, and hosts need them in their modules folder.
 */
module.exports = () => {
  const from = process.env.MULTIPLAYER_MODS;
  if(!from) return [];
  return [{
    apply(compiler){
      const { RawSource } = compiler.webpack.sources;
      compiler.hooks.thisCompilation.tap('MultiplayerMods', (compilation) => {
        compilation.hooks.processAssets.tap({ name: 'MultiplayerMods', stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL }, () => {
          for(const [folder, game] of Object.entries(GAMES)){
            const names = fs.readdirSync(path.join(from, folder)).filter((name) => /_mp\.mod$/i.test(name));
            for(const name of names) compilation.emitAsset(`multiplayer-mods/${game}/${name}`, new RawSource(fs.readFileSync(path.join(from, folder, name))));
            compilation.emitAsset(`multiplayer-mods/${game}/index.json`, new RawSource(JSON.stringify(names)));
          }
        });
      });
    },
  }];
};
