import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { ERFObject } from '@core/resource/ERFObject';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ResourceTypes } from '@core/resource/ResourceTypes';

const text = (value?: Uint8Array) => value && new TextDecoder().decode(value);

/** An archive whose files take a while to read. */
function archive(files: Record<string, string>, delay: number): ERFObject {
  const erf = new ERFObject();
  for (const [name, content] of Object.entries(files)) {
    const [resRef, ext] = name.split('.');
    erf.addResource(resRef, ResourceTypes[ext], new TextEncoder().encode(content));
  }
  const read = erf.getResourceBufferByResRef.bind(erf);
  erf.getResourceBufferByResRef = async (resRef: string, resType: number) => {
    await new Promise((done) => setTimeout(done, delay));
    return read(resRef, resType);
  };
  return erf;
}

describe('files a module holds more than once', () => {
  beforeAll(() => ResourceLoader.InitCache());
  afterAll(() => ResourceLoader.InitModuleCache([]));

  it.each([[0, 10], [10, 0]])('come from the saved copy before the .mod (%i ms, %i ms)', async (savedDelay, modDelay) => {
    const saved = archive({ 'Module.ifo': 'saved', 'cantina.git': 'saved' }, savedDelay);
    const mod = archive({ 'module.ifo': 'mod', 'cantina.git': 'mod', 'cantina.are': 'mod' }, modDelay);

    await ResourceLoader.InitModuleCache([saved, mod]);

    expect(text(await ResourceLoader.loadResource(ResourceTypes.ifo, 'module'))).toBe('saved');
    expect(text(await ResourceLoader.loadResource(ResourceTypes.git, 'cantina'))).toBe('saved');
    expect(text(await ResourceLoader.loadResource(ResourceTypes.are, 'cantina'))).toBe('mod');
  });
});
