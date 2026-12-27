/**
 * The first free screenshot name: KotOR0000.tga and up in the first game,
 * K2_00000.tga and up in the second.
 */
export function nextScreenshotName(files: string[], isK1: boolean): string {
  const taken = new Set(files.map((file) => file.split(/[\\/]/).pop().toLowerCase()));
  const prefix = isK1 ? 'KotOR' : 'K2_';
  const digits = isK1 ? 4 : 5;
  for(let i = 0; ; i++){
    const name = `${prefix}${String(i).padStart(digits, '0')}.tga`;
    if(!taken.has(name.toLowerCase())) return name;
  }
}
