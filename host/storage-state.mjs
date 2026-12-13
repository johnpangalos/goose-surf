// Import the cookie and localStorage parts of a Playwright fixture.
// Build both stores before publishing either of them to a context.
import { CookieJar } from './cookies.mjs';

function check(ok, field) {
  if (!ok) throw Error('Invalid storageState ' + field);
}
function list(value, field) {
  if (value === undefined) return [];
  check(Array.isArray(value),field);
  return value;
}
function http(value, field) {
  let u;
  try { if (typeof value === 'string') u = new URL(value); } catch {}
  check(u && (u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== 'null',field);
  return u;
}
function field(value, name) {
  check(typeof value === 'string' && !/[;\x00-\x08\x0a-\x1f\x7f]/.test(value),name);
  return value;
}

function readCookie(c) {
  const name = field(c?.name,'cookie name'), value = field(c.value,'cookie value');
  check(!name.includes('=') && (name || value),'cookie name');
  const {expires,httpOnly,sameSite} = c;
  check(expires === undefined || expires === -1 ||
    (Number.isFinite(expires) && expires >= 0 && expires <= 253402300799),'cookie expiration');
  check(httpOnly === undefined || typeof httpOnly === 'boolean','cookie httpOnly');
  check(c.secure === undefined || typeof c.secure === 'boolean','cookie secure');
  check(sameSite === undefined || ['Strict','Lax','None'].includes(sameSite),'cookie sameSite');
  const cookie = {name,value,expires,httpOnly,sameSite,secure:c.secure};
  if (c.url !== undefined) {
    check(c.domain === undefined && c.path === undefined,'cookie location');
    const u = http(c.url,'cookie URL');
    cookie.url = u.href;
    cookie.path = field(u.pathname.slice(0,u.pathname.lastIndexOf('/')+1),'cookie path');
    cookie.secure = u.protocol === 'https:';
  } else {
    cookie.domain = field(c.domain,'cookie domain');
    cookie.path = field(c.path,'cookie path');
    check(cookie.domain && cookie.path.startsWith('/'),'cookie location');
  }
  return cookie;
}

export const fixtureStores = state => {
  check(state && typeof state === 'object' && !Array.isArray(state),'object');
  const cookies = new CookieJar(), localStorage = new Map(), sizes = new Map();
  const raw = list(state.cookies,'cookies');
  check(raw.length <= 10000,'cookie count');
  for (const c of raw) {
    const cookie = readCookie(c);
    if (cookie.expires !== 0) check(cookies.setParam(cookie),'cookie');
  }
  for (const o of list(state.origins,'origins')) {
    const origin = http(o?.origin,'origin').origin;
    const items = localStorage.get(origin) ?? new Map();
    let size = sizes.get(origin) ?? 0;
    for (const entry of list(o.localStorage,'localStorage')) {
      check(typeof entry?.name === 'string' && typeof entry.value === 'string','localStorage entry');
      const {name,value} = entry;
      const old = items.get(name);
      size += value.length + (old === undefined ? name.length : -old.length);
      items.set(name,value);
    }
    check(size <= 5*1024*1024,'localStorage quota');
    sizes.set(origin,size);
    check(sizes.size <= 1000,'origin count');
    if (items.size) localStorage.set(origin,items);
  }
  return {cookies,localStorage};
};
