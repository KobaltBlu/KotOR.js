import { EditorFile } from "@apps/forge/EditorFile";
import { writeFileSafely } from "@core/filesystem/writeFileSafely";
import * as path from "path";
import * as KotOR from "@apps/forge/KotOR";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabAudioPlayerState } from "@apps/forge/states/tabs/TabAudioPlayerState";
import { pathParse } from "@apps/forge/helpers/PathParse";
import { getSessionSettings } from "@apps/forge/settings/forgeSessionSettings";
import { ForgeFileSystem, ForgeFileSystemResponseType } from "@apps/forge/ForgeFileSystem";
import { forgeAudioSettings } from "@apps/forge/settings/forgeEditorsSettings";
import { notifyError, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import { ForgeStatusBarState } from "@apps/forge/states/ForgeStatusBarState";
import { AudioFileAudioType } from "@core/enums/audio/AudioFileAudioType";
import { AudioFileWaveEncoding } from "@core/enums/audio/AudioFileWaveEncoding";

declare const dialog: any;

export type AudioPlayerEventListenerTypes =
  | "onPlay"
  | "onPause"
  | "onStop"
  | "onLoad"
  | "onVolume"
  | "onLoop"
  | "onOpen"
  | "onOstState"
  | "onFloatingMiniPlayerPrefs";

/** How a load ended. `superseded`: something else was asked for meanwhile. */
type LoadOutcome = "loaded" | "failed" | "superseded";

export interface TabManagerEventListeners {
  onPlay: Function[];
  onPause: Function[];
  onStop: Function[];
  onLoad: Function[];
  onVolume: Function[];
  onLoop: Function[];
  onOpen: Function[];
  onOstState: Function[];
  onFloatingMiniPlayerPrefs: Function[];
}

export type AudioPlayerOstStatePayload = {
  active: boolean;
  /** Resolved track title (TLK from Description, or DisplayName, or row label). */
  label: string;
  /** Index into `playlist` / `queueLabels` for the current track, or -1. */
  trackIndex: number;
  total: number;
  shuffle: boolean;
  /** 1-based position in the current play order. */
  queuePosition: number;
  /** Titles in playlist table order (ambient OST or manual queue). */
  queueLabels: string[];
};

export type AudioPlaylistStreamEntry = {
  type: "stream_music";
  id: string;
  title: string;
  resRef: string;
  label: string;
  /** Index in `getAmbientMusicPlaylistEntries` order. */
  ambientPhysicalIndex: number;
};

export type AudioPlaylistEditorEntry = {
  type: "editor_file";
  id: string;
  title: string;
  file: EditorFile;
};

export type AudioPlaylistEntry = AudioPlaylistStreamEntry | AudioPlaylistEditorEntry;

export type AmbientMusicOstEntry = {
  resRef: string;
  /** 2DA row label (`__rowlabel`). */
  label: string;
  /** TLK text from `Description` StrRef, else `DisplayName`, else `label`. */
  displayName: string;
};

export type AudioPlayerStopOptions = {
  /**
   * When false, `onStop` is not fired (e.g. Pause — scrubber stays at pause position).
   * Default true so Stop resets the UI track position.
   */
  emitStopEvent?: boolean;
};

export class AudioPlayerState {
  
  // this.gainNode = AudioEngine.GetAudioEngine.audioCtx.createGain;
  // this.gainNode.gain.value = 0.25;
  // this.source = AudioEngine.GetAudioEngine.audioCtx.createBufferSource;
  static file?: EditorFile;
  static audioFile?: KotOR.AudioFile;
  static buffer: any;

  static eventListeners: TabManagerEventListeners = {
    onPlay: [],
    onPause: [],
    onStop: [],
    onLoad: [],
    onVolume: [],
    onLoop: [],
    onOpen: [],
    onOstState: [],
    onFloatingMiniPlayerPrefs: [],
  };

  /**
   * localStorage: floating mini player visibility.
   * - `"0"` — user opted in (visible) via Audio menu “Show mini audio player”.
   * - `"1"` — user dismissed / hid from the mini player chrome.
   * - absent — hidden by default (Forge startup).
   */
  static readonly FLOATING_MINI_LS_DISMISSED = "forge.miniPlayer.dismissed";
  /** localStorage: JSON `{ left, top }` for last floating position. */
  static readonly FLOATING_MINI_LS_BOUNDS = "forge.miniPlayer.bounds";

  /**
   * Opts the floating mini player in (visible) and notifies listeners.
   */
  static showFloatingMiniPlayer(): void {
    try {
      localStorage.setItem(AudioPlayerState.FLOATING_MINI_LS_DISMISSED, "0");
    } catch {
      /* ignore */
    }
    AudioPlayerState.ProcessEventListener("onFloatingMiniPlayerPrefs", []);
  }

  /** Hides the floating mini player (same effect as the mini player dismiss control). */
  static hideFloatingMiniPlayer(): void {
    try {
      localStorage.setItem(AudioPlayerState.FLOATING_MINI_LS_DISMISSED, "1");
    } catch {
      /* ignore */
    }
    AudioPlayerState.ProcessEventListener("onFloatingMiniPlayerPrefs", []);
  }

  static isFloatingMiniPlayerVisible(): boolean {
    try {
      const stored = localStorage.getItem(AudioPlayerState.FLOATING_MINI_LS_DISMISSED);
      if (stored === "0") {
        return true;
      }
      if (stored === "1") {
        return false;
      }
    } catch {
      /* ignore */
    }
    return getSessionSettings().showFloatingMiniPlayer;
  }

  static toggleFloatingMiniPlayer(): void {
    if (AudioPlayerState.isFloatingMiniPlayerVisible()) {
      AudioPlayerState.hideFloatingMiniPlayer();
    } else {
      AudioPlayerState.showFloatingMiniPlayer();
    }
  }
  
  static analyser: AnalyserNode;
  static analyserBufferLength: number; 
  static analyserData: Uint8Array;
  static source: AudioBufferSourceNode;
  static gainNode: GainNode;
  static volume: number = 0.25;
  static loading: boolean;
  static position: number;
  static startedAt: number;
  static pausedAt: number;
  static playing: boolean;
  static loop: boolean;
  static loopId: NodeJS.Timeout;

  /** When true, queue was built from `ambientmusic.2da` (streammusic). */
  static ostMode: boolean = false;
  /** Unified queue: OST stream entries and/or user-picked editor files. */
  static playlist: AudioPlaylistEntry[] = [];
  /** Permutation of `0..playlist.length-1` — play order (shuffled or sequential). */
  static playOrder: number[] = [];
  static playCursor: number = 0;
  /** Shuffle play order for OST and manual playlists. */
  static ostShuffle: boolean = false;
  private static ostStarting: boolean = false;
  /** Counts what the player was asked to do, so a slow load can tell that it is no longer wanted. */
  private static request: number = 0;

  private static shuffleInPlace(order: number[]): void {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
  }

  private static rebuildPlayOrder(): void {
    const n = AudioPlayerState.playlist.length;
    if (!n) {
      AudioPlayerState.playOrder = [];
      return;
    }
    const order = Array.from({ length: n }, (_, i) => i);
    if (AudioPlayerState.ostShuffle) {
      AudioPlayerState.shuffleInPlace(order);
    }
    AudioPlayerState.playOrder = order;
  }

  /**
   * Sets shuffle preference. Rebuilds play order and keeps the current track when possible.
   */
  static setOstShuffle(shuffle: boolean): void {
    AudioPlayerState.ostShuffle = shuffle;
    if (!AudioPlayerState.playlist.length || !AudioPlayerState.playOrder.length) {
      AudioPlayerState.emitOstState();
      return;
    }
    const physical = AudioPlayerState.playOrder[AudioPlayerState.playCursor];
    AudioPlayerState.rebuildPlayOrder();
    let nextCursor = AudioPlayerState.playOrder.indexOf(physical);
    if (nextCursor < 0) {
      nextCursor = 0;
    }
    AudioPlayerState.playCursor = nextCursor;
    AudioPlayerState.emitOstState();
  }

  /** Physical index into `playlist` for the track currently loaded in the play order. */
  static getCurrentOstPhysicalIndex(): number {
    if (!AudioPlayerState.playOrder.length || !AudioPlayerState.playlist.length) {
      return -1;
    }
    return AudioPlayerState.playOrder[AudioPlayerState.playCursor];
  }

  static AddEventListener(type: AudioPlayerEventListenerTypes, cb: Function){
    if(Array.isArray(AudioPlayerState.eventListeners[type])){
      let ev = AudioPlayerState.eventListeners[type];
      let index = ev.indexOf(cb);
      if(index == -1){
        ev.push(cb);
      }else{
        console.warn('Event Listener: Already added', type);
      }
    }else{
      console.warn('Event Listener: Unsupported', type);
    }
  }

  static RemoveEventListener(type: AudioPlayerEventListenerTypes, cb: Function){
    if(Array.isArray(AudioPlayerState.eventListeners[type])){
      let ev = AudioPlayerState.eventListeners[type];
      let index = ev.indexOf(cb);
      if(index >= 0){
        ev.splice(index, 1);
      }else{
        console.warn('Event Listener: Already removed', type);
      }
    }else{
      console.warn('Event Listener: Unsupported', type);
    }
  }

  static ProcessEventListener(type: AudioPlayerEventListenerTypes, args: any[] = []){
    if(Array.isArray(AudioPlayerState.eventListeners[type])){
      let ev = AudioPlayerState.eventListeners[type];
      for(let i = 0; i < ev.length; i++){
        const callback = ev[i];
        if(typeof callback === 'function'){
          callback(...args);
        }
      }
    }else{
      console.warn('Event Listener: Unsupported', type);
    }
  }

  static TriggerEventListener(type: AudioPlayerEventListenerTypes, args: any[] = []){
    AudioPlayerState.ProcessEventListener(type, args);
  }

  /**
   * Opens or focuses the full Audio Player tab (`TabAudioPlayerState`, single-instance).
   * Does not change the current track or queue.
   */
  static openAudioPlayerTab(): void {
    ForgeState.tabManager.addTab(new TabAudioPlayerState());
  }

  static OpenAudio(file: EditorFile){
    AudioPlayerState.openAudioPlayerTab();

    const hasManualQueue =
      !AudioPlayerState.ostMode && AudioPlayerState.playlist.length > 0;

    if (hasManualQueue) {
      const physicalIndex = AudioPlayerState.playlist.length;
      AudioPlayerState.appendEditorFilesToPlaylist([file]);
      void AudioPlayerState.seekPlaylistToPhysicalIndex(physicalIndex);
      return;
    }

    AudioPlayerState.clearOstMode();
    AudioPlayerState.Reset();
    AudioPlayerState.Stop();

    AudioPlayerState.file = file;
    // Until this one is read, there is nothing to play: not the sound before it either.
    AudioPlayerState.audioFile = undefined;
    AudioPlayerState.buffer = null;
    if(file instanceof EditorFile){
      AudioPlayerState.loading = true;
      const failed = (e: unknown) => {
        console.error(e);
        if(AudioPlayerState.file !== file) return;
        AudioPlayerState.file = undefined;
        AudioPlayerState.loading = false;
        AudioPlayerState.publishNowPlayingStatus();
        notifyError(`${file.getFilename()} couldn't be opened.`);
      };
      file.readFile().then( (response) => {
        if(AudioPlayerState.file !== file) return;
        try{
          if(!response.buffer ){
            throw new Error('Audio Buffer is undefined');
          }
          AudioPlayerState.audioFile = new KotOR.AudioFile(response.buffer);
          AudioPlayerState.audioFile.filename = file.resref+'.'+file.ext;
          AudioPlayerState.publishNowPlayingStatus();
          // Not if Stop was pressed meanwhile.
          if(AudioPlayerState.loading){
            AudioPlayerState.Play();
          }
          AudioPlayerState.ProcessEventListener('onOpen', [AudioPlayerState.audioFile]);
        }
        catch (e) {
          failed(e);
        }
      }, failed);
    }
  }

  /**
   * Resolve visible track name: `Description` (TLK StrRef), then `DisplayName`, then row label / resref.
   */
  private static resolveAmbientMusicDisplayName(
    row: any,
    rowLabel: string,
    resRef: string
  ): string {
    const descCol = row.description ?? row.Description;
    if (descCol != null && descCol !== '****' && String(descCol).trim() !== '') {
      const parsed = KotOR.TwoDAObject.cellParser(descCol);
      if (parsed != null) {
        const strRef = KotOR.TwoDAObject.normalizeValue(descCol, 'number', -1);
        const strings = KotOR.TLKManager?.TLKStrings;
        if (strRef >= 0 && strings && strRef < strings.length) {
          const tlk = strings[strRef];
          const val = tlk?.Value;
          if (val != null && String(val).trim() !== '') {
            return String(val).replace(/\0[\s\S]*$/g, '').trim();
          }
        }
      }
    }
    const dnCol = row.displayname ?? row.DisplayName;
    if (dnCol != null && dnCol !== '****') {
      const s = KotOR.TwoDAObject.normalizeValue(dnCol, 'string', '') as string;
      if (s && String(s).trim() !== '') {
        let t = String(s).trim();
        if (
          (t.startsWith('"') && t.endsWith('"')) ||
          (t.startsWith("'") && t.endsWith("'"))
        ) {
          t = t.slice(1, -1);
        }
        return t;
      }
    }
    const rl = String(rowLabel || '').trim();
    if (rl) {
      return rl;
    }
    return resRef;
  }

  /**
   * Rows from `ambientmusic.2da` with a non-empty `resource` (not ****), in table order.
   */
  static getAmbientMusicPlaylistEntries(): AmbientMusicOstEntry[] {
    const twoda = KotOR.TwoDAManager.datatables.get('ambientmusic') as KotOR.TwoDAObject | undefined;
    if (!twoda?.rows || typeof twoda.RowCount !== 'number') {
      return [];
    }
    const out: AmbientMusicOstEntry[] = [];
    for (let i = 0; i < twoda.RowCount; i++) {
      const row = twoda.rows[i];
      if (!row) {
        continue;
      }
      const raw = row.resource;
      if (raw == null || raw === '****') {
        continue;
      }
      const resRef = String(raw).trim();
      if (!resRef) {
        continue;
      }
      const label = row.__rowlabel != null && String(row.__rowlabel).length
        ? String(row.__rowlabel)
        : resRef;
      const displayName = AudioPlayerState.resolveAmbientMusicDisplayName(row, label, resRef);
      out.push({ resRef, label, displayName });
    }
    return out;
  }

  static readonly STATUS_BAR_NOW_PLAYING_ID = "audio.nowPlaying";

  /** Publish or clear the app-footer now-playing item. */
  static publishNowPlayingStatus(): void {
    const name = String(AudioPlayerState.audioFile?.filename ?? "").trim();
    if (!name) {
      ForgeStatusBarState.removeItem(AudioPlayerState.STATUS_BAR_NOW_PLAYING_ID);
      return;
    }
    const pl = AudioPlayerState.playlist;
    const order = AudioPlayerState.playOrder;
    let suffix = "";
    if (pl.length > 1 && order.length > 0) {
      const kind = AudioPlayerState.ostMode ? "OST" : "Queue";
      suffix = ` · ${kind} ${AudioPlayerState.playCursor + 1}/${pl.length}`;
    }
    const stateLabel = AudioPlayerState.playing
      ? "Playing"
      : AudioPlayerState.pausedAt > 0
        ? "Paused"
        : "";
    const text = stateLabel ? `${stateLabel}  ${name}${suffix}` : `${name}${suffix}`;
    ForgeStatusBarState.setItem({
      id: AudioPlayerState.STATUS_BAR_NOW_PLAYING_ID,
      text,
      title: "Open Audio Player",
      align: "end",
      onClick: () => {
        AudioPlayerState.openAudioPlayerTab();
      },
    });
  }

  static emitOstState(): void {
    const pl = AudioPlayerState.playlist;
    const order = AudioPlayerState.playOrder;
    const ostActive =
      AudioPlayerState.ostMode && pl.length > 0 && order.length > 0;
    const physical =
      order.length > 0 ? order[AudioPlayerState.playCursor] : -1;
    const entry =
      physical >= 0 && physical < pl.length ? pl[physical] : undefined;
    const label = entry ? entry.title : "";
    const queueLabels = pl.map((e) => e.title);
    const payload: AudioPlayerOstStatePayload = {
      active: ostActive,
      label,
      trackIndex: physical,
      total: pl.length,
      shuffle: AudioPlayerState.ostShuffle,
      queuePosition: order.length > 0 ? AudioPlayerState.playCursor + 1 : 0,
      queueLabels,
    };
    AudioPlayerState.ProcessEventListener("onOstState", [payload]);
    AudioPlayerState.publishNowPlayingStatus();
  }

  static clearOstMode(): void {
    AudioPlayerState.ostMode = false;
    AudioPlayerState.playlist = [];
    AudioPlayerState.playOrder = [];
    AudioPlayerState.playCursor = 0;
    AudioPlayerState.emitOstState();
  }

  static stopAmbientMusicOst(): void {
    AudioPlayerState.clearOstMode();
    AudioPlayerState.Stop();
  }

  private static async loadGameMusicResRef(resRef: string, displayTitle: string, request: number): Promise<void> {
    const filePath = path.join("streammusic", `${resRef}.wav`);
    const buffer = await KotOR.GameFileSystem.readFile(filePath);
    if (request !== AudioPlayerState.request) return;
    AudioPlayerState.file = undefined;
    AudioPlayerState.audioFile = new KotOR.AudioFile(buffer);
    AudioPlayerState.audioFile.filename = `${displayTitle} (${resRef})`;
    AudioPlayerState.buffer = null;
    AudioPlayerState.ProcessEventListener("onOpen", [AudioPlayerState.audioFile]);
    AudioPlayerState.emitOstState();
  }

  private static async loadEditorFileForPlayback(file: EditorFile, request: number): Promise<void> {
    const response = await file.readFile();
    if (request !== AudioPlayerState.request) return;
    if (!response.buffer) {
      throw new Error("Audio Buffer is undefined");
    }
    AudioPlayerState.file = file;
    AudioPlayerState.audioFile = new KotOR.AudioFile(response.buffer);
    AudioPlayerState.audioFile.filename = `${file.resref}.${file.ext}`;
    AudioPlayerState.buffer = null;
    AudioPlayerState.ProcessEventListener("onOpen", [AudioPlayerState.audioFile]);
    AudioPlayerState.emitOstState();
  }

  /**
   * Tries the track at `playCursor`; on missing file, advances in play order up to one full pass.
   */
  private static async loadPlaylistCursorWithRetry(attempts = 0, request = ++AudioPlayerState.request): Promise<LoadOutcome> {
    const n = AudioPlayerState.playlist.length;
    if (!n || !AudioPlayerState.playOrder.length || attempts >= n) {
      if (n && AudioPlayerState.ostMode) {
        notifyError("None of the game's music files could be read.");
      }
      return "failed";
    }
    const physical = AudioPlayerState.playOrder[AudioPlayerState.playCursor];
    const t = AudioPlayerState.playlist[physical];
    if (!t) {
      return "failed";
    }
    try {
      if (t.type === "stream_music") {
        await AudioPlayerState.loadGameMusicResRef(t.resRef, t.title, request);
      } else {
        await AudioPlayerState.loadEditorFileForPlayback(t.file, request);
      }
      return request === AudioPlayerState.request ? "loaded" : "superseded";
    } catch (e) {
      if (request !== AudioPlayerState.request) return "superseded";
      console.warn("Playlist: could not load track", t, e);
      if (t.type === "editor_file") {
        notifyError(`${t.title} couldn't be opened.`);
      }
      AudioPlayerState.playCursor = (AudioPlayerState.playCursor + 1) % n;
      return AudioPlayerState.loadPlaylistCursorWithRetry(attempts + 1, request);
    }
  }

  static async startAmbientMusicOst(): Promise<void> {
    if (AudioPlayerState.ostStarting) {
      return;
    }
    const entries = AudioPlayerState.getAmbientMusicPlaylistEntries();
    if (!entries.length) {
      notifyError("There's no game music to play. Load a game directory first.");
      return;
    }
    AudioPlayerState.ostStarting = true;
    try {
      AudioPlayerState.playlist = entries.map((t, i) => ({
        type: "stream_music" as const,
        id: `ambient-${i}-${t.resRef}`,
        title: t.displayName,
        resRef: t.resRef,
        label: t.label,
        ambientPhysicalIndex: i,
      }));
      AudioPlayerState.ostMode = true;
      AudioPlayerState.rebuildPlayOrder();
      AudioPlayerState.playCursor = 0;
      AudioPlayerState.Reset();
      AudioPlayerState.Stop();
      const outcome = await AudioPlayerState.loadPlaylistCursorWithRetry();
      if (outcome === "superseded") {
        AudioPlayerState.emitOstState();
        return;
      }
      if (outcome === "failed") {
        AudioPlayerState.clearOstMode();
        return;
      }
      AudioPlayerState.emitOstState();
      AudioPlayerState.Play();
    } finally {
      AudioPlayerState.ostStarting = false;
    }
  }

  static async skipOst(delta: number): Promise<void> {
    if (!AudioPlayerState.playOrder.length) {
      return;
    }
    const n = AudioPlayerState.playOrder.length;
    AudioPlayerState.playCursor =
      (AudioPlayerState.playCursor + delta + n) % n;
    AudioPlayerState.Stop();
    const outcome = await AudioPlayerState.loadPlaylistCursorWithRetry();
    if (outcome === "superseded") {
      AudioPlayerState.emitOstState();
      return;
    }
    if (outcome === "loaded") {
      AudioPlayerState.Play();
    } else if (AudioPlayerState.ostMode) {
      AudioPlayerState.stopAmbientMusicOst();
    } else {
      AudioPlayerState.emitOstState();
    }
  }

  /**
   * Jump to a playlist row by physical index (0..playlist.length-1).
   * When OST is off and the row is an ambient stream entry, starts OST from the full table.
   */
  static async seekOstToPhysicalIndex(physicalIndex: number): Promise<void> {
    const entries = AudioPlayerState.getAmbientMusicPlaylistEntries();
    if (physicalIndex < 0 || physicalIndex >= entries.length) {
      return;
    }
    if (AudioPlayerState.ostStarting) {
      return;
    }

    if (!AudioPlayerState.ostMode) {
      AudioPlayerState.ostStarting = true;
      try {
        AudioPlayerState.playlist = entries.map((t, i) => ({
          type: "stream_music" as const,
          id: `ambient-${i}-${t.resRef}`,
          title: t.displayName,
          resRef: t.resRef,
          label: t.label,
          ambientPhysicalIndex: i,
        }));
        AudioPlayerState.ostMode = true;
        AudioPlayerState.rebuildPlayOrder();
        AudioPlayerState.playCursor = Math.max(
          0,
          AudioPlayerState.playOrder.indexOf(physicalIndex),
        );
        AudioPlayerState.Reset();
        AudioPlayerState.Stop();
        const outcome = await AudioPlayerState.loadPlaylistCursorWithRetry();
        if (outcome === "superseded") {
          AudioPlayerState.emitOstState();
          return;
        }
        if (outcome === "failed") {
          AudioPlayerState.clearOstMode();
          return;
        }
        AudioPlayerState.emitOstState();
        AudioPlayerState.Play();
      } finally {
        AudioPlayerState.ostStarting = false;
      }
      return;
    }

    const pos = AudioPlayerState.playOrder.indexOf(physicalIndex);
    if (pos < 0) {
      return;
    }
    AudioPlayerState.playCursor = pos;
    AudioPlayerState.Stop();
    const outcome = await AudioPlayerState.loadPlaylistCursorWithRetry();
    if (outcome === "superseded") {
      AudioPlayerState.emitOstState();
      return;
    }
    if (outcome === "loaded") {
      AudioPlayerState.Play();
    } else {
      AudioPlayerState.stopAmbientMusicOst();
    }
  }

  /**
   * Jump to a track in the current queue by its index in `playlist` (manual or OST).
   */
  static async seekPlaylistToPhysicalIndex(physicalIndex: number): Promise<void> {
    if (
      physicalIndex < 0 ||
      physicalIndex >= AudioPlayerState.playlist.length ||
      !AudioPlayerState.playOrder.length
    ) {
      return;
    }
    const pos = AudioPlayerState.playOrder.indexOf(physicalIndex);
    if (pos < 0) {
      return;
    }
    AudioPlayerState.playCursor = pos;
    AudioPlayerState.Stop();
    const outcome = await AudioPlayerState.loadPlaylistCursorWithRetry();
    if (outcome === "superseded") {
      AudioPlayerState.emitOstState();
      return;
    }
    if (outcome === "loaded") {
      AudioPlayerState.Play();
    } else if (AudioPlayerState.ostMode) {
      AudioPlayerState.stopAmbientMusicOst();
    } else {
      AudioPlayerState.emitOstState();
    }
  }

  static appendEditorFilesToPlaylist(files: EditorFile[]): void {
    if (!files.length) {
      return;
    }
    if (AudioPlayerState.ostMode) {
      AudioPlayerState.clearOstMode();
      AudioPlayerState.Stop();
    }
    for (const file of files) {
      const id = `ed-${file.resref}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      AudioPlayerState.playlist.push({
        type: "editor_file",
        id,
        title: file.getFilename(),
        file,
      });
    }
    if (!AudioPlayerState.playOrder.length) {
      AudioPlayerState.rebuildPlayOrder();
    }
    // New files go in after the one that is playing, which keeps its place.
    for (let added = AudioPlayerState.playOrder.length; added < AudioPlayerState.playlist.length; added++) {
      const order = AudioPlayerState.playOrder;
      const first = Math.min(order.length, AudioPlayerState.playCursor + 1);
      const at = AudioPlayerState.ostShuffle
        ? first + Math.floor(Math.random() * (order.length - first + 1))
        : order.length;
      order.splice(at, 0, added);
    }
    if (AudioPlayerState.playCursor >= AudioPlayerState.playOrder.length) {
      AudioPlayerState.playCursor = 0;
    }
    AudioPlayerState.emitOstState();
  }

  static removePlaylistPhysicalIndex(physicalIndex: number): void {
    if (
      physicalIndex < 0 ||
      physicalIndex >= AudioPlayerState.playlist.length
    ) {
      return;
    }
    const at = AudioPlayerState.playOrder.indexOf(physicalIndex);
    const wasCurrent = at >= 0 && at === AudioPlayerState.playCursor;
    const wasPlaying = AudioPlayerState.playing || AudioPlayerState.loading;
    AudioPlayerState.playlist.splice(physicalIndex, 1);
    if (!AudioPlayerState.playlist.length) {
      if (AudioPlayerState.ostMode) {
        AudioPlayerState.clearOstMode();
      } else {
        AudioPlayerState.playOrder = [];
        AudioPlayerState.playCursor = 0;
      }
      AudioPlayerState.Stop();
      AudioPlayerState.emitOstState();
      return;
    }
    // The others keep their order. The one after the current one takes its place, or the first after the last.
    AudioPlayerState.playOrder = AudioPlayerState.playOrder
      .filter((physical) => physical !== physicalIndex)
      .map((physical) => (physical > physicalIndex ? physical - 1 : physical));
    if (at >= 0 && at < AudioPlayerState.playCursor) {
      AudioPlayerState.playCursor--;
    }
    if (AudioPlayerState.playCursor >= AudioPlayerState.playOrder.length) {
      AudioPlayerState.playCursor = 0;
    }
    AudioPlayerState.emitOstState();
    if (wasCurrent) {
      AudioPlayerState.Stop();
      void AudioPlayerState.loadPlaylistCursorWithRetry().then((outcome) => {
        if (outcome === "loaded" && wasPlaying) {
          AudioPlayerState.Play();
        } else if (outcome === "failed" && AudioPlayerState.ostMode) {
          AudioPlayerState.stopAmbientMusicOst();
        }
      });
    }
  }

  static clearManualPlaylist(): void {
    if (AudioPlayerState.ostMode) {
      return;
    }
    if (!AudioPlayerState.playlist.length) {
      return;
    }
    AudioPlayerState.playlist = [];
    AudioPlayerState.playOrder = [];
    AudioPlayerState.playCursor = 0;
    AudioPlayerState.Stop();
    AudioPlayerState.emitOstState();
  }

  static async promptAppendAudioToPlaylist(): Promise<void> {
    const res = await ForgeFileSystem.OpenFile({
      ext: [".wav", ".mp3"],
      multiple: true,
    });
    const files: EditorFile[] = [];
    if (res.type === ForgeFileSystemResponseType.FILE_PATH_STRING && res.paths?.length) {
      for (const p of res.paths) {
        files.push(
          new EditorFile({
            path: p,
            useSystemFileSystem: true,
          }),
        );
      }
    } else if (res.handles?.length) {
      for (const h of res.handles as FileSystemFileHandle[]) {
        const parsed = pathParse(h.name);
        files.push(
          new EditorFile({
            path: EditorFile.referenceURIForSystemVirtualName(h.name),
            handle: h,
            filename: h.name,
            resref: parsed.name,
            ext: parsed.ext,
          }),
        );
      }
    }
    if (!files.length) {
      return;
    }
    AudioPlayerState.appendEditorFilesToPlaylist(files);
  }

  private static currentPlaylistEntryMatchesBuffer(): boolean {
    if (!AudioPlayerState.playlist.length || !AudioPlayerState.playOrder.length) {
      return true;
    }
    const physical = AudioPlayerState.playOrder[AudioPlayerState.playCursor];
    const ent = AudioPlayerState.playlist[physical];
    if (!ent || !AudioPlayerState.audioFile) {
      return false;
    }
    if (ent.type === "editor_file") {
      return AudioPlayerState.file === ent.file;
    }
    const fn = AudioPlayerState.audioFile.filename || "";
    return fn.includes(`(${ent.resRef})`);
  }

  private static async ensurePlaylistEntryLoaded(request: number): Promise<LoadOutcome> {
    if (!AudioPlayerState.playlist.length || !AudioPlayerState.playOrder.length) {
      return "loaded";
    }
    if (AudioPlayerState.currentPlaylistEntryMatchesBuffer()) {
      return "loaded";
    }
    return AudioPlayerState.loadPlaylistCursorWithRetry(0, request);
  }

  /** Decode the open sound. Neither callback runs if another sound was opened meanwhile. */
  static GetAudioBuffer(onBuffered?: (buffer: AudioBuffer) => void, onFailed?: (error: unknown) => void){
    if(AudioPlayerState.buffer){
      onBuffered?.(AudioPlayerState.buffer);
      return;
    }
    const audioFile = AudioPlayerState.audioFile;
    if(!audioFile) return;
    const decode = async (): Promise<AudioBuffer> => {
      const data: Uint8Array = await audioFile.getPlayableByteStream();
      // decodeAudioData detaches what it's given, and these bytes can be the
      // open file's own buffer (saved with the open tabs), so decode a copy.
      const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
      return KotOR.AudioEngine.GetAudioEngine().audioCtx.decodeAudioData(ab);
    };
    void decode().then((buffer) => {
      if(AudioPlayerState.audioFile !== audioFile) return;
      AudioPlayerState.buffer = buffer;
      onBuffered?.(buffer);
    }, (error) => {
      console.error("Audio could not be decoded", error);
      if(AudioPlayerState.audioFile === audioFile) onFailed?.(error);
    });
  }

  static isPlaying() {
    return AudioPlayerState.playing;
  }

  static Reset(){
    AudioPlayerState.position = 0;
    AudioPlayerState.startedAt = 0;
    AudioPlayerState.pausedAt = 0;
    AudioPlayerState.playing = false;
    AudioPlayerState.loading = false;
    AudioPlayerState.loop = !!forgeAudioSettings.get().loop;

    if(!AudioPlayerState.gainNode){
      AudioPlayerState.gainNode = KotOR.AudioEngine.GetAudioEngine().audioCtx.createGain();
      AudioPlayerState.gainNode.gain.value = AudioPlayerState.volume;
    }

    if(!AudioPlayerState.source){
      AudioPlayerState.source = KotOR.AudioEngine.GetAudioEngine().audioCtx.createBufferSource();
    }

  }

  static SetVolume(volume: number): void {
    volume = Math.max(0, Math.min(1, volume));
    AudioPlayerState.volume = volume;
    if(AudioPlayerState.gainNode){
      AudioPlayerState.gainNode.gain.value = volume;
    }
    AudioPlayerState.ProcessEventListener('onVolume', [volume]);
  }

  static Play(){
    const request = ++AudioPlayerState.request;
    AudioPlayerState.loading = true;
    void AudioPlayerState.ensurePlaylistEntryLoaded(request).then((outcome) => {
      if (outcome === "superseded" || request !== AudioPlayerState.request) {
        return;
      }
      if (outcome === "failed") {
        AudioPlayerState.loading = false;
        return;
      }
      if (!AudioPlayerState.audioFile) {
        // It plays when it has been read; with nothing open there is nothing to wait for.
        AudioPlayerState.loading = !!AudioPlayerState.file;
        return;
      }
      AudioPlayerState.GetAudioBuffer(() => {
        if (request !== AudioPlayerState.request) {
          return;
        }
        AudioPlayerState.releaseSource();
        AudioPlayerState.source = KotOR.AudioEngine.GetAudioEngine().audioCtx.createBufferSource();
        AudioPlayerState.loading = false;
        let offset = AudioPlayerState.pausedAt;
        AudioPlayerState.source.buffer = AudioPlayerState.buffer;
        AudioPlayerState.analyser =
          KotOR.AudioEngine.GetAudioEngine().audioCtx.createAnalyser();
        AudioPlayerState.analyser.fftSize = 128;
        AudioPlayerState.source.connect(AudioPlayerState.analyser);
        AudioPlayerState.analyser.connect(AudioPlayerState.gainNode);
        AudioPlayerState.gainNode.connect(
          KotOR.AudioEngine.musicChannel.getGainNode(),
        );
        AudioPlayerState.source.loop = false;
        AudioPlayerState.source.start(0, offset);

        AudioPlayerState.analyserBufferLength =
          AudioPlayerState.analyser.frequencyBinCount;
        AudioPlayerState.analyserData = new Uint8Array(
          AudioPlayerState.analyserBufferLength,
        );

        AudioPlayerState.startedAt =
          KotOR.AudioEngine.GetAudioEngine().audioCtx.currentTime - offset;
        AudioPlayerState.pausedAt = 0;
        AudioPlayerState.playing = true;

        AudioPlayerState.source.onended = () => {
          AudioPlayerState.Stop();
          if (AudioPlayerState.loop && !AudioPlayerState.ostMode) {
            AudioPlayerState.ProcessEventListener("onLoop");
            AudioPlayerState.Play();
            return;
          }
          const qn = AudioPlayerState.playOrder.length;
          const advanceQueue =
            qn > 0 && (AudioPlayerState.ostMode || qn > 1);
          if (advanceQueue) {
            AudioPlayerState.playCursor =
              (AudioPlayerState.playCursor + 1) % qn;
            void AudioPlayerState.loadPlaylistCursorWithRetry().then((outcome) => {
              if (
                outcome === "loaded" &&
                (AudioPlayerState.ostMode ||
                  AudioPlayerState.playOrder.length > 0)
              ) {
                AudioPlayerState.Play();
              } else if (outcome === "failed" && AudioPlayerState.ostMode) {
                AudioPlayerState.stopAmbientMusicOst();
              }
            });
          }
        };

        AudioPlayerState.ResumeLoop();
        AudioPlayerState.ProcessEventListener("onPlay");
        AudioPlayerState.publishNowPlayingStatus();
      }, () => {
        if (request !== AudioPlayerState.request) {
          return;
        }
        AudioPlayerState.loading = false;
        notifyError(`${AudioPlayerState.audioFile?.filename || "This file"} can't be played: it isn't a sound Forge can read.`);
      });
    });
  }

  static ResumeLoop(){
    // AudioPlayerState.loopId = global.setInterval(=> {
    // //
    // }, 100);
  }

  static StopLoop(){
    clearInterval(AudioPlayerState.loopId);
  }

  static Pause(){
    let elapsed = KotOR.AudioEngine.GetAudioEngine().audioCtx.currentTime - AudioPlayerState.startedAt;
    AudioPlayerState.pausedAt = elapsed;
    AudioPlayerState.ProcessEventListener('onPause');
    AudioPlayerState.Stop({ emitStopEvent: false });
    AudioPlayerState.pausedAt = elapsed;
    AudioPlayerState.publishNowPlayingStatus();
  }

  private static releaseSource(){
    try{
      if(AudioPlayerState.source){
        // stop schedules onended; clear first so user Stop / Pause / skip
        // are not treated as a natural track end (which would advance OST).
        AudioPlayerState.source.onended = null;
        AudioPlayerState.source.disconnect();
        AudioPlayerState.source.stop(0);
      }
    }catch(e){ /* loaded but never started, so there is nothing to stop */ }
  }

  static Stop(options?: AudioPlayerStopOptions){
    // A sound still loading must not start after this.
    AudioPlayerState.request++;
    AudioPlayerState.loading = false;
    AudioPlayerState.releaseSource();
    AudioPlayerState.pausedAt = 0;
    AudioPlayerState.startedAt = 0;
    AudioPlayerState.playing = false;
    AudioPlayerState.StopLoop();
    if (options?.emitStopEvent !== false) {
      AudioPlayerState.ProcessEventListener('onStop');
      AudioPlayerState.publishNowPlayingStatus();
    }
  }

  private static copyRawAudioBytes(data: unknown): Uint8Array | null {
    if (data instanceof Uint8Array && data.length > 0) {
      return new Uint8Array(data);
    }
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer?.(data) && (data as Buffer).length > 0) {
      return new Uint8Array(data as Buffer);
    }
    return null;
  }

  /** 16-bit PCM little-endian WAV from decoded Web Audio buffer (last-resort export). */
  private static encodeAudioBufferToWav(buf: AudioBuffer): Uint8Array {
    const channels = buf.numberOfChannels;
    const rate = buf.sampleRate;
    const samples = buf.length;
    const bits = 16;
    const blockAlign = (channels * bits) / 8;
    const dataBytes = samples * blockAlign;
    const out = new Uint8Array(44 + dataBytes);
    const v = new DataView(out.buffer);
    const le = true;
    const w = (o: number, s: string) => {
      for (let i = 0; i < s.length; i++) {
        out[o + i] = s.charCodeAt(i);
      }
    };
    w(0, 'RIFF');
    v.setUint32(4, 36 + dataBytes, le);
    w(8, 'WAVE');
    w(12, 'fmt ');
    v.setUint32(16, 16, le);
    v.setUint16(20, 1, le);
    v.setUint16(22, channels, le);
    v.setUint32(24, rate, le);
    v.setUint32(28, rate * blockAlign, le);
    v.setUint16(32, blockAlign, le);
    v.setUint16(34, bits, le);
    w(36, 'data');
    v.setUint32(40, dataBytes, le);
    let off = 44;
    for (let i = 0; i < samples; i++) {
      for (let ch = 0; ch < channels; ch++) {
        const f = buf.getChannelData(ch)[i];
        let pcm = Math.round(Math.max(-1, Math.min(1, f)) * 32767);
        if (pcm > 32767) {
          pcm = 32767;
        }
        if (pcm < -32768) {
          pcm = -32768;
        }
        v.setInt16(off, pcm, le);
        off += 2;
      }
    }
    return out;
  }

  /**
   * Bytes to write: parsed export, playable stream, raw file, or re-encode decoded AudioBuffer.
   */
  private static async getAudioExportBytes(): Promise<Uint8Array> {
    const af = AudioPlayerState.audioFile;
    if (!af) {
      return new Uint8Array(0);
    }
    let bytes = af.getExportableData();
    if (bytes.length > 0) {
      return bytes;
    }
    try {
      const playable = await af.getPlayableByteStream();
      if (playable.length > 0) {
        return playable;
      }
    } catch (e) {
      console.warn('Audio export: getPlayableByteStream failed', e);
    }
    const raw = AudioPlayerState.copyRawAudioBytes(af.data);
    if (raw) {
      return raw;
    }
    const decoded = AudioPlayerState.buffer;
    if (decoded instanceof AudioBuffer && decoded.length > 0) {
      return AudioPlayerState.encodeAudioBufferToWav(decoded);
    }
    return new Uint8Array(0);
  }

  /** The open sound's name as a .wav file name. */
  static getExportFilename(): string {
    const name = String(AudioPlayerState.audioFile?.filename || '')
      .replace(/\.(mp3|wav)$/i, '')
      .replace(/[\\/:*?"<>|]/g, '')
      .trim();
    return `${name || 'export'}.wav`;
  }

  static async ExportAudio(): Promise<void> {
    if (!AudioPlayerState.audioFile) {
      notifyError('Open a sound first, then export it.');
      return;
    }
    const filename = AudioPlayerState.getExportFilename();
    try {
      const exportData = await AudioPlayerState.getAudioExportBytes();
      if (!exportData.length) {
        notifyError(`${filename} couldn't be exported: there's no sound in this file.`);
        return;
      }

      if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
        const payload = await dialog.showSaveDialog({
          title: 'Export Audio File',
          defaultPath: filename,
          properties: ['createDirectory'],
          filters: [
            {name: 'Wave File', extensions: ['wav']},
          ]
        });
        if(!payload || payload.canceled || !payload.filePath) return;
        await writeFileSafely(payload.filePath, exportData);
        notifySuccess(`Exported to ${payload.filePath}.`);
      }else{
        const handle: FileSystemFileHandle = await showSaveFilePicker({
          suggestedName: filename,
          types: [{
            description: 'WAV File',
            accept: {'audio/wav': ['.wav']},
          }]
        } as SaveFilePickerOptions);
        const writable = await handle.createWritable();
        await writable.write(exportData as any);
        await writable.close();
        notifySuccess(`Exported to ${handle.name}.`);
      }
    } catch (e: any) {
      // Closing the browser's picker is a cancel, not a failure.
      if (e?.name === 'AbortError') return;
      console.error('ExportAudio', e);
      notifyError(`${filename} couldn't be exported: ${e?.message || e}`);
    }
  }

  static SetLoop(loop: boolean): void {
    AudioPlayerState.loop = !!loop;
    forgeAudioSettings.set({ loop: AudioPlayerState.loop });
    AudioPlayerState.ProcessEventListener("onLoop", [AudioPlayerState.loop]);
  }

  static ToggleLoop(): void {
    AudioPlayerState.SetLoop(!AudioPlayerState.loop);
  }

  /**
   * Seek within the current decoded buffer without emitting Stop (avoids UI scrubber reset).
   */
  static Seek(seconds: number): void {
    const duration = AudioPlayerState.GetDuration();
    const clamped = Math.max(0, Math.min(seconds, duration > 0 ? duration : seconds));
    const wasPlaying = AudioPlayerState.playing;
    AudioPlayerState.releaseSource();
    AudioPlayerState.playing = false;
    AudioPlayerState.pausedAt = clamped;
    AudioPlayerState.startedAt = 0;
    AudioPlayerState.StopLoop();
    if (wasPlaying) {
      AudioPlayerState.Play();
    }
  }

  static getAudioTechInfo(): {
    filename: string;
    container: string;
    encoding: string;
    sampleRate: number | null;
    channels: number | null;
    duration: number;
  } {
    const af = AudioPlayerState.audioFile;
    const duration = AudioPlayerState.GetDuration();
    if (!af) {
      return {
        filename: "",
        container: "—",
        encoding: "—",
        sampleRate: null,
        channels: null,
        duration,
      };
    }
    let container = "Unknown";
    let encoding = "—";
    let sampleRate: number | null = null;
    let channels: number | null = null;
    try {
      if (af.audioType === AudioFileAudioType.WAVE) {
        container = "WAV";
        const fmt = af.header?.format;
        if (fmt === AudioFileWaveEncoding.ADPCM) encoding = "ADPCM";
        else if (fmt === AudioFileWaveEncoding.PCM) encoding = "PCM";
        else encoding = `fmt 0x${Number(fmt || 0).toString(16)}`;
        sampleRate = af.header?.sampleRate ?? null;
        channels = af.header?.channels ?? null;
      } else if (af.audioType === AudioFileAudioType.MP3) {
        container = "MP3";
        encoding = "MPEG";
      }
    } catch {
      /* ignore */
    }
    if ((!sampleRate || !channels) && AudioPlayerState.buffer instanceof AudioBuffer) {
      sampleRate = AudioPlayerState.buffer.sampleRate;
      channels = AudioPlayerState.buffer.numberOfChannels;
    }
    return {
      filename: String(af.filename || ""),
      container,
      encoding,
      sampleRate,
      channels,
      duration,
    };
  }

  static getDecodedAudioBuffer(): AudioBuffer | null {
    const candidates: unknown[] = [
      AudioPlayerState.buffer,
      AudioPlayerState.source?.buffer,
    ];
    for (const candidate of candidates) {
      if (
        candidate &&
        typeof (candidate as AudioBuffer).getChannelData === "function" &&
        (candidate as AudioBuffer).length > 0
      ) {
        return candidate as AudioBuffer;
      }
    }
    return null;
  }

  static GetCurrentTime(): number {
    try {
      const ctxTime = KotOR.AudioEngine.GetAudioEngine().audioCtx.currentTime;
      if (AudioPlayerState.playing) {
        const started = Number(AudioPlayerState.startedAt);
        if (Number.isFinite(started)) {
          return Math.max(0, ctxTime - started);
        }
      }
      const paused = Number(AudioPlayerState.pausedAt);
      if (Number.isFinite(paused) && paused > 0) {
        return paused;
      }
    } catch (e) { /* ignore */ }
    return 0;
  }

  static GetDuration() {
    try {
      const buf = AudioPlayerState.getDecodedAudioBuffer();
      if (buf && buf.duration > 0) {
        return buf.duration;
      }
      return AudioPlayerState.buffer?.duration || 0;
    } catch (e) { /* ignore */ }
    return 0;
  }

  static SecondsToTimeString(time: number){
    time = time | 0
    let h = Math.floor(time / 3600);
    let m = Math.floor(time % 3600 / 60);
    let s = Math.floor(time % 3600 % 60);
    return ((h > 0 ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (s < 10 ? "0" : "") + s);
  }

}