/**
 * One port of this computer that leads to a port of another machine, as the desktop app's `LoopbackTunnel` does it: every
 * connection rides on a WebSocket to the machine's `/api/preview/tunnel`.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers, t3code/no-global-process-runtime -- plain sockets, outside any Effect runtime
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeNet from "node:net";

const MOST_CONNECTIONS = 64;
const OPEN_MS = 10_000;
const PROBE_MS = 3_000;
const WAITING_BYTES = 1024 * 1024;
/**
 * What may wait here for a program that reads slowly. A WebSocket cannot be told to stop, so beyond this the
 * connection ends, and long before that when all of them together hold too much.
 */
const MOST_UNREAD_BYTES = 64 * 1024 * 1024;
const MOST_UNREAD_IN_ALL = 256 * 1024 * 1024;
const unread = new Set<NodeNet.Socket>();

const plain = (address: string) => address.replace(/^::ffff:/iu, "");

/** Rows read `sl local remote st queues timer retransmits uid …`, an IPv4 address with its bytes turned around. */
function ownsOnLinux(client: string, clientPort: number, own: string, ownPort: number): boolean {
  const ends = (ip: string, port: number) => {
    const bytes = ip
      .split(".")
      .toReversed()
      .map((byte) => Number(byte).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    const at = `:${port.toString(16).padStart(4, "0").toUpperCase()}`;
    return [`${bytes}${at}`, `0000000000000000FFFF0000${bytes}${at}`];
  };
  const from = ends(client, clientPort);
  const to = ends(own, ownPort);
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let rows: ReadonlyArray<string>;
    try {
      rows = NodeFS.readFileSync(table, "utf8").split("\n").slice(1);
    } catch {
      continue;
    }
    for (const row of rows) {
      const [, local = "", remote = "", , , , , uid] = row.trim().split(/\s+/u);
      if (from.includes(local) && to.includes(remote)) return Number(uid) === process.getuid?.();
    }
  }
  return false;
}

/** Without root `lsof` only lists this user's processes, so a client of someone else has no row. */
const ownsOnMac = (client: string, clientPort: number): Promise<boolean> =>
  new Promise((resolve) =>
    NodeChildProcess.execFile(
      "/usr/sbin/lsof",
      ["-nP", `-iTCP@${client}:${clientPort}`, "-a", "-u", String(process.getuid?.()), "-F", "n"],
      { timeout: 5_000 },
      (_error, stdout) => resolve(stdout.includes(`n${client}:${clientPort}->`)),
    ),
  );

/**
 * A port has no password. So only programs of this user may use it, and a connection nobody can be named for is refused.
 * The browser is such a program, and with it a page it shows.
 */
async function isOwn(socket: NodeNet.Socket): Promise<boolean> {
  const { remoteAddress, remotePort, localAddress, localPort } = socket;
  if (!remoteAddress || !remotePort || !localAddress || !localPort) return false;
  if (process.platform === "linux")
    return ownsOnLinux(plain(remoteAddress), remotePort, plain(localAddress), localPort);
  return process.platform === "darwin" ? ownsOnMac(plain(remoteAddress), remotePort) : true;
}

