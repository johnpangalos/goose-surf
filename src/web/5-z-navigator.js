// What a browser tells a page of itself and the machine it runs on, and the
// services pages look for: storage, locks, task scheduling, permissions.
const NAV = new WeakMap(); // an object's own state
const navMade = (C, state, base) => { const o = base || Object.create(C.prototype); NAV.set(o, state || {}); return o; };
const navOwn = (o, C) => { const s = NAV.get(o); if (!s || !(o instanceof C)) throw new TypeError('Illegal invocation'); return s; };
const navIs = (o, C) => !!(NAV.get(o) && o instanceof C);
const chromeVersion = () => (/(?:Headless)?Chrome\/([\d.]+)/.exec(G.navigator.userAgent) || [, '151.0.0.0'])[1];

// -- the network
class NetworkInformation extends EventTarget {
  constructor() { illegal(); }
  get effectiveType() { navOwn(this, NetworkInformation); return '4g'; }
  get rtt() { navOwn(this, NetworkInformation); return 0; }
  get downlink() { navOwn(this, NetworkInformation); return 10; }
  get saveData() { navOwn(this, NetworkInformation); return false; }
}
tag(NetworkInformation, 'NetworkInformation');
onHandlers(NetworkInformation.prototype, ['change']);

// -- the browser, as client hints have it
class NavigatorUAData {
  constructor() { illegal(); }
  get brands() { navOwn(this, NavigatorUAData); return uaBrands(false); }
  get mobile() { navOwn(this, NavigatorUAData); return !!K.mobile; }
  get platform() { navOwn(this, NavigatorUAData); return 'Linux'; }
  getHighEntropyValues(hints) {
    navOwn(this, NavigatorUAData);
    const want = new Set([...(hints || [])].map(str));
    const all = { architecture: 'x86', bitness: '64', formFactors: [K.mobile ? 'Mobile' : 'Desktop'], fullVersionList: uaBrands(true), model: '', platformVersion: '', uaFullVersion: chromeVersion(), wow64: false };
    const r = { brands: uaBrands(false), mobile: !!K.mobile, platform: 'Linux' };
    for (const k of Object.keys(all)) if (want.has(k)) r[k] = all[k];
    return Promise.resolve(r);
  }
  toJSON() { navOwn(this, NavigatorUAData); return { brands: this.brands, mobile: this.mobile, platform: this.platform }; }
}
tag(NavigatorUAData, 'NavigatorUAData');
const uaBrands = full => {
  const v = chromeVersion(), major = v.split('.')[0];
  const head = /HeadlessChrome/.test(G.navigator.userAgent);
  return [{ brand: 'Chromium', version: full ? v : major }, { brand: head ? 'HeadlessChrome' : 'Google Chrome', version: full ? v : major }, { brand: 'Not)A;Brand', version: full ? '99.0.0.0' : '99' }];
};

// -- permissions: what a page asks for is neither granted nor refused
class PermissionStatus extends EventTarget {
  constructor() { illegal(); }
  get state() { return navOwn(this, PermissionStatus).state; }
  get name() { return navOwn(this, PermissionStatus).name; }
}
tag(PermissionStatus, 'PermissionStatus');
onHandlers(PermissionStatus.prototype, ['change']);
const PERMISSIONS = new Set(['accelerometer', 'background-fetch', 'background-sync', 'camera', 'clipboard-read', 'clipboard-write', 'display-capture', 'geolocation', 'gyroscope', 'idle-detection', 'keyboard-lock', 'local-fonts', 'magnetometer', 'microphone', 'midi', 'notifications', 'payment-handler', 'persistent-storage', 'pointer-lock', 'push', 'screen-wake-lock', 'storage-access', 'top-level-storage-access', 'window-management', 'captured-surface-control', 'speaker-selection', 'web-app-installation']);
class Permissions {
  constructor() { illegal(); }
  query(desc) {
    // Convert the descriptor immediately. Receiver and conversion errors
    // reject the returned promise, including errors from the name getter.
    return new Promise(resolve => {
      navOwn(this, Permissions);
      if (desc === null || typeof desc !== 'object') throw new TypeError("Failed to execute 'query' on 'Permissions': parameter 1 is not of type 'object'.");
      const name = str(desc.name);
      if (!PERMISSIONS.has(name)) throw new TypeError(`Failed to execute 'query' on 'Permissions': Failed to read the 'name' property from 'PermissionDescriptor': The provided value '${name}' is not a valid enum value of type PermissionName.`);
      const granted = (K.granted || []).includes(name);
      resolve(navMade(PermissionStatus, { state: granted ? 'granted' : 'prompt', name }, Object.setPrototypeOf(new EventTarget(), PermissionStatus.prototype)));
    });
  }
}
tag(Permissions, 'Permissions');

// -- the clipboard
class ClipboardItem {
  constructor(items, options) {
    if (items === null || typeof items !== 'object') throw new TypeError("Failed to construct 'ClipboardItem': The provided value is not of type '(record<DOMString, (Blob or DOMString or Promise<Blob or DOMString>)>)'.");
    const types = Object.keys(items);
    if (!types.length) throw new TypeError("Failed to construct 'ClipboardItem': Empty dictionary argument");
    NAV.set(this, { items: { ...items }, types, presentationStyle: (options && options.presentationStyle) || 'unspecified' });
  }
  get types() { return Object.freeze([...navOwn(this, ClipboardItem).types]); }
  get presentationStyle() { return navOwn(this, ClipboardItem).presentationStyle; }
  getType(type) {
    const s = navOwn(this, ClipboardItem);
    if (!(str(type) in s.items)) return Promise.reject(new DOMException('The type was not found', 'NotFoundError'));
    return Promise.resolve(s.items[type]).then(v => (isWebBlob(v) ? v : new Blob([str(v)], { type: str(type) })));
  }
  static supports(type) { return /^(text\/plain|text\/html|image\/png|image\/svg\+xml|web .+)$/.test(str(type)); }
}
tag(ClipboardItem, 'ClipboardItem');
class Clipboard extends EventTarget {
  constructor() { illegal(); }
  readText() { navOwn(this, Clipboard); return Promise.resolve(K.clip || ''); }
  writeText(t) { navOwn(this, Clipboard); if (arguments.length < 1) return Promise.reject(new TypeError("Failed to execute 'writeText' on 'Clipboard': 1 argument required, but only 0 present.")); K.clip = str(t); return Promise.resolve(); }
  read() {
    navOwn(this, Clipboard);
    const { data, items } = K.clipboard(), held = data.filter(([t]) => t === 'text/plain' || t === 'text/html');
    return Promise.resolve(items.length ? [...items] : held.length ? [new ClipboardItem(Object.fromEntries(held.map(([t, v]) => [t, new Blob([v], { type: t })])))] : []);
  }
  write(items) {
    navOwn(this, Clipboard);
    const list = [...items];
    const first = type => { const i = list.find(x => x.types.includes(type)); return i ? i.getType(type).then(b => b.text()).then(v => [type, v]) : null; };
    return Promise.all([first('text/plain'), first('text/html')]).then(found => {
      const board = K.clipboard(); board.data = found.filter(Boolean); board.items = list;
    });
  }
}
tag(Clipboard, 'Clipboard');
onHandlers(Clipboard.prototype, ['clipboardchange']);

