import { EventEmitter } from 'node:events';

class StudioEventBus extends EventEmitter {
  constructor() {
    super();
    this.clients = new Set();
    this.setMaxListeners(100);
  }

  addClient(res) {
    this.clients.add(res);
    res.on('close', () => {
      this.clients.delete(res);
    });
  }

  broadcast(event, payload) {
    const data = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
    for (const res of this.clients) {
      try {
        res.write(`event: ${event}\n`);
        res.write(`data: ${data}\n\n`);
      } catch {
        this.clients.delete(res);
      }
    }
    this.emit(event, payload);
  }
}

export const eventBus = new StudioEventBus();
