import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { AreaMapSerializer } from "@engine/module/serialization/AreaMapSerializer";
import { readRoomPartSounds } from "@engine/module/area/RoomPartSounds";
import { CExoLocString } from "@core/resource/CExoLocString";
import { AreaMap } from "@engine/module/area/AreaMap";
import { AreaRoom } from "@engine/module/area/AreaRoom";
import { MiniGame } from "@engine/module/minigame/MiniGame";
import type { Area, AreaScriptKeys } from "@engine/module/area/Area";
import {
  getDefaultAreaLoadContext,
  type AreaLoadContext,
} from "@engine/module/area/AreaLoadContext";

/**
 * Hydrates Area runtime fields from the ARE GFF.
 * Does not realize scene assets or run scripts.
 */
export class AreaAreBootstrap {
  static hydrate(area: Area, context: AreaLoadContext = getDefaultAreaLoadContext()): void {
    // ARE ObjectId (when present, e.g. embedded save ARE) is the game object id.
    // ARE ID header is separate (header_info[0]) — never overwrite this.id with it.
    if(area.are.RootNode.hasField('ObjectId'))
      area.id = area.are.getFieldByLabel('ObjectId').getValue();

    // A field the file leaves out has the game's own default.
    const read = (label: string, fallback: any): any => area.are.getFieldByLabel(label)?.getValue() ?? fallback;

    let rooms = area.are.getFieldByLabel('Rooms');

    area.alphaTest = read('AlphaTest', 0.2);
    area.cameraStyle = read('CameraStyle', 0);
    area.weather.chanceLightning = read('ChanceLightning', 0);
    area.weather.chanceRain = read('ChanceRain', 0);
    area.weather.chanceSnow = read('ChanceSnow', 0);
    area.comments = read('Comments', '');
    area.creatorId = read('Creator_ID', 0);
    area.dayNightCycle = read('DayNightCycle', 0);
    area.defaultEnvMap = read('DefaultEnvMap', '');
    // envmap assign resolves the "DEFAULT" envmap resref
    // against the current area's DefaultEnvMap.
    area.dynamicAmbientColor = read('DynAmbientColor', 0);
    area.applyDynAmbient();
    area.expansionList = [];

    area.flags = read('Flags', 0);
    // LoadAreaHeader: indoor (Flags & 1) clears weather chances / wind.
    if(area.flags & 1){
      area.weather.chanceLightning = 0;
      area.weather.chanceRain = 0;
      area.weather.chanceSnow = 0;
    }
    area.grass = {
      ambient: read('Grass_Ambient', 0),
      density: read('Grass_Density', 0),
      diffuse: read('Grass_Diffuse', 0),
        emissive: ApplicationProfile.GameKey === GameEngineType.TSL ? read('Grass_Emissive', 0) : undefined,
      probability: {
        lowerLeft: read('Grass_Prob_LL', 0),
        lowerRight: read('Grass_Prob_LR', 0),
        upperLeft: read('Grass_Prob_UL', 0),
        upperRight: read('Grass_Prob_UR', 0)
      },
      quadSize: read('Grass_QuadSize', 0),
      textureName: read('Grass_TexName', '') || 'grass'
    };

    // TSL dirt layers (DirtyARGB/Size/Formula/Func One–Three). swaps formula 0↔1 on load.
    area.dirt = {
      layers: [
        area.readAreDirtLayer('One'),
        area.readAreDirtLayer('Two'),
        area.readAreDirtLayer('Three'),
      ],
    };

    area.areId = read('ID', 0);
    area.isNight = read('IsNight', 0);
    area.lightingScheme = read('LightingScheme', 0);
    area.loadScreenId = read('LoadScreenID', 0);

    if(area.are.RootNode.hasField('Map')){
      const map = area.are.getFieldByLabel('Map')?.getChildStructs()?.[0];
      const loadedMap = AreaMapSerializer.fromStruct(map);
      if(loadedMap){
        area.areaMap = loadedMap;
      }
    }
    // An area without a map gets an empty one that is never shown.
    area.areaMap ??= new AreaMap();
    area.areaMap.prepareForPlay();

    if(area.are.RootNode.hasField('MiniGame')){
      area.miniGame = new MiniGame(
        area.are.getFieldByLabel('MiniGame').getChildStructs()[0]
      );
    }

    area.modListenCheck = read('ModListenCheck', 0);
    area.modSpotCheck = read('ModSpotCheck', 0);
    area.moon.ambientColor = read('MoonAmbientColor', 0);
    area.moon.diffuseColor = read('MoonDiffuseColor', 0);
    area.moon.fogColor = read('MoonFogColor', 0);
    area.moon.fogFar = Math.max(0, read('MoonFogFar', 10000));
    area.moon.fogNear = Math.max(0, read('MoonFogNear', 10000));
    area.moon.fogOn = !!read('MoonFogOn', 0);
    area.moon.shadows = !!read('MoonShadows', 0);
    area.areaName = area.are.getFieldByLabel('Name')?.getCExoLocString() ?? new CExoLocString();

    area.noHangBack = !!read('NoHangBack', 0);
    area.noRest = !!read('NoRest', 0);

    if(area.are.RootNode.hasField(ScriptHook.AreaOnEnter)){
      area.scriptResRefs[ScriptHook.AreaOnEnter as AreaScriptKeys] = area.are.getFieldByLabel(ScriptHook.AreaOnEnter).getValue();
    }

    if(area.are.RootNode.hasField(ScriptHook.AreaOnExit)){
      area.scriptResRefs[ScriptHook.AreaOnExit as AreaScriptKeys] = area.are.getFieldByLabel(ScriptHook.AreaOnExit).getValue();
    }

    if(area.are.RootNode.hasField(ScriptHook.AreaOnHeartbeat)){
      area.scriptResRefs[ScriptHook.AreaOnHeartbeat as AreaScriptKeys] = area.are.getFieldByLabel(ScriptHook.AreaOnHeartbeat).getValue();
    }

    if(area.are.RootNode.hasField(ScriptHook.AreaOnUserDefined)){
      area.scriptResRefs[ScriptHook.AreaOnUserDefined as AreaScriptKeys] = area.are.getFieldByLabel(ScriptHook.AreaOnUserDefined).getValue();
    }

    area.playerOnly = !!read('PlayerOnly', 0);
    area.playerVsPlayer = read('PlayerVsPlayer', 0);

    //Rooms
    for(let i = 0; i < (rooms?.childStructs.length ?? 0); i++ ){
      let strt = rooms.childStructs[i];
      const roomName = (strt.getFieldByLabel('RoomName')?.getValue() ?? '').toLowerCase();
      if(!roomName || roomName == '****'){
        continue;
      }
      const envAudio = strt.getFieldByLabel('EnvAudio')?.getValue() ?? 0;
      const ambientScale = strt.getFieldByLabel('AmbientScale')?.getValue() ?? 0;
      const room = new AreaRoom(roomName, area);
      room.area = area;
      room.setAmbientScale(ambientScale);
      room.setEnvAudio(envAudio);
      if(strt.hasField('DisableWeather')){
        room.setDisableWeather(!!area.are.getFieldByLabel('DisableWeather', strt.getFields()).getValue());
      }
      if(strt.hasField('ForceRating')){
        room.forceRating = area.are.getFieldByLabel('ForceRating', strt.getFields()).getValue() | 0;
      }
      room.partSounds = readRoomPartSounds(strt);
      area.rooms.push(room);
    }

    area.shadowOpacity = read('ShadowOpacity', 0);

    area.stealthXPEnabled = read('StealthXPEnabled', 0);
    area.stealthXPLoss = read('StealthXPLoss', area.stealthXPLoss);
    area.setStealthXPMax(read('StealthXPMax', 0));
    area.setStealthXP(area.are.RootNode.hasField('StealthXPCurrent')
      ? read('StealthXPCurrent', 0)
      : area.stealthXPMax);

    area.sun.ambientColor = read('SunAmbientColor', 0);
    area.sun.diffuseColor = read('SunDiffuseColor', 0);
    area.sun.fogColor = read('SunFogColor', 0);
    area.sun.fogFar = Math.max(0, read('SunFogFar', 10000));
    area.sun.fogNear = Math.max(0, read('SunFogNear', 10000));
    area.sun.fogOn = read('SunFogOn', 0);
    area.sun.shadows = read('SunShadows', 0);
    area.tag = read('Tag', '').toLowerCase();
    area.unescapable = read('Unescapable', 0) ? true : false;
    area.disableTransit = !!read('DisableTransit', 0);
    area.version = read('Version', 0);
    area.windPower = read('WindPower', 0);
    area.applyAreaWind();

    area.renderSettings.fog.set(!!area.sun.fogOn, area.sun.fogColor, area.sun.fogNear, area.sun.fogFar);
    context.applyAreaRenderSettings(area);
  }
}
