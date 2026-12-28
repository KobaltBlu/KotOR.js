import { BinaryReader } from "@core/binary/BinaryReader";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { BinaryWriter } from "@core/binary/BinaryWriter";

/** The most text a 2DA's cells can hold between them. */
const MAX_CELL_TEXT = 0xFFFF;

/**
 * TwoDAObject class.
 * 
 * Class representing a 2D Array file in memory.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TwoDAObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TwoDAObject {

  file: Uint8Array|string|undefined = undefined;
  FileType: string;
  FileVersion: string;
  ColumnCount: number;
  RowCount: number;
  CellCount: number;
  columns: string[];
  /** How the file itself spells the column names, which are kept in lower case: saving writes them back like this. */
  private spelling = new Map<string, string>();
  rows: any = {};

  /**
   * Constructor for the TwoDAObject class
   * @param file - The file to read from
   * @param onComplete - The function to call when the 2DA object is loaded
   */
  constructor(file: Uint8Array|string|undefined = undefined, onComplete?: Function){
    this.file = file;
    this.columns = ["__rowlabel"];
    this.ColumnCount = 0;
    this.CellCount = 0;
    this.rows = {};
    
    if(!!file){
      if(file instanceof Uint8Array) {
        let br = new BinaryReader(file);
        this.read2DA(br);

        if(onComplete != null)
          onComplete();
      }else if(typeof file === "string"){
        this.file = file;
        GameFileSystem.readFile(this.file).then((buffer) => {
          let br = new BinaryReader(buffer);
          this.read2DA(br);

          if(onComplete != null)
            onComplete();
        }).catch((err) => {
          throw err;
        });
      }else{
        //invalid resource
      }
    }else{
      //invalid resource
    }
  }

  /** A column name in lower case; of two alike the first one's spelling counts. */
  private readColumnName(name: string): string {
    const lower = name.toLowerCase();
    if(!this.spelling.has(lower)) this.spelling.set(lower, name);
    return lower;
  }

  /**
   * Read the 2DA object from a binary reader
   * @param br - The binary reader to read from
   */
  read2DA(br: BinaryReader): void {
    this.FileType = br.readChars(4);
    this.FileVersion = br.readChars(4);
    if(this.FileType === '2DA ' && this.FileVersion === 'V2.0'){
      this.readText2DA(br.readChars(br.length() - br.position));
      return;
    }
    if(this.FileType !== '2DA ' || this.FileVersion !== 'V2.b'){
      console.error(`Not a 2DA file: "${this.FileType}${this.FileVersion}"`);
      this.RowCount = 0;
      return;
    }

    br.position += 1; //0x0A = Newline (Skip)

    // Column names and row labels each end in a tab, except in a few of the
    // game's RIM tables (appearance, baseitems, ...), where they end in a null.
    let str = "";
    let separator = 9;
    const names: string[] = [];
    while (true){
      if(br.position >= br.length()){
        throw new Error('2DA is truncated: the column names run past the end of the file');
      }
      const code = br.readChar().charCodeAt(0);
      if(code == 0){
        if(str == '' || (separator == 9 && names.length > 0)) break;
        separator = 0;
      }else if(code != 9){
        str = str + String.fromCharCode(code);
        continue;
      }
      names.push(this.readColumnName(str));
      str = '';
    }

    // Column names ignore case, and of a name that comes twice only the first column can be read.
    const columnIndexes = names.map((_, i) => i).filter((i) => names.indexOf(names[i]) === i);
    this.columns = ["__rowlabel", ...columnIndexes.map((i) => names[i])];
    this.ColumnCount = columnIndexes.length;
    this.RowCount = br.readUInt32();

    //Get the row index numbers
    let RowIndexes = [];
    for (let i = 0; i < this.RowCount; i++){
      let rowIndex = "";
      let c;

      while (br.position >= br.length() || (c = br.readChar()).charCodeAt(0) != separator){
        if(br.position >= br.length()){
          throw new Error(`2DA is truncated: row label ${i} of ${this.RowCount} runs past the end of the file`);
        }
        rowIndex = rowIndex + c;
      }

      RowIndexes[i] = (rowIndex);
    }

    //Get the Row Data Offsets
    this.CellCount = this.ColumnCount * this.RowCount;
    let offsets = [];
    for (let i = 0; i < names.length * this.RowCount; i++){
      offsets[i] = br.readUInt16();
    }

    const dataSize = br.readUInt16();
    let dataOffset = br.position;

    //Get the Row Data
    for (let i = 0; i < this.RowCount; i++){

      let row: any = {"__index": i, "__rowlabel": RowIndexes[i] };

      for (let j = 0; j < this.ColumnCount; j++){

        let offset = dataOffset + offsets[i * names.length + columnIndexes[j]];

        try{
          br.position = offset;
        }catch(e){
          console.error(e);
          throw e;
        }

        let token = "";
        let c;

        while((c = br.readChar()).charCodeAt(0) != 0)
          token = token + c;

        if(token == "")
          token = "****";

        row[this.columns[j+1]] = token;
      }

      this.rows[ i ] = row;

    }

  }

  /**
   * Read the text form: an optional DEFAULT line, the column names, then one row
   * per line, label first. Blank lines are skipped and cells in quotes may hold
   * spaces. Cells missing at the end of a row take the DEFAULT value.
   */
  readText2DA(text: string): void {
    const lines = text.split(/[\r\n]+/).map(TwoDAObject.splitTextRow).filter((cells) => cells.length);

    let fallback = '';
    const first = lines[0]?.[0]?.toUpperCase();
    if(first === 'DEFAULT:' || first === 'DEFAULT'){
      const [, value = '', next = ''] = lines.shift();
      if(first === 'DEFAULT' && value[0] === ':'){
        fallback = value.length > 1 ? value.slice(1) : next;
      }else{
        fallback = value;
      }
    }

    const names = (lines.shift() ?? []).map((name) => this.readColumnName(name));
    const columnIndexes = names.map((_, i) => i).filter((i) => names.indexOf(names[i]) === i);
    this.columns = ["__rowlabel", ...columnIndexes.map((i) => names[i])];
    this.ColumnCount = columnIndexes.length;
    this.RowCount = lines.length;
    this.CellCount = this.ColumnCount * this.RowCount;
    lines.forEach(([label, ...cells], i) => {
      const row: any = { "__index": i, "__rowlabel": label.toLowerCase() };
      for(let j = 0; j < this.ColumnCount; j++){
        row[this.columns[j + 1]] = (cells[columnIndexes[j]] ?? fallback) || '****';
      }
      this.rows[i] = row;
    });
  }

  /** The words of one line; a word in quotes runs to the closing quote. */
  private static splitTextRow(line: string): string[] {
    return Array.from(line.replace(/\0[\s\S]*$/, '').matchAll(/"([^"]*)"?|[^ \t]+/g), (m) => m[1] ?? m[0]);
  }

  /**
   * Convert the 2DA object to a buffer
   * @returns The buffer
   */
  toExportBuffer(): Uint8Array {
    const bw = new BinaryWriter();
    bw.writeChars('2DA ');
    bw.writeChars('V2.b');
    bw.writeByte(0x0A);//NewLine

    for(let i = 1; i < this.columns.length; i++){
      bw.writeChars(this.spelling.get(this.columns[i]) ?? this.columns[i]);
      bw.writeByte(0x09); //HT Delineate Column Entry 
    }

    bw.writeByte(0x00); //Null Terminate Columns List

    const indexes = Object.keys(this.rows);
    //Write the row count as a UInt32
    bw.writeUInt32(indexes.length);

    for(let i = 0; i < indexes.length; i++){
      bw.writeChars(String(this.rows[indexes[i]].__rowlabel ?? indexes[i]));
      bw.writeByte(0x09); //HT Delineate Row Index Entry 
    }

    const valuesWriter = new BinaryWriter();
    const values = new Map<string, number>(); //value, offset
    // values.set('Some Value', 0);
    for(let i = 0; i < indexes.length; i++){
      const index = indexes[i];
      const row = this.rows[index];
      for(let j = 1; j < this.columns.length; j++){
        const cell = row[this.columns[j]] ?? '****';
        const value: string = cell == '****' ? '' : String(cell);
        if(values.has(value)){
          bw.writeUInt16(values.get(value));
        }else{
          const offset = valuesWriter.position;
          bw.writeUInt16(offset);
          valuesWriter.writeStringNullTerminated(value);
          values.set(value, offset);
        }
      }
    }

    // Cells are found by 16-bit offsets into this text, and its size is 16-bit too.
    const size = valuesWriter.buffer.length;
    if(size > MAX_CELL_TEXT){
      throw new Error(`The table has too much text for a 2DA file: ${size.toLocaleString('en-US')} bytes, and the most it can hold is ${MAX_CELL_TEXT.toLocaleString('en-US')}. Cells with the same text count once.`);
    }
    bw.writeUInt16(size);
    bw.writeBytes(valuesWriter.buffer);

    return bw.buffer;
  }

  /**
   * Convert the 2DA object to a CSV string
   * @returns The CSV string
   */
  toCSV(): string {
    const quoteIfNeeded = (v: any): string => {
      if(v == null) return '';
      const s = String(v);
      if(s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')){
        return '"' + s.replace(/"/g, '""') + '"';
      }
      return s;
    };

    let csv = '';
    for(let i = 0; i < this.columns.length; i++){
      csv += quoteIfNeeded(this.spelling.get(this.columns[i]) ?? this.columns[i]);
      if(i < this.columns.length - 1) csv += ',';
    }
    csv += '\n';
    const indexes = Object.keys(this.rows);
    for(let i = 0; i < indexes.length; i++){
      const index = indexes[i];
      const row = this.rows[index];
      for(let j = 0; j < this.columns.length; j++){
        csv += quoteIfNeeded(row[this.columns[j]]);
        if(j < this.columns.length - 1) csv += ',';
      }
      csv += '\n';
    }
    return csv;
  }

  /**
   * Parse a CSV string and populate this instance's columns and rows.
   * Handles RFC-4180 quoting (values containing commas or double-quotes).
   * @param csv - The CSV string to parse
   * @param options - Optional delimiter and header-row behavior
   * @returns A new TwoDAObject populated from the CSV data
   */
  static fromCSV(
    csv: string,
    options?: { delimiter?: string; hasHeader?: boolean },
  ): TwoDAObject {
    const obj = new TwoDAObject(undefined);
    const delimiter = options?.delimiter ?? ',';
    const hasHeader = options?.hasHeader !== false;

    const parseCSVLine = (line: string): string[] => {
      const result: string[] = [];
      let current = '';
      let inQuotes = false;
      for(let i = 0; i < line.length; i++){
        const ch = line[i];
        if(ch === '"'){
          if(inQuotes && i + 1 < line.length && line[i + 1] === '"'){
            current += '"';
            i++;
          }else{
            inQuotes = !inQuotes;
          }
        }else if(ch === delimiter && !inQuotes){
          result.push(current);
          current = '';
        }else{
          current += ch;
        }
      }
      result.push(current);
      return result;
    };

    // Drop a spreadsheet's byte order mark and normalise line endings
    const lines = csv.replace(/^\uFEFF/, '').split('\n').map(l => l.endsWith('\r') ? l.slice(0, -1) : l);
    let lineIdx = 0;

    while(lineIdx < lines.length && lines[lineIdx].trim() === '') lineIdx++;
    if(lineIdx >= lines.length) return obj;

    let headers: string[];
    if(hasHeader){
      headers = parseCSVLine(lines[lineIdx++]);
    }else{
      const first = parseCSVLine(lines[lineIdx]);
      headers = first.map((_, i) => (i === 0 ? '__rowlabel' : `Column${i}`));
    }
    // A first column with no heading holds the row labels.
    if(headers[0].trim() === '') headers[0] = '__rowlabel';
    // Without a row label column every cell belongs one column further along.
    const offset = headers[0] === '__rowlabel' ? 0 : 1;
    if(offset) headers = ['__rowlabel', ...headers];
    obj.columns = headers;
    obj.ColumnCount = Math.max(0, headers.length - 1);

    let rowIdx = 0;
    while(lineIdx < lines.length){
      const line = lines[lineIdx++];
      if(line.trim() === '') continue;
      const cells = parseCSVLine(line);
      const row: any = { __index: rowIdx };
      for(let j = offset; j < headers.length; j++){
        row[headers[j]] = cells[j - offset] !== undefined ? cells[j - offset] : '****';
      }
      if(row['__rowlabel'] == null || row['__rowlabel'] === ''){
        row['__rowlabel'] = String(rowIdx);
      }
      obj.rows[rowIdx] = row;
      rowIdx++;
    }

    obj.RowCount = rowIdx;
    obj.CellCount = obj.ColumnCount * obj.RowCount;
    return obj;
  }

  /**
   * Get a row by index
   * @param index - The index to get the row by
   * @returns The row
   */
  getRowByIndex(index = -1){
    for (let key of Object.keys(this.rows)) {
      if(this.rows[key]['__index'] == index){
        return this.rows[key];
      }
    }
  }

  /**
   * Get a row by ID
   * @param index - The row label to look for, in upper or lower case
   * @returns The first row with that label
   */
  getByID(index: number|string = -1){
    const wanted = String(index).toLowerCase();
    for (let key of Object.keys(this.rows)) {
      const label = this.rows[key]['__rowlabel'];
      if(label == index || String(label).toLowerCase() === wanted){
        return this.rows[key];
      }
    }
  }

  /**
   * Get a row by column and value
   * @param column - The column to get the row by
   * @param value - The value to get the row by
   * @returns The row
   */
  getRowByColumnAndValue(column: string = '', value: any = undefined){
    for (let key of Object.keys(this.rows)) {
      if(this.rows[key][column] == value){
        return this.rows[key];
      }
    }
  }

  /**
   * Parse a cell value
   * @param cell - The cell value to parse
   * @returns The parsed value
   */
  static cellParser(cell: any){
    if(cell === '****'){
      return null;
    }else{
      return cell;
    }
  }

  /**
   * A whole-number cell the way both games read it: 0 when blank or not a number, else up to
   * the first character that doesn't fit, so 1.7 is 1. A leading 0x means hexadecimal and any
   * other leading 0 octal. The result is a signed 32-bit number, so 0xFFFFFFFF is -1.
   * @param value - The cell value to read
   */
  static readInteger(value: any): number {
    const match = /^\s*([+-]?)(?:0[xX]([0-9a-fA-F]+)|(0[0-7]*)|([1-9][0-9]*))/.exec(String(value ?? ''));
    if(!match) return 0;
    const [, sign, hex, octal, decimal] = match;
    const size = hex ? parseInt(hex, 16) : octal ? parseInt(octal, 8) : parseInt(decimal, 10);
    return (sign === '-' ? -size : size) | 0;
  }

  /**
   * Normalize a value based on the datatype
   * @param value - The value to normalize
   * @param datatype - The datatype to normalize to
   * @param default_value - The default value to return if the value is null
   * @returns The normalized value
   */
  static normalizeValue(value: any, datatype: 'number'|'string'|'boolean', default_value: any){
    switch(datatype){
      case 'number':
        if(typeof default_value === 'undefined') default_value = 0;
        if(value === '****') return default_value;

        if(typeof value === 'string' && /^0x/i.test(value)){
          return parseInt(value);
        }
        
        value = parseFloat(value);
        if(isNaN(value)) value = default_value;
        return value;
      break;
      case 'string':
        if(typeof default_value === 'undefined') default_value = '';
        if(value === '****') return default_value;
        return value;
      break;
      case 'boolean':
        if(typeof default_value === 'undefined') default_value = false;
        if(value === '****' || value === undefined || value === null) return default_value;
        if(value === false || value === 0 || value === '0' || value === 'false') return false;
        if(value === true || value === 1 || value === '1' || value === 'true') return true;
        return default_value;
      break;
    }
    console.warn('normalizeValue', 'unhandled datatype', value);
    return '';
  }

}
