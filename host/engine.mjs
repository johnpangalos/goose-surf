// One engine process: the sandboxed program that runs a page. It reads JSON
// lines and writes JSON lines, each input line answered by some output and
// then an {"idle": ms} line.
import { spawn } from 'node:child_process';

// A page that does not answer for this long is stuck.
const STUCK_MS = 60_000;

// Engines started ahead of the pages that need them: starting one takes longer
// than most pages do.
const SPARES = 2;
const spares = new Map(); // program and assets -> processes
const launch = (program, assets) => spawn(program, [assets], { stdio: ['pipe', 'pipe', 'inherit'], env: {} });
const ease = (child, how) => { for (const x of [child, child.stdin, child.stdout]) x[how]?.(); };
const refill = (program, assets) => {
  const list = spares.get(program + assets);
  while (list.length < SPARES) {
    const child = launch(program, assets);
    const gone = () => { const i = list.indexOf(child); if (i >= 0) list.splice(i, 1); };
    child.on('error', gone);
    child.on('exit', gone);
    child.stdin.on('error', () => {});
    ease(child, 'unref');
    list.push(child);
  }
};
const engineProcess = (program, assets) => {
  const key = program + assets;
  if (!spares.has(key)) spares.set(key, []);
  const child = spares.get(key).shift() ?? launch(program, assets);
  ease(child, 'ref');
  setTimeout(() => refill(program, assets), 0).unref();
  return child;
};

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
  #commits = []; // {last, slot, keep}: the last call sent before each commit under way
  #seats = new Map(); // place -> Seat
  #about = 0; // the place that the lines coming in are about
  onevent = () => {};
  onexit = () => {};

  constructor(program, assets) {
    this.#process = engineProcess(program, assets);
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
  call(method, params = {}, r = 0) {
    if (this.#exited) return Promise.reject(new Error('Target crashed'));
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, r });
      this.#send({ t: 'cdp', id, ...(r ? { place: r } : {}), method, params });
    });
  }
  // `t` must stay the first key of every line: the engine looks for it there.
  commit(message) {
    this.#commits.push({ last: this.#nextId, slot: 0 });
    this.#send({ t: 'commit', ...message });
  }
  // A document in a frame of the engine's page. `place` in a line says which.
  seat(place) {
    const seat = new Seat(this, place, message => {
      if (message.t === 'enter') this.#commits.push({ last: this.#nextId, slot: place });
      if (message.t === 'leave') { this.#drop(p => p.r === place, 'Cannot find context with specified id'); if (this.#seats.get(place) === seat) this.#seats.delete(place); }
      if (!this.#exited) this.#send(message);
    });
    this.#seats.set(place, seat);
    return seat;
  }
  #drop(which, why) { for (const [id, p] of this.#pending) if (which(p, id)) { this.#pending.delete(id); p.reject(new Error(why)); } }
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
    if (m.realm !== undefined) { this.#about = m.realm; return; }
    if (m.committed) {
      // calls still waiting on the old document never finish
      const { last, slot } = this.#commits.shift() ?? { last: 0, slot: 0 };
      this.#drop((p, id) => id <= last && (!slot || (p.r === slot)), 'Inspected target navigated or closed');
      return;
    }
    if (m.dialog) { this.#dialogOpen = true; this.#guard(); }
    (this.#about ? this.#seats.get(this.#about) : this)?.onevent(m);
  }
}

// A document that shares the engine of the document its frame is in.
class Seat {
  #engine;
  #place;
  #send;
  onevent = () => {};
  onexit = () => {};
  constructor(engine, place, send) { this.#engine = engine; this.#place = place; this.#send = send; }
  call(method, params) { return this.#engine.call(method, params, this.#place); }
  commit(message) { this.#send({ t: 'enter', place: this.#place, ...message }); }
  fetched(id, r) { this.#send({ t: 'fetched', place: this.#place, id, r }); }
  answerDialog(accept, text) { this.#engine.answerDialog(accept, text); }
  seat(place) { return this.#engine.seat(place); }
  kill() { this.#send({ t: 'leave', place: this.#place }); }
}
export { Seat };