// -- storage
class StorageManager {
  constructor() { illegal(); }
  estimate() { navOwn(this, StorageManager); return Promise.resolve({ quota: 299977904946, usage: 0, usageDetails: {} }); }
  persisted() { navOwn(this, StorageManager); return Promise.resolve(false); }
  persist() { navOwn(this, StorageManager); return Promise.resolve(false); }
  getDirectory() { navOwn(this, StorageManager); return K.privateDirectory(); }
}
tag(StorageManager, 'StorageManager');

// -- locks: held one at a time per name, in the order asked for
class Lock { constructor() { illegal(); } get name() { return navOwn(this, Lock).name; } get mode() { return navOwn(this, Lock).mode; } }
tag(Lock, 'Lock');
const locksHeld = [], locksWaiting = [];
const lockFree = (name, mode) => !locksHeld.some(l => l.name === name && (mode === 'exclusive' || l.mode === 'exclusive'));
const lockPump = () => {
  for (let i = 0; i < locksWaiting.length; i++) {
    const w = locksWaiting[i];
    if (!lockFree(w.name, w.mode) || locksWaiting.slice(0, i).some(x => x.name === w.name)) continue;
    locksWaiting.splice(i--, 1);
    locksGrant(w);
  }
};
const locksGrant = w => {
  const held = { name: w.name, mode: w.mode, clientId: 'page' };
  locksHeld.push(held);
  const lock = navMade(Lock, { name: w.name, mode: w.mode });
  Promise.resolve().then(() => w.cb(lock)).then(w.resolve, w.reject).finally(() => { locksHeld.splice(locksHeld.indexOf(held), 1); lockPump(); });
};
class LockManager {
  constructor() { illegal(); }
  request(name, options, cb) {
    navOwn(this, LockManager);
    if (typeof options === 'function') { cb = options; options = {}; }
    options = options || {};
    if (typeof cb !== 'function') return Promise.reject(new TypeError("Failed to execute 'request' on 'LockManager': The callback provided as parameter 2 is not a function."));
    name = str(name);
    if (name[0] === '-') return Promise.reject(new DOMException("Failed to execute 'request' on 'LockManager': Names cannot start with '-'.", 'NotSupportedError'));
    const mode = options.mode === 'shared' ? 'shared' : 'exclusive';
    return new Promise((resolve, reject) => {
      const w = { name, mode, cb, resolve, reject };
      if (options.signal && options.signal.aborted) return reject(options.signal.reason);
      if (options.steal) { for (let i = locksHeld.length - 1; i >= 0; i--) if (locksHeld[i].name === name) locksHeld.splice(i, 1); return locksGrant(w); }
      if (!lockFree(name, mode) || locksWaiting.some(x => x.name === name)) {
        if (options.ifAvailable) return Promise.resolve().then(() => cb(null)).then(resolve, reject);
        locksWaiting.push(w);
        if (options.signal) options.signal.addEventListener('abort', () => { const i = locksWaiting.indexOf(w); if (i >= 0) { locksWaiting.splice(i, 1); reject(options.signal.reason); } });
        return;
      }
      locksGrant(w);
    });
  }
  query() { navOwn(this, LockManager); const info = l => ({ name: l.name, mode: l.mode, clientId: 'page' }); return Promise.resolve({ held: locksHeld.map(info), pending: locksWaiting.map(info) }); }
}
tag(LockManager, 'LockManager');

// -- cameras and microphones: there are none
class MediaDevices extends EventTarget {
  constructor() { illegal(); }
  enumerateDevices() { navOwn(this, MediaDevices); return Promise.resolve([]); }
  getSupportedConstraints() { navOwn(this, MediaDevices); return { aspectRatio: true, autoGainControl: true, channelCount: true, deviceId: true, echoCancellation: true, facingMode: true, frameRate: true, groupId: true, height: true, latency: true, noiseSuppression: true, resizeMode: true, sampleRate: true, sampleSize: true, width: true }; }
  getUserMedia() { navOwn(this, MediaDevices); return Promise.reject(new DOMException('Requested device not found', 'NotFoundError')); }
  getDisplayMedia() { navOwn(this, MediaDevices); return Promise.reject(new DOMException('Permission denied', 'NotAllowedError')); }
}
tag(MediaDevices, 'MediaDevices');
onHandlers(MediaDevices.prototype, ['devicechange']);

class GeolocationPositionError {
  constructor() { illegal(); }
  get code() { return navOwn(this, GeolocationPositionError).code; }
  get message() { return navOwn(this, GeolocationPositionError).message; }
}
for (const [k, value] of [['PERMISSION_DENIED', 1], ['POSITION_UNAVAILABLE', 2], ['TIMEOUT', 3]]) {
  const d = { value, writable: false, enumerable: true, configurable: false };
  Object.defineProperty(GeolocationPositionError, k, d);
  Object.defineProperty(GeolocationPositionError.prototype, k, d);
}
tag(GeolocationPositionError, 'GeolocationPositionError');

class GeolocationCoordinates {
  constructor() { illegal(); }
  get accuracy() { return navOwn(this, GeolocationCoordinates).accuracy; }
  get latitude() { return navOwn(this, GeolocationCoordinates).latitude; }
  get longitude() { return navOwn(this, GeolocationCoordinates).longitude; }
  get altitude() { return navOwn(this, GeolocationCoordinates).altitude ?? null; }
  get altitudeAccuracy() { return navOwn(this, GeolocationCoordinates).altitudeAccuracy ?? null; }
  get heading() { return navOwn(this, GeolocationCoordinates).heading ?? null; }
  get speed() { return navOwn(this, GeolocationCoordinates).speed ?? null; }
  toJSON() {
    navOwn(this, GeolocationCoordinates);
    return { accuracy: this.accuracy, latitude: this.latitude, longitude: this.longitude, altitude: this.altitude, altitudeAccuracy: this.altitudeAccuracy, heading: this.heading, speed: this.speed };
  }
}
tag(GeolocationCoordinates, 'GeolocationCoordinates');

class GeolocationPosition {
  constructor() { illegal(); }
  get coords() { return navOwn(this, GeolocationPosition).coords; }
  get timestamp() { return navOwn(this, GeolocationPosition).timestamp; }
  toJSON() { navOwn(this, GeolocationPosition); return { coords: this.coords, timestamp: this.timestamp }; }
}
tag(GeolocationPosition, 'GeolocationPosition');

