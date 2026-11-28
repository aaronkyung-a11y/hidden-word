/* ===== 히든 워드 엔진 (데이터·유사도·룰·AI) ===== */
const DIM = 300;
const POOL_EXCLUDE = new Set(['가지', '기사', '기타', '경기', '위장', '정원', '광대']);
const PCT_X_IDX = { 6: 1, 12: 2, 20: 3 };

function makeData(meta, wordsTxt, vecBuf, anchBuf) {
  const words = wordsTxt.split('\n');
  const N = words.length;
  const idx = new Map();
  words.forEach((w, i) => idx.set(w, i));
  const V = new Int8Array(vecBuf);
  const dim = meta.dim || DIM;
  const norm = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let s = 0; const o = i * dim;
    for (let k = 0; k < dim; k++) { const v = V[o + k]; s += v * v; }
    norm[i] = Math.sqrt(s) || 1;
  }
  const A16 = new Int16Array(anchBuf);
  const A = new Float32Array(A16.length);
  for (let i = 0; i < A16.length; i++) A[i] = A16[i] / 10000;
  const pool = meta.pool.filter(i => words[i].length >= 2 && !POOL_EXCLUDE.has(words[i]));
  const candSet = new Set([...pool, ...meta.common]);
  const cand = Int32Array.from([...candSet]);
  return { N, dim, words, idx, V, norm, A, pool, common: meta.common, cand, poolSet: new Set(pool) };
}

function cosIJ(D, i, j) {
  const V = D.V, dim = D.dim, a = i * dim, b = j * dim;
  let s = 0;
  for (let k = 0; k < dim; k += 4) {
    s += V[a + k] * V[b + k] + V[a + k + 1] * V[b + k + 1] + V[a + k + 2] * V[b + k + 2] + V[a + k + 3] * V[b + k + 3];
  }
  return s / (D.norm[i] * D.norm[j]);
}

function cosAll(D, h) {
  const out = new Float32Array(D.N);
  for (let j = 0; j < D.N; j++) out[j] = cosIJ(D, h, j);
  return out;
}

// cos -> 표시 유사도(%) : 정답 단어마다 순위 기준점으로 보정
function pctFromCos(D, h, s, K, hitPct) {
  const A = D.A, o = h * 8;
  const xs = [A[o + 7], A[o + 6], A[o + 5], A[o + 4], A[o + PCT_X_IDX[K || 12]], A[o + 0], 1.0];
  const ys = [0, 12, 50, 75, 95, 99, 100];
  let p;
  if (s <= xs[0]) p = 0;
  else {
    p = 100;
    for (let k = 0; k < 6; k++) {
      if (s <= xs[k + 1]) {
        const d = xs[k + 1] - xs[k];
        p = ys[k] + (ys[k + 1] - ys[k]) * (d > 1e-9 ? (s - xs[k]) / d : 1);
        break;
      }
    }
  }
  const H = hitPct || 95;
  const hit = H >= 95 ? s >= xs[4] - 6e-5 : p >= H;
  p = hit ? Math.max(p, H) : Math.min(p, H - 0.1);
  return { p: Math.round(p * 10) / 10, hit };
}

function simPct(D, h, w, K, hitPct) {
  if (h === w) return { p: 100, hit: true };
  return pctFromCos(D, h, cosIJ(D, h, w), K, hitPct);
}

// 히든 워드가 그대로 들어간 합성어(경찰→경찰관)는 힌트·공개 단어로 쓰지 않는다
function containsWord(D, h, w) { const H = D.words[h]; return w !== h && H.length >= 2 && D.words[w].includes(H); }

function rankOrder(D, h) {
  const s = cosAll(D, h);
  const ord = Array.from({ length: D.N }, (_, i) => i);
  ord.sort((a, b) => s[b] - s[a]);
  return { s, ord: ord.filter(i => i !== h && !containsWord(D, h, i)) };
}

