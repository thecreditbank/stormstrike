// ============ LAN MULTIPLAYER CLIENT ============
export class NetClient {
  constructor(handlers = {}) {
    this.ws = null;
    this.handlers = handlers;
    this.connected = false;
    this.room = null;
    this.myId = null;
  }
  connect(addr) {
    return new Promise((resolve, reject) => {
      let url = addr.trim();
      if (!/^wss?:\/\//i.test(url)) url = 'ws://' + url;
      try { this.ws = new WebSocket(url); } catch (e) { reject(e); return; }
      const timeout = setTimeout(() => reject(new Error('Connection timed out')), 5000);
      this.ws.onopen = () => {
        clearTimeout(timeout);
        this.connected = true;
        resolve();
      };
      this.ws.onerror = () => { clearTimeout(timeout); reject(new Error('Could not reach host')); };
      this.ws.onclose = () => {
        this.connected = false;
        this.handlers.onClose?.();
      };
      this.ws.onmessage = ev => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        this.handle(msg);
      };
    });
  }
  handle(msg) {
    switch (msg.t) {
      case 'welcome': this.myId = msg.id; this.handlers.onWelcome?.(msg); break;
      case 'lobby': this.room = msg.room; this.handlers.onLobby?.(msg.room); break;
      case 'start': this.handlers.onStart?.(msg); break;
      case 'snapshot': this.handlers.onSnapshot?.(msg); break;
      case 'events': this.handlers.onEvents?.(msg.events); break;
      case 'error': this.handlers.onError?.(msg.msg); break;
    }
  }
  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }
  join(name, mode, room = null) { this.send({ t: 'join', name, mode, room }); }
  setMode(mode) { this.send({ t: 'mode', mode }); }
  ready() { this.send({ t: 'ready' }); }
  startMatch() { this.send({ t: 'start' }); }
  input(input) { this.send({ t: 'input', input }); }
  close() { try { this.ws?.close(); } catch {} this.connected = false; }
}
