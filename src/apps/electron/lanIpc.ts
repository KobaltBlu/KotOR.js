import type { WebContents } from "electron";
import { lanAddresses, LanServer } from "./LanServer";

type On = (channel: string, listener: (event: Electron.IpcMainEvent, ...args: any[]) => void) => void;
type Handle = (channel: string, listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => any) => void;

/** Lets a game window host on the local network. Each window has its own server, which ends with it. */
export function initLanIpc(on: On, handle: Handle): void {
  const servers = new Map<number, LanServer>();
  const stop = (id: number) => { servers.get(id)?.stop(); servers.delete(id); };
  const watched = new WeakSet<WebContents>();

  handle('lan-listen', async ({ sender }, port: unknown) => {
    if(!Number.isInteger(port) || (port as number) < 1024 || (port as number) > 65535) throw new Error('Not a port');
    const id = sender.id;
    stop(id);
    const tell = (channel: string, ...args: unknown[]) => { if(!sender.isDestroyed()) sender.send(channel, ...args); };
    const server = await LanServer.listen(port as number, {
      opened: (link) => tell('lan-opened', link),
      message: (link, data) => tell('lan-message', link, data),
      sent: (link, bytes) => tell('lan-sent', link, bytes),
      closed: (link) => tell('lan-closed', link),
    });
    servers.set(id, server);
    if(!watched.has(sender)){
      watched.add(sender);
      sender.on('destroyed', () => stop(id));
      sender.on('did-navigate', () => stop(id));
    }
    return lanAddresses();
  });
  on('lan-send', ({ sender }, link: number, data: unknown) => { if(data instanceof Uint8Array) servers.get(sender.id)?.send(link, data); });
  on('lan-close', ({ sender }, link: number) => servers.get(sender.id)?.close(link));
  on('lan-stop', ({ sender }) => stop(sender.id));
}
