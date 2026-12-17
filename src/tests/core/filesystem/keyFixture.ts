/**
 * Synthetic chitin.key files for tests: only the resources a case needs, no game data.
 */
export const DLG = 2029, NCS = 2010, TDA = 2017, UTC = 2027;

export const k1Markers: [string, number][] = [['k_hcar_dialog', DLG], ['k_hbas_dialog', DLG], ['k_hjol_dialog', DLG], ['k_hmis_dialog', DLG], ['k_act_carthadd', NCS]];
export const tslMarkers: [string, number][] = [['kreia', DLG], ['atton', DLG], ['hanharr', DLG], ['a_addkreia', NCS], ['influence', TDA]];

/** A minimal KEY V1: header, one BIF entry, and the given resources. */
export function buildKey(resources: [string, number][], signature = 'KEY V1  '): Uint8Array {
  const bifName = 'data\\test.bif\0';
  const fileTable = 64;
  const nameOffset = fileTable + 12;
  const keyTable = nameOffset + bifName.length;
  const bytes = new Uint8Array(keyTable + resources.length * 22);
  const view = new DataView(bytes.buffer);
  for(let i = 0; i < 8; i++) bytes[i] = signature.charCodeAt(i) || 0;
  view.setUint32(8, 1, true);
  view.setUint32(12, resources.length, true);
  view.setUint32(16, fileTable, true);
  view.setUint32(20, keyTable, true);
  view.setUint32(24, 103, true);
  view.setUint32(28, 309, true);
  view.setUint32(fileTable, 1000, true);
  view.setUint32(fileTable + 4, nameOffset, true);
  view.setUint16(fileTable + 8, bifName.length, true);
  for(let i = 0; i < bifName.length; i++) bytes[nameOffset + i] = bifName.charCodeAt(i);
  resources.forEach(([resref, type], i) => {
    const o = keyTable + i * 22;
    for(let c = 0; c < Math.min(16, resref.length); c++) bytes[o + c] = resref.charCodeAt(c);
    view.setUint16(o + 16, type, true);
    view.setUint32(o + 18, i, true);
  });
  return bytes;
}