class Geolocation {
  constructor() { illegal(); }
  getCurrentPosition(ok, fail = null, options = {}) {
    navOwn(this, Geolocation);
    need(1, arguments, "'getCurrentPosition' on 'Geolocation'");
    if (typeof ok !== 'function') throw new TypeError("Failed to execute 'getCurrentPosition' on 'Geolocation': parameter 1 is not of type 'Function'.");
    if (fail !== null && fail !== undefined && typeof fail !== 'function') throw new TypeError("Failed to execute 'getCurrentPosition' on 'Geolocation': parameter 2 is not of type 'Function'.");
    if (typeof fail === 'function') setTimeout(() => fail(navMade(GeolocationPositionError, { code: 1, message: 'User denied Geolocation' })), 0);
  }
  watchPosition(ok, fail = null, options = {}) {
    navOwn(this, Geolocation);
    need(1, arguments, "'watchPosition' on 'Geolocation'");
    if (typeof ok !== 'function') throw new TypeError("Failed to execute 'watchPosition' on 'Geolocation': parameter 1 is not of type 'Function'.");
    if (fail !== null && fail !== undefined && typeof fail !== 'function') throw new TypeError("Failed to execute 'watchPosition' on 'Geolocation': parameter 2 is not of type 'Function'.");
    if (typeof fail === 'function') setTimeout(() => fail(navMade(GeolocationPositionError, { code: 1, message: 'User denied Geolocation' })), 0);
    return 1;
  }
  clearWatch(watchId) {
    navOwn(this, Geolocation);
    need(1, arguments, "'clearWatch' on 'Geolocation'");
  }
}
tag(Geolocation, 'Geolocation');

const activationState = () => {
  const a = treeState.activation ??= { ever: false, at: 0, told: 0, count: 0, input: 0, used: 0 }, told = $.gestureAt();
  // A browser's controller can run code as if the user had asked for it.
  if (told > a.told) { a.told = a.at = told; a.ever = true; a.count++; }
  return a;
};
// `count` numbers the activations; `input` is the last one the user made
// themselves, and `used` the last that let a page refuse a close request.
K.recordActivation = () => { const a = activationState(); a.ever = true; a.at = Date.now(); a.input = ++a.count; };
K.consumeActivation = () => {
  const a = activationState();
  if (!a.ever || !a.at || Date.now() - a.at >= 5000) return false;
  a.at = 0;
  return true;
};
const activationLive = a => !!a.ever && !!a.at && Date.now() - a.at < 5000;
const activationSnapshot = () => {
  const a = activationState();
  return { hasBeenActive: !!a.ever, isActive: activationLive(a) };
};
class UserActivation {
  constructor() { illegal(); }
  get hasBeenActive() { return navOwn(this, UserActivation).hasBeenActive ?? !!activationState().ever; }
  get isActive() { return navOwn(this, UserActivation).isActive ?? activationLive(activationState()); }
}
tag(UserActivation, 'UserActivation');

class WakeLock { constructor() { illegal(); } request() { navOwn(this, WakeLock); return Promise.reject(new DOMException('Wake Lock permission request denied', 'NotAllowedError')); } }
tag(WakeLock, 'WakeLock');
// File playback uses the same optional decoders as HTMLMediaElement.
// A WebCodecs encoder alone does not provide MediaRecorder or WebRTC.
const mediaCapability = (config, encode) => {
  const {audio, video} = config || {};
  const type = str(config?.type);
  const kinds = encode ? ['record','webrtc'] : ['file','media-source','webrtc'];
  if (!kinds.includes(type) || (audio === undefined && video === undefined))
    throw new TypeError('Invalid media configuration');
  const content = (track, kind) => {
    const text = str(track?.contentType);
    const mime = parseMime(text);
    if (!mime || !(mime.essence.startsWith(kind + '/') || mime.essence.startsWith('application/')) ||
        (type !== 'webrtc' && (mime.params.size > 1 || (mime.params.size && !mime.params.has('codecs')))))
      throw new TypeError('Invalid ' + kind + ' content type');
    return text;
  };
  let supported = false;
  if (audio !== undefined) content(audio, 'audio');
  if (video !== undefined) {
    const required = key => {
      const value = video?.[key];
      if (value === undefined) throw new TypeError('Missing video ' + key);
      return +value;
    };
    required('bitrate');
    const mime = content(video, 'video');
    const rate = required('framerate');
    const h = toULong(required('height')), w = toULong(required('width'));
    if (!Number.isFinite(rate) || rate <= 0) throw new TypeError('Invalid video framerate');
    supported = type === 'file' && audio === undefined && config.keySystemConfiguration === undefined &&
      w > 0 && w <= 2048 && h > 0 && h <= 2048 && videoCanPlay(mime) === 'probably';
  }
  const result = {supported, smooth:supported, powerEfficient:false};
  if (!encode) result.keySystemAccess = null;
  return result;
};
class MediaCapabilities {
  constructor() { illegal(); }
  async decodingInfo(c) { navOwn(this, MediaCapabilities); return mediaCapability(c, false); }
  async encodingInfo(c) { navOwn(this, MediaCapabilities); return mediaCapability(c, true); }
}
tag(MediaCapabilities, 'MediaCapabilities');
class MediaSession {
  constructor() { illegal(); }
  get metadata() { return navOwn(this, MediaSession).metadata || null; }
  set metadata(v) { navOwn(this, MediaSession).metadata = v; }
  get playbackState() { return navOwn(this, MediaSession).state || 'none'; }
  set playbackState(v) { if (['none', 'paused', 'playing'].includes(v)) navOwn(this, MediaSession).state = v; }
  setActionHandler() {} setPositionState() {} setMicrophoneActive() {} setCameraActive() {}
}
tag(MediaSession, 'MediaSession');
class CredentialsContainer {
  constructor() { illegal(); }
  get() { navOwn(this, CredentialsContainer); return Promise.resolve(null); }
  store(c) { navOwn(this, CredentialsContainer); return Promise.resolve(c); }
  create() { navOwn(this, CredentialsContainer); return Promise.resolve(null); }
  preventSilentAccess() { navOwn(this, CredentialsContainer); return Promise.resolve(); }
}
tag(CredentialsContainer, 'CredentialsContainer');

