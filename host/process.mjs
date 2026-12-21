// Engine processes. Starting one takes longer than most pages do, so one is
// started for all to come of: see src/native/sandbox.c.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sources = new Map(); // program and assets -> the path to connect to, promised
const source = (program, assets) => {
  const key = JSON.stringify([program, assets]);
  if (!sources.has(key)) sources.set(key, new Promise((resolve, reject) => {
    const dir = mkdtempSync(join(tmpdir(), 'ks-engine-'));
    const path = join(dir, 'engine');
    const env = {};
    for (const key of ['KS_PAGE_RSS_MIB', 'KS_FACTORY_RSS_MIB', 'KS_PAGE_CPU_SECONDS', 'KS_PAGE_WALL_SECONDS']) {
      if (process.env[key] !== undefined) env[key] = process.env[key];
    }
    const child = spawn(program, ['--from', path, assets], { stdio: ['pipe', 'pipe', 'inherit'], env });
    const gone = () => { sources.delete(key); rmSync(dir, { recursive: true, force: true }); reject(new Error('The engine does not start')); };
    child.on('error', gone);
    child.on('exit', gone);
    child.stdin.on('error', () => {});
    child.stdout.once('data', () => { for (const x of [child, child.stdin, child.stdout]) x.unref(); resolve(path); });
    process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
  }));
  return sources.get(key);
};

// Emits 'data' and, when it ends by itself, 'exit'.
export class Process extends EventEmitter {
  static reserve() { return true; }
  static releaseReserve() {}
  #socket = null;
  #early = []; // written before there was a connection
  #pid = 0;
  #dead = false;

  constructor(program, assets) {
    super();
    const gone = () => { if (this.#dead) return; this.#dead = true; this.emit('exit'); };
    source(program, assets).then(path => {
      if (this.#dead) return;
      const socket = this.#socket = connect(path);
      for (const text of this.#early) socket.write(text);
      this.#early = [];
      let head = Buffer.alloc(0); // up to the end of the first line, which says who it is
      socket.on('data', chunk => {
        if (this.#dead) return;
        if (!this.#pid) {
          chunk = head = Buffer.concat([head, chunk]);
          const end = head.indexOf(10);
          if (end < 0) return;
          this.#pid = JSON.parse(head.subarray(0, end).toString()).pid;
          chunk = head.subarray(end + 1);
        }
        if (chunk.length) this.emit('data', chunk);
      });
      socket.on('error', () => {});
      socket.on('close', gone);
    }, gone);
  }
  writeLine(text) {
    if (this.#dead) return;
    text += '\n';
    if (this.#socket) this.#socket.write(text); else this.#early.push(text);
  }
  kill() {
    if (this.#dead) return;
    this.#dead = true;
    if (this.#pid) try { process.kill(this.#pid, 'SIGKILL'); } catch {}
    this.#socket?.destroy();
  }
}
