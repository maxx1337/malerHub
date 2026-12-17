import { createConnection } from "node:net";

/** Wartet, bis auf `127.0.0.1:port` jemand lauscht (z. B. DB oder Next-Dev-Server). */
export function waitForPort(port: number, timeoutMs = 60_000): Promise<void> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = createConnection({ port, host: "127.0.0.1" });
      socket.once("connect", () => {
        socket.end();
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) reject(new Error(`Port ${port} nicht erreichbar`));
        else setTimeout(attempt, 300);
      });
    };
    attempt();
  });
}