const navOnce = new Map();
const navObject = (k, f, C = Navigator) => function () {
  if (!(this instanceof C)) throw new TypeError('Illegal invocation');
  if (!navOnce.has(k)) navOnce.set(k, f());
  return navOnce.get(k);
};
getters(Navigator.prototype, {
  connection: navObject('connection', () => navMade(NetworkInformation, {}, Object.setPrototypeOf(new EventTarget(), NetworkInformation.prototype))),
  userAgentData: navObject('uad', () => navMade(NavigatorUAData)),
  permissions: navObject('permissions', () => navMade(Permissions)),
  clipboard: navObject('clipboard', () => navMade(Clipboard, {}, Object.setPrototypeOf(new EventTarget(), Clipboard.prototype))),
  storage: navObject('storage', () => navMade(StorageManager)),
  locks: navObject('locks', () => navMade(LockManager)),
  mediaDevices: navObject('mediaDevices', () => navMade(MediaDevices, {}, Object.setPrototypeOf(new EventTarget(), MediaDevices.prototype))),
  geolocation: navObject('geolocation', () => navMade(Geolocation)),
  userActivation: navObject('userActivation', () => navMade(UserActivation)),
  wakeLock: navObject('wakeLock', () => navMade(WakeLock)),
  mediaCapabilities: navObject('mediaCapabilities', () => navMade(MediaCapabilities)),
  mediaSession: navObject('mediaSession', () => navMade(MediaSession)),
  credentials: navObject('credentials', () => navMade(CredentialsContainer)),
  deviceMemory: function () { if (!(this instanceof Navigator)) throw new TypeError('Illegal invocation'); return 8; },
  pdfViewerEnabled: function () { if (!(this instanceof Navigator)) throw new TypeError('Illegal invocation'); return false; },
  productSub: function () { if (!(this instanceof Navigator)) throw new TypeError('Illegal invocation'); return '20030107'; },
  vendorSub: function () { if (!(this instanceof Navigator)) throw new TypeError('Illegal invocation'); return ''; },
});
Navigator.prototype.getGamepads = function getGamepads() { return [null, null, null, null]; };
Navigator.prototype.getBattery = function getBattery() { return Promise.resolve({ charging: true, chargingTime: 0, dischargingTime: Infinity, level: 1, addEventListener() {}, removeEventListener() {} }); };
Navigator.prototype.registerProtocolHandler = function registerProtocolHandler() {};
Navigator.prototype.unregisterProtocolHandler = function unregisterProtocolHandler() {};
Navigator.prototype.setAppBadge = function setAppBadge() { return Promise.resolve(); };
Navigator.prototype.clearAppBadge = function clearAppBadge() { return Promise.resolve(); };
Navigator.prototype.requestMediaKeySystemAccess = function requestMediaKeySystemAccess() { return Promise.reject(new DOMException('Unsupported keySystem or supportedConfigurations.', 'NotSupportedError')); };
Navigator.prototype.getInstalledRelatedApps = function getInstalledRelatedApps() { return Promise.resolve([]); };
members(Navigator.prototype);

// -- notifications: not allowed
class Notification extends EventTarget {
  constructor(title, options) {
    super();
    if (arguments.length < 1) throw new TypeError("Failed to construct 'Notification': 1 argument required, but only 0 present.");
    const o = options && typeof options === 'object' ? options : {};
    const clonedData = o.data !== undefined ? deserialize(serialize(o.data, [], "construct 'Notification'", true)).value : null;
    NAV.set(this, { title: str(title), body: o.body, tag: o.tag, data: clonedData });
    setTimeout(() => this.dispatchEvent(new Event('error')), 0);
  }
  static get permission() { return 'denied'; }
  static requestPermission(cb) { if (typeof cb === 'function') setTimeout(() => cb('denied'), 0); return Promise.resolve('denied'); }
  static get maxActions() { return 2; }
  get title() { return navOwn(this, Notification).title; }
  get body() { return str(navOwn(this, Notification).body ?? ''); }
  get tag() { return str(navOwn(this, Notification).tag ?? ''); }
  get data() { return navOwn(this, Notification).data ?? null; }
  close() {}
}
tag(Notification, 'Notification');
onHandlers(Notification.prototype, ['click', 'show', 'error', 'close']);

// -- scheduling tasks by priority
const PRIORITIES = ['user-blocking', 'user-visible', 'background'];
class TaskSignal extends AbortSignal {
  constructor() { illegal(); }
  get priority() { return navOwn(this, TaskSignal).priority; }
  static any(signals, init) { const s = AbortSignal.any(signals); Object.setPrototypeOf(s, TaskSignal.prototype); NAV.set(s, { priority: (init && init.priority) || 'user-visible' }); return s; }
}
tag(TaskSignal, 'TaskSignal');
onHandlers(TaskSignal.prototype, ['prioritychange']);
class TaskController extends AbortController {
  constructor(init) {
    super();
    const priority = (init && init.priority) || 'user-visible';
    if (!PRIORITIES.includes(priority)) throw new TypeError(`Failed to construct 'TaskController': Failed to read the 'priority' property from 'TaskControllerInit': The provided value '${priority}' is not a valid enum value of type TaskPriority.`);
    Object.setPrototypeOf(this.signal, TaskSignal.prototype);
    NAV.set(this.signal, { priority });
  }
  setPriority(p) {
    if (!PRIORITIES.includes(p)) throw new TypeError(`Failed to execute 'setPriority' on 'TaskController': The provided value '${p}' is not a valid enum value of type TaskPriority.`);
    const s = NAV.get(this.signal);
    if (s.priority === p) return;
    s.priority = p;
    this.signal.dispatchEvent(new Event('prioritychange'));
  }
}
tag(TaskController, 'TaskController');
const schedQueues = { 'user-blocking': [], 'user-visible': [], background: [] };
let schedArmed = false;
const schedRun = () => {
  schedArmed = false;
  for (const p of PRIORITIES) {
    const q = schedQueues[p];
    if (q.length) { const t = q.shift(); t(); break; }
  }
  if (PRIORITIES.some(p => schedQueues[p].length)) schedArm();
};
const schedArm = () => { if (!schedArmed) { schedArmed = true; setTimeout(schedRun, 0); } };
class Scheduler {
  constructor() { illegal(); }
  postTask(cb, options) {
    navOwn(this, Scheduler);
    options = options || {};
    const signal = options.signal;
    const prio = () => options.priority || (signal && NAV.get(signal) && NAV.get(signal).priority) || 'user-visible';
    if (options.priority && !PRIORITIES.includes(options.priority)) return Promise.reject(new TypeError(`Failed to execute 'postTask' on 'Scheduler': Failed to read the 'priority' property from 'SchedulerPostTaskOptions': The provided value '${options.priority}' is not a valid enum value of type TaskPriority.`));
    if (signal && signal.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      let done = false;
      const run = () => { if (done) return; done = true; try { resolve(cb()); } catch (e) { reject(e); } };
      const queue = () => { schedQueues[prio()].push(run); schedArm(); };
      if (signal) signal.addEventListener('abort', () => { if (!done) { done = true; reject(signal.reason); } });
      const delay = Number(options.delay) || 0;
      if (delay > 0) setTimeout(queue, delay); else queue();
    });
  }
  yield() { navOwn(this, Scheduler); return new Promise(resolve => { schedQueues['user-visible'].unshift(resolve); schedArm(); }); }
}
tag(Scheduler, 'Scheduler');
expose('scheduler', navMade(Scheduler));

// -- idle callbacks
class IdleDeadline {
  constructor() { illegal(); }
  timeRemaining() { const s = navOwn(this, IdleDeadline); return Math.max(0, s.end - performance.now()); }
  get didTimeout() { return navOwn(this, IdleDeadline).timedOut; }
}
tag(IdleDeadline, 'IdleDeadline');
let idleNext = 1;
const idleTimers = new Map();
expose('requestIdleCallback', function requestIdleCallback(cb, options) {
  if (typeof cb !== 'function') throw new TypeError("Failed to execute 'requestIdleCallback' on 'Window': The callback provided as parameter 1 is not a function.");
  const id = idleNext++;
  const timeout = options && Number(options.timeout) > 0 ? Number(options.timeout) : 0;
  idleTimers.set(id, setTimeout(() => { idleTimers.delete(id); cb(navMade(IdleDeadline, { end: performance.now() + 50, timedOut: false })); }, timeout ? Math.min(timeout, 1) : 1));
  return id;
});
expose('cancelIdleCallback', function cancelIdleCallback(id) { const t = idleTimers.get(id); if (t !== undefined) { clearTimeout(t); idleTimers.delete(id); } });

