import { ForgeNumberField } from "@apps/forge/components/ui/ForgeNumberField";
import { SubTab, SubTabHost } from "@apps/forge/components/sub-tab-host/SubTabHost";
import React, { useRef, useState, useEffect, useCallback } from "react"
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps"
import { TabUTSEditorState } from "@apps/forge/states/tabs";
import * as KotOR from "@apps/forge/KotOR";
import "@/apps/forge/components/tabs/tab-uts-editor/tab-uts-editor.scss";
import { ForgeTwoDAIndexField } from "@apps/forge/components/ui";
import { CExoLocStringEditor } from "@apps/forge/components/cexolocstring-editor/CExoLocStringEditor";
import { FormField } from "@apps/forge/components/form-field/FormField";
import { ForgeSound } from "@apps/forge/module-editor/ForgeSound";
import { openResRefBrowser } from "@apps/forge/helpers/openGameResRefPicker";
import { useForgeHasGameData } from "@apps/forge/helpers/useForgeHasGameData";
import { clampByte } from "@apps/forge/helpers/utxFieldHandlers";

export const TabUTSEditor = function(props: BaseTabProps){

  const tab: TabUTSEditorState = props.tab as TabUTSEditorState;
  useForgeHasGameData();

  const [locName, setLocName] = useState<KotOR.CExoLocString>(new KotOR.CExoLocString());
  const [tag, setTag] = useState<string>('');
  const [comments, setComments] = useState<string>('');
  const [sounds, setSounds] = useState<string[]>([]);

  const [active, setActive] = useState<boolean>(false);
  const [continuous, setContinuous] = useState<boolean>(false);
  const [priority, setPriority] = useState<number>(0);
  const [looping, setLooping] = useState<boolean>(false);
  const [random, setRandom] = useState<boolean>(false);
  const [randomPosition, setRandomPosition] = useState<boolean>(false);
  const [randomRangeX, setRandomRangeX] = useState<number>(0);
  const [randomRangeY, setRandomRangeY] = useState<number>(0);
  const [interval, setInterval] = useState<number>(0);
  const [intervalVariation, setIntervalVariation] = useState<number>(0);
  const [maxDistance, setMaxDistance] = useState<number>(0);
  const [minDistance, setMinDistance] = useState<number>(0);
  const [pitchVariation, setPitchVariation] = useState<number>(0);
  const [positional, setPositional] = useState<boolean>(false);
  const [elevation, setElevation] = useState<number>(0);
  const [volume, setVolume] = useState<number>(0);
  const [volumeVariation, setVolumeVariation] = useState<number>(0);
  const [fixedVariance, setFixedVariance] = useState<number>(0);
  const [generatedType, setGeneratedType] = useState<number>(0);
  const [hours, setHours] = useState<number>(0);
  const [times, setTimes] = useState<number>(0);

  const audioBugfferRef = useRef<AudioBufferSourceNode|null>(null);

  const onBtnAddSound = (resRef: string) => {
    tab.addSound(resRef);
  }

  const onBtnRemoveSound = (e: React.MouseEvent<HTMLButtonElement>, index: number) => {
    e.preventDefault();
    tab.removeSound(index);
  }

  const onBtnPlaySound = (e: React.MouseEvent<HTMLButtonElement>, index: number) => {
    e.preventDefault();
    
    if(audioBugfferRef.current){
      audioBugfferRef.current.disconnect();
      audioBugfferRef.current = null;
    }

    const resRef = sounds[index];
    KotOR.AudioLoader.LoadSound(resRef).then((data: any) => {
      return KotOR.AudioEngine.GetAudioEngine().audioCtx.decodeAudioData(data.buffer as ArrayBuffer).then((buffer: AudioBuffer) => {
        const bufferSourceNode = KotOR.AudioEngine.GetAudioEngine().audioCtx.createBufferSource();
        bufferSourceNode.buffer = buffer;
        bufferSourceNode.connect(KotOR.AudioEngine.sfxChannel.getGainNode());
        bufferSourceNode.start(0, 0);
        audioBugfferRef.current = bufferSourceNode;
      });
    }).catch((error) => {
      console.warn(`Failed to play sound ${resRef}`, error);
    });
  }

  const onBtnStopSound = (e: React.MouseEvent<HTMLButtonElement>, index: number) => {
    e.preventDefault();
    if(audioBugfferRef.current){
      audioBugfferRef.current.disconnect();
      audioBugfferRef.current = null;
    }
  }

  const onBtnMoveUpSound = (e: React.MouseEvent<HTMLButtonElement>, index: number) => {
    e.preventDefault();
    tab.moveSoundUp(index);
  }

  const onBtnMoveDownSound = (e: React.MouseEvent<HTMLButtonElement>, index: number) => {
    e.preventDefault();
    tab.moveSoundDown(index);
  }

  // Helper functions using ForgeSound methods
  const onUpdateResRefField = (setter: (value: string) => void, property: keyof ForgeSound) => 
    tab.sound.createResRefFieldHandler(setter, property, tab.sound, tab);
  
  const onUpdateCExoStringField = (setter: (value: string) => void, property: keyof ForgeSound) => 
    tab.sound.createCExoStringFieldHandler(setter, property, tab.sound, tab);
  
  const onUpdateCExoLocStringField = (setter: (value: KotOR.CExoLocString) => void, property: keyof ForgeSound) => 
    tab.sound.createCExoLocStringFieldHandler(setter, property, tab.sound, tab);
  
  const onUpdateNumberField = (setter: (value: number) => void, property: keyof ForgeSound, parser: (value: number) => number = (v) => v) => 
    tab.sound.createNumberFieldHandler(setter, property, tab.sound, tab, parser);

  const onUpdateDecimalField = (setter: (value: number) => void, property: keyof ForgeSound) => 
    tab.sound.createDecimalFieldHandler(setter, property, tab.sound, tab);
  
  const onUpdateBooleanField = (setter: (value: boolean) => void, property: keyof ForgeSound) => 
    tab.sound.createBooleanFieldHandler(setter, property, tab.sound, tab);

  const onSoundChange = useCallback(() => {
    if(!tab || !tab.sound || !tab.blueprint) return;
    setLocName(tab.sound.locName);
    setTag(tab.sound.tag);
    setComments(tab.sound.comment || '');
    setSounds([...tab.sound.soundResRefs]);
    setActive(tab.sound.active);
    setLooping(tab.sound.looping);
    setRandom(tab.sound.random);
    setRandomPosition(tab.sound.randomPosition);
    setInterval(tab.sound.interval);
    setIntervalVariation(tab.sound.intervalVariation);
    setMaxDistance(tab.sound.maxDistance);
    setMinDistance(tab.sound.minDistance);
    setPitchVariation(tab.sound.pitchVariation);
    setPositional(tab.sound.positional);
    setElevation(tab.sound.elevation);
    setVolume(tab.sound.volume);
    setVolumeVariation(tab.sound.volumeVariation);
    setHours(tab.sound.hours);
    setTimes(tab.sound.times);
    setRandomRangeX(tab.sound.randomRangeX);
    setRandomRangeY(tab.sound.randomRangeY);
    setContinuous(tab.sound.continuous);
    setPriority(tab.sound.priority);
  }, [tab]);

  /** Area-wide, positional, or positional with a random offset. Random Position turns off again on a second click. */
  const pickSoundType = (type: 'global' | 'positional' | 'randomPosition') => {
    if(type === 'global' ? !tab.sound.positional : type === 'positional' && tab.sound.positional) return;
    tab.sound.positional = type !== 'global';
    tab.sound.randomPosition = type === 'randomPosition' && !tab.sound.randomPosition;
    setPositional(tab.sound.positional);
    setRandomPosition(tab.sound.randomPosition);
    tab.sound.calculatePriority();
    setPriority(tab.sound.priority);
    tab.updateFile();
  }

  const onUpdateLooping = (looping: boolean) => {
    setLooping(looping);
    tab.sound.looping = looping;
    tab.sound.calculatePriority();
    setPriority(tab.sound.priority);
    tab.updateFile();
  }

  useEffect(() => {
    if(!tab) return;
    onSoundChange();
    tab.addEventListener('onEditorFileLoad', onSoundChange);
    tab.addEventListener('onSoundChange', onSoundChange);
    return () => {
      tab.removeEventListener('onEditorFileLoad', onSoundChange);
      tab.removeEventListener('onSoundChange', onSoundChange);
    };
  }, [tab, onSoundChange]);

  const tabs: SubTab[] = [
    {
      id: 'basic',
      label: 'Basic',
      headerIcon: 'fa-volume-high',
      headerTitle: 'Basic',
      content: (
        <table style={{width: '100%'}}>
          <tbody>
            <FormField label="Emitter">
              <div className="forge-btn-group">
                  <button className="forge-btn forge-btn--primary" onClick={() => tab.startEmitter()}>Start</button>
                  <button className="forge-btn forge-btn--primary" onClick={() => tab.stopEmitter()}>Stop</button>
                </div>
            </FormField>
            <FormField 
              label="Name" 
              info="The name of the sound object. This is what players will see in-game and can be localized for different languages."
            >
              <CExoLocStringEditor 
                value={locName}
                onChange={onUpdateCExoLocStringField(setLocName, 'locName')}
              />
            </FormField>
            <FormField label="Tag">
              <input type="text" maxLength={32} value={tag} onChange={onUpdateCExoStringField(setTag, 'tag')} />
            </FormField>
            <FormField label="Comments">
              <textarea value={comments} onChange={onUpdateCExoStringField(setComments, 'comment')}></textarea>
            </FormField>
            <FormField label="Active">
              <input type="checkbox" checked={active} onChange={onUpdateBooleanField(setActive, 'active')} />
            </FormField>
            <FormField label="Priority">
              <ForgeTwoDAIndexField
                  table="prioritygroups"
                  value={priority}
                  emptyLabel="prioritygroups.2da not loaded"
                  onChange={(value) => {
                    const next = clampByte(value);
                    setPriority(next);
                    tab.sound.setProperty('priority', next);
                    tab.updateFile();
                  }}
                />
            </FormField>
            <FormField label="Sounds">
              <div className="forge-btn-group">
                  <button className="forge-btn forge-btn--primary" onClick={() => openResRefBrowser('wav', (resRef) => onBtnAddSound(resRef))}>
                    <i className="fa-solid fa-plus"></i> Add Sound
                  </button>
                </div>
                <div className="sound-items">
                  {sounds.map((sound, index) => (
                    <div className="sound-item" key={`sound-item-${index}-${sound}`}>
                      <span className="sound-item-name">{sound}</span>
                      <div className="sound-item-buttons">
                        <button className="forge-btn forge-btn--primary" onClick={(e) => onBtnPlaySound(e, index)} title="Play Sound" aria-label={`Play Sound: ${sound}`}><i className="fa-solid fa-play" aria-hidden></i></button>
                        <button className="forge-btn forge-btn--primary" onClick={(e) => onBtnStopSound(e, index)} title="Stop Sound" aria-label={`Stop Sound: ${sound}`}><i className="fa-solid fa-stop" aria-hidden></i></button>
                        <button className="forge-btn forge-btn--primary" onClick={(e) => onBtnMoveUpSound(e, index)} title="Move Up" aria-label={`Move Up: ${sound}`}><i className="fa-solid fa-up-long" aria-hidden></i></button>
                        <button className="forge-btn forge-btn--primary" onClick={(e) => onBtnMoveDownSound(e, index)} title="Move Down" aria-label={`Move Down: ${sound}`}><i className="fa-solid fa-down-long" aria-hidden></i></button>
                        <button className="forge-btn forge-btn--primary" onClick={(e) => onBtnRemoveSound(e, index)} title="Remove Sound" aria-label={`Remove Sound: ${sound}`}><i className="fa-solid fa-xmark" aria-hidden></i></button>
                      </div>
                    </div>
                  ))}
                </div>
            </FormField>
            <FormField label="Volume">
              <div className="flex-horizontal">
                  <span className="form-label pr-2" style={{width: '100px'}}>{volume}</span>
                  <input type="range" min="0" max="127" step="1" value={volume} onChange={(e) => { setVolume(Number(e.target.value)); tab.sound.volume = Number(e.target.value); tab.updateFile({ coalesceKey: 'volume' }); }} title={volume.toString()} />
                </div>
            </FormField>
            <FormField label="Volume Variation">
              <div className="flex-horizontal">
                  <span className="form-label pr-2" style={{width: '100px'}}>{volumeVariation}</span>
                  <input type="range" min="0" max="127" step="1" value={volumeVariation} onChange={(e) => { setVolumeVariation(Number(e.target.value)); tab.sound.volumeVariation = Number(e.target.value); tab.updateFile({ coalesceKey: 'volumeVariation' }); }} title={volumeVariation.toString()} />
                </div>
            </FormField>
            <FormField label="Pitch Variation">
              <div className="flex-horizontal">
                  <span className="form-label pr-2" style={{width: '100px'}}>{pitchVariation.toFixed(2)}</span>
                  <input type="range" min="0" max="1" step="0.01" value={pitchVariation} onChange={(e) => { setPitchVariation(Number(e.target.value)); tab.sound.pitchVariation = Number(e.target.value); tab.updateFile({ coalesceKey: 'pitchVariation' }); }} title={pitchVariation.toFixed(2)} />
                </div>
            </FormField>
            <FormField label="Interval">
              <div className="flex-horizontal">
                  <span className="form-label pr-2" style={{width: '100px'}}>{interval}</span>
                  <input type="number" min="0" step="0.01" value={interval} onChange={onUpdateNumberField(setInterval, 'interval')} title={interval.toString()} />
                </div>
            </FormField>
            <FormField label="Interval Variation">
              <div className="flex-horizontal">
                  <span className="form-label pr-2" style={{width: '100px'}}>{intervalVariation}</span>
                  <input type="number" min="0" step="0.01" value={intervalVariation} onChange={onUpdateNumberField(setIntervalVariation, 'intervalVariation')} title={intervalVariation.toString()} />
                </div>
            </FormField>
            <FormField label="Play Style">
              <div className="forge-btn-group">
                  <button className={`forge-btn ${!looping ? 'forge-btn--primary is-active' : ''}`} aria-pressed={!looping} onClick={() => { onUpdateLooping(false); }}>Single Shot</button>
                  <button className={`forge-btn ${looping ? 'forge-btn--primary is-active' : ''}`} aria-pressed={looping} onClick={() => { onUpdateLooping(true); }}>Looping</button>
                </div>
            </FormField>
            <FormField label="Play Order">
              <div className="forge-btn-group">
                  <button className={`forge-btn ${!random ? 'forge-btn--primary is-active' : ''}`} aria-pressed={!random} onClick={() => { tab.sound.random = false; setRandom(tab.sound.random); tab.updateFile(); }}>Sequential</button>
                  <button className={`forge-btn ${random ? 'forge-btn--primary is-active' : ''}`} aria-pressed={random} onClick={() => { tab.sound.random = true; setRandom(tab.sound.random); tab.updateFile(); }}>Random</button>
                </div>
            </FormField>
          </tbody>
        </table>
      )
    },
    {
      id: 'position',
      label: 'Position',
      headerIcon: 'fa-location-dot',
      headerTitle: 'Position',
      content: (
        <table style={{width: '100%'}}>
          <tbody>
            <tr>
              <td></td>
              <td style={{textAlign: 'center'}}>
                {/* position typebutton group */}
                <div className="forge-btn-group">
                  <button className={`forge-btn ${positional == false ? 'forge-btn--primary is-active' : ''}`} aria-pressed={positional == false} onClick={() => pickSoundType('global')}>Area-Wide</button>
                  <button className={`forge-btn ${positional == true ? 'forge-btn--primary is-active' : ''}`} aria-pressed={positional == true} onClick={() => pickSoundType('positional')}>Positional</button>
                  <button className={`forge-btn ${randomPosition == true ? 'forge-btn--primary is-active' : ''}`} aria-pressed={randomPosition == true} onClick={() => pickSoundType('randomPosition')}>Random Position</button>
                </div>
              </td>
            </tr>
            <FormField label="Min Distance">
              <ForgeNumberField className="" min={0} step="0.01" value={minDistance} onCommit={onUpdateDecimalField(setMinDistance, 'minDistance')} disabled={!positional} />
            </FormField>
            <FormField label="Max Distance">
              <ForgeNumberField className="" min={0} step="0.01" value={maxDistance} onCommit={onUpdateDecimalField(setMaxDistance, 'maxDistance')} disabled={!positional} />
            </FormField>
            <FormField label="Elevation">
              <ForgeNumberField className="" step="0.01" value={elevation} onCommit={onUpdateDecimalField(setElevation, 'elevation')} disabled={!positional} />
            </FormField>
            <FormField label="Random Range X">
              <ForgeNumberField className="" min={0} step="0.01" value={randomRangeX} onCommit={onUpdateDecimalField(setRandomRangeX, 'randomRangeX')} disabled={!randomPosition} />
            </FormField>
            <FormField label="Random Range Y">
              <ForgeNumberField className="" min={0} step="0.01" value={randomRangeY} onCommit={onUpdateDecimalField(setRandomRangeY, 'randomRangeY')} disabled={!randomPosition} />
            </FormField>
          </tbody>
        </table>
      )
    },
  ];

  return <SubTabHost tabs={tabs} defaultTab="basic" />;
};
