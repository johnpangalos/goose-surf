// One engine process: the sandboxed program that runs a page. It reads JSON
// lines and writes JSON lines, each input line answered by some output and
// then an {"idle": ms} line.
import { spawn } from 'node:child_process';

// A page that does not answer for this long is stuck.
const STUCK_MS = 60_000;

export class Engine {
  #process;
  #pending = new Map();
  #nextId = 0;
  #owed = 0; // lines sent whose idle line has not come back
  #timer = null;
  #watchdog = null;
  #tail = [];
  #exited = false;
  #dialogOpen = false;
  #commits = []; // the last call sent before each commit under way
  onevent = () => {};
  onexit = () => {};

  constructor(program, assets) {
    this.#process = spawn(program, ['--allow-files', assets, '--output-limit', '1000000000000', '--', assets], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.#process.stdout.on('data', chunk => this.#receive(chunk));
    this.#process.stdin.on('error', () => {});
    const gone = () => {
      if (this.#exited) return;
      this.#exited = true;
      clearTimeout(this.#timer);
      clearTimeout(this.#watchdog);
      for (const { reject } of this.#pending.values()) reject(new Error('Target crashed'));
      this.#pending.clear();
      this.onexit();
    };
    this.#process.on('error', gone);
    this.#process.on('exit', gone);
  }

  // Runs a CDP method in the page.
  call(method, params = {}) {
    if (this.#exited) return Promise.reject(new Error('Target crashed'));
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#send({ t: 'cdp', id, method, params });
    });
  }
  // `t` must stay the first key of every line: the engine looks for it there.
  commit(message) {
    this.#commits.push(this.#nextId);
    this.#send({ t: 'commit', ...message });
  }
  fetched(id, r) { this.#send({ t: 'fetched', id, r }); }
  answerDialog(accept, text) {
    this.#dialogOpen = false;
    this.#write(accept ? { t: 'dialog', accept: true, text: text ?? '' } : { t: 'dialog', accept: false });
  }
  kill() { this.#exited = true; clearTimeout(this.#timer); clearTimeout(this.#watchdog); this.#process.kill('SIGKILL'); for (const { reject } of this.#pending.values()) reject(new Error('Cannot find context with specified id')); this.#pending.clear(); }

  #send(message) {
    this.#owed++;
    clearTimeout(this.#timer);
    this.#write(message);
    this.#guard();
  }
  #write(message) { if (!this.#exited) this.#process.stdin.write(JSON.stringify(message) + '\n'); }
  #guard() {
    clearTimeout(this.#watchdog);
    if (this.#owed > 0 && !this.#dialogOpen && !this.#exited) this.#watchdog = setTimeout(() => this.#process.kill('SIGKILL'), STUCK_MS);
  }

  #receive(chunk) {
    let from = 0;
    for (;;) {
      const at = chunk.indexOf(10, from);
      if (at < 0) break;
      this.#tail.push(chunk.subarray(from, at));
      const line = this.#tail.length === 1 ? this.#tail[0] : Buffer.concat(this.#tail);
      this.#tail = [];
      from = at + 1;
      if (line.length) this.#line(JSON.parse(line.toString()));
    }
    if (from < chunk.length) this.#tail.push(chunk.subarray(from));
  }
  #line(m) {
    if (this.#exited) return;
    if (m.idle !== undefined) {
      this.#owed--;
      this.#guard();
      clearTimeout(this.#timer);
      if (m.idle >= 0 && this.#owed <= 0) this.#timer = setTimeout(() => this.#send({ t: 'tick' }), Math.min(Math.max(m.idle, 1), 2 ** 31 - 1));
      return;
    }
    if (m.id !== undefined) {
      const p = this.#pending.get(m.id);
      if (!p) return;
      this.#pending.delete(m.id);
      if (m.error) p.reject(Object.assign(new Error(m.error.message), { code: m.error.code }));
      else p.resolve(m.result);
      return;
    }
    if (m.committed) {
      // calls still waiting on the old document never finish
      const last = this.#commits.shift() ?? 0;
      for (const [id, p] of this.#pending) if (id <= last) { this.#pending.delete(id); p.reject(new Error('Inspected target navigated or closed')); }
      return;
    }
    if (m.dialog) { this.#dialogOpen = true; this.#guard(); }
    this.onevent(m);
  }
}
