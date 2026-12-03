// Thin WebSocket wrapper. Handlers are plain callbacks keyed by message type.
import { encode, decode } from '/shared/protocol.js';

export class Net {
  constructor(handlers) {
    this.handlers = handlers;
    this.ws = null;
    this.serverOffset = null; // serverTime - localTime, smoothed
  }

  connect(name) {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.send({ t: 'hello', name });
      this.handlers.open?.();
    };
    ws.onclose = () => this.handlers.close?.();
    ws.onmessage = (e) => {
      const msg = decode(e.data);
      if (!msg) return;
      if (typeof msg.time === 'number') this.syncClock(msg.time);
      this.handlers[msg.t]?.(msg);
    };
  }

  // Estimate server clock so snapshots can be placed on a local timeline.
  syncClock(serverTime) {
    const sample = serverTime - performance.now();
    if (this.serverOffset === null) this.serverOffset = sample;
    else this.serverOffset += (sample - this.serverOffset) * 0.05;
  }

  serverNow() {
    return performance.now() + (this.serverOffset ?? 0);
  }

  send(msg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(encode(msg));
  }
}
