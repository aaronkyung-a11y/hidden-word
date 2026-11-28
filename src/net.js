/* ===== 온라인: 공개 MQTT 브로커(WebSocket) 위에서 방 코드로 연결 ===== */
const BROKERS = [
  { url: 'wss://broker.emqx.io:8084/mqtt', name: 'EMQX' },
  { url: 'wss://broker.hivemq.com:8884/mqtt', name: 'HiveMQ' },
  { url: 'wss://test.mosquitto.org:8081/mqtt', name: 'Mosquitto' },
  { url: 'wss://public.cloud.shiftr.io', user: 'public', pass: 'public', name: 'shiftr' },
];
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOPIC_BASE = 'hdnwd-aaronk/v1/';

function brokerFor(code, override) {
  if (override) return { url: override, name: 'custom' };
  const i = CODE_ABC.indexOf((code || 'A')[0]);
  return BROKERS[(i < 0 ? 0 : i) % BROKERS.length];
}
function makeCode(brokerIdx) {
  let c = '';
  for (let k = 0; k < 5; k++) c += CODE_ABC[Math.floor(Math.random() * CODE_ABC.length)];
  // 첫 글자로 브로커를 고정
  const opts = [];
  for (let i = 0; i < CODE_ABC.length; i++) if (i % BROKERS.length === brokerIdx) opts.push(CODE_ABC[i]);
  return opts[Math.floor(Math.random() * opts.length)] + c.slice(1);
}
function rid(n) { const a = 'abcdefghijkmnpqrstuvwxyz23456789'; let s = ''; for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }

class MQ {
  constructor(cfg) {
    this.cfg = cfg; this.ws = null; this.buf = new Uint8Array(0); this.subs = new Set();
    this.connected = false; this.closed = false; this.pid = 1; this.retry = 0;
    this.onmsg = () => {}; this.onstatus = () => {};
    this.enc = new TextEncoder(); this.dec = new TextDecoder();
    this.cid = 'hw' + rid(12);
  }
  connect(timeoutMs) {
    return new Promise((res, rej) => {
      let done = false;
      const to = setTimeout(() => { if (!done) { done = true; this.closed = true; try { this.ws && this.ws.close(); } catch (e) {} rej(new Error('timeout')); } }, timeoutMs || 7000);
      this._first = (ok, err) => { if (done) return; done = true; clearTimeout(to); ok ? res() : rej(err); };
      this._open();
    });
  }
  _open() {
    let ws;
    try { ws = new WebSocket(this.cfg.url, ['mqtt']); } catch (e) { this._first && this._first(false, e); return; }
    ws.binaryType = 'arraybuffer';
    this.ws = ws; this.buf = new Uint8Array(0);
    ws.onopen = () => this._send(this._connectPkt());
    ws.onmessage = (ev) => this._feed(new Uint8Array(ev.data));
    ws.onerror = () => {};
    ws.onclose = () => {
      const was = this.connected; this.connected = false;
      clearInterval(this._ping);
      if (this._first && !was) { const f = this._first; this._first = null; f(false, new Error('closed')); }
      if (this.closed) return;
      this.onstatus('down');
      const wait = Math.min(15000, 800 * Math.pow(1.7, this.retry++));
      setTimeout(() => { if (!this.closed) this._open(); }, wait);
    };
  }
  _str(s) { const b = this.enc.encode(s); const o = new Uint8Array(b.length + 2); o[0] = b.length >> 8; o[1] = b.length & 255; o.set(b, 2); return o; }
  _pkt(h, parts) {
    let len = 0; for (const p of parts) len += p.length;
    const vl = []; let x = len;
    do { let d = x % 128; x = Math.floor(x / 128); if (x > 0) d |= 128; vl.push(d); } while (x > 0);
    const o = new Uint8Array(1 + vl.length + len); o[0] = h; o.set(vl, 1);
    let off = 1 + vl.length; for (const p of parts) { o.set(p, off); off += p.length; }
    return o;
  }
  _connectPkt() {
    let flags = 0x02; const pay = [this._str(this.cid)];
    if (this.cfg.user) { flags |= 0x80; pay.push(this._str(this.cfg.user)); }
    if (this.cfg.pass) { flags |= 0x40; pay.push(this._str(this.cfg.pass)); }
    return this._pkt(0x10, [this._str('MQTT'), new Uint8Array([4, flags, 0, 45]), ...pay]);
  }
  _send(u8) { try { if (this.ws && this.ws.readyState === 1) this.ws.send(u8); } catch (e) {} }
  _feed(chunk) {
    const nb = new Uint8Array(this.buf.length + chunk.length); nb.set(this.buf); nb.set(chunk, this.buf.length); this.buf = nb;
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      let mul = 1, len = 0, i = 1, d;
      do { if (i >= b.length) return; d = b[i++]; len += (d & 127) * mul; mul *= 128; } while (d & 128 && i < 5);
      if (b.length < i + len) return;
      const type = b[0], body = b.subarray(i, i + len);
      this.buf = b.slice(i + len);
      this._handle(type, body);
    }
  }
  _handle(type, body) {
    const t = type >> 4;
    if (t === 2) { // CONNACK
      if (body[1] === 0) {
        this.connected = true; this.retry = 0;
        for (const s of this.subs) this._subPkt(s);
        clearInterval(this._ping);
        this._ping = setInterval(() => this._send(new Uint8Array([0xC0, 0])), 20000);
        if (this._first) { const f = this._first; this._first = null; f(true); }
        this.onstatus('up');
      } else if (this._first) { const f = this._first; this._first = null; this.closed = true; f(false, new Error('refused ' + body[1])); }
    } else if (t === 3) { // PUBLISH
      const qos = (type >> 1) & 3, retain = type & 1;
      const tl = (body[0] << 8) | body[1];
      const topic = this.dec.decode(body.subarray(2, 2 + tl));
      let off = 2 + tl;
      if (qos > 0) { const id = (body[off] << 8) | body[off + 1]; off += 2; if (qos === 1) this._send(new Uint8Array([0x40, 2, id >> 8, id & 255])); }
      this.onmsg(topic, this.dec.decode(body.subarray(off)), !!retain);
    }
  }
  _subPkt(topic) {
    const id = (this.pid = (this.pid % 65000) + 1);
    this._send(this._pkt(0x82, [new Uint8Array([id >> 8, id & 255]), this._str(topic), new Uint8Array([0])]));
  }
  sub(topic) { this.subs.add(topic); if (this.connected) this._subPkt(topic); }
  pub(topic, str, retain) {
    if (!this.connected) return false;
    this._send(this._pkt(0x30 | (retain ? 1 : 0), [this._str(topic), this.enc.encode(str)]));
    return true;
  }
  close() { this.closed = true; clearInterval(this._ping); try { this._send(new Uint8Array([0xE0, 0])); this.ws && this.ws.close(); } catch (e) {} }
}

async function connectAnyBroker(override, onTry) {
  if (override) { const m = new MQ({ url: override }); await m.connect(6000); return { mq: m, idx: 0 }; }
  const order = [0, 1, 2, 3];
  let lastErr;
  for (const i of order) {
    onTry && onTry(BROKERS[i].name);
    const m = new MQ(BROKERS[i]);
    try { await m.connect(6000); return { mq: m, idx: i }; } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('연결 실패');
}

if (typeof module !== 'undefined') module.exports = { MQ, BROKERS, CODE_ABC, TOPIC_BASE, brokerFor, makeCode, rid, connectAnyBroker };
