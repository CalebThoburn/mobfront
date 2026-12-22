// ============================================================================
// Peer-to-peer networking via PeerJS (WebRTC data channels).
// The public PeerJS broker is only used to find each other; game traffic
// flows directly between browsers. Works from static hosting (GitHub Pages).
// ============================================================================
const PREFIX = 'blockfront-rts-v1-';
const ICE = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

// Messages are JSON strings over a raw channel, split into chunks if large.
const CHUNK = 60000;
let chunkSeq = 0;
function sendMsg(conn, msg) {
  if (!conn || !conn.open) return;
  const str = JSON.stringify(msg);
  if (str.length <= CHUNK) { conn.send(str); return; }
  const id = ++chunkSeq, n = Math.ceil(str.length / CHUNK);
  for (let i = 0; i < n; i++) conn.send('\u0001' + id + '|' + i + '|' + n + '|' + str.slice(i * CHUNK, (i + 1) * CHUNK));
}
function receiver(onMsg) {
  const parts = new Map();
  return data => {
    if (typeof data !== 'string') return;
    if (data.charCodeAt(0) !== 1) { try { onMsg(JSON.parse(data)); } catch (e) { console.warn('bad message', e); } return; }
    const p1 = data.indexOf('|'), p2 = data.indexOf('|', p1 + 1), p3 = data.indexOf('|', p2 + 1);
    const id = data.slice(1, p1), i = +data.slice(p1 + 1, p2), n = +data.slice(p2 + 1, p3);
    let e = parts.get(id);
    if (!e) { e = { n, got: 0, arr: [] }; parts.set(id, e); }
    if (e.arr[i] === undefined) { e.arr[i] = data.slice(p3 + 1); e.got++; }
    if (e.got === e.n) { parts.delete(id); try { onMsg(JSON.parse(e.arr.join(''))); } catch (err) { console.warn('bad message', err); } }
  };
}

export function makeCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += A[(Math.random() * A.length) | 0];
  return s;
}

function needPeer() {
  if (typeof window.Peer !== 'function') throw new Error('PeerJS failed to load (are you offline?). Online play is unavailable, but you can still play against the AI.');
}

export class HostNet {
  constructor(handlers) {
    this.h = handlers;
    this.conns = new Set();
  }
  start() {
    needPeer();
    return new Promise((resolve, reject) => {
      const tryOpen = (attempt) => {
        this.code = makeCode();
        const peer = new window.Peer(PREFIX + this.code, { config: ICE, debug: 1 });
        this.peer = peer;
        let opened = false;
        peer.on('open', () => { opened = true; resolve(this.code); });
        peer.on('error', err => {
          if (!opened && err.type === 'unavailable-id' && attempt < 4) { peer.destroy(); tryOpen(attempt + 1); return; }
          if (!opened) reject(err);
          else console.warn('peer error', err);
        });
        peer.on('disconnected', () => { try { peer.reconnect(); } catch { } });
        peer.on('connection', conn => {
          conn.on('open', () => {
            this.conns.add(conn);
            conn.on('data', receiver(msg => {
              if (msg && msg.k === 'hello') this.h.onJoin(conn, msg);
              else this.h.onMessage(conn, msg);
            }));
          });
          conn.on('close', () => { if (this.conns.delete(conn)) this.h.onLeave(conn); });
          conn.on('error', () => { if (this.conns.delete(conn)) this.h.onLeave(conn); });
        });
      };
      tryOpen(0);
    });
  }
  send(conn, msg) { try { sendMsg(conn, msg); } catch (e) { console.warn(e); } }
  broadcast(msg) {
    // stringify once for everyone
    const str = JSON.stringify(msg);
    for (const c of this.conns) {
      try {
        if (!c.open) continue;
        if (str.length <= CHUNK) c.send(str); else sendMsg(c, msg);
      } catch (e) { console.warn(e); }
    }
  }
  close() { try { this.peer?.destroy(); } catch { } }
}

export class ClientNet {
  constructor(handlers) { this.h = handlers; }
  connect(code, name) {
    needPeer();
    return new Promise((resolve, reject) => {
      const peer = new window.Peer({ config: ICE, debug: 1 });
      this.peer = peer;
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('Timed out connecting to host. Check the room code.')); } }, 15000);
      peer.on('open', () => {
        const conn = peer.connect(PREFIX + code.toUpperCase().trim(), { reliable: true, serialization: 'raw' });
        this.conn = conn;
        conn.on('open', () => {
          done = true; clearTimeout(timer);
          sendMsg(conn, { k: 'hello', name });
          resolve();
        });
        conn.on('data', receiver(msg => this.h.onMessage(msg)));
        conn.on('close', () => this.h.onClose());
        conn.on('error', () => this.h.onClose());
      });
      peer.on('error', err => {
        if (!done) { done = true; clearTimeout(timer); reject(err.type === 'peer-unavailable' ? new Error('No game found with that code.') : err); }
      });
    });
  }
  send(msg) { try { sendMsg(this.conn, msg); } catch (e) { console.warn(e); } }
  close() { try { this.peer?.destroy(); } catch { } }
}

// Uint8Array <-> base64 for compact map transfer
export function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unb64(str) {
  const s = atob(str);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}