// -- the window's bars, and what is outside it
class BarProp { constructor() { illegal(); } get visible() { navOwn(this, BarProp); return true; } }
tag(BarProp, 'BarProp');
for (const k of ['locationbar', 'menubar', 'personalbar', 'scrollbars', 'statusbar', 'toolbar']) { const b = navMade(BarProp); getter(k, () => b); }
class External { constructor() { illegal(); } AddSearchProvider() {} IsSearchProviderInstalled() {} }
tag(External, 'External');
const external_ = navMade(External);
getter('external', () => external_);
getter('originAgentCluster', () => K.originAgentCluster);
getter('credentialless', () => false);
expose('offscreenBuffering', true);
exposeEnum('moveBy', function moveBy(x, y) { checkGlobal(this); need(2, arguments, "'moveBy' on 'Window'"); });
exposeEnum('moveTo', function moveTo(x, y) { checkGlobal(this); need(2, arguments, "'moveTo' on 'Window'"); });
exposeEnum('resizeBy', function resizeBy(x, y) { checkGlobal(this); need(2, arguments, "'resizeBy' on 'Window'"); });
exposeEnum('resizeTo', function resizeTo(x, y) { checkGlobal(this); need(2, arguments, "'resizeTo' on 'Window'"); });
expose('captureEvents', function captureEvents() {}); expose('releaseEvents', function releaseEvents() {});

// -- the screen
class ScreenOrientation extends EventTarget {
  constructor() { illegal(); }
  get type() { navOwn(this, ScreenOrientation); const [w, h] = vp(); return w >= h ? 'landscape-primary' : 'portrait-primary'; }
  get angle() { navOwn(this, ScreenOrientation); return 0; }
  lock() { navOwn(this, ScreenOrientation); return Promise.reject(new DOMException('screen.orientation.lock() is not available on this device.', 'NotSupportedError')); }
  unlock() { navOwn(this, ScreenOrientation); }
}
tag(ScreenOrientation, 'ScreenOrientation');
onHandlers(ScreenOrientation.prototype, ['change']);
class Screen {
  constructor() { illegal(); }
  get width() { navOwn(this, Screen); return vp()[0]; }
  get height() { navOwn(this, Screen); return vp()[1]; }
  get availWidth() { navOwn(this, Screen); return vp()[0]; }
  get availHeight() { navOwn(this, Screen); return vp()[1]; }
  get availLeft() { navOwn(this, Screen); return 0; }
  get availTop() { navOwn(this, Screen); return 0; }
  get colorDepth() { navOwn(this, Screen); return 24; }
  get pixelDepth() { navOwn(this, Screen); return 24; }
  get isExtended() { navOwn(this, Screen); return false; }
  get orientation() { return navOwn(this, Screen).orientation; }
}
tag(Screen, 'Screen');
const screen_ = navMade(Screen, { orientation: navMade(ScreenOrientation, {}, Object.setPrototypeOf(new EventTarget(), ScreenOrientation.prototype)) }, Object.create(Screen.prototype));
delete G.screen;
getter('screen', () => screen_);
class VisualViewport extends EventTarget {
  constructor() { illegal(); }
  get offsetLeft() { if (this !== visualViewportObj) illegal(); return visual.x; }
  get offsetTop() { if (this !== visualViewportObj) illegal(); return visual.y; }
  get pageLeft() { if (this !== visualViewportObj) illegal(); return vp()[2] + visual.x; }
  get pageTop() { if (this !== visualViewportObj) illegal(); return vp()[3] + visual.y; }
  get width() { if (this !== visualViewportObj) illegal(); return $.viewport(true)[0] / visual.scale; }
  get height() { if (this !== visualViewportObj) illegal(); return $.viewport(true)[1] / visual.scale; }
  get scale() { if (this !== visualViewportObj) illegal(); return visual.scale; }
}
tag(VisualViewport, 'VisualViewport');
onHandlers(VisualViewport.prototype, ['resize', 'scroll', 'scrollend']);
Object.setPrototypeOf(visualViewportObj, VisualViewport.prototype);
{
  const geomBox = (node, box) => {
    if (node instanceof Document) return new DOMRect(0, 0, vp()[0], vp()[1]);
    if (node instanceof Element) return node.getBoundingClientRect();
    if (node instanceof Text) { const r = document.createRange(); r.selectNodeContents(node); return r.getBoundingClientRect(); }
    if (node instanceof CSSPseudoElement) return node.element.getBoundingClientRect();
    return new DOMRect();
  };
  const checkGeom = o => { if (!(o instanceof Text) && !(o instanceof Element) && !(o instanceof CSSPseudoElement) && !(o instanceof Document)) illegal(); };
  const geomMethods = {
    getBoxQuads(options = {}) {
      checkGeom(this);
      const r = geomBox(this, options?.box);
      if (this instanceof Element) {
        const rs = this.getClientRects();
        if (rs.length) return [...rs].map(x => DOMQuad.fromRect(x));
      }
      return [DOMQuad.fromRect(r)];
    },
    convertQuadFromNode(quad, from, options = {}) {
      checkGeom(this); need(2, arguments, "'convertQuadFromNode'"); checkGeom(from);
      const q = DOMQuad.fromQuad(quad), fr = geomBox(from), tr = geomBox(this), dx = fr.left - tr.left, dy = fr.top - tr.top;
      return new DOMQuad(
        { x: q.p1.x + dx, y: q.p1.y + dy, z: q.p1.z, w: q.p1.w },
        { x: q.p2.x + dx, y: q.p2.y + dy, z: q.p2.z, w: q.p2.w },
        { x: q.p3.x + dx, y: q.p3.y + dy, z: q.p3.z, w: q.p3.w },
        { x: q.p4.x + dx, y: q.p4.y + dy, z: q.p4.z, w: q.p4.w }
      );
    },
    convertRectFromNode(rect, from, options = {}) {
      checkGeom(this); need(2, arguments, "'convertRectFromNode'"); checkGeom(from);
      return this.convertQuadFromNode(DOMQuad.fromRect(rect), from, options);
    },
    convertPointFromNode(point, from, options = {}) {
      checkGeom(this); need(2, arguments, "'convertPointFromNode'"); checkGeom(from);
      const p = DOMPoint.fromPoint(point), fr = geomBox(from), tr = geomBox(this);
      return new DOMPoint(p.x + fr.left - tr.left, p.y + fr.top - tr.top, p.z, p.w);
    },
  };
  for (const C of [Text, Element, CSSPseudoElement, Document])
    for (const [k, fn] of Object.entries(geomMethods))
      _defProp(C.prototype, k, { value: fn, writable: true, configurable: true, enumerable: true });
}

