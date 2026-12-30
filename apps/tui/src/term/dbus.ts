/** As much of D-Bus as notifications need: calls with answers, and signals. One socket, no program beside ours. */
import * as NodeNet from "node:net";

/** Types in the order of the signature: `s`, `u`, `i`, `as` and `a{sv}`, which is always sent empty. */
export type Value = string | number | ReadonlyArray<string>;
export interface Call {
  readonly to: string;
  readonly path: string;
  readonly interface: string;
  readonly member: string;
  readonly signature: string;
  readonly values: ReadonlyArray<Value>;
}
export interface Signal {
  readonly member: string;
  readonly values: ReadonlyArray<Value | boolean>;
}
export interface Bus {
  /** Null when it was refused or the bus is gone. */
  readonly call: (call: Call) => Promise<ReadonlyArray<Value | boolean> | null>;
  readonly close: () => void;
}

const PATIENCE = 2_000;
/** Nothing we ask for is long. Whoever sends more is not worth the memory. */
const LARGEST = 1 << 20;
const BUS = "org.freedesktop.DBus";
export const toBus = (member: string, signature = "", values: ReadonlyArray<Value> = []): Call => ({
  to: BUS,
  path: "/org/freedesktop/DBus",
  interface: BUS,
  member,
  signature,
  values,
});

const typesOf = (signature: string) => signature.match(/a\{sv\}|a?[a-z]/gu) ?? [];

class Writer {
  bytes: Array<number> = [];
  align(to: number) {
    while (this.bytes.length % to !== 0) this.bytes.push(0);
  }
  u32(value: number) {
    this.align(4);
    this.bytes.push(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255);
  }
  text(value: string) {
    const bytes = Buffer.from(value, "utf8");
    this.u32(bytes.length);
    this.bytes.push(...bytes, 0);
  }
  signature(value: string) {
    this.bytes.push(value.length, ...Buffer.from(value, "latin1"), 0);
  }
  value(type: string, value: Value) {
    if (type === "a{sv}") {
      this.u32(0);
      this.align(8);
    } else if (type === "as") {
      const inside = new Writer();
      for (const text of value as ReadonlyArray<string>) inside.text(text);
      this.u32(inside.bytes.length);
      this.bytes.push(...inside.bytes);
    } else if (type === "s") this.text(value as string);
    else this.u32(value as number);
  }
}

function encode(call: Call, serial: number): Uint8Array {
  const body = new Writer();
  typesOf(call.signature).forEach((type, index) => body.value(type, call.values[index]!));
  const fields = new Writer();
  const field = (code: number, type: "o" | "s" | "g", value: string) => {
    fields.align(8);
    fields.bytes.push(code);
    fields.signature(type);
    if (type === "g") fields.signature(value);
    else fields.text(value);
  };
  field(1, "o", call.path);
  field(2, "s", call.interface);
  field(3, "s", call.member);
  field(6, "s", call.to);
  if (call.signature !== "") field(8, "g", call.signature);
  const head = new Writer();
  head.bytes.push(0x6c, 1, 0, 1);
  head.u32(body.bytes.length);
  head.u32(serial);
  head.u32(fields.bytes.length);
  head.bytes.push(...fields.bytes);
  head.align(8);
  return Uint8Array.from([...head.bytes, ...body.bytes]);
}

interface Message {
  readonly type: number;
  readonly fields: ReadonlyMap<number, Value | boolean>;
  readonly values: ReadonlyArray<Value | boolean>;
}

/** Throws on anything it does not know, and past the end. */
class Reader {
  at = 0;
  readonly bytes: Buffer;
  readonly little: boolean;
  constructor(bytes: Buffer, little: boolean) {
    this.bytes = bytes;
    this.little = little;
  }
  align(to: number) {
    this.at = Math.ceil(this.at / to) * to;
  }
  u32(): number {
    this.align(4);
    this.at += 4;
    return this.little
      ? this.bytes.readUInt32LE(this.at - 4)
      : this.bytes.readUInt32BE(this.at - 4);
  }
  text(length: number): string {
    this.at += length + 1;
    if (this.at > this.bytes.length) throw new RangeError("short message");
    return this.bytes.toString("utf8", this.at - length - 1, this.at - 1);
  }
  value(type: string): Value | boolean {
    if (type === "s" || type === "o") return this.text(this.u32());
    if (type === "g") return this.text(this.bytes.readUInt8(this.at++));
    if (type === "u" || type === "i") return this.u32();
    if (type === "b") return this.u32() !== 0;
    if (type !== "as") throw new TypeError(`unknown type ${type}`);
    const end = this.u32() + this.at;
    const list: Array<string> = [];
    while (this.at < end) list.push(this.text(this.u32()));
    return list;
  }
}

