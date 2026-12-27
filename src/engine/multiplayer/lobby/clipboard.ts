import { findInviteCode } from "@engine/multiplayer/lobby/inviteCode";

export async function copyText(text: string): Promise<boolean> {
  try{
    await navigator.clipboard.writeText(text);
    return true;
  }catch{
    return false;
  }
}

/** An invite code the player has copied. Never asks for permission: most browsers then just leave the box empty. */
export async function copiedInviteCode(): Promise<string> {
  try{
    const { state } = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName });
    return state === 'granted' ? findInviteCode(await navigator.clipboard.readText()) ?? '' : '';
  }catch{
    return '';
  }
}
