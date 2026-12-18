/**
 * How to move a browser (or the desktop app) onto the dedicated GPU, written
 * from the "Make KotOR.js use your discrete GPU" guide. The same steps are on
 * swkotor.net/browser-support.
 */

export interface GuideStep {
  text: string;
  /** Something the player has to type or paste, such as a chrome:// address or a program path. */
  copy?: string;
}

export interface GpuGuide {
  title: string;
  steps: GuideStep[];
  verify?: GuideStep;
}

export const GPU_GUIDE_URL = 'https://swkotor.net/browser-support#discrete-gpu';

export const GPU_DRAWBACKS = [
  'The game still runs, but integrated graphics share power and memory with the processor.',
  'Expect lower frame rates in large areas and during busy combat, and longer pauses when a new area loads.',
  'On a laptop it also runs hotter and drains the battery faster than the graphics card would.',
];

export const GPU_STILL_INTEGRATED = [
  'Fully quit the browser before reopening it. Closing the last window can leave it running in the background.',
  'Restart Windows after changing the graphics preference.',
  'Update both graphics drivers (integrated and dedicated). Hybrid laptops need both working.',
  'If Windows shows the integrated GPU beside “High performance”, it isn’t detecting the graphics card. Check the laptop maker’s software for a Hybrid, dGPU or MUX setting.',
  'The Windows setting overrides the NVIDIA Control Panel’s preferred processor, so set it in Windows.',
];

const windowsPreference = (app: string, exe: string, path?: string): GuideStep[] => [
  { text: `Fully quit ${app}.` },
  { text: 'Open Windows Settings › System › Display › Graphics (on some Windows 10 versions: Graphics settings).' },
  {
    text: `Find ${app} in the list. If it isn’t there, choose Desktop app › Browse and select ${exe}.`,
    copy: path,
  },
  { text: `Select ${app}, open Options, choose High performance and save. Windows names your graphics card beside that option.` },
];

const chromium = (app: string, exe: string, scheme: string, path?: string): GpuGuide => ({
  title: `${app} on Windows`,
  steps: [
    ...windowsPreference(app, exe, path),
    { text: `Make sure “Use graphics acceleration when available” is on in ${app}’s System settings.`, copy: `${scheme}://settings/system` },
    { text: 'Set “Force High Performance GPU” to Enabled and relaunch.', copy: `${scheme}://flags/#force-high-performance-gpu` },
  ],
  verify: { text: 'Check that WebGPU says “Hardware accelerated” and the active adapter under Driver Information is your graphics card.', copy: `${scheme}://gpu` },
});

const LINUX: GpuGuide = {
  title: 'Linux',
  steps: [
    { text: 'Start the browser on the graphics card: in GNOME or KDE, right-click it and choose “Launch using Discrete Graphics Card”.' },
    { text: 'Or start it from a terminal with prime-run in front of the browser command (NVIDIA), or with DRI_PRIME=1 (AMD and Intel).' },
  ],
  verify: { text: 'Open chrome://gpu (or about:support in Firefox) and check the active GPU.' },
};

const MAC: GpuGuide = {
  title: 'Mac with two GPUs',
  steps: [
    { text: 'Open System Settings › Battery › Options (Energy Saver on older macOS) and turn off “Automatic graphics switching”.' },
    { text: 'Quit and reopen the browser.' },
  ],
};

export interface GuideTarget {
  browser: string;
  os: string;
  desktopShell?: 'electron' | 'tauri';
}

/** The guide for the player's browser or desktop app. */
export function gpuGuideFor(target: GuideTarget): GpuGuide {
  const { browser, os, desktopShell } = target;
  if(os === 'Linux') return LINUX;
  if(os === 'macOS') return MAC;

  if(desktopShell){
    return {
      title: 'KotOR.js desktop app on Windows',
      steps: [
        { text: 'The desktop app already asks for the graphics card, so Windows or the laptop is overriding it.' },
        ...windowsPreference('KotOR.js', 'the KotOR.js program you start the game with'),
      ],
    };
  }

  switch(browser){
    case 'Chrome': return chromium('Chrome', 'chrome.exe', 'chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
    case 'Edge': return chromium('Edge', 'msedge.exe', 'edge', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
    case 'Brave': return chromium('Brave', 'brave.exe', 'brave', 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe');
    case 'Opera': return chromium('Opera', 'opera.exe', 'opera');
    case 'Firefox': return {
      title: 'Firefox on Windows',
      steps: [
        ...windowsPreference('Firefox', 'firefox.exe', 'C:\\Program Files\\Mozilla Firefox\\firefox.exe'),
        { text: 'In Firefox, open Settings › General › Performance. Untick “Use recommended performance settings” if the option is hidden, and make sure “Use hardware acceleration when available” is on. Restart Firefox.' },
      ],
      verify: { text: 'Open about:support, scroll to Graphics and check which GPU is marked active.', copy: 'about:support' },
    };
    default: return {
      title: 'Your browser on Windows',
      steps: windowsPreference('your browser', 'its program file'),
    };
  }
}