/** Joins a connection here with a port there. Answers when the machine has opened it, or could not. */
function join(
  socket: NodeNet.Socket,
  tunnel: string,
  port: number,
  tooSlow: () => void,
): Promise<boolean> {
  const url = new URL(tunnel);
  url.searchParams.set("port", String(port));
  const web = new WebSocket(url);
  web.binaryType = "arraybuffer";
  return new Promise((resolve) => {
    let opened = false;
    const end = () => {
      clearTimeout(limit);
      unread.delete(socket);
      socket.destroy();
      web.close();
      resolve(opened);
    };
    const limit = setTimeout(end, OPEN_MS);
    socket.pause();
    socket.on("error", end);
    socket.on("close", end);
    web.addEventListener("error", end);
    web.addEventListener("close", () => {
      socket.end();
      end();
    });
    web.addEventListener("message", ({ data }) => {
      if (socket.destroyed) return;
      socket.write(new Uint8Array(data as ArrayBuffer));
      unread.add(socket);
      if (socket.writableLength <= WAITING_BYTES) return;
      const all = [...unread].reduce((sum, one) => sum + one.writableLength, 0);
      if (socket.writableLength <= MOST_UNREAD_BYTES && all <= MOST_UNREAD_IN_ALL) return;
      tooSlow();
      end();
    });
    web.addEventListener("open", () => {
      opened = true;
      clearTimeout(limit);
      resolve(true);
      socket.on("data", (bytes) => {
        web.send(new Uint8Array(bytes));
        if (web.bufferedAmount <= WAITING_BYTES) return;
        socket.pause();
        const later = setInterval(() => {
          if (web.bufferedAmount > WAITING_BYTES && web.readyState === WebSocket.OPEN) return;
          clearInterval(later);
          socket.resume();
        }, 10);
      });
      socket.resume();
    });
  });
}

const listen = (server: NodeNet.Server, port: number) =>
  new Promise<number | null>((resolve) => {
    server.once("error", () => resolve(null));
    server.listen(port, "127.0.0.1", () => resolve((server.address() as NodeNet.AddressInfo).port));
  });

export interface Listener {
  readonly port: number;
  readonly close: () => void;
}

export async function forwardPort(input: {
  readonly port: number;
  /** The address of the tunnel with a fresh ticket. null while the machine is out of reach. */
  readonly tunnel: () => Promise<string | null>;
  readonly onResult: (reached: boolean) => void;
  /** A connection ended because the program here did not read what came. */
  readonly onTooSlow: () => void;
}): Promise<Listener | null> {
  const open = new Set<NodeNet.Socket>();
  const serve = async (socket: NodeNet.Socket) => {
    // A page that hammers the port must not pile up tunnels.
    if (open.size >= MOST_CONNECTIONS) return socket.destroy();
    open.add(socket);
    socket.on("close", () => open.delete(socket));
    socket.on("error", () => {});
    if (!(await isOwn(socket))) return socket.destroy();
    const tunnel = await input.tunnel();
    if (tunnel === null) {
      input.onResult(false);
      return socket.destroy();
    }
    input.onResult(await join(socket, tunnel, input.port, input.onTooSlow));
  };
  const make = () => NodeNet.createServer({ pauseOnConnect: true }, (socket) => void serve(socket));
  let server = make();
  let port = await listen(server, input.port);
  if (port === null) {
    server = make();
    port = await listen(server, 0);
  }
  if (port === null) return null;
  return {
    port,
    close: () => {
      server.close();
      for (const socket of open) socket.destroy();
    },
  };
}

/** Whether the machine's own ports are those of this computer. A forward there would only call itself. null: unknown. */
export async function sharesPorts(tunnel: string): Promise<boolean | null> {
  const word = NodeCrypto.randomUUID();
  let arrived = () => {};
  const came = new Promise<true>((resolve) => {
    arrived = () => resolve(true);
  });
  const server = NodeNet.createServer((socket) => {
    let text = "";
    socket.on("error", () => {});
    socket.on("data", (bytes) => {
      text += bytes.toString("latin1");
      if (text.startsWith(word)) arrived();
    });
  });
  const port = await listen(server, 0);
  if (port === null) return null;
  const url = new URL(tunnel);
  url.searchParams.set("port", String(port));
  const web = new WebSocket(url);
  const refused = new Promise<false>((resolve) => {
    web.addEventListener("open", () => web.send(new TextEncoder().encode(word)));
    web.addEventListener("error", () => resolve(false));
    web.addEventListener("close", () => resolve(false));
  });
  let limit: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    limit = setTimeout(() => resolve(null), PROBE_MS);
  });
  try {
    return await Promise.race([came, refused, late]);
  } finally {
    clearTimeout(limit);
    web.close();
    server.close();
  }
}