/** Length of the first message, or null while its head is not there yet. */
function lengthOf(bytes: Buffer): number | null {
  if (bytes.length < 16) return null;
  const reader = new Reader(bytes, bytes[0] === 0x6c);
  reader.at = 4;
  const body = reader.u32();
  reader.at = 12;
  return Math.ceil((16 + reader.u32()) / 8) * 8 + body;
}

function decode(bytes: Buffer): Message {
  const reader = new Reader(bytes, bytes[0] === 0x6c);
  reader.at = 12;
  const end = reader.u32() + 16;
  const fields = new Map<number, Value | boolean>();
  while (reader.at < end) {
    reader.align(8);
    const code = bytes.readUInt8(reader.at++);
    fields.set(code, reader.value(String(reader.value("g"))));
  }
  reader.align(8);
  const body = new Reader(bytes.subarray(reader.at), reader.little);
  const values = typesOf(String(fields.get(8) ?? "")).map((type) => body.value(type));
  return { type: bytes.readUInt8(1), fields, values };
}

/** `unix:path=/run/user/1000/bus,guid=…;…`, of which only sockets with a path count. */
export function socketOf(address: string): string | null {
  for (const each of address.split(";")) {
    const path = /^unix:(?:.*,)?path=([^,]+)/u.exec(each)?.[1];
    if (path !== undefined)
      return path.replace(/%([0-9a-f]{2})/giu, (_, code: string) =>
        String.fromCharCode(Number.parseInt(code, 16)),
      );
  }
  return null;
}

/** Resolves to null when there is no bus or it does not want us. */
export function openBus(
  path: string,
  uid: number,
  listen: { readonly signal: (signal: Signal) => void; readonly gone: () => void },
): Promise<Bus | null> {
  return new Promise((resolve) => {
    const waiting = new Map<number, (values: ReadonlyArray<Value | boolean> | null) => void>();
    let serial = 0;
    let isIn = false;
    let isOver = false;
    let rest = Buffer.alloc(0);
    const socket = NodeNet.connect({ path });
    // It must never keep the program alive.
    socket.unref();

    const over = () => {
      if (isOver) return;
      isOver = true;
      clearTimeout(timer);
      socket.destroy();
      for (const answer of waiting.values()) answer(null);
      waiting.clear();
      resolve(null);
      if (isIn) listen.gone();
    };
    // oxlint-disable-next-line effecttsgo/global-timers -- no Effect in this layer
    const timer = setTimeout(over, PATIENCE);
    timer.unref();

    const bus: Bus = {
      call: (call) =>
        new Promise((answer) => {
          if (isOver) return void answer(null);
          serial += 1;
          waiting.set(serial, answer);
          socket.write(encode(call, serial));
        }),
      close: () => {
        isOver = true;
        socket.end();
      },
    };
    const take = (message: Message) => {
      if (message.type === 4) {
        listen.signal({ member: String(message.fields.get(3)), values: message.values });
        return;
      }
      const to = Number(message.fields.get(5));
      waiting.get(to)?.(message.type === 2 ? message.values : null);
      waiting.delete(to);
    };

    socket.on("connect", () =>
      socket.write(`\0AUTH EXTERNAL ${Buffer.from(String(uid)).toString("hex")}\r\n`),
    );
    socket.on("data", (data) => {
      rest = Buffer.concat([rest, data]);
      if (!isIn) {
        const line = rest.indexOf("\r\n");
        if (line < 0) return;
        if (!rest.toString("latin1", 0, line).startsWith("OK ")) return over();
        rest = rest.subarray(line + 2);
        isIn = true;
        socket.write("BEGIN\r\n");
        void bus.call(toBus("Hello")).then((name) => {
          clearTimeout(timer);
          if (name === null) over();
          else resolve(bus);
        });
      }
      for (let length = lengthOf(rest); length !== null; length = lengthOf(rest)) {
        if (length > LARGEST) return over();
        if (rest.length < length) return;
        const bytes = rest.subarray(0, length);
        rest = rest.subarray(length);
        try {
          take(decode(bytes));
        } catch {
          // A signal with types we never asked about.
        }
      }
    });
    socket.on("error", over);
    socket.on("close", over);
  });
}