// The host owns the named caches. Standalone documents have the same
// operations with a store local to the lifetime of the script engine.
let localCaches;
const cacheAsk = async data => {
  if (!K.may('same-origin')) fail('SecurityError', 'Cache storage is disabled in this context');
  const result = K.hostCache ? await K.hostAsk('cacheStorage',data) :
    (localCaches ??= new CacheStore()).ask(K,'local','local',data);
  if (result.error) fail(result.error, 'Cache storage operation failed');
  return result.value;
};
const cacheOptions = o => ({
  ignoreMethod:!!o?.ignoreMethod, ignoreVary:!!o?.ignoreVary, ignoreSearch:!!o?.ignoreSearch,
});
const cacheHeaders = h => h[HL].list.map(pair => pair.slice());
const cacheRequest = input => input instanceof Request ? input : new Request(input);
const cacheQuery = input => {
  const r = cacheRequest(input)[BODY];
  return {url:r.url,method:r.method,headers:cacheHeaders(r.headers)};
};
const cacheRestoreRequest = r => {
  const req = Object.create(Request.prototype);
  hide(req, BODY, {...r, headers:newHeaders('immutable',r.headers), body:null, signal:anySignal([])});
  return req;
};
const cacheRestoreResponse = r => {
  if (!r) return undefined;
  const body = r.body === null ? null : {bytes:atob(r.body), stream:null, used:false};
  return newResponse({...r, body}, 'immutable');
};
const cacheCheck = req => {
  if (req.method !== 'GET' || !/^https?:/.test(req.url)) throw new TypeError('Expected an HTTP(S) GET request');
};
const cacheEntry = async (req, res) => {
  cacheCheck(req);
  if (!(res instanceof Response)) throw new TypeError('Expected a Response');
  const r = req[BODY], s = res[BODY];
  if (s.status === 206) throw new TypeError('Cannot store a partial response');
  const vary = (headerGet(s.headers[HL], 'vary') || '').split(',').map(k => lc(k.trim())).filter(Boolean);
  if (vary.includes('*')) throw new TypeError('Cannot store a response with Vary: *');
  // Copy the metadata before reading a possibly asynchronous body. Never
  // serialize a caller's signal, streams or references to a live Headers.
  const request = {url:r.url, method:r.method, headers:cacheHeaders(r.headers), mode:r.mode,
    credentials:r.credentials, cache:r.cache, redirect:r.redirect, referrer:r.referrer,
    referrerPolicy:r.referrerPolicy, integrity:r.integrity, keepalive:r.keepalive,
    destination:r.destination, navigation:r.navigation};
  const response = {url:s.url, redirected:s.redirected, status:s.status, statusText:s.statusText,
    type:s.type, headers:cacheHeaders(s.headers), body:null};
  if (s.body) response.body = await consume(s.body, bytes => btoa(bytes));
  return {request, response, vary};
};
class Cache {
  constructor() { illegal(); }
  async match(req, options) {
    const {cacheId} = navOwn(this, Cache);
    need(1, arguments, "'match' on 'Cache'");
    return cacheRestoreResponse(await cacheAsk({op:'match', cacheId, query:cacheQuery(req), options:cacheOptions(options)}));
  }
  async matchAll(req = undefined, options) {
    const {cacheId} = navOwn(this, Cache);
    const query = req === undefined ? undefined : cacheQuery(req);
    return (await cacheAsk({op:'all', cacheId, query, options:cacheOptions(options)})).map(cacheRestoreResponse);
  }
  async add(req) {
    need(1, arguments, "'add' on 'Cache'");
    await this.addAll([req]);
  }
  async addAll(reqs) {
    const {cacheId} = navOwn(this, Cache);
    need(1, arguments, "'addAll' on 'Cache'");
    const list = [...reqs].map(cacheRequest);
    list.forEach(cacheCheck);
    const entries = await Promise.all(list.map(async req => {
      const res = await fetch(req);
      if (!res.ok) throw new TypeError('Request failed');
      return cacheEntry(req,res);
    }));
    await cacheAsk({op:'put',cacheId,entries});
  }
  async put(req, res) {
    const {cacheId} = navOwn(this, Cache);
    need(2, arguments, "'put' on 'Cache'");
    const entry = await cacheEntry(cacheRequest(req),res);
    await cacheAsk({op:'put',cacheId,entries:[entry]});
  }
  async delete(req, options) {
    const {cacheId} = navOwn(this, Cache);
    need(1, arguments, "'delete' on 'Cache'");
    return cacheAsk({op:'delete',cacheId,query:cacheQuery(req),options:cacheOptions(options)});
  }
  async keys(req = undefined, options) {
    const {cacheId} = navOwn(this, Cache);
    const query = req === undefined ? undefined : cacheQuery(req);
    return (await cacheAsk({op:'keys', cacheId, query, options:cacheOptions(options)})).map(cacheRestoreRequest);
  }
}
tag(Cache, 'Cache');
class CacheStorage {
  constructor() { illegal(); }
  async open(name) {
    navOwn(this, CacheStorage);
    need(1, arguments, "'open' on 'CacheStorage'");
    const cacheId = await cacheAsk({op:'open',name:str(name)});
    return navMade(Cache,{cacheId});
  }
  async has(name) {
    navOwn(this, CacheStorage);
    need(1, arguments, "'has' on 'CacheStorage'");
    return cacheAsk({op:'has',name:str(name)});
  }
  async delete(name) {
    navOwn(this, CacheStorage);
    need(1, arguments, "'delete' on 'CacheStorage'");
    return cacheAsk({op:'unlink',name:str(name)});
  }
  async keys() { navOwn(this, CacheStorage); return cacheAsk({op:'names'}); }
  async match(req, options) {
    navOwn(this, CacheStorage);
    need(1, arguments, "'match' on 'CacheStorage'");
    const name = options?.cacheName === undefined ? undefined : str(options.cacheName);
    return cacheRestoreResponse(await cacheAsk({op:'find',name,query:cacheQuery(req),options:cacheOptions(options)}));
  }
}
tag(CacheStorage, 'CacheStorage');
const caches_ = navMade(CacheStorage);
getter('caches', () => { if (!G.isSecureContext) throw new DOMException('Cache storage is disabled because the context is not secure.', 'SecurityError'); return caches_; });

