import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import type { GFFRoot } from '@engine/module/serialization/types';
import { getDefaultRuntimeContext } from '@engine/runtime/context/defaultRuntimeContext';

/** The local variable slots each game keeps: K1 3 boolean words and 8 numbers, TSL 5 and 32. */
export function swVarTableSize(gameKey: 'k1' | 'k2' = getDefaultRuntimeContext().getGameKey()): { boolWords: number; numbers: number } {
  return gameKey === 'k2'
    ? { boolWords: 5, numbers: 32 }
    : { boolWords: 3, numbers: 8 };
}

/** 96 local booleans in K1, 160 in TSL. A script asking for any other gets nothing. */
export function isLocalBooleanIndex(index: number): boolean {
  return index >= 0 && index < swVarTableSize().boolWords * 32;
}

/** Minimal surface needed to hydrate / emit SWVarTable locals. */
export interface SwVarTableHost {
  getLocalBoolean: (index: number) => boolean;
  setLocalBoolean?: (index: number, value: boolean) => void;
  getLocalNumber: (index: number) => number;
  setLocalNumber: (index: number, value: number) => void;
  _locals?: { Booleans: any[]; Numbers: Record<number, number> };
}

/**
 * SWVarTable BitArray (DWORDs) + ByteArray (BYTEs), K1 3 + 8 and TSL 5 + 32 — shared by most GIT objects.
 */
export class SwVarTableSerializer {
  static deserialize(target: SwVarTableHost, root: GFFRoot, options?: { loadByteArray?: boolean }): void {
    if (!root.hasField('SWVarTable')) return;
    const swVarTableStruct = root.getFieldByLabel('SWVarTable').getChildStructs?.()?.[0];
    if (!swVarTableStruct) return;

    if (swVarTableStruct.hasField('BitArray')) {
      const localBools = swVarTableStruct.getFieldByLabel('BitArray').getChildStructs();
      for (let i = 0; i < localBools.length; i++) {
        const data = localBools[i].getFieldByLabel('Variable').getValue();
        for (let bit = 0; bit < 32; bit++) {
          const value = (data >> bit) % 2 !== 0;
          if (typeof target.setLocalBoolean === 'function') {
            target.setLocalBoolean(bit + i * 32, value);
          } else if (target._locals) {
            target._locals.Booleans[bit + i * 32] = value;
          }
        }
      }
    }

    const loadByteArray = options?.loadByteArray !== false;
    if (loadByteArray && swVarTableStruct.hasField('ByteArray')) {
      const localNumbers = swVarTableStruct.getFieldByLabel('ByteArray').getChildStructs();
      for (let i = 0; i < localNumbers.length; i++) {
        const data = localNumbers[i].getFieldByLabel('Variable').getValue();
        target.setLocalNumber(i, data);
      }
    }
  }

  static serialize(source: SwVarTableHost): GFFStruct {
    const swVarTableStruct = new GFFStruct();
    const swVarTableBitArray = swVarTableStruct.addField(new GFFField(GFFDataType.LIST, 'BitArray'));
    const size = swVarTableSize();

    for (let i = 0; i < size.boolWords; i++) {
      const varStruct = new GFFStruct();
      let value = 0;
      const offset = 32 * i;
      for (let j = 0; j < 32; j++) {
        if (source.getLocalBoolean(offset + j) === true) {
          value |= 1 << j;
        }
      }
      value = value >>> 0;
      varStruct.addField(new GFFField(GFFDataType.DWORD, 'Variable')).setValue(value);
      swVarTableBitArray.addChildStruct(varStruct);
    }

    const swVarTableByteArray = swVarTableStruct.addField(new GFFField(GFFDataType.LIST, 'ByteArray'));
    for (let i = 0; i < size.numbers; i++) {
      const varStruct = new GFFStruct();
      varStruct.addField(new GFFField(GFFDataType.BYTE, 'Variable')).setValue((Number(source.getLocalNumber(i)) | 0) & 0xFF);
      swVarTableByteArray.addChildStruct(varStruct);
    }
    return swVarTableStruct;
  }

  static writeField(parent: { addField: (f: GFFField) => GFFField }, source: SwVarTableHost): void {
    const field = parent.addField(new GFFField(GFFDataType.STRUCT, 'SWVarTable'));
    field.addChildStruct(SwVarTableSerializer.serialize(source));
  }
}
