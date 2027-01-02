import net from 'node:net';

const AUTH_NONE = 0;
export const AUTH_USER = 2;
const NO_ACCEPTABLE = 0xff;
const CONNECT = 1;

export const REPLY = {
  ok: 0,
  failure: 1,
  notAllowed: 2,
  hostUnreachable: 4,
  commandUnsupported: 7,
  addressUnsupported: 8
} as const;

type Parsed<T> = { value: T; length: number } | undefined;

/** Each parser returns `undefined` until the whole message has arrived. */
export const parseGreeting = (data: Buffer): Parsed<{ methods: number[] }> => {
  if (data.length < 2) return undefined;
  if (data[0] !== 5) throw new Error('not SOCKS5');
  const length = 2 + data[1];
  if (data.length < length) return undefined;
  return { value: { methods: [...data.subarray(2, length)] }, length };
};

export const parseAuth = (data: Buffer): Parsed<{ user: string; password: string }> => {
  if (data.length < 2) return undefined;
  if (data[0] !== 1) throw new Error('unknown auth version');
  const userEnd = 2 + data[1];
  if (data.length < userEnd + 1) return undefined;
  const length = userEnd + 1 + data[userEnd];
  if (data.length < length) return undefined;
  return {
    value: {
      user: data.subarray(2, userEnd).toString(),
      password: data.subarray(userEnd + 1, length).toString()
    },
    length
  };
};

export type Target = { host: string; port: number };

export const parseRequest = (data: Buffer): Parsed<Target & { command: number }> => {
  if (data.length < 5) return undefined;
  if (data[0] !== 5) throw new Error('not SOCKS5');
  const type = data[3];
  const hostLength = type === 1 ? 4 : type === 4 ? 16 : type === 3 ? 1 + data[4] : -1;
  if (hostLength < 0) throw new Error('unknown address type');
  const length = 4 + hostLength + 2;
  if (data.length < length) return undefined;
  const raw = data.subarray(4, 4 + hostLength);
  let host: string;
  if (type === 1) host = [...raw].join('.');
  else if (type === 3) host = raw.subarray(1).toString('latin1');
  else
    host = Array.from({ length: 8 }, (_, index) => raw.readUInt16BE(index * 2).toString(16)).join(
      ':'
    );
  return { value: { command: data[1], host, port: data.readUInt16BE(length - 2) }, length };
};

export const encodeAddress = ({ host, port }: Target) => {
  const tail = [port >> 8, port & 255];
  if (net.isIPv4(host)) return Buffer.from([1, ...host.split('.').map(Number), ...tail]);
  if (net.isIPv6(host)) {
    const bytes = Buffer.alloc(16);
    const [head, rest = ''] = host.split('::');
    const left = head ? head.split(':') : [];
    const right = rest ? rest.split(':') : [];
    const groups = host.includes('::')
      ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right]
      : left;
    groups.forEach((group, index) => bytes.writeUInt16BE(parseInt(group, 16), index * 2));
    return Buffer.from([4, ...bytes, ...tail]);
  }
  const name = Buffer.from(host, 'latin1');
  if (name.length > 255) throw new Error('host name too long');
  return Buffer.from([3, name.length, ...name, ...tail]);
};

export const greetingReply = (method: number | undefined) =>
  Buffer.from([5, method ?? NO_ACCEPTABLE]);
export const authReply = (ok: boolean) => Buffer.from([1, ok ? 0 : 1]);
export const requestReply = (code: number) => Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0]);
export const isConnect = (command: number) => command === CONNECT;

/** Reads one message with `parse` and leaves what follows it in the socket. */
export const readMessage = <T>(
  socket: net.Socket,
  parse: (data: Buffer) => Parsed<T>,
  limitBytes = 600
): Promise<T> =>
  new Promise((resolve, reject) => {
    let buffered = Buffer.alloc(0);
    const done = (finish: () => void) => {
      socket.off('data', onData);
      socket.off('error', onEnd);
      socket.off('close', onEnd);
      finish();
    };
    const onEnd = (error?: unknown) =>
      done(() => reject(error instanceof Error ? error : new Error('closed')));
    const onData = (chunk: Buffer) => {
      buffered = Buffer.concat([buffered, chunk]);
      try {
        const parsed = parse(buffered);
        if (!parsed) {
          if (buffered.length > limitBytes) throw new Error('message too long');
          return;
        }
        socket.pause();
        done(() => {
          const rest = buffered.subarray(parsed.length);
          if (rest.length) socket.unshift(rest);
          resolve(parsed.value);
        });
      } catch (error) {
        onEnd(error);
      }
    };
    socket.on('data', onData);
    socket.once('error', onEnd);
    socket.once('close', onEnd);
    socket.resume();
  });

/** Asks the SOCKS5 server behind `socket` for a connection to `target`, without authentication. */
export const connectThrough = async (socket: net.Socket, target: Target) => {
  socket.write(Buffer.from([5, 1, AUTH_NONE]));
  const method = await readMessage(socket, data =>
    data.length < 2 ? undefined : { value: data[1], length: 2 }
  );
  if (method !== AUTH_NONE) throw new Error(`socks method ${method}`);
  socket.write(Buffer.concat([Buffer.from([5, CONNECT, 0]), encodeAddress(target)]));
  const reply = await readMessage(socket, data => {
    if (data.length < 5) return undefined;
    const type = data[3];
    const length = 4 + (type === 1 ? 4 : type === 4 ? 16 : 1 + data[4]) + 2;
    return data.length < length ? undefined : { value: data[1], length };
  });
  if (reply !== REPLY.ok) throw new Error(`socks reply ${reply}`);
};
