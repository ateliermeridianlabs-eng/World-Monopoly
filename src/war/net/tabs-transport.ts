// A Transport between tabs of the same browser (BroadcastChannel), for trying online play on one computer
// without the internet: open the game with `?net=tabs` in two tabs. Not for real games.
import type { Transport } from '../../net/transport';

type Packet =
  | { k: 'join'; from: string }
  | { k: 'here'; from: string; to: string }
  | { k: 'leave'; from: string }
  | { k: 'msg'; from: string; to?: string; data: string };

export function createTabsTransport(roomCode: string): Transport {
  const ch = new BroadcastChannel(`world-civ-tabs-${roomCode}`);
  const id = `tab-${crypto.getRandomValues(new Uint32Array(2)).join('')}`;
  const peers = new Set<string>();
  const onMsg: ((d: unknown, from: string) => void)[] = [];
  const onJoin: ((p: string) => void)[] = [];
  const onLeave: ((p: string) => void)[] = [];
  let open = true;
  const post = (p: Packet) => open && ch.postMessage(p);
  const joined = (p: string) => {
    if (peers.has(p)) return;
    peers.add(p);
    onJoin.forEach((h) => h(p));
  };
  ch.onmessage = (e: MessageEvent<Packet>) => {
    const p = e.data;
    if (!open || !p || p.from === id) return;
    if (p.k === 'join') {
      joined(p.from);
      post({ k: 'here', from: id, to: p.from });
    } else if (p.k === 'here' && p.to === id) joined(p.from);
    else if (p.k === 'leave' && peers.delete(p.from)) onLeave.forEach((h) => h(p.from));
    else if (p.k === 'msg' && (!p.to || p.to === id)) {
      joined(p.from);
      try {
        const data = JSON.parse(p.data);
        onMsg.forEach((h) => h(data, p.from));
      } catch {
        /* ignore */
      }
    }
  };
  const leave = () => {
    if (!open) return;
    post({ k: 'leave', from: id });
    open = false;
    ch.close();
  };
  globalThis.addEventListener?.('pagehide', leave);
  setTimeout(() => post({ k: 'join', from: id }), 0);
  return {
    selfId: Promise.resolve(id),
    send(data, to) {
      const json = JSON.stringify(data);
      if (json !== undefined) post({ k: 'msg', from: id, to, data: json });
    },
    onMessage: (h) => void onMsg.push(h),
    onPeerJoin: (h) => void onJoin.push(h),
    onPeerLeave: (h) => void onLeave.push(h),
    onError: () => {},
    leave,
  };
}
