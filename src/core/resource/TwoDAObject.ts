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

  /**
   * Read the 2DA object from a binary reader
   * @param br - The binary reader to read from
   */
  read2DA(br: BinaryReader): void {
    this.FileType = br.readChars(4);
    this.FileVersion = br.readChars(4);

    br.position += 1; //0x0A = Newline (Skip)

    // Column names and row labels each end in a tab, except in a few of the
    // game's RIM tables (appearance, baseitems, ...), where they end in a null.
    let str = "";
    let separator = 9;
    this.columns = ["__rowlabel"];
    while (true){
      if(br.position >= br.length()){
        throw new Error('2DA is truncated: the column names run past the end of the file');
      }
      const code = br.readChar().charCodeAt(0);
      if(code == 0){
        if(str == '' || (separator == 9 && this.columns.length > 1)) break;
        separator = 0;
      }else if(code != 9){
        str = str + String.fromCharCode(code);
        continue;
      }
      this.columns.push(str);
      str = '';
    }

    this.ColumnCount = this.columns.length - 1;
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
    for (let i = 0; i < this.CellCount; i++){
      offsets[i] = br.readUInt16();
    }

    const dataSize = br.readUInt16();
    let dataOffset = br.position;

    //Get the Row Data
    for (let i = 0; i < this.RowCount; i++){

      let row: any = {"__index": i, "__rowlabel": RowIndexes[i] };

      for (let j = 0; j < this.ColumnCount; j++){

        let offset = dataOffset + offsets[i * this.ColumnCount + j];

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
   * Convert the 2DA object to a buffer
   * @returns The buffer
   */
  toExportBuffer(): Uint8Array {
    const bw = new BinaryWriter();
    bw.writeChars('2DA ');
    bw.writeChars('V2.b');
    bw.writeByte(0x0A);//NewLine

    for(let i = 1; i < this.columns.length; i++){
      bw.writeChars(this.columns[i]);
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
      csv += quoteIfNeeded(this.columns[i]);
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
   * @param index - The ID to get the row by
   * @returns The row
   */
  getByID(index = -1){
    for (let key of Object.keys(this.rows)) {
      if(this.rows[key]['__rowlabel'] == index){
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

        if(typeof value === 'string' && value.slice(0, 2) == '0x'){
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
