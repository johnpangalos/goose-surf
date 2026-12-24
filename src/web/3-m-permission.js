// Browser-owned controls. Author children remain in the DOM, while the
// layout engine supplies the label and bounds the styles of the control.
const isPermissionTag = t => t === 'geolocation' || t === 'usermedia' || t === 'install';
const permissionControls = new Set();
(() => {
  const STATE = $.symbol('permission control');
  const geoStatus = () => K.granted?.includes('geolocation') ? 'granted' : 'prompt';
  const state = (element, name) => {
    if (!$.isNode(element) || $.ns(element) !== 0 || $.name(element) !== name) throw new TypeError('Illegal invocation');
    if (!element[STATE]) hide(element, STATE, { initial:geoStatus(), valid:false, reason:'', error:null, position:null, stream:null });
    return element[STATE];
  };
  const validation = name => ({
    get isValid() { return state(this, name).valid && $.connected(this); },
    get invalidReason() { return state(this, name).reason; }
  });
  const Geo = el('HTMLGeolocationElement', 'geolocation', 'autolocate:b watch:b accuracymode', {
    get position() { return state(this, 'geolocation').position; },
    get error() { return state(this, 'geolocation').error; },
    get initialPermissionStatus() { return state(this, 'geolocation').initial; },
    get permissionStatus() { state(this, 'geolocation'); return geoStatus(); }
  });
  subEvent('InstallResultEvent', Event, {result:'aborted'});
  const Install = el('HTMLInstallElement', 'install', 'manifest:u manifestId:u');
  for (const [ctor,name] of [[Geo,'geolocation'],[Install,'install']]) {
    Object.defineProperties(ctor.prototype, Object.getOwnPropertyDescriptors(validation(name)));
    onHandlers(ctor.prototype, ['validationstatuschange']);
  }
  onHandlers(Geo.prototype, ['location','promptaction','promptdismiss']);

  const dictionary = v => {
    if (v == null) return {};
    if (typeof v !== 'object' && typeof v !== 'function') throw new TypeError('Expected a constraint dictionary');
    return v;
  };
  const UserMedia = el('HTMLUserMediaElement', 'usermedia', '', {
    get stream() { return state(this, 'usermedia').stream; },
    get error() { return state(this, 'usermedia').error; },
    setConstraints(v = {}) {
      const data = state(this, 'usermedia'), options = dictionary(v);
      const constraints = {};
      for (const k of ['audio','video']) {
        const input = options[k];
        if (input !== undefined) constraints[k] = structuredClone(dictionary(input));
      }
      data.constraints = constraints;
    }
  });
  onHandlers(UserMedia.prototype, ['stream','cancel','error']);

  // Report changes after style resolution. Inserting a control and changing
  // its display in the same task should produce just one notification.
  K.permissionAttached = element => {
    if ($.ns(element) !== 0) return;
    const data = state(element, $.name(element));
    data.checked = false;
    permissionControls.add(element); $.stir();
    scheduleFrame();
  };
  K.checkPermissionControls = () => {
    for (const element of permissionControls) {
      const data = element[STATE];
      if (!$.connected(element) || docOf(element) !== document) {
        permissionControls.delete(element);
        if (data.watchId !== undefined) {
          navigator.geolocation.clearWatch(data.watchId);
          data.watchId = undefined;
        }
        data.valid = false;
        continue;
      }
      const display = $.style(element, 'display');
      const valid = ['block','inline-block','flex','inline-flex','flow-root','grid','inline-grid'].includes(display);
      if (data.checked && valid === data.valid) continue;
      data.checked = true;
      data.valid = valid;
      data.reason = valid ? '' : 'style_invalid';
      if ($.name(element) !== 'usermedia') {
        setTimeout(() => { if ($.connected(element)) fireSimple(element, 'validationstatuschange'); }, 0);
      }
    }
  };

  // Only trusted activation can call a provider. The local browser has
  // no install service and never grants device access from markup.
  K.requestFeature = element => {
    const name = $.name(element), data = state(element,name);
    if (!data.valid || !$.connected(element)) return;
    if (name === 'geolocation') {
      const update = (position,error) => {
        data.position = position;
        data.error = error;
        fireSimple(element,'location');
      };
      const geo = navigator.geolocation;
      if (data.watchId !== undefined) geo.clearWatch(data.watchId);
      data.watchId = geo[element.watch ? 'watchPosition' : 'getCurrentPosition'](
        pos => update(pos,null), error => update(null,error), {enableHighAccuracy:element.accuracymode === 'precise'});
    } else if (name === 'usermedia') {
      const types = ($.attr(element,'type') || '').split(WS);
      const constraints = data.constraints || {audio:types.includes('microphone'), video:types.includes('camera')};
      const devices = navigator.mediaDevices;
      const request = devices ? devices.getUserMedia(constraints) :
        Promise.reject(new DOMException('Media devices unavailable','NotAllowedError'));
      request.then(stream => { data.stream = stream; data.error = null; fireSimple(element,'stream'); },
        error => { data.error = error; fireSimple(element,'error'); });
    }
  };
})();