// -- cookies, read and written asynchronously
const cookieList = () => (G.document && document.cookie ? document.cookie.split('; ').map(c => { const i = c.indexOf('='); return i < 0 ? { name: '', value: c } : { name: c.slice(0, i), value: c.slice(i + 1) }; }) : []);
class CookieChangeEvent extends Event {
  constructor(type, eventInitDict = {}) {
    need(1, arguments, "'CookieChangeEvent'");
    super(type, eventInitDict);
    const d = eventInitDict && typeof eventInitDict === 'object' ? eventInitDict : {};
    NAV.set(this, {
      changed: Object.freeze(d.changed ? [...d.changed] : []),
      deleted: Object.freeze(d.deleted ? [...d.deleted] : []),
    });
  }
  get changed() { return navOwn(this, CookieChangeEvent).changed; }
  get deleted() { return navOwn(this, CookieChangeEvent).deleted; }
}
tag(CookieChangeEvent, 'CookieChangeEvent');
class CookieStoreManager {
  constructor() { illegal(); }
  subscribe(subscriptions) {
    if (!navIs(this, CookieStoreManager)) return Promise.reject(new TypeError('Illegal invocation'));
    if (arguments.length < 1) return Promise.reject(new TypeError("Failed to execute 'subscribe' on 'CookieStoreManager': 1 argument required, but only 0 present."));
    const s = NAV.get(this);
    try { for (const sub of subscriptions) s.subs.push({ name: sub.name, url: sub.url }); } catch (e) { return Promise.reject(e); }
    return Promise.resolve();
  }
  getSubscriptions() {
    if (!navIs(this, CookieStoreManager)) return Promise.reject(new TypeError('Illegal invocation'));
    return Promise.resolve([...NAV.get(this).subs]);
  }
  unsubscribe(subscriptions) {
    if (!navIs(this, CookieStoreManager)) return Promise.reject(new TypeError('Illegal invocation'));
    if (arguments.length < 1) return Promise.reject(new TypeError("Failed to execute 'unsubscribe' on 'CookieStoreManager': 1 argument required, but only 0 present."));
    const s = NAV.get(this);
    try {
      const rem = [...subscriptions];
      s.subs = s.subs.filter(x => !rem.some(r => r.name === x.name && r.url === x.url));
    } catch (e) { return Promise.reject(e); }
    return Promise.resolve();
  }
}
tag(CookieStoreManager, 'CookieStoreManager');
K.makeCookieStoreManager = () => navMade(CookieStoreManager, { subs: [] });
class CookieStore extends EventTarget {
  constructor() { illegal(); }
  get(name = undefined) {
    if (!navIs(this, CookieStore)) return Promise.reject(new TypeError('Illegal invocation'));
    try {
      const n = name && typeof name === 'object' ? name.name : name;
      return Promise.resolve(cookieList().find(c => n === undefined || c.name === str(n)) || null);
    } catch (e) { return Promise.reject(e); }
  }
  getAll(name = undefined) {
    if (!navIs(this, CookieStore)) return Promise.reject(new TypeError('Illegal invocation'));
    try {
      const n = name && typeof name === 'object' ? name.name : name;
      return Promise.resolve(cookieList().filter(c => n === undefined || c.name === str(n)));
    } catch (e) { return Promise.reject(e); }
  }
  set(name, value = undefined) {
    if (!navIs(this, CookieStore)) return Promise.reject(new TypeError('Illegal invocation'));
    if (arguments.length < 1) return Promise.reject(new TypeError("Failed to execute 'set' on 'CookieStore': 1 argument required, but only 0 present."));
    try {
      const o = name && typeof name === 'object' ? name : { name, value };
      let s = `${str(o.name)}=${str(o.value)}`;
      if (o.expires != null) s += `; expires=${new Date(o.expires).toUTCString()}`;
      if (o.domain) s += `; domain=${o.domain}`;
      s += `; path=${o.path || '/'}`;
      if (o.sameSite) s += `; samesite=${o.sameSite}`;
      if (o.partitioned) s += '; partitioned';
      if (G.document) document.cookie = s;
      return Promise.resolve();
    } catch (e) { return Promise.reject(e); }
  }
  delete(name) {
    if (!navIs(this, CookieStore)) return Promise.reject(new TypeError('Illegal invocation'));
    if (arguments.length < 1) return Promise.reject(new TypeError("Failed to execute 'delete' on 'CookieStore': 1 argument required, but only 0 present."));
    try {
      const o = name && typeof name === 'object' ? name : { name };
      if (G.document) document.cookie = `${str(o.name)}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${o.path || '/'}${o.domain ? '; domain=' + o.domain : ''}`;
      return Promise.resolve();
    } catch (e) { return Promise.reject(e); }
  }
}
tag(CookieStore, 'CookieStore');
onHandlers(CookieStore.prototype, ['change']);
const cookieStore_ = navMade(CookieStore, {}, Object.setPrototypeOf(new EventTarget(), CookieStore.prototype));
// A change to the cookies this document sees is told of later, in a task.
K.cookiesDiffer = (changed, deleted) => {
  if (!changed.length && !deleted.length) return;
  queueTask(() => fire(cookieStore_, new CookieChangeEvent('change', { changed, deleted })));
};
Object.defineProperty(G, 'cookieStore', Object.getOwnPropertyDescriptor({ get cookieStore() { if (this !== undefined && this !== null && this !== G) throw new TypeError('Illegal invocation'); return cookieStore_; } }, 'cookieStore'));

