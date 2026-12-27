/**
 * ModuleCalendar class.
 *
 * Class representing a modules calendar for time management.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file ModuleCalendar.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ModuleCalendar {
  /** The date of a module that gives none, or one that can't be. */
  static readonly DEFAULT_YEAR = 1340;
  static readonly DEFAULT_MONTH = 6;
  private static readonly LAST_START_YEAR = 32000;
  private static readonly LAST_SHOWN_YEAR = 32767;

  minutesPerHour = 2;
  year = 0;
  month = 0;
  day = 0;
  hour = 0;
  minute = 0;
  second = 0;
  milisecond = 0;
  pauseDay = 0;
  pauseTime = 0;
  /** Played time not yet a whole millisecond, in microseconds. */
  private leftoverMicroseconds = 0;

  clone(){
    let calendar = new ModuleCalendar();
    calendar.year = this.year;
    calendar.month = this.month;
    calendar.day = this.day;
    calendar.hour = this.hour;
    calendar.minute = this.minute;
    calendar.second = this.second;
    calendar.milisecond = this.milisecond;
    calendar.pauseDay = this.pauseDay;
    calendar.pauseTime = this.pauseTime;
    calendar.minutesPerHour = this.minutesPerHour;
    return calendar;
  }

  advanceDeltaTime(delta = 0){
    // Frames are rarely whole milliseconds long: what is left over counts towards the next one.
    const elapsed = this.leftoverMicroseconds + Math.round(delta * 1000000);
    const milliseconds = Math.trunc(elapsed / 1000);
    this.leftoverMicroseconds = elapsed - milliseconds * 1000;
    this.advanceDayAndTime(0, milliseconds);
  }

  advanceDayAndTime(day = 0, milliseconds = 0){
    const dayLength = this.MAX_DAY_TIME;
    if(dayLength <= 0) return;

    const totalTime = this.pauseTime + Math.trunc(milliseconds);
    const elapsedDays = Math.floor(totalTime / dayLength);
    this.pauseTime = ((totalTime % dayLength) + dayLength) % dayLength;
    this.pauseDay = Math.max(0, this.pauseDay + Math.trunc(day) + elapsedDays);
    this.updateCalendarDateTime();
  }

  /** Out of range parts are brought back in: the last hour or minute of its kind, second 56. */
  pauseTimeFromCalendar(){
    const hour = Math.min(this.hour, ModuleCalendar.HOURS_IN_DAY - 1);
    const minute = Math.min(this.minute, 59);
    const second = this.second >= ModuleCalendar.SECONDS_IN_MINUTE ? 56 : this.second;
    return  ( hour * this.minutesPerHour * ModuleCalendar.SECONDS_IN_MINUTE * ModuleCalendar.MILISECONDS_IN_SECOND ) + 
            ( minute * ModuleCalendar.SECONDS_IN_MINUTE * ModuleCalendar.MILISECONDS_IN_SECOND ) + 
            ( second * ModuleCalendar.MILISECONDS_IN_SECOND ) + this.milisecond;
  }

  /** A year too late to be true is 1340, a month that does not exist the sixth, a day that does not the first. */
  pauseDayFromCalendar(){
    const year = this.year > ModuleCalendar.LAST_START_YEAR ? ModuleCalendar.DEFAULT_YEAR : this.year;
    const month = this.month < 1 || this.month > ModuleCalendar.MONTHS_IN_YEAR ? ModuleCalendar.DEFAULT_MONTH : this.month;
    const day = this.day < 1 || this.day > ModuleCalendar.DAYS_IN_MONTH ? 1 : this.day;
    return  ( year * ModuleCalendar.MONTHS_IN_YEAR * ModuleCalendar.DAYS_IN_MONTH ) + 
            ( ( month - 1 ) * ModuleCalendar.DAYS_IN_MONTH) + 
            ( day - 1 );
  }

  setCalendarDateTime(){
    this.pauseTime = this.pauseTimeFromCalendar();
    this.pauseDay = this.pauseDayFromCalendar();
    this.advanceDayAndTime();
  }

  updateCalendarDateTime(){
    //Update calendar time
    this.milisecond = this.getMilisecondsFromPauseTime();
    this.second = this.getSecondsFromPauseTime();
    this.minute = this.getMinutesFromPauseTime();
    this.hour = this.getHoursFromPauseTime();

    //Update calendar day/month/year
    this.day = this.getDayFromPauseDay();
    this.month = this.getMonthFromPauseDay();
    this.year = this.getYearFromPauseDay();
  }
  
  getHoursFromPauseTime(){
    return this.pauseTime / ModuleCalendar.MILISECONDS_IN_SECOND / ModuleCalendar.SECONDS_IN_MINUTE / this.minutesPerHour | 0;
  }

  getMinutesFromPauseTime(){
    return this.pauseTime / ModuleCalendar.MILISECONDS_IN_SECOND / ModuleCalendar.SECONDS_IN_MINUTE % this.minutesPerHour | 0;
  }

  getSecondsFromPauseTime(){
    return this.pauseTime / ModuleCalendar.MILISECONDS_IN_SECOND % ModuleCalendar.SECONDS_IN_MINUTE | 0;
  }

  getMilisecondsFromPauseTime(){
    return this.pauseTime % ModuleCalendar.MILISECONDS_IN_SECOND | 0;
  }

  getDayFromPauseDay(){
    return (this.pauseDay % ModuleCalendar.DAYS_IN_MONTH + 1) | 0;
  }

  getMonthFromPauseDay(){
    return (this.pauseDay / ModuleCalendar.DAYS_IN_MONTH % ModuleCalendar.MONTHS_IN_YEAR + 1) | 0;
  }

  getYearFromPauseDay(){
    const year = (this.pauseDay / ModuleCalendar.DAYS_IN_MONTH / ModuleCalendar.MONTHS_IN_YEAR) | 0;
    return year > ModuleCalendar.LAST_SHOWN_YEAR ? ModuleCalendar.DEFAULT_YEAR : year;
  }

  /**
   * Compare two calendar stamps (Mod_PauseDay / Mod_PauseTime).
   * Negative when a is earlier than b.
   */
  static comparePauseDayTime(aDay = 0, aTime = 0, bDay = 0, bTime = 0){
    const dayDelta = (aDay | 0) - (bDay | 0);
    if(dayDelta !== 0){
      return dayDelta;
    }
    return (aTime | 0) - (bTime | 0);
  }

  /** Format Mod_PauseDay as DD/MM/YYYY using the 28-day / 12-month calendar. */
  static formatPauseDayLabel(pauseDay = 0){
    const day = (pauseDay % ModuleCalendar.DAYS_IN_MONTH + 1) | 0;
    const month = (pauseDay / ModuleCalendar.DAYS_IN_MONTH % ModuleCalendar.MONTHS_IN_YEAR + 1) | 0;
    const year = (pauseDay / ModuleCalendar.DAYS_IN_MONTH / ModuleCalendar.MONTHS_IN_YEAR) | 0;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(day)}/${pad(month)}/${year}`;
  }

  get MAX_DAY_TIME(){
    return ModuleCalendar.HOURS_IN_DAY * (ModuleCalendar.SECONDS_IN_MINUTE * this.minutesPerHour) * ModuleCalendar.MILISECONDS_IN_SECOND;
  }

  static get MILISECONDS_IN_SECOND() {
    return 1000;
  }

  static get SECONDS_IN_MINUTE() {
    return 60;
  }

  static get HOURS_IN_DAY() {
    return 24;
  }

  static get DAYS_IN_MONTH() {
    return 28;
  }

  static get MONTHS_IN_YEAR() {
    return 12;
  }

}
