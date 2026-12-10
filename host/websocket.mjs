// The server side of RFC 6455: text messages, pings and closing.
import { createHash } from 'node:crypto';

const MAX_MESSAGE = 256 * 1024 * 1024;

export class WebSocketConnection {
  #socket;
  #buffer = Buffer.alloc(0);
  #parts = [];
  #partsLength = 0;
  #closed = false;
  onmessage = () => {};
  onclose = () => {};

  // Answers the upgrade request; `head` is what arrived after its headers.
  constructor(request, socket, head) {
    this.#socket = socket;
    const key = request.headers['sec-websocket-key'];
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.setNoDelay(true);
    socket.on('data', data => this.#receive(data));
    socket.on('error', () => this.#end());
    socket.on('close', () => this.#end());
    if (head.length) this.#receive(head);
  }

  send(text) {
    if (!this.#closed) this.#write(1, Buffer.from(text));
  }

  close(code = 1000) {
    if (this.#closed) return;
    const body = Buffer.alloc(2);
    body.writeUInt16BE(code);
    this.#write(8, body);
    this.#socket.end();
    this.#end();
  }

  #end() {
    if (this.#closed) return;
    this.#closed = true;
    this.onclose();
  }

  #write(opcode, body) {
    let head;
    if (body.length < 126) head = Buffer.from([0x80 | opcode, body.length]);
    else if (body.length < 65536) {
      head = Buffer.from([0x80 | opcode, 126, 0, 0]);
      head.writeUInt16BE(body.length, 2);
    } else {
      head = Buffer.alloc(10);
      head[0] = 0x80 | opcode;
      head[1] = 127;
      head.writeBigUInt64BE(BigInt(body.length), 2);
    }
    this.#socket.cork();
    this.#socket.write(head);
    this.#socket.write(body);
    this.#socket.uncork();
  }

  #receive(data) {
    this.#buffer = this.#buffer.length ? Buffer.concat([this.#buffer, data]) : data;
    while (!this.#closed) {
      const b = this.#buffer;
      if (b.length < 2) return;
      const masked = (b[1] & 0x80) !== 0;
      let length = b[1] & 0x7f;
      let at = 2;
      if (length === 126) {
        if (b.length < 4) return;
        length = b.readUInt16BE(2);
        at = 4;
      } else if (length === 127) {
        if (b.length < 10) return;
        length = Number(b.readBigUInt64BE(2));
        at = 10;
      }
      // Clients must mask, and no frame may be absurdly long.
      if (!masked || length + this.#partsLength > MAX_MESSAGE) return this.close(masked ? 1009 : 1002);
      if (b.length < at + 4 + length) return;
      const mask = b.subarray(at, at + 4);
      const body = Buffer.from(b.subarray(at + 4, at + 4 + length));
      for (let i = 0; i < length; i++) body[i] ^= mask[i & 3];
      this.#buffer = b.subarray(at + 4 + length);
      this.#frame((b[0] & 0x80) !== 0, b[0] & 0x0f, body);
    }
  }

  #frame(final, opcode, body) {
    if (opcode === 8) return this.close(body.length >= 2 ? body.readUInt16BE(0) : 1000);
    if (opcode === 9) return this.#write(10, body);
    if (opcode === 10) return;
    this.#parts.push(body);
    this.#partsLength += body.length;
    if (!final) return;
    const text = Buffer.concat(this.#parts).toString();
    this.#parts = [];
    this.#partsLength = 0;
    this.onmessage(text);
  }
}
