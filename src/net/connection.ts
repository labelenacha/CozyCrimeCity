import type { ClientMsg, ServerMsg, Welcome } from './protocol';

const TIMEOUT = 8000;
const OFFLINE = 'No se pudo conectar con el servidor. Prueba de nuevo en un rato.';

/** Dirección del servidor: `VITE_SERVER_URL` al compilar o, si falta, este mismo equipo en el puerto 8787. */
function serverUrl(): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return import.meta.env.VITE_SERVER_URL || `${scheme}://${location.hostname}:8787`;
}

export interface Connection {
  readonly welcome: Welcome;
  send(m: ClientMsg): void;
  /** Entrega los mensajes que esperaban y los que lleguen. */
  listen(onMessage: (m: ServerMsg) => void, onClose: () => void): void;
}

/** Entra al servidor; si no se puede, falla con un mensaje para mostrar. */
export function connect(name: string, character: string): Promise<Connection> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(serverUrl());
    } catch {
      reject(new Error(OFFLINE));
      return;
    }
    const fail = (reason: string): void => {
      clearTimeout(timer);
      ws.onclose = ws.onmessage = null;
      ws.close();
      reject(new Error(reason));
    };
    const timer = setTimeout(() => fail(OFFLINE), TIMEOUT);
    const send = (m: ClientMsg): void => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    };
    ws.onopen = () => send({ t: 'join', name, character });
    ws.onclose = () => fail(OFFLINE);
    ws.onmessage = (e) => {
      const first = JSON.parse(e.data as string) as ServerMsg;
      if (first.t === 'refused') return fail(first.reason);
      if (first.t !== 'welcome') return;
      clearTimeout(timer);
      const waiting: ServerMsg[] = [];
      let closed = false;
      ws.onmessage = (m) => waiting.push(JSON.parse(m.data as string) as ServerMsg);
      ws.onclose = () => (closed = true);
      resolve({
        welcome: first,
        send,
        listen(onMessage, onClose) {
          waiting.forEach(onMessage);
          ws.onmessage = (m) => onMessage(JSON.parse(m.data as string) as ServerMsg);
          ws.onclose = onClose;
          if (closed) onClose();
        },
      });
    };
  });
}