/* ---------- 난수 ---------- */
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function gauss(rng) { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function rint(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }

/* ---------- AI ---------- */
const AI_LV = {
  easy: { name: '쉬움', noise: 9, frac: 0.24, decoy: [1, 3], decoyRange: [78, 94], failP: 0.10, pieceP: 0.3 },
  normal: { name: '보통', noise: 6, frac: 0.42, decoy: [2, 4], decoyRange: [68, 92], failP: 0.0, pieceP: 0.6 },
  hard: { name: '어려움', noise: 4, frac: 0.62, decoy: [3, 5], decoyRange: [55, 88], failP: 0.0, pieceP: 0.9 },
};

// AI 출제자: 이번 힌트 차수에 낼 힌트 목록을 만든다
function aiPlanHints(D, h, usedSet, level, rng, K, cache, hitPct) {
  const L = AI_LV[level] || AI_LV.normal;
  if (!cache.rank) cache.rank = rankOrder(D, h);
  const { s, ord } = cache.rank;
  const Kn = K || 12;
  const hitCands = [];
  for (let r = 0; r < Math.min(ord.length, 300); r++) {
    const i = ord[r];
    if (!pctFromCos(D, h, s[i], Kn, hitPct).hit) break;
    if (!usedSet.has(i)) hitCands.push(i);
  }
  const top30 = ord.slice(0, 30);
  const cent = new Map();
  for (const n of hitCands) {
    let t = 0, c = 0;
    for (const m of top30) { if (m === n) continue; t += cosIJ(D, n, m); c++; }
    cent.set(n, t / Math.max(c, 1));
  }
  hitCands.sort((a, b) => cent.get(a) - cent.get(b)); // 앞쪽일수록 엉뚱한 뜻(헷갈리는 힌트)
  let hit = null;
  if (hitCands.length) {
    const n = hitCands.length;
    if (level === 'hard') hit = hitCands[Math.min(n - 1, rint(rng, 0, Math.min(1, n - 1)))];
    else if (level === 'easy') hit = hitCands[Math.max(0, n - 1 - rint(rng, 0, Math.min(2, n - 1)))];
    else hit = hitCands[rint(rng, Math.floor(n * 0.25), Math.max(Math.floor(n * 0.25), Math.floor(n * 0.75) - 1))];
  }
  const fail = rng() < L.failP || hit == null;
  const nDecoy = fail ? 10 : rint(rng, L.decoy[0], L.decoy[1]);
  const hi = Math.min(L.decoyRange[1], (hitPct || 95) - 2), lo = Math.min(L.decoyRange[0], hi - 18);
  // 미끼 힌트 후보: 흔한 단어 중 유사도 범위에 드는 것
  const pool = [];
  for (const j of D.common) {
    if (j === h || usedSet.has(j) || j === hit || containsWord(D, h, j)) continue;
    const r = pctFromCos(D, h, s[j], Kn, hitPct);
    if (!r.hit && r.p >= lo && r.p <= hi) pool.push(j);
  }
  let decoys;
  if (level === 'hard' && hit != null) {
    // 정답보다 '힌트 단어'에 가까운 미끼로 헷갈리게
    const scored = pool.map(j => [j, cosIJ(D, j, hit) - s[j] * 0.6 + rng() * 0.05]);
    scored.sort((a, b) => b[1] - a[1]);
    decoys = shuffle(scored.slice(0, 40).map(x => x[0]), rng).slice(0, nDecoy);
  } else {
    decoys = shuffle(pool, rng).slice(0, nDecoy);
  }
  decoys.sort((a, b) => s[a] - s[b]); // 먼 단어부터 점점 가깝게
  const list = decoys.slice();
  if (!fail && hit != null) list.push(hit);
  return list;
}

// AI 추리: 공개된 힌트·유사도에 가장 잘 맞는 단어를 찾는다
function aiGuess(D, obs, exclude, level, rng, K, cosCache, fracMul, hitPct) {
  const L = AI_LV[level] || AI_LV.normal;
  const frac = L.frac * (fracMul || 1);
  const noisy = obs.map(o => ({ w: o.w, hit: o.hit, p: Math.max(0, Math.min(100, o.p + gauss(rng) * L.noise)) }));
  const cand = D.cand;
  const cols = noisy.map(o => {
    let c = cosCache.get(o.w);
    if (!c) {
      c = new Float32Array(cand.length);
      for (let k = 0; k < cand.length; k++) c[k] = cosIJ(D, cand[k], o.w);
      cosCache.set(o.w, c);
    }
    return c;
  });
  let b1 = -1, e1 = Infinity, b2 = -1, e2 = Infinity;
  for (let k = 0; k < cand.length; k++) {
    const c = cand[k];
    if (exclude.has(c)) continue;
    if (rng() > frac) continue;
    let err = 0;
    for (let q = 0; q < noisy.length; q++) {
      const r = pctFromCos(D, c, cols[q][k], K, hitPct);
      const d = r.p - noisy[q].p;
      err += d * d;
      if (noisy[q].hit && !r.hit) err += 150;
    }
    if (D.poolSet.has(c)) err *= 0.92;
    if (err < e1) { b2 = b1; e2 = e1; b1 = c; e1 = err; }
    else if (err < e2) { b2 = c; e2 = err; }
  }
  return { best: b1, second: b2, e1, e2 };
}

/* ---------- 게임 ---------- */
const DEFAULT_SETTINGS = { hintTime: 180, guessTime: 120, pieces: 2, topK: 12, hitPct: 95, maxHints: 10, phases: 3, autoNext: 0, aiLevel: 'normal' };
const AI_NAMES = ['알파', '베타', '감마', '델타', '오메가', '시그마', '제타'];

class Game {
  constructor(D, opts) {
    this.D = D;
    this.now = opts.now || (() => Date.now());
    this.rng = opts.rng || Math.random;
    this.onChange = opts.onChange || (() => {});
    this.cache = {}; // 비직렬화 캐시
    if (opts.restore) { Object.assign(this, { s: opts.restore.s, priv: opts.restore.priv, x: opts.restore.x }); return; }
    const st = Object.assign({}, DEFAULT_SETTINGS, opts.settings || {});
    this.s = {
      seq: 0, phase: 'envelope', round: 1, order: [], turn: 0, setter: null, hp: 1,
      hints: [], phaseHints: 0, deadline: 0, submitted: {}, reveal: null, wrong: [], history: [],
      players: [], envelopes: [], log: [], settings: st, final: null,
    };
    this.priv = {};
    this.x = { envWords: [], aiAt: {}, aiPlan: null };
    for (const p of opts.players) this._addPlayer(p);
    this._makeEnvelopes();
    this._log('게임 시작 — 봉투를 고르세요');
    this._scheduleAI();
  }
  snapshot() { return JSON.parse(JSON.stringify({ s: this.s, priv: this.priv, x: this.x })); }

  _addPlayer(p) {
    this.s.players.push({ id: p.id, name: p.name, kind: p.kind || 'human', level: p.level || null, score: 0, pieces: this.s.settings.pieces, env: false, chosen: false });
    this.priv[p.id] = { env: null, words: [], hidden: {}, pieceUsedTurn: false, guess: null };
  }
  player(id) { return this.s.players.find(p => p.id === id); }
  _log(t) { this.s.log.push(t); if (this.s.log.length > 40) this.s.log.shift(); }
  _changed() { this.s.seq++; this.onChange(); }
  word(i) { return this.D.words[i]; }

  _makeEnvelopes() {
    const n = Math.min(10, Math.max(4, this.s.players.length + 2));
    const pool = shuffle(this.D.pool, this.rng);
    this.x.envWords = [];
    this.s.envelopes = [];
    for (let e = 0; e < n; e++) {
      this.x.envWords.push(pool.slice(e * 5, e * 5 + 5));
      this.s.envelopes.push({ id: e, by: null });
    }
  }

  guessers() { return this.s.players.filter(p => p.id !== this.s.setter); }

  act(pid, a) {
    const s = this.s, P = this.priv[pid], me = this.player(pid);
    if (!me || !P) return { ok: false, msg: '참가자가 아니에요' };
    const D = this.D;
    switch (a.t) {
      case 'pick': {
        if (s.phase !== 'envelope') return { ok: false, msg: '지금은 봉투를 고를 때가 아니에요' };
        if (P.env != null) return { ok: false, msg: '이미 봉투를 골랐어요' };
        const env = s.envelopes.find(e => e.id === a.env);
        if (!env || env.by) return { ok: false, msg: '이미 다른 사람이 가져간 봉투예요' };
        env.by = pid; P.env = env.id; P.words = this.x.envWords[env.id].slice(); me.env = true;
        this._log(`${me.name} 님이 ${env.id + 1}번 봉투를 골랐어요`);
        this._afterPick();
        this._changed();
        return { ok: true };
      }
      case 'choose': {
        if (s.phase !== 'choose') return { ok: false, msg: '지금은 히든 워드를 고를 때가 아니에요' };
        const w = typeof a.word === 'number' ? a.word : D.idx.get(a.word);
        if (!P.words.includes(w)) return { ok: false, msg: '내 봉투에 있는 단어만 고를 수 있어요' };
        if (s.round === 2 && P.hidden[1] === w) return { ok: false, msg: '1라운드에 쓴 단어예요' };
        P.hidden[s.round] = w; me.chosen = true;
        this._afterChoose();
        this._changed();
        return { ok: true };
      }
      case 'hint': {
        if (s.phase !== 'hint' || s.setter !== pid) return { ok: false, msg: '지금은 힌트를 낼 차례가 아니에요' };
        const w = D.idx.get(String(a.word || '').trim());
        if (w == null) return { ok: false, msg: '사전에 없는 단어예요 (명사만, 띄어쓰기 없이)' };
        const h = P.hidden[s.round];
        if (w === h) return { ok: false, msg: '히든 워드는 힌트로 쓸 수 없어요' };
        if (containsWord(D, h, w)) return { ok: false, msg: '히든 워드가 들어간 단어는 힌트로 쓸 수 없어요' };
        if (s.hints.some(x => x.w === w)) return { ok: false, msg: '이미 나온 단어예요' };
        const r = simPct(D, h, w, s.settings.topK, s.settings.hitPct);
        s.hints.push({ w, p: r.p, hit: r.hit, hp: s.hp, k: 'h' });
        s.phaseHints++;
        if (r.hit) { this._log(`★ ${me.name}: ${D.words[w]} ${r.p}% — ${s.settings.hitPct || 95}% 돌파, 힌트 종료`); this._endHintPhase(true); }
        else if (s.phaseHints >= s.settings.maxHints) this._endHintPhase(false);
        this._changed();
        return { ok: true, r };
      }
      case 'giveup': {
        if (s.phase !== 'hint' || (s.setter !== pid && !a.force)) return { ok: false, msg: '지금은 할 수 없어요' };
        this._endHintPhase(false);
        this._changed();
        return { ok: true };
      }
      case 'guess': {
        if (s.phase !== 'guess') return { ok: false, msg: '지금은 추리 시간이 아니에요' };
        if (pid === s.setter) return { ok: false, msg: '출제자는 추리할 수 없어요' };
        if (s.submitted[pid]) return { ok: false, msg: '이미 제출했어요' };
        let ws = (a.words || []).map(x => typeof x === 'number' ? x : D.idx.get(String(x || '').trim())).filter(x => x != null);
        ws = [...new Set(ws)].slice(0, 2);
        if (!ws.length && !a.pass) return { ok: false, msg: '사전에 있는 단어를 적어 주세요' };
        if (ws.length === 2) {
          if (me.pieces <= 0 || P.pieceUsedTurn) ws = ws.slice(0, 1);
          else { me.pieces--; P.pieceUsedTurn = true; }
        }
        P.guess = ws; s.submitted[pid] = true;
        if (this.guessers().every(g => s.submitted[g.id])) this._resolve();
        this._changed();
        return { ok: true };
      }
      case 'next': {
        if (s.phase === 'order') { this._startTurn(0); this._changed(); return { ok: true }; }
        if (s.phase === 'reveal') { this._next(); this._changed(); return { ok: true }; }
        return { ok: false, msg: '' };
      }
      case 'force': {
        if (s.phase === 'hint') this._endHintPhase(false);
        else if (s.phase === 'guess') this._resolve();
        else if (s.phase === 'envelope') this._autoPickAll();
        else if (s.phase === 'choose') this._autoChooseAll();
        this._changed();
        return { ok: true };
      }
    }
    return { ok: false, msg: '알 수 없는 동작' };
  }

  _afterPick() {
    const s = this.s;
    const humansDone = s.players.filter(p => p.kind !== 'ai').every(p => p.env);
    if (humansDone) this._scheduleAI();
    if (s.players.every(p => p.env)) {
      s.phase = 'choose'; s.deadline = 0;
      s.players.forEach(p => { p.chosen = false; });
      this._log('봉투 공개 — 1라운드 히든 워드를 고르세요');
      this._scheduleAI();
    }
  }
  _autoPickAll() {
    for (const p of this.s.players) {
      if (p.env) continue;
      const free = this.s.envelopes.filter(e => !e.by);
      const e = free[Math.floor(this.rng() * free.length)];
      e.by = p.id; const P = this.priv[p.id]; P.env = e.id; P.words = this.x.envWords[e.id].slice(); p.env = true;
    }
    this._afterPick();
  }
  _autoChooseAll() {
    for (const p of this.s.players) {
      if (p.chosen) continue;
      const P = this.priv[p.id];
      const left = P.words.filter(w => w !== P.hidden[1]);
      P.hidden[this.s.round] = left[Math.floor(this.rng() * left.length)]; p.chosen = true;
    }
    this._afterChoose();
  }
  _afterChoose() {
    const s = this.s;
    if (!s.players.every(p => p.chosen)) return;
    if (s.round === 1) {
      s.order = shuffle(s.players.map(p => p.id), this.rng);
      s.phase = 'order'; s.deadline = s.settings.autoNext ? this.now() + 6000 : 0;
      this._log('출제 순서 추첨 완료');
    } else {
      this._log('2라운드 시작 — 모든 승점 2배');
      this._startTurn(0);
    }
  }

  _startTurn(t) {
    const s = this.s;
    s.turn = t; s.setter = s.order[t]; s.hp = 1; s.hints = []; s.reveal = null; s.wrong = []; s.history = [];
    for (const id in this.priv) { this.priv[id].pieceUsedTurn = false; this.priv[id].guess = null; }
    this.cache = {};
    this._log(`${s.round}라운드 ${t + 1}번째 출제자: ${this.player(s.setter).name}`);
    this._startHintPhase();
  }
  _startHintPhase() {
    const s = this.s;
    s.phase = 'hint'; s.phaseHints = 0; s.submitted = {};
    s.deadline = s.settings.hintTime ? this.now() + s.settings.hintTime * 1000 : 0;
    this.x.aiPlan = null;
    this._scheduleAI();
  }
  _endHintPhase(hit) {
    const s = this.s, D = this.D;
    if (!hit) {
      const h = this.priv[s.setter].hidden[s.round];
      if (!this.cache.rank) this.cache.rank = rankOrder(D, h);
      const used = new Set(s.hints.map(x => x.w));
      const near = this.cache.rank.ord.find(i => !used.has(i));
      const r = simPct(D, h, near, s.settings.topK, s.settings.hitPct);
      s.hints.push({ w: near, p: r.p, hit: true, hp: s.hp, k: 'n' });
      this._log(`${s.settings.hitPct || 95}% 힌트가 없어 AI가 가장 비슷한 단어 '${D.words[near]}'를 공개했어요`);
    }
    s.phase = 'guess'; s.submitted = {};
    for (const id in this.priv) this.priv[id].guess = null;
    s.deadline = s.settings.guessTime ? this.now() + s.settings.guessTime * 1000 : 0;
    this._scheduleAI();
  }
  _resolve() {
    const s = this.s, D = this.D;
    const h = this.priv[s.setter].hidden[s.round];
    const mult = s.round === 2 ? 2 : 1;
    const guesses = [], correct = [], gain = {};
    for (const g of this.guessers()) {
      const ws = this.priv[g.id].guess || [];
      const ok = ws.map(w => w === h);
      guesses.push({ pid: g.id, words: ws, ok, sub: !!s.submitted[g.id] });
      if (ok.some(Boolean)) correct.push(g.id);
      ws.forEach(w => { if (w !== h && !s.wrong.includes(w)) s.wrong.push(w); });
    }
    let turnOver;
    if (correct.length) {
      for (const id of correct) { this.player(id).score += mult; gain[id] = mult; }
      turnOver = true;
      this._log(`정답! ${correct.map(id => this.player(id).name).join(', ')} +${mult}점`);
    } else {
      const g = s.hp * mult;
      this.player(s.setter).score += g; gain[s.setter] = g;
      turnOver = s.hp >= s.settings.phases;
      this._log(`아무도 못 맞힘 — 출제자 ${this.player(s.setter).name} +${g}점`);
    }
    s.reveal = { guesses, correct, gain, turnOver, hidden: turnOver ? h : null, hp: s.hp };
    s.history.push(s.reveal);
    s.phase = 'reveal';
    s.deadline = s.settings.autoNext ? this.now() + s.settings.autoNext * 1000 : 0;
  }
  _next() {
    const s = this.s;
    if (!s.reveal.turnOver) { s.hp++; s.reveal = null; this._startHintPhase(); return; }
    if (s.turn + 1 < s.order.length) { this._startTurn(s.turn + 1); return; }
    if (s.round === 1) {
      s.round = 2; s.phase = 'choose'; s.reveal = null; s.hints = []; s.history = []; s.setter = null; s.deadline = 0;
      s.players.forEach(p => { p.chosen = false; });
      this._log('1라운드 종료 — 남은 4개 중 2라운드 히든 워드를 고르세요');
      this._scheduleAI();
      return;
    }
    this._finish();
  }
  _finish() {
    const s = this.s;
    const ranked = s.players.slice().sort((a, b) => b.score - a.score);
    let rank = 0, prev = null;
    s.final = ranked.map((p, i) => { if (p.score !== prev) { rank = i + 1; prev = p.score; } return { pid: p.id, score: p.score, rank, words: [this.priv[p.id].hidden[1], this.priv[p.id].hidden[2]] }; });
    s.phase = 'final'; s.deadline = 0; s.setter = null;
    this._log('게임 종료');
  }

  _scheduleAI() {
    const s = this.s, now = this.now(), rng = this.rng;
    const at = this.x.aiAt, f = s.settings.aiSpeed || 1;
    const R = (a, b) => Math.round(rint(rng, a, b) * f);
    for (const p of s.players) {
      if (p.kind !== 'ai') continue;
      if (s.phase === 'envelope' && !p.env && s.players.filter(q => q.kind !== 'ai').every(q => q.env)) at[p.id] = now + R(400, 1400);
      else if (s.phase === 'choose' && !p.chosen) at[p.id] = now + R(500, 1500);
      else if (s.phase === 'guess' && p.id !== s.setter) at[p.id] = now + R(1800, 5500);
      else if (s.phase === 'hint' && p.id === s.setter) at[p.id] = now + R(1800, 3000);
      else delete at[p.id];
    }
  }

  tick() {
    const s = this.s, now = this.now();
    let changed = false;
    if (s.deadline && now >= s.deadline) {
      s.deadline = 0;
      if (s.phase === 'hint') { this._log('힌트 제한시간 종료'); this._endHintPhase(false); }
      else if (s.phase === 'guess') { this._log('추리 제한시간 종료'); this._resolve(); }
      else if (s.phase === 'reveal') this._next();
      else if (s.phase === 'order') this._startTurn(0);
      changed = true;
    }
    for (const id of Object.keys(this.x.aiAt)) {
      const t = this.x.aiAt[id];
      if (t == null || now < t) continue;
      delete this.x.aiAt[id];
      if (this._aiStep(id)) changed = true;
    }
    if (changed) this._changed();
  }

  _aiStep(id) {
    const s = this.s, D = this.D, p = this.player(id), P = this.priv[id], rng = this.rng;
    const lv = p.level || s.settings.aiLevel;
    if (s.phase === 'envelope' && !p.env) {
      const free = s.envelopes.filter(e => !e.by);
      if (!free.length) return false;
      this.act(id, { t: 'pick', env: free[Math.floor(rng() * free.length)].id });
      return true;
    }
    if (s.phase === 'choose' && !p.chosen) {
      const left = P.words.filter(w => w !== P.hidden[1]);
      this.act(id, { t: 'choose', word: left[Math.floor(rng() * left.length)] });
      return true;
    }
    if (s.phase === 'hint' && s.setter === id) {
      if (!this.x.aiPlan) {
        const used = new Set(s.hints.map(x => x.w));
        this.x.aiPlan = aiPlanHints(D, P.hidden[s.round], used, lv, rng, s.settings.topK, this.cache, s.settings.hitPct);
      }
      const w = this.x.aiPlan.shift();
      if (w == null) { this.act(id, { t: 'giveup' }); return true; }
      this.act(id, { t: 'hint', word: D.words[w] });
      if (s.phase === 'hint') this.x.aiAt[id] = this.now() + Math.round(rint(rng, 1300, 2800) * (s.settings.aiSpeed || 1));
      return true;
    }
    if (s.phase === 'guess' && s.setter !== id && !s.submitted[id]) {
      const ex = new Set([...s.hints.map(x => x.w), ...s.wrong]);
      if (!this.cache.cos) this.cache.cos = new Map();
      const nAI = this.guessers().filter(q => q.kind === 'ai').length;
      const g = aiGuess(D, s.hints, ex, lv, rng, s.settings.topK, this.cache.cos, 1.5 / (1 + 0.5 * nAI), s.settings.hitPct);
      const L = AI_LV[lv] || AI_LV.normal;
      const words = [g.best];
      const close = g.second >= 0 && g.e2 < g.e1 * 1.5 + 20;
      if (p.pieces > 0 && !P.pieceUsedTurn && close && rng() < L.pieceP * (s.round === 2 ? 1 : 0.6)) words.push(g.second);
      this.act(id, { t: 'guess', words: words.filter(w => w >= 0) });
      return true;
    }
    return false;
  }

  // 화면용: 특정 플레이어에게 보여줄 비공개 정보
  privFor(pid) {
    const P = this.priv[pid]; if (!P) return null;
    return { words: P.words, hidden: P.hidden, pieceUsedTurn: P.pieceUsedTurn, guess: P.guess, env: P.env };
  }
}

if (typeof module !== 'undefined') module.exports = { containsWord, makeData, cosIJ, simPct, pctFromCos, rankOrder, aiPlanHints, aiGuess, Game, mulberry, shuffle, AI_LV, AI_NAMES, DEFAULT_SETTINGS };
