// One Browser per CDP connection. The native event loop calls dispatch only
// after the previous message's immediate replies and microtasks have run.
const clients = new Map();
class ImageReply {
  constructor(page) { this.page = page; }
  get data() {
    const data = bridge(15, this.page);
    Object.defineProperty(this, 'data', {value:data});
    return data;
  }
}
// Internal calls (e.g. document.title) can still read the remote object.
class StringReply {
  constructor(page) { this.page = page; }
  get result() {
    const result = {type:'string', value:bridge(15, this.page)};
    Object.defineProperty(this, 'result', {value:result});
    return result;
  }
}
globalThis.dispatch = (kind, id, text) => {
  switch (kind) {
    case 1: {
      const browser = new Browser({program:'', assets:'', send: msg => bridge(3, id, msg)});
      const send = browser.send.bind(browser);
      browser.send = message => {
        if (message.result instanceof ImageReply || message.result instanceof StringReply) {
          const {result, ...header} = message;
          bridge(14, result.page, id + JSON.stringify(header));
        } else send(message);
      };
      browser.onclose = () => bridge(4, id);
      clients.set(id, browser);
      break;
    }
    case 2: clients.get(id)?.receive(text); break;
    case 3: clients.get(id)?.close(); clients.delete(id); break;
    case 4: engines.get(id)?.data(text); break;
    case 8: engines.get(id)?.data({id:Number(text), result:new ImageReply(id)}); break;
    case 16: engines.get(id)?.data({id:Number(text), result:new StringReply(id)}); break;
    case 5: engines.get(id)?.exit(); engines.delete(id); break;
    case 6: case 7: case 14: case 15: case 17: fetched(kind, id, text); break;
    case 18: slowCryptoDone(id, text); break;
    case 9: case 10: case 11: case 12: case 13: channels.get(id)?.dispatch(kind, text); break;
  }
};