// -- trusted types: policies make the strings they say they make
const trusted = C => {
  class T {
    constructor() { illegal(); }
    toString() { const v = trustedData(this, C); if (v === undefined) throw new TypeError('Illegal invocation'); return v; }
    toJSON() { return this.toString(); }
  }
  Object.defineProperty(T, 'name', { value: C });
  return tag(T, C);
};
const TrustedHTML = trusted('TrustedHTML'), TrustedScript = trusted('TrustedScript'), TrustedScriptURL = trusted('TrustedScriptURL');
const wrapTrusted = (C, v) => { const o = Object.create(C.prototype); trustedValues().set(o, { type: C.name, data: str(v) }); return o; };
class TrustedTypePolicy {
  constructor() { illegal(); }
  get name() { return navOwn(this, TrustedTypePolicy).name; }
  createHTML(s, ...a) { return this._make('createHTML', TrustedHTML, s, a); }
  createScript(s, ...a) { return this._make('createScript', TrustedScript, s, a); }
  createScriptURL(s, ...a) { return this._make('createScriptURL', TrustedScriptURL, s, a); }
  _make(k, C, s, a) {
    const rule = navOwn(this, TrustedTypePolicy).rules[k];
    if (!rule) throw new TypeError(`Failed to execute '${k}' on 'TrustedTypePolicy': Policy ${this.name}'s TrustedTypePolicyOptions did not specify a '${k}' member.`);
    const v = rule(str(s), ...a);
    return wrapTrusted(C, v === null || v === undefined ? '' : v);
  }
}
tag(TrustedTypePolicy, 'TrustedTypePolicy');
const madePolicies = new Set();
class TrustedTypePolicyFactory extends EventTarget {
  constructor() { illegal(); }
  createPolicy(name, options = undefined) {
    navOwn(this, TrustedTypePolicyFactory);
    need(1, arguments, "'createPolicy' on 'TrustedTypePolicyFactory'");
    name = str(name);
    const refuse = why => { throw new TypeError(`Failed to execute 'createPolicy' on 'TrustedTypePolicyFactory': ${why}`); };
    if (!mayMakePolicy(name, madePolicies)) refuse(`Policy "${name}" disallowed.`);
    if (name === 'default' && defaultPolicy) refuse('Policy "default" already exists.');
    const rules = {};
    for (const k of ['createHTML', 'createScript', 'createScriptURL']) {
      const f = options?.[k];
      if (f === undefined) continue;
      if (typeof f !== 'function') refuse(`The '${k}' member is not a function.`);
      rules[k] = f;
    }
    const p = navMade(TrustedTypePolicy, { name, rules });
    madePolicies.add(name);
    if (name === 'default') defaultPolicy = { object: p, rules };
    return p;
  }
  isHTML(v) { need(1, arguments, "'isHTML' on 'TrustedTypePolicyFactory'"); return trustedData(v, 'TrustedHTML') !== undefined; }
  isScript(v) { need(1, arguments, "'isScript' on 'TrustedTypePolicyFactory'"); return trustedData(v, 'TrustedScript') !== undefined; }
  isScriptURL(v) { need(1, arguments, "'isScriptURL' on 'TrustedTypePolicyFactory'"); return trustedData(v, 'TrustedScriptURL') !== undefined; }
  get emptyHTML() { navOwn(this, TrustedTypePolicyFactory); return wrapTrusted(TrustedHTML, ''); }
  get emptyScript() { navOwn(this, TrustedTypePolicyFactory); return wrapTrusted(TrustedScript, ''); }
  get defaultPolicy() { navOwn(this, TrustedTypePolicyFactory); return defaultPolicy?.object ?? null; }
  getAttributeType(tagName, attribute, elementNs = '', attrNs = '') {
    need(2, arguments, "'getAttributeType' on 'TrustedTypePolicyFactory'");
    const uri = elementNs === null || elementNs === undefined ? '' : str(elementNs);
    const space = uri === '' || uri === NS[0] ? 0 : uri === NS[1] ? 1 : uri === NS[2] ? 2 : 3;
    const ns = attrNs === null || attrNs === undefined || str(attrNs) === '' ? null : str(attrNs);
    return attributeSink(space, lc(str(tagName)), ns, lc(str(attribute)))?.[0] ?? null;
  }
  getPropertyType(tagName, property, elementNs = '') {
    need(2, arguments, "'getPropertyType' on 'TrustedTypePolicyFactory'");
    const uri = elementNs === null || elementNs === undefined ? '' : str(elementNs);
    const element = lc(str(tagName)), p = str(property);
    if (p === 'innerHTML' || p === 'outerHTML') return 'TrustedHTML';
    if (uri !== '' && uri !== NS[0]) return null;
    if (element === 'iframe' && p === 'srcdoc') return 'TrustedHTML';
    if (element !== 'script') return null;
    return p === 'src' ? 'TrustedScriptURL' : p === 'text' || p === 'textContent' || p === 'innerText' ? 'TrustedScript' : null;
  }
}
tag(TrustedTypePolicyFactory, 'TrustedTypePolicyFactory');
const trustedTypes_ = navMade(TrustedTypePolicyFactory, {}, Object.setPrototypeOf(new EventTarget(), TrustedTypePolicyFactory.prototype));
getter('trustedTypes', () => trustedTypes_);

// -- speech: no voices to speak with
class SpeechSynthesis extends EventTarget {
  constructor() { illegal(); }
  get pending() { return false; } get speaking() { return false; } get paused() { return false; }
  getVoices() { return []; }
  speak(u) { setTimeout(() => u && u.dispatchEvent && u.dispatchEvent(new Event('error')), 0); }
  cancel() {} pause() {} resume() {}
}
tag(SpeechSynthesis, 'SpeechSynthesis');
onHandlers(SpeechSynthesis.prototype, ['voiceschanged']);
class SpeechSynthesisUtterance extends EventTarget {
  constructor(text) { super(); this.text = text === undefined ? '' : str(text); this.lang = ''; this.voice = null; this.volume = 1; this.rate = 1; this.pitch = 1; }
}
tag(SpeechSynthesisUtterance, 'SpeechSynthesisUtterance');
onHandlers(SpeechSynthesisUtterance.prototype, ['start', 'end', 'error', 'pause', 'resume', 'mark', 'boundary']);
const speech_ = Object.setPrototypeOf(new EventTarget(), SpeechSynthesis.prototype);
getter('speechSynthesis', () => speech_);

// -- old names
expose('webkitURL', G.URL);
expose('WebKitMutationObserver', G.MutationObserver);
expose('webkitRequestAnimationFrame', G.requestAnimationFrame);
expose('webkitCancelAnimationFrame', G.cancelAnimationFrame);

// What only a secure context has.
const navInsecure = () => {
  for (const k of ['clipboard', 'credentials', 'storage', 'locks', 'mediaDevices', 'userAgentData', 'wakeLock', 'getInstalledRelatedApps', 'registerProtocolHandler', 'unregisterProtocolHandler', 'setAppBadge', 'clearAppBadge', 'requestMediaKeySystemAccess']) delete Navigator.prototype[k];
  for (const k of ['caches', 'cookieStore', 'CacheStorage', 'Cache', 'Clipboard', 'ClipboardItem', 'GeolocationPosition', 'GeolocationCoordinates', 'LockManager', 'Lock', 'StorageManager', 'NavigatorUAData', 'CookieStore', 'CookieStoreManager', 'CookieChangeEvent', 'MediaDevices', 'WakeLock', 'CredentialsContainer', 'FileSystemHandle', 'FileSystemFileHandle', 'FileSystemDirectoryHandle', 'FileSystemWritableFileStream']) delete G[k];
};

// WorkerNavigator omits Window-only navigator members such as vendor, productSub and geolocation.
K.setupWorkerNavigator = secure => {
  class WorkerNavigator {
    constructor() { illegal(); }
    get userAgent() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return K.userAgent || 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0.0.0 Safari/537.36'; }
    get appVersion() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return this.userAgent.slice(8); }
    get platform() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return 'Linux x86_64'; }
    get product() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return 'Gecko'; }
    get appName() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return 'Netscape'; }
    get appCodeName() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return 'Mozilla'; }
    get language() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return 'en-US'; }
    get languages() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return navigatorLanguages; }
    get onLine() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return !K.offline; }
    get globalPrivacyControl() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return false; }
    get hardwareConcurrency() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return 4; }
    get deviceMemory() { if (!(this instanceof WorkerNavigator)) throw new TypeError('Illegal invocation'); return 8; }
  }
  const extra = {
    connection: navObject('connection', () => navMade(NetworkInformation, {}, Object.setPrototypeOf(new EventTarget(), NetworkInformation.prototype)), WorkerNavigator),
    permissions: navObject('permissions', () => navMade(Permissions), WorkerNavigator),
    mediaCapabilities: navObject('mediaCapabilities', () => navMade(MediaCapabilities), WorkerNavigator),
  };
  if (secure) {
    extra.userAgentData = navObject('uad', () => navMade(NavigatorUAData), WorkerNavigator);
    extra.storage = navObject('storage', () => navMade(StorageManager), WorkerNavigator);
    extra.locks = navObject('locks', () => navMade(LockManager), WorkerNavigator);
  }
  getters(WorkerNavigator.prototype, extra);
  tag(WorkerNavigator, 'WorkerNavigator');
  return Object.create(WorkerNavigator.prototype);
};
