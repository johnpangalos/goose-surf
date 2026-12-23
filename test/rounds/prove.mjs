// Decides whether a planner's folder holds good tasks: node test/rounds/prove.mjs <folder>
// Every case has to pass in Chromium, twice, and each task has to be really missing in Goose Surf.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const folder = process.argv[2].replace(/\/$/, '');
const TASKS = Number(process.env.TASKS ?? 6);
const CHROMIUM = process.env.CHROMIUM ?? '/opt/pw-browsers/chromium';
const bad = [];
const stop = () => { if (bad.length) { console.log(bad.map(b => `NOT YET ${b}`).join('\n')); process.exit(1); } };

let tasks;
try { tasks = JSON.parse(readFileSync(join(folder, 'tasks.json'), 'utf8')); } catch (e) { bad.push(`tasks.json: ${e.message}`); }
if (!Array.isArray(tasks)) bad.push('tasks.json: not a list');
stop();
if (tasks.length !== TASKS) bad.push(`tasks.json: ${tasks.length} tasks, not ${TASKS}`);
const taken = new Map(readdirSync(here, { withFileTypes: true }).filter(d => d.isDirectory() && join(here, d.name) !== join(process.cwd(), folder) && existsSync(join(here, d.name, 'tasks.json')))
  .flatMap(d => JSON.parse(readFileSync(join(here, d.name, 'tasks.json'), 'utf8')).map(t => [t.id, d.name])));
const known = new Set(readFileSync(join(here, '../playwright-features.mjs'), 'utf8').match(/^T\.\w+/gm).map(t => t.slice(2)));
const ids = new Set();
for (const t of tasks) {
  if (!/^[a-z][a-z0-9-]{2,40}$/.test(t.id ?? '')) bad.push(`${t.id}: an id is 3 to 41 of a-z, 0-9 and -`);
  if (ids.has(t.id)) bad.push(`${t.id}: twice`);
  ids.add(t.id);
  if (typeof t.title !== 'string' || t.title.length < 8 || t.title.length > 90 || t.title.includes('\n')) bad.push(`${t.id}: a title is one line of 8 to 90 characters`);
  if (typeof t.goal !== 'string' || t.goal.length < 80 || t.goal.length > 1500) bad.push(`${t.id}: a goal has 80 to 1500 characters`);
  if (!Array.isArray(t.tests) || t.tests.length < 1 || t.tests.length > 6) bad.push(`${t.id}: tests names 1 to 6 existing tests`);
  for (const n of t.tests ?? []) if (!known.has(n)) bad.push(`${t.id}: test/playwright-features.mjs has no test ${n}`);
}
const cases = {};
for (const [name, least, most] of [['visible', 1, 3], ['hidden', 4, 8]]) {
  const file = join(folder, `${name}.mjs`);
  if (!existsSync(file)) { bad.push(`${name}.mjs: missing`); continue; }
  if (!/^(\s|\/\/.*\n)*export default \{[\s\S]*\};?\s*$/.test(readFileSync(file, 'utf8'))) { bad.push(`${name}.mjs: only comments and one \`export default { ... };\``); continue; }
  try { cases[name] = (await import(join(process.cwd(), file))).default; } catch (e) { bad.push(`${name}.mjs: ${e.message}`); continue; }
  for (const id of ids) { const n = Object.keys(cases[name][id] ?? {}).length; if (n < least || n > most) bad.push(`${name}.mjs: ${id} has ${n} cases, not ${least} to ${most}`); }
  for (const id of Object.keys(cases[name])) if (!ids.has(id)) bad.push(`${name}.mjs: ${id} isn't in tasks.json`);
}
if (!existsSync(CHROMIUM)) bad.push(`no Chromium at ${CHROMIUM}`);
stop();
for (const [id, where] of taken) if (ids.has(id)) console.log(`note: ${id} was in ${where} too`);

const run = (name, ...more) => new Promise(ok => execFile(process.execPath, [join(here, 'run.mjs'), join(folder, `${name}.mjs`), '--grade', ...more], { maxBuffer: 1 << 26 }, (e, out, err) => {
  const lines = new Map(out.split('\n').flatMap(l => { const m = /^(\S+) (\d+)\/(\d+)( .*)?$/.exec(l); return m ? [[m[1], { good: +m[2], all: +m[3], said: m[4] ?? '' }]] : []; }));
  for (const id of ids) if (!lines.has(id)) bad.push(`${name}.mjs: ${id} gave no result${more.length ? ' in Chromium' : ''}: ${(err || out).trim().split('\n').at(-1)}`);
  ok(lines);
}));
const [one, two, hidden, hidden2] = await Promise.all([run('visible', '--chromium', CHROMIUM), run('visible', '--chromium', CHROMIUM), run('hidden', '--chromium', CHROMIUM), run('hidden', '--chromium', CHROMIUM)]);
for (const [name, lines] of [['visible', one], ['visible', two], ['hidden', hidden], ['hidden', hidden2]])
  for (const [id, r] of lines) if (r.good < r.all) bad.push(`${name}.mjs: ${id} fails in Chromium${r.said}`);
const [now, nowHidden] = [await run('visible'), await run('hidden')];
for (const id of ids) {
  const v = now.get(id), h = nowHidden.get(id);
  if (!v || !h) continue;
  console.log(`${id}: today ${v.good}/${v.all} visible and ${h.good}/${h.all} hidden cases pass`);
  if (v.good === v.all) bad.push(`${id}: its visible cases pass already, so there is nothing to do`);
  if (h.good > h.all / 2) bad.push(`${id}: ${h.good} of its ${h.all} hidden cases pass already: they have to be about what is missing`);
}
bad.splice(0, bad.length, ...new Set(bad));
stop();
console.log(`${folder}: ${ids.size} good tasks`);
