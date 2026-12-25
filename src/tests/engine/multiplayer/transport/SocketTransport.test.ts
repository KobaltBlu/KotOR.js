import { describe, expect, it } from "@jest/globals";
import { lanAddressUrl } from "@engine/multiplayer/transport/SocketTransport";

describe('lanAddressUrl', () => {
  it('adds the usual port', () => {
    expect(lanAddressUrl(' 192.168.1.5 ')).toBe('ws://192.168.1.5:27960/');
    expect(lanAddressUrl('living-room:28000')).toBe('ws://living-room:28000/');
  });

  it('is undefined for anything but a computer and a port', () => {
    for(const text of ['', 'a b', '10.0.0.1:0', '10.0.0.1:70000', 'http://x', '10.0.0.1/path', 'user@host']) expect(lanAddressUrl(text)).toBeUndefined();
  });
});
