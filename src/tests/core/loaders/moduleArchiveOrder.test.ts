import { describe, expect, it } from '@jest/globals';
import { CacheScope } from '@core/enums/resource/CacheScope';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ERFObject } from '@core/resource/ERFObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';

const archive = async (files: Record<string, number>, delay = 0): Promise<ERFObject> => {
  const packed = new ERFObject();
  for(const [name, value] of Object.entries(files)) packed.addResource(name, ResourceTypes.ncs, new Uint8Array([value]));
  const erf = new ERFObject(packed.getExportBuffer());
  await erf.load();
  const read = erf.getResourceBufferByResRef.bind(erf);
  erf.getResourceBufferByResRef = async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, delay));
    return read(...args);
  };
  return erf;
};
const valueOf = (name: string) => ResourceLoader.CacheScopes[CacheScope.MODULE].get(ResourceTypes.ncs)!.get(name)?.[0];

describe('a file in more than one of a module\'s archives', () => {
  it.each([[0, 10], [10, 0]])('is taken from the first of them, however long each takes to read', async (first, second) => {
    ResourceLoader.InitCache();
    await ResourceLoader.InitModuleCache([await archive({ both: 1 }, first), await archive({ both: 2, other: 3 }, second)]);
    expect([valueOf('both'), valueOf('other')]).toEqual([1, 3]);
  });
});
