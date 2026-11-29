/* ===== 배경음악: 두뇌 서바이벌 예능풍 긴장감 음악을 실시간 합성 (음원 파일 없음) ===== */
const MUSIC = (() => {
  // D 단조. 진행: Dm – B♭ – Gm – A (화성단음계의 A로 긴장감)
  const D3 = 146.83;
  const f = (semi, base) => (base || D3) * Math.pow(2, semi / 12);
  const PROG = [
    { bass: 0, chord: [0, 3, 7] },     // Dm
    { bass: -4, chord: [-4, 0, 3] },   // B♭
    { bass: -7, chord: [-7, -4, 0] },  // Gm
    { bass: -5, chord: [-5, -1, 2] },  // A (C#)
  ];
  const FINAL = [
    { bass: 0, chord: [0, 4, 7] },     // D
    { bass: -4, chord: [-4, 0, 3] },   // B♭
    { bass: -2, chord: [-2, 2, 5] },   // C
    { bass: 0, chord: [0, 4, 7] },     // D
  ];
  // 레벨별 성격: 0 대기(신비) · 1 준비 · 2 힌트(긴장) · 3 추리(카운트다운) · 4 최종 결과
  const LV = [
    { bpm: 72 }, { bpm: 96 }, { bpm: 104 }, { bpm: 118 }, { bpm: 100 },
  ];

  function makeNoise(ctx) {
    const b = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  // 출력 체인: 음악 → 컴프레서 → 볼륨
  function makeBus(ctx, dest) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.2;
    const vol = ctx.createGain(); vol.gain.value = 0.5;
    comp.connect(vol); vol.connect(dest || ctx.destination);
    return { input: comp, vol, noise: makeNoise(ctx) };
  }

  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function osc(ctx, type, freq, t, stop) { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.start(t); o.stop(stop); return o; }

  function bass(ctx, bus, t, freq, dur, bright) {
    const o = osc(ctx, 'sawtooth', freq, t, t + dur + 0.05);
    const o2 = osc(ctx, 'square', freq / 2, t, t + dur + 0.05);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 6;
    lp.frequency.setValueAtTime(300 + bright * 900, t); lp.frequency.exponentialRampToValueAtTime(140, t + dur);
    const g = ctx.createGain(); env(g, t, 0.005, 0.22, dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(bus.input);
  }
  function pad(ctx, bus, t, freqs, dur, bright, vol) {
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1;
    lp.frequency.setValueAtTime(500 + bright * 1200, t);
    lp.frequency.linearRampToValueAtTime(700 + bright * 1800, t + dur * 0.6);
    lp.frequency.linearRampToValueAtTime(500 + bright * 1200, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol || 0.05, t + Math.min(0.6, dur * 0.3));
    g.gain.setValueAtTime(vol || 0.05, t + dur - 0.25); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.2);
    for (const fr of freqs) for (const det of [-7, 7]) {
      const o = osc(ctx, 'sawtooth', fr, t, t + dur + 0.3); o.detune.value = det; o.connect(lp);
    }
    lp.connect(g); g.connect(bus.input);
  }
  function pluck(ctx, bus, t, freq, vol) {
    const o = osc(ctx, 'triangle', freq, t, t + 0.3);
    const o2 = osc(ctx, 'square', freq * 2, t, t + 0.3);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq * 3; bp.Q.value = 1.2;
    const g = ctx.createGain(); env(g, t, 0.003, vol || 0.07, 0.22);
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    o.connect(g); o2.connect(g2); g2.connect(bp); bp.connect(g); g.connect(bus.input);
  }
  // 시계 초침: 공명 필터로 '똑-딱' 소리 (넓은 잡음 대신)
  function tick(ctx, bus, t, accent) {
    const s = ctx.createBufferSource(); s.buffer = bus.noise;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = accent ? 2300 : 3400; bp.Q.value = 14;
    const g = ctx.createGain(); env(g, t, 0.001, accent ? 0.55 : 0.35, 0.025);
    s.connect(bp); bp.connect(g); g.connect(bus.input); s.start(t, Math.random() * 0.5, 0.04);
  }
  function kick(ctx, bus, t, vol) {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
    const g = ctx.createGain(); env(g, t, 0.002, vol || 0.5, 0.28);
    o.connect(g); g.connect(bus.input); o.start(t); o.stop(t + 0.35);
  }
  function boom(ctx, bus, t, vol) {
    kick(ctx, bus, t, (vol || 1) * 0.9);
    const s = ctx.createBufferSource(); s.buffer = bus.noise; s.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(1800, t); lp.frequency.exponentialRampToValueAtTime(80, t + 1.6);
    const g = ctx.createGain(); env(g, t, 0.005, 0.25 * (vol || 1), 1.6);
    s.connect(lp); lp.connect(g); g.connect(bus.input); s.start(t); s.stop(t + 1.8);
  }
  function stab(ctx, bus, t, semis, vol, dur) {
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3;
    lp.frequency.setValueAtTime(3200, t); lp.frequency.exponentialRampToValueAtTime(500, t + (dur || 0.9));
    const g = ctx.createGain(); env(g, t, 0.01, vol || 0.09, dur || 0.9);
    for (const s of semis) for (const det of [-9, 0, 9]) { const o = osc(ctx, 'sawtooth', f(s), t, t + (dur || 0.9) + 0.1); o.detune.value = det; o.connect(lp); }
    lp.connect(g); g.connect(bus.input);
  }
  function riser(ctx, bus, t, dur, vol) {
    const s = ctx.createBufferSource(); s.buffer = bus.noise; s.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 4;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(6000, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.12, t + dur); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.05);
    s.connect(bp); bp.connect(g); g.connect(bus.input); s.start(t); s.stop(t + dur + 0.1);
  }

  // 16분음표 한 칸을 연주. step: 전체 칸 번호, lv: 레벨, u: 긴박도 0~1
  function step(ctx, bus, t, n, lv, u) {
    const prog = lv === 4 ? FINAL : PROG;
    const sp = 60 / bpmOf(lv, u) / 4;
    const bar = Math.floor(n / 16) % prog.length, s16 = n % 16;
    const ch = prog[bar];
    const bright = Math.min(1, lv * 0.22 + u * 0.4);
    if (s16 === 0) pad(ctx, bus, t, ch.chord.map(c => f(c)), sp * 16, bright, lv === 0 ? 0.035 : 0.045);
    if (lv === 0) {
      if (s16 === 0) bass(ctx, bus, t, f(ch.bass, 73.42), sp * 12, 0.1);
      if (s16 % 4 === 2 && Math.random() < 0.55) pluck(ctx, bus, t, f(ch.chord[Math.floor(Math.random() * 3)] + 24), 0.035);
      return;
    }
    // 베이스: 레벨1~2 8분, 레벨3 16분(옥타브 교차)
    if (lv >= 3) bass(ctx, bus, t, f(ch.bass + (s16 % 2 ? 12 : 0), 73.42), sp * 0.9, bright);
    else if (s16 % 2 === 0) bass(ctx, bus, t, f(ch.bass + (lv === 4 && s16 % 4 === 2 ? 12 : 0), 73.42), sp * 1.7, bright);
    // 시계 초침
    if (lv === 1 && s16 % 4 === 0) tick(ctx, bus, t, s16 === 0);
    if (lv === 2 && s16 % 2 === 0) tick(ctx, bus, t, s16 % 4 === 0);
    if (lv === 3) tick(ctx, bus, t, s16 % 4 === 0);
    // 아르페지오(스타카토 현)
    if (lv >= 2) {
      const pat = [0, 1, 2, 1, 0, 2, 1, 2];
      const k = pat[s16 % 8];
      const oct = (s16 >= 8 ? 24 : 12) + (lv === 3 && u > 0.5 ? 12 : 0);
      if (lv === 2 ? s16 % 2 === 0 : true) pluck(ctx, bus, t, f(ch.chord[k] + oct), lv === 3 ? 0.05 : 0.06);
    }
    // 심장 박동: 쿵-쿵
    if (lv === 3 && (s16 % 8 === 0 || s16 % 8 === 2)) kick(ctx, bus, t, s16 % 8 === 0 ? 0.55 : 0.35);
    if (lv === 4 && s16 % 4 === 0) kick(ctx, bus, t, 0.4);
    // 마디 끝 긴장 상승
    if (lv >= 2 && bar === prog.length - 1 && s16 === 8) riser(ctx, bus, t, sp * 8, lv === 3 ? 0.08 : 0.05);
  }
  function bpmOf(lv, u) { return LV[lv].bpm + (lv === 3 ? u * 26 : 0); }

  // 실시간 재생기
  function Player(getCtx) {
    let ctx = null, bus = null, timer = null, next = 0, n = 0, lv = 0, u = 0, on = false;
    const p = {
      get on() { return on; },
      get level() { return lv + (u ? '+' + u.toFixed(2) : ''); },
      start() {
        ctx = getCtx(); if (!ctx) return;
        if (!bus) bus = makeBus(ctx);
        if (ctx.state === 'suspended') ctx.resume();
        if (on) return; on = true;
        bus.vol.gain.cancelScheduledValues(ctx.currentTime);
        bus.vol.gain.setValueAtTime(0.0001, ctx.currentTime); bus.vol.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 1.2);
        next = ctx.currentTime + 0.1; n = 0;
        timer = setInterval(() => {
          while (next < ctx.currentTime + 0.15) { step(ctx, bus, next, n, lv, u); next += 60 / bpmOf(lv, u) / 4; n++; }
        }, 30);
      },
      stop() {
        if (!on) return; on = false; clearInterval(timer);
        if (ctx && bus) { bus.vol.gain.cancelScheduledValues(ctx.currentTime); bus.vol.gain.setValueAtTime(bus.vol.gain.value, ctx.currentTime); bus.vol.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.6); }
        setTimeout(() => { if (!on && bus) { bus.vol.gain.cancelScheduledValues(0); } }, 700);
      },
      set(level, urgency) {
        const L = Math.max(0, Math.min(4, level | 0)), U = Math.max(0, Math.min(1, urgency || 0));
        if (L !== lv) { lv = L; n = Math.ceil(n / 16) * 16; } // 레벨이 바뀌면 다음 마디부터 새 진행
        u = U;
      },
      sting(kind) {
        if (!on || !ctx) return;
        const t = ctx.currentTime + 0.02;
        if (kind === 'hit') { boom(ctx, bus, t, 0.9); stab(ctx, bus, t, [-12, 0, 3, 7], 0.08, 1.2); }
        else if (kind === 'ok') { boom(ctx, bus, t, 0.7); stab(ctx, bus, t, [0, 4, 7, 12], 0.08, 1.4); stab(ctx, bus, t + 0.18, [5, 9, 12, 17], 0.07, 1.6); }
        else if (kind === 'no') { boom(ctx, bus, t, 0.8); stab(ctx, bus, t, [-12, -11, 0, 1], 0.07, 1.6); }
        else if (kind === 'reveal') { riser(ctx, bus, t, 0.9, 0.12); boom(ctx, bus, t + 0.9, 1); stab(ctx, bus, t + 0.9, [-12, 0, 3, 7, 10], 0.09, 2.2); }
      },
    };
    return p;
  }

  // 미리듣기용: 오프라인 컨텍스트에 타임라인 [[초, 레벨, 긴박도, 스팅]] 을 그대로 렌더
  function renderTimeline(ctx, timeline, total) {
    const bus = makeBus(ctx); bus.vol.gain.value = 0.5;
    let t = 0, n = 0, seg = 0;
    while (t < total) {
      while (seg + 1 < timeline.length && timeline[seg + 1][0] <= t) {
        seg++;
        const sting = timeline[seg][3];
        if (sting) {
          const tt = t + 0.02;
          if (sting === 'hit') { boom(ctx, bus, tt, 0.9); stab(ctx, bus, tt, [-12, 0, 3, 7], 0.08, 1.2); }
          if (sting === 'reveal') { riser(ctx, bus, tt, 0.9, 0.12); boom(ctx, bus, tt + 0.9, 1); stab(ctx, bus, tt + 0.9, [-12, 0, 3, 7, 10], 0.09, 2.2); }
          if (sting === 'ok') { boom(ctx, bus, tt, 0.7); stab(ctx, bus, tt, [0, 4, 7, 12], 0.08, 1.4); stab(ctx, bus, tt + 0.18, [5, 9, 12, 17], 0.07, 1.6); }
        }
        if (timeline[seg][1] !== timeline[seg - 1][1]) n = Math.ceil(n / 16) * 16;
      }
      const [, lv, u] = timeline[seg];
      if (lv >= 0) step(ctx, bus, t, n, lv, u || 0);
      t += 60 / bpmOf(Math.max(0, lv), u || 0) / 4; n++;
    }
  }

  return { Player, renderTimeline };
})();
