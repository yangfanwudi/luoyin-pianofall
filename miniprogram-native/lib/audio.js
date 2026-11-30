// 落音小程序 · WebAudioContext 合成器
// 只用小程序基础库 2.19+ 的 wx.createWebAudioContext()，不加载任何音频文件。
const piano = require('./piano');

const state = {
  ctx: null,
  master: null,
  voices: {},      // noteId -> { out, oscs }
  volume: 0.7,
  a4: 440,
  supported: typeof wx !== 'undefined' && typeof wx.createWebAudioContext === 'function',
  failed: false
};

function paramSet(param, value, time) {
  if (!param) return;
  try {
    if (param.setValueAtTime) { param.setValueAtTime(value, time); return; }
  } catch (e) {}
  try { param.value = value; } catch (e2) {}
}

function paramRamp(param, value, time) {
  if (!param) return;
  try {
    if (param.linearRampToValueAtTime) { param.linearRampToValueAtTime(value, time); return; }
  } catch (e) {}
  paramSet(param, value, time);
}

function ensure() {
  if (!state.supported || state.failed) return null;
  if (!state.ctx) {
    try {
      state.ctx = wx.createWebAudioContext();
      state.master = state.ctx.createGain();
      state.master.gain.value = 0.9 * state.volume;
      state.master.connect(state.ctx.destination);
    } catch (e) {
      state.failed = true;
      console.error('[luoyin] WebAudioContext init failed', e);
      return null;
    }
  }
  try {
    if (state.ctx.state === 'suspended' && state.ctx.resume) state.ctx.resume();
  } catch (e) {}
  return state.ctx;
}

function unlock() {
  return !!ensure();
}

function setVolume(percent) {
  state.volume = Math.max(0, Math.min(1, (percent == null ? 70 : percent) / 100));
  if (state.master) {
    try { state.master.gain.value = 0.9 * state.volume; } catch (e) {}
  }
}

function setA4(hz) {
  state.a4 = hz || 440;
}

function play(noteId, midi) {
  const ctx = ensure();
  if (!ctx) return false;
  if (state.voices[noteId]) stop(noteId);

  const now = ctx.currentTime;
  const out = ctx.createGain();
  const level = 0.22;
  paramSet(out.gain, 0.0001, now);
  paramRamp(out.gain, level, now + 0.012);
  paramRamp(out.gain, level * 0.38, now + 0.16);
  paramRamp(out.gain, 0.0001, now + 1.6);
  try { out.connect(state.master); } catch (e) { return false; }

  const freq = piano.freqOf(midi, state.a4);
  const partials = [[1, 1], [2, 0.34], [3, 0.14]];
  const oscs = [];
  for (let i = 0; i < partials.length; i++) {
    const h = partials[i][0];
    const g = partials[i][1];
    try {
      const osc = ctx.createOscillator();
      osc.type = h === 1 ? 'triangle' : 'sine';
      if (osc.frequency) osc.frequency.value = freq * h;
      const pg = ctx.createGain();
      pg.gain.value = g;
      osc.connect(pg);
      pg.connect(out);
      osc.start(now);
      osc.stop(now + 1.7);
      oscs.push(osc);
    } catch (e) {}
  }
  state.voices[noteId] = { out: out, oscs: oscs };
  return true;
}

function stop(noteId) {
  const v = state.voices[noteId];
  if (!v) return;
  delete state.voices[noteId];
  const ctx = state.ctx;
  if (!ctx) return;
  const now = ctx.currentTime;
  try {
    paramRamp(v.out.gain, 0.0001, now + 0.06);
    v.oscs.forEach(function (osc) {
      try { osc.stop(now + 0.14); } catch (e) {}
    });
  } catch (e) {}
}

function stopAll() {
  Object.keys(state.voices).forEach(stop);
}

module.exports = {
  state: state,
  supported: function () { return state.supported && !state.failed; },
  unlock: unlock,
  play: play,
  stop: stop,
  stopAll: stopAll,
  setVolume: setVolume,
  setA4: setA4
};
