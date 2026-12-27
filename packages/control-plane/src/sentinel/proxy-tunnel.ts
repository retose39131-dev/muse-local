import net, { type Socket } from "node:net";

export function tunnelSockets(
  clientSocket: Socket,
  upstreamSocket: Socket,
  head: Buffer,
): void {
  const destroyBoth = () => {
    if (!clientSocket.destroyed) clientSocket.destroy();
    if (!upstreamSocket.destroyed) upstreamSocket.destroy();
  };
  clientSocket.on("error", destroyBoth);
  upstreamSocket.on("error", destroyBoth);
  clientSocket.on("close", destroyBoth);
  upstreamSocket.on("close", destroyBoth);
  clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
  if (head.length > 0) upstreamSocket.write(head);
  upstreamSocket.pipe(clientSocket);
  clientSocket.pipe(upstreamSocket);
  clientSocket.resume();
}

export function openPassthroughTunnel(input: {
  clientSocket: Socket;
  head: Buffer;
  host: string;
  port: number;
  trackSocket: (socket: Socket) => void;
  onFailure: (status: number, statusText: string, body: unknown) => void;
}): void {
  const upstreamSocket = net.connect(input.port, input.host);
  let connected = false;
  upstreamSocket.once("connect", () => {
    connected = true;
    if (input.clientSocket.destroyed) {
      upstreamSocket.destroy();
      return;
    }
    input.trackSocket(upstreamSocket);
    tunnelSockets(input.clientSocket, upstreamSocket, input.head);
  });
  upstreamSocket.once("error", (error) => {
    if (!connected) {
      input.onFailure(502, "Bad Gateway", {
        error: {
          code: "SENTINEL_UPSTREAM_ERROR",
          message: error.message,
        },
      });
    }
  });
}
