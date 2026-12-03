import { resolveLibraryAssetUrl } from '@engine/audio/LibraryAssetUrl';

const FILE = 'eax-reverb-worklet.js';

describe('resolveLibraryAssetUrl', () => {
  it('uses the absolute public path of a production web build', () => {
    expect(resolveLibraryAssetUrl(FILE, 'https://play.swkotor.net/', 'https://play.swkotor.net/game/?key=kotor'))
      .toBe('https://play.swkotor.net/eax-reverb-worklet.js');
  });

  it('keeps a hosted subfolder the library was loaded from', () => {
    expect(resolveLibraryAssetUrl(FILE, 'https://example.com/kotor/', 'https://example.com/kotor/game/'))
      .toBe('https://example.com/kotor/eax-reverb-worklet.js');
  });

  it('resolves the dev server root public path against the page', () => {
    expect(resolveLibraryAssetUrl(FILE, '/', 'http://localhost:8080/game/'))
      .toBe('http://localhost:8080/eax-reverb-worklet.js');
  });

  it('stays inside the desktop install folder over file://', () => {
    expect(resolveLibraryAssetUrl(FILE, 'file:///C:/Program%20Files/KotOR.js/resources/app/', 'file:///C:/Program%20Files/KotOR.js/resources/app/game/index.html'))
      .toBe('file:///C:/Program%20Files/KotOR.js/resources/app/eax-reverb-worklet.js');
  });

  it('falls back to the folder above the app page without a public path', () => {
    expect(resolveLibraryAssetUrl(FILE, undefined, 'https://play.swkotor.net/game/'))
      .toBe('https://play.swkotor.net/eax-reverb-worklet.js');
    expect(resolveLibraryAssetUrl(FILE, 'auto', 'file:///C:/app/game/index.html'))
      .toBe('file:///C:/app/eax-reverb-worklet.js');
  });
});
