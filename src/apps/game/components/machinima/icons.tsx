import React from "react";

/**
 * Line icons for the machinima panel, 16 px on a 16 grid, drawn in
 * currentColor so they follow the button they sit in.
 */

type IconProps = { size?: number; className?: string };

const svg = (body: React.ReactNode, fill = false) => ({ size = 16, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill={fill ? 'currentColor' : 'none'}
    stroke={fill ? 'none' : 'currentColor'}
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {body}
  </svg>
);

export const IconPlay = svg(<path d="M5 3.2v9.6a.5.5 0 0 0 .76.43l7.6-4.8a.5.5 0 0 0 0-.86l-7.6-4.8A.5.5 0 0 0 5 3.2Z" />, true);
export const IconStop = svg(<rect x="4" y="4" width="8" height="8" rx="1.2" />, true);
export const IconRecord = svg(<circle cx="8" cy="8" r="4.5" />, true);
export const IconToStart = svg(<><path d="M4 3.5v9" /><path d="M12 4 6.5 8 12 12Z" fill="currentColor" /></>);
export const IconToEnd = svg(<><path d="M12 3.5v9" /><path d="M4 4 9.5 8 4 12Z" fill="currentColor" /></>);
export const IconPrevKey = svg(<><path d="M10.5 4 6.5 8l4 4" /><path d="M4 8h.01" strokeWidth={2.4} /></>);
export const IconNextKey = svg(<><path d="M5.5 4l4 4-4 4" /><path d="M12 8h.01" strokeWidth={2.4} /></>);
export const IconRelease = svg(<><path d="M3.5 8a4.5 4.5 0 1 0 1.3-3.2" /><path d="M3.5 3v2.5H6" /></>);
export const IconCamera = svg(<><rect x="1.8" y="4.5" width="9" height="7" rx="1.5" /><path d="m10.8 7 3.4-2v6l-3.4-2" /></>);
export const IconPlus = svg(<path d="M8 3v10M3 8h10" />);
export const IconMinus = svg(<path d="M3 8h10" />);
export const IconClose = svg(<path d="m4 4 8 8M12 4l-8 8" />);
export const IconTrash = svg(<><path d="M3 4.5h10" /><path d="M6.5 4.5V3h3v1.5" /><path d="M4.5 4.5 5 13h6l.5-8.5" /></>);
export const IconDownload = svg(<><path d="M8 2.5v7.5" /><path d="m4.8 7 3.2 3.2L11.2 7" /><path d="M3 13h10" /></>);
export const IconUpload = svg(<><path d="M8 10.5V3" /><path d="M4.8 6 8 2.8 11.2 6" /><path d="M3 13h10" /></>);
export const IconRename = svg(<><path d="M10.5 3.5 12.5 5.5 6 12H4v-2Z" /><path d="M9 5l2 2" /></>);
export const IconSave = svg(<><path d="M3 3.5A.5.5 0 0 1 3.5 3h7.3L13 5.2v7.3a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5Z" /><path d="M5.5 3v3h4.5V3M5 13V9.5h6V13" /></>);
export const IconCopy = svg(<><rect x="5.5" y="5.5" width="8" height="8" rx="1" /><path d="M10.5 3.5v-.5a.5.5 0 0 0-.5-.5H3a.5.5 0 0 0-.5.5v7a.5.5 0 0 0 .5.5h.5" /></>);
export const IconCode = svg(<path d="m5.5 4.5-3 3.5 3 3.5M10.5 4.5l3 3.5-3 3.5" />);
export const IconPin = svg(<><path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14Z" /><circle cx="8" cy="6.5" r="1.6" /></>);
export const IconTarget = svg(<><circle cx="8" cy="8" r="5" /><circle cx="8" cy="8" r="1.4" fill="currentColor" /><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2" /></>);
export const IconTravel = svg(<><path d="M2.5 8h9" /><path d="m8.5 4.5 3.5 3.5-3.5 3.5" /><path d="M14 3v10" /></>);
export const IconLibrary = svg(<><path d="M3 2.5v11M6.5 2.5v11" /><path d="m9.5 3.2 2.9-.7 2 10.3-2.9.7Z" /></>);
export const IconSliders = svg(<><path d="M3 4.5h6M12 4.5h1M3 11.5h1M7 11.5h6" /><circle cx="10.5" cy="4.5" r="1.5" /><circle cx="5.5" cy="11.5" r="1.5" /></>);
export const IconFilm = svg(<><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M5 2.5v11M11 2.5v11M2 6h3M2 10h3M11 6h3M11 10h3" /></>);
export const IconFade = svg(<><rect x="2" y="3" width="12" height="10" rx="1" /><path d="M2.5 12.5 13.5 3.5V12.5Z" fill="currentColor" /></>);
export const IconSpark = svg(<path d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l1.8 1.8M10.2 10.2 12 12M12 4l-1.8 1.8M5.8 10.2 4 12" />);
export const IconCheck = svg(<path d="m3.5 8.5 3 3 6-7" />);
export const IconChevron = svg(<path d="m6 4 4 4-4 4" />);
export const IconEye = svg(<><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" /><circle cx="8" cy="8" r="2" /></>);
export const IconEyeOff = svg(<><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" /><path d="m3 13 10-10" /></>);
export const IconSpeaker = svg(<><path d="M2.5 6v4H5l3.5 3V3L5 6Z" /><path d="M10.8 5.8a3.2 3.2 0 0 1 0 4.4M12.7 4a5.8 5.8 0 0 1 0 8" /></>);
export const IconSpeakerOff = svg(<><path d="M2.5 6v4H5l3.5 3V3L5 6Z" /><path d="m11 6.2 3.4 3.6M14.4 6.2 11 9.8" /></>);
export const IconMagnet = svg(<><path d="M3.5 2.5v5.2a4.5 4.5 0 0 0 9 0V2.5h-3v5.2a1.5 1.5 0 0 1-3 0V2.5Z" /><path d="M3.5 5h3M9.5 5h3" /></>);
export const IconLock = svg(<><rect x="3.5" y="7" width="9" height="6.5" rx="1" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></>);
export const IconUnlock = svg(<><rect x="3.5" y="7" width="9" height="6.5" rx="1" /><path d="M5.5 7V5a2.5 2.5 0 0 1 4.8-1" /></>);
export const IconKeyframe = svg(<path d="M8 2.5 13.5 8 8 13.5 2.5 8Z" />, true);
export const IconUndo = svg(<><path d="M5.5 4 2.5 7l3 3" /><path d="M2.5 7h7a3.5 3.5 0 0 1 0 7H7" /></>);
export const IconRedo = svg(<><path d="M10.5 4l3 3-3 3" /><path d="M13.5 7h-7a3.5 3.5 0 0 0 0 7H9" /></>);
export const IconMap = svg(<><path d="M2 4.2 6 2.5l4 1.7 4-1.7v9.3l-4 1.7-4-1.7-4 1.7Z" /><path d="M6 2.5v9.3M10 4.2v9.3" /></>);
export const IconExpand = svg(<><path d="M9.5 2.5h4v4" /><path d="M6.5 13.5h-4v-4" /><path d="M13.5 2.5 9 7M2.5 13.5 7 9" /></>);
export const IconGear = svg(<><circle cx="8" cy="8" r="1.9" /><path d="M6.9 2h2.2l.4 1.7 1.2.7 1.7-.5 1.1 1.9-1.3 1.2v1.9l1.3 1.3-1.1 1.9-1.7-.5-1.2.7L9.1 14H6.9l-.4-1.7-1.2-.7-1.7.5-1.1-1.9 1.3-1.3V7L2.5 5.8l1.1-1.9 1.7.5 1.2-.7Z" /></>);
