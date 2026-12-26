import { TLKStringFlags } from "@core/enums/resource/TLKStringFlags";

/**
 * TLKString class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TLKString.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TLKString {

  /** Lazily cached lowercase text for case-insensitive search; invalidated on mutation. */
  private _searchTextLower: string | null = null;
  /** Lazily cached lowercase SoundResRef for case-insensitive search. */
  private _searchResRefLower: string | null = null;

  constructor(
    public flags: number,
    public SoundResRef: any,
    public VolumeVariance: number,
    public PitchVariance: number,
    public StringOffset: number,
    public StringLength: number,
    public SoundLength: number,
    public Value: string = ''
  ) {}

  invalidateSearchCache(): void {
    this._searchTextLower = null;
    this._searchResRefLower = null;
  }

  /**
   * Lowercase text haystack for search. Uses Value when TEXT_PRESENT is set
   * (no per-call regex); empty when text is not present.
   */
  getSearchTextLower(): string {
    if (this._searchTextLower === null) {
      this._searchTextLower = this.hasTextPresent() ? (this.Value ?? '').toLowerCase() : '';
    }
    return this._searchTextLower;
  }

  /** Lowercase SoundResRef haystack for search when SND_PRESENT is set. */
  getSearchResRefLower(): string {
    if (this._searchResRefLower === null) {
      this._searchResRefLower = this.hasSoundPresent()
        ? String(this.SoundResRef ?? '').trim().toLowerCase()
        : '';
    }
    return this._searchResRefLower;
  }

  /** Raw text used for case-sensitive search (no allocation beyond the string itself). */
  getSearchText(): string {
    return this.hasTextPresent() ? (this.Value ?? '') : '';
  }

  getSearchResRef(): string {
    return this.hasSoundPresent() ? String(this.SoundResRef ?? '').trim() : '';
  }

  hasTextPresent(): boolean {
    return (this.flags & TLKStringFlags.TEXT_PRESENT) !== 0;
  }

  hasSoundPresent(): boolean {
    return (this.flags & TLKStringFlags.SND_PRESENT) !== 0;
  }

  hasSoundLengthPresent(): boolean {
    return (this.flags & TLKStringFlags.SNDLENGTH_PRESENT) !== 0;
  }

  /** Text exposed to the engine when TEXT_PRESENT is set; otherwise empty. */
  getDisplayText(): string {
    if (!this.hasTextPresent()) return '';
    return (this.Value ?? '').replace(/\0[\s\S]*$/g, '');
  }

  /** SoundResRef exposed when SND_PRESENT is set; otherwise empty. */
  getDisplaySoundResRef(): string {
    if (!this.hasSoundPresent()) return '';
    return String(this.SoundResRef ?? '').replace(/\0[\s\S]*$/g, '').trim();
  }

  /**
   * SoundLength in seconds when SNDLENGTH_PRESENT is set; otherwise 0.
   * TLK stores SoundLength as IEEE-754 float (TLK fetch → float).
   */
  getDisplaySoundLength(): number {
    if (!this.hasSoundLengthPresent()) return 0;
    const bits = this.SoundLength >>> 0;
    if(bits === 0){ return 0; }
    const view = new DataView(new ArrayBuffer(4));
    view.setUint32(0, bits, true);
    return view.getFloat32(0, true);
  }

  /** Seconds as SoundLength holds them: the bits of a 32-bit float. */
  static soundLengthFromSeconds(seconds: number): number {
    const view = new DataView(new ArrayBuffer(4));
    view.setFloat32(0, Number.isFinite(seconds) ? Math.max(0, seconds) : 0, true);
    return view.getUint32(0, true);
  }

  setFlag(flag: TLKStringFlags, enabled: boolean): void {
    if (enabled) {
      this.flags |= flag;
    } else {
      this.flags &= ~flag;
    }
    this.flags >>>= 0;
    this.applyFlagsToFields();
  }

  /** Clear fields that are not present per the current flag bits. */
  applyFlagsToFields(): void {
    if (!this.hasTextPresent()) {
      this.Value = '';
      this.StringLength = 0;
    }
    if (!this.hasSoundPresent()) {
      this.SoundResRef = '';
    }
    if (!this.hasSoundLengthPresent()) {
      this.SoundLength = 0;
    }
    this.invalidateSearchCache();
  }

  /**
   * Set or clear the flags of the fields that were edited, by whether they hold
   * anything. The others stay: most of the games' strings are flagged as having
   * a sound and a length while both are empty.
   */
  syncFlagsFromContent(edited: { text?: boolean, sound?: boolean, soundLength?: boolean }): void {
    const has = (value: any) => String(value ?? '').replace(/\0[\s\S]*$/g, '').trim().length > 0;
    const set = (flag: TLKStringFlags, on: boolean) => { this.flags = (on ? this.flags | flag : this.flags & ~flag) >>> 0; };
    if (edited.text) set(TLKStringFlags.TEXT_PRESENT, String(this.Value ?? '').replace(/\0[\s\S]*$/g, '').length > 0);
    if (edited.sound) set(TLKStringFlags.SND_PRESENT, has(this.SoundResRef));
    if (edited.soundLength) set(TLKStringFlags.SNDLENGTH_PRESENT, (this.SoundLength >>> 0) > 0);
    this.invalidateSearchCache();
  }

  ToDB() {
    return {
      flags: this.flags,
      SoundResRef: this.SoundResRef,
      VolumeVariance: this.VolumeVariance,
      PitchVariance: this.PitchVariance,
      SoundLength: this.SoundLength,
      Value: this.Value.replace(/\0[\s\S]*$/g,'')
    };
  }

  FromDB(row: any) {
    this.flags = row.flags;
    this.SoundResRef = row.SoundResRef;
    this.VolumeVariance = row.VolumeVariance;
    this.PitchVariance = row.PitchVariance;
    this.SoundLength = row.SoundLength ?? 0;
    this.Value = row.Value.replace(/\0[\s\S]*$/g,'');
    this.applyFlagsToFields();
  }

  static FromDBObj(row: any) {
    const entry = new TLKString(
      row.flags,
      row.SoundResRef,
      row.VolumeVariance,
      row.PitchVariance,
      0,
      row.Value?.length ?? 0,
      row.SoundLength ?? 0,
      row.Value ?? '',
    );
    entry.applyFlagsToFields();
    return entry;
  }

  static createEmpty(): TLKString {
    return new TLKString(0, '', 0, 0, 0, 0, 0, '');
  }

}
