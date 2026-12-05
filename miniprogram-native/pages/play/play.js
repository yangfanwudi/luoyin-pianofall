// 落音小程序 · 横屏演奏台（自由弹奏 + 曲库 + 演奏判定）
const piano = require('../../lib/piano');
const audio = require('../../lib/audio');
const SONGS = require('../../data/songs');

const PERFECT_MS = 120;
const GOOD_MS = 260;
const MISS_MS = 340;
const LEAD_MS = 1500;

const S = {
  canvas: null,
  ctx: null,
  dpr: 1,
  W: 0,
  H: 0,
  layout: null,
  keyById: {},
  raf: 0,
  mode: 'free',
  song: null,
  playing: false,
  events: [],
  startTime: 0,
  score: 0,
  combo: 0,
  maxCombo: 0,
  perfect: 0,
  good: 0,
  miss: 0,
  pressed: {},
  touchKeys: {},
  lastHud: 0,
  finished: false
};

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function windowInfo() {
  try {
    if (wx.getWindowInfo) return wx.getWindowInfo();
  } catch (e) {}
  return wx.getSystemInfoSync();
}

Page({
  data: {
    mode: 'free',
    songTitle: '自由演奏',
    playing: false,
    score: 0,
    combo: 0,
    acc: 100,
    libraryOpen: false,
    settingsOpen: false,
    resultOpen: false,
    result: null,
    songs: [],
    keyword: '',
    level: 'all',
    favorites: [],
    noteSystem: 'scientific',
    noteSystemIndex: 1,
    volume: 70,
    a4: 440,
    safeRight: 12,
    safeTop: 8,
    audioOk: true,
    canvasError: false,
    noteSystems: ['小字组 c1', '科学音高 C4', 'Yamaha C3', '唱名 do']
  },

  onLoad() {
    const app = getApp();
    if (typeof wx.showShareMenu === 'function') {
      wx.showShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] });
    }
    const st = app.globalData.settings;
    const info = windowInfo();
    let safeRight = 12;
    try {
      const menu = wx.getMenuButtonBoundingClientRect();
      if (menu && menu.left) safeRight = Math.max(12, info.windowWidth - menu.left + 8);
    } catch (e) {}
    safeRight = Math.min(safeRight, Math.round(info.windowWidth * 0.36));

    audio.setVolume(st.volume);
    audio.setA4(st.a4);
    const systems = ['chinese', 'scientific', 'yamaha', 'solfege'];
    const sysIndex = Math.max(0, systems.indexOf(st.noteSystem));

    this.setData({
      noteSystem: st.noteSystem,
      noteSystemIndex: sysIndex,
      volume: st.volume,
      a4: st.a4,
      favorites: app.globalData.favorites.slice(),
      safeRight: safeRight,
      safeTop: info.safeArea ? Math.max(0, info.safeArea.top) : (info.statusBarHeight || 0),
      audioOk: audio.supported()
    });
    this.buildSongList();

    const pending = app.globalData.pendingSongId;
    if (pending) {
      app.globalData.pendingSongId = '';
      const song = SONGS.filter(function (s) { return s.id === pending; })[0];
      if (song) this.pendingSong = song;
    }
  },

  onReady() {
    this.initCanvas();
  },

  onShow() {
    if (this.pendingSong && S.layout) {
      const song = this.pendingSong;
      this.pendingSong = null;
      this.startPractice(song);
    }
  },

  onHide() {
    audio.stopAll();
    S.pressed = {};
    S.touchKeys = {};
  },

  onUnload() {
    this.stopLoop();
    audio.stopAll();
  },

  onShareAppMessage() {
    const title = S.song ? ('我在落音弹《' + S.song.title + '》，来试试') : '落音 · 零基础也能弹一首';
    return { title: title, path: '/pages/play/play' };
  },

  onShareTimeline() {
    return { title: '落音 · 手机上的钢琴练习台' };
  },

  /* ---------------- 画布 ---------------- */
  initCanvas(attempt) {
    const self = this;
    const n = attempt || 0;
    wx.createSelectorQuery()
      .select('#stage')
      .fields({ node: true, size: true })
      .exec(function (res) {
        if (!res || !res[0] || !res[0].node) {
          if (n < 30) {
            setTimeout(function () { self.initCanvas(n + 1); }, 120);
          } else {
            self.setData({ canvasError: true });
            wx.showToast({ title: '画布初始化失败，请重进页面', icon: 'none' });
          }
          return;
        }
        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        const info = windowInfo();
        const dpr = clamp(info.pixelRatio || 2, 1, 3);
        S.canvas = canvas;
        S.ctx = ctx;
        S.dpr = dpr;
        S.W = res[0].width;
        S.H = res[0].height;
        canvas.width = Math.round(S.W * dpr);
        canvas.height = Math.round(S.H * dpr);
        ctx.scale(dpr, dpr);
        self.rebuildLayout();
        self.startLoop();

        if (self.pendingSong) {
          const song = self.pendingSong;
          self.pendingSong = null;
          self.startPractice(song);
        }
      });
  },

  rebuildLayout() {
    const st = this.data;
    S.layout = piano.buildLayout(S.W, S.H, {
      noteSystem: st.noteSystem,
      hudHeight: 44
    });
    S.keyById = {};
    S.layout.keys.forEach(function (k) { S.keyById[k.noteId] = k; });
  },

  startLoop() {
    const self = this;
    if (!S.canvas) return;
    const raf = S.canvas.requestAnimationFrame
      ? function (fn) { return S.canvas.requestAnimationFrame(fn); }
      : function (fn) { return setTimeout(fn, 16); };
    const tick = function () {
      S.raf = raf(tick);
      self.render(Date.now());
    };
    S.raf = raf(tick);
  },

  stopLoop() {
    if (!S.raf) return;
    try {
      if (S.canvas && S.canvas.cancelAnimationFrame) S.canvas.cancelAnimationFrame(S.raf);
      else clearTimeout(S.raf);
    } catch (e) {}
    S.raf = 0;
  },

  render(now) {
    const ctx = S.ctx;
    const L = S.layout;
    if (!ctx || !L) return;
    ctx.clearRect(0, 0, S.W, S.H);

    if (S.playing) {
      this.stepJudge(now);
      this.drawNotes(ctx, now);
    }
    this.drawKeys(ctx);
    if (S.mode === 'practice') this.drawHitLine(ctx);
    if (S.playing && now < S.startTime) this.drawCountIn(ctx, now);

    if (S.playing && now - S.lastHud > 120) {
      S.lastHud = now;
      const total = S.perfect + S.good + S.miss;
      const acc = total ? Math.round((S.perfect + S.good * 0.6) / total * 100) : 100;
      this.setData({ score: S.score, combo: S.combo, acc: acc });
    }
  },

  drawKeys(ctx) {
    const L = S.layout;
    const st = this.data;
    const pressed = S.pressed;

    for (let i = 0; i < L.whiteKeys.length; i++) {
      const k = L.whiteKeys[i];
      const on = pressed[k.noteId] > 0;
      ctx.fillStyle = on ? '#f5a623' : '#f2f2f5';
      roundRect(ctx, k.x, k.y, k.w, k.h, 5);
      ctx.fill();
      if (on) {
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = on ? '#3a1c00' : 'rgba(30,30,40,0.45)';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      if (st.noteSystem !== 'solfege' || k.w > 26) {
        ctx.fillText(k.label, k.x + k.w / 2, k.y + k.h - 8);
      }
    }

    for (let j = 0; j < L.keys.length; j++) {
      const k = L.keys[j];
      if (!k.black) continue;
      const on = pressed[k.noteId] > 0;
      ctx.fillStyle = on ? '#c9540d' : '#181820';
      roundRect(ctx, k.x, k.y, k.w, k.h, 4);
      ctx.fill();
      ctx.fillStyle = on ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.42)';
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'center';
      if (k.w > 22) ctx.fillText(k.label, k.x + k.w / 2, k.y + k.h - 7);
    }
  },

  drawHitLine(ctx) {
    const L = S.layout;
    ctx.strokeStyle = 'rgba(245,175,25,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(L.padX, L.keyTop - 0.5);
    ctx.lineTo(S.W - L.padX, L.keyTop - 0.5);
    ctx.stroke();
  },

  drawNotes(ctx, now) {
    const L = S.layout;
    for (let i = 0; i < S.events.length; i++) {
      const ev = S.events[i];
      if (ev.judged) continue;
      const dt = ev.time - now;
      if (dt > LEAD_MS || dt < -MISS_MS) continue;
      const key = S.keyById[ev.noteId] || S.keyById[ev.note + ev.octave];
      if (!key) continue;
      const p = clamp(1 - dt / LEAD_MS, 0, 1.1);
      const y = L.laneTop + (L.keyTop - L.laneTop) * p;
      const w = Math.max(16, key.w * 0.8);
      const h = Math.min(30, w * 0.75);
      const x = key.x + key.w / 2 - w / 2;
      const top = Math.max(L.laneTop, y - h);
      ctx.fillStyle = 'rgba(245,175,25,0.95)';
      roundRect(ctx, x, top, w, h, 6);
      ctx.fill();
      ctx.fillStyle = 'rgba(40,16,0,0.9)';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(key.label, x + w / 2, top + h / 2);
    }
  },

  drawCountIn(ctx, now) {
    const left = Math.ceil((S.startTime - now) / 1000);
    ctx.fillStyle = 'rgba(245,175,25,0.9)';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(left > 0 ? String(left) : '开始', S.W / 2, (S.layout.laneTop + S.layout.keyTop) / 2);
  },

  /* ---------------- 触摸 ---------------- */
  onTouchStart(e) {
    audio.unlock();
    const touches = e.touches || [];
    for (let i = 0; i < touches.length; i++) {
      const t = touches[i];
      const id = (t.identifier != null) ? t.identifier : ('i' + i);
      const x = (typeof t.x === 'number') ? t.x : t.clientX;
      const y = (typeof t.y === 'number') ? t.y : t.clientY;
      const key = piano.hitTest(S.layout, x, y);
      if (key) this.pressKey(id, key);
    }
  },

  onTouchMove(e) {
    const touches = e.touches || [];
    for (let i = 0; i < touches.length; i++) {
      const t = touches[i];
      const id = (t.identifier != null) ? t.identifier : ('i' + i);
      const x = (typeof t.x === 'number') ? t.x : t.clientX;
      const y = (typeof t.y === 'number') ? t.y : t.clientY;
      const key = piano.hitTest(S.layout, x, y);
      if (key) this.pressKey(id, key);
      else this.releaseTouch(id);
    }
  },

  onTouchEnd(e) {
    const changed = e.changedTouches || [];
    for (let i = 0; i < changed.length; i++) {
      const t = changed[i];
      this.releaseTouch((t.identifier != null) ? t.identifier : ('i' + i));
    }
    const left = e.touches || [];
    if (!left.length) {
      // 兜底：没有记录到 identifier 时全部释放
      Object.keys(S.touchKeys).forEach(this.releaseTouch.bind(this));
    }
  },

  pressKey(touchId, key) {
    if (!key) return;
    if (!audio.supported() && !this.audioWarned) {
      this.audioWarned = true;
      wx.showToast({ title: '当前微信版本不支持实时音频', icon: 'none' });
    }
    if (S.touchKeys[touchId] === key.noteId) return;
    if (S.touchKeys[touchId]) this.releaseTouch(touchId);

    S.touchKeys[touchId] = key.noteId;
    S.pressed[key.noteId] = (S.pressed[key.noteId] || 0) + 1;
    audio.play(key.noteId, key.midi);
    if (S.playing) this.judgeKey(key.note, Date.now());
  },

  releaseTouch(touchId) {
    const noteId = S.touchKeys[touchId];
    if (!noteId) return;
    delete S.touchKeys[touchId];
    const n = (S.pressed[noteId] || 1) - 1;
    if (n <= 0) {
      delete S.pressed[noteId];
      audio.stop(noteId);
    } else {
      S.pressed[noteId] = n;
    }
  },

  /* ---------------- 判定 ---------------- */
  judgeKey(note, now) {
    if (!S.playing) return;
    let best = -1;
    let bestAbs = GOOD_MS + 1;
    for (let i = 0; i < S.events.length; i++) {
      const ev = S.events[i];
      if (ev.judged || ev.note !== note) continue;
      const d = Math.abs(now - ev.time);
      if (d <= GOOD_MS && d < bestAbs) {
        best = i;
        bestAbs = d;
      }
    }
    if (best < 0) return;
    const ev = S.events[best];
    const perfect = bestAbs <= PERFECT_MS;
    ev.judged = perfect ? 'perfect' : 'good';
    if (perfect) {
      S.perfect++;
      S.score += 100 + Math.min(50, S.combo * 2);
    } else {
      S.good++;
      S.score += 60;
    }
    S.combo++;
    S.maxCombo = Math.max(S.maxCombo, S.combo);
  },

  stepJudge(now) {
    let changed = false;
    for (let i = 0; i < S.events.length; i++) {
      const ev = S.events[i];
      if (ev.judged) continue;
      if (now - ev.time > MISS_MS) {
        ev.judged = 'miss';
        S.miss++;
        S.combo = 0;
        changed = true;
      }
    }
    if (changed && S.events.every(function (e) { return !!e.judged; })) this.finish();
    else if (!changed && now - S.startTime > 1000 && S.events.every(function (e) { return e.judged; })) this.finish();
  },

  finish() {
    if (!S.playing) return;
    S.playing = false;
    audio.stopAll();
    S.pressed = {};
    S.touchKeys = {};
    const total = S.perfect + S.good + S.miss;
    const acc = total ? Math.round((S.perfect + S.good * 0.6) / total * 100) : 0;
    const result = {
      title: S.song ? S.song.title : '',
      score: S.score,
      acc: acc,
      maxCombo: S.maxCombo,
      perfect: S.perfect,
      good: S.good,
      miss: S.miss
    };
    this.setData({ playing: false, resultOpen: true, result: result, combo: 0 });
  },

  /* ---------------- 模式 ---------------- */
  setModeFree() {
    this.stopPractice();
  },

  setModePractice() {
    if (S.playing) return;
    this.setData({ libraryOpen: true });
  },

  startPractice(song) {
    if (!song || !S.layout) {
      this.pendingSong = song || null;
      return;
    }
    this.stopPractice(true);
    const events = [];
    let beat = 0;
    for (let i = 0; i < song.notes.length; i++) {
      const n = song.notes[i];
      const dur = n[2] || 1;
      if (n[0]) {
        events.push({
          note: n[0],
          octave: n[1],
          noteId: n[0] + n[1],
          beat: beat,
          time: 0,
          judged: ''
        });
      }
      beat += dur;
    }
    if (!events.length) {
      wx.showToast({ title: '这首没有可练习的旋律', icon: 'none' });
      return;
    }
    const start = Date.now() + 1500;
    for (let k = 0; k < events.length; k++) {
      events[k].time = start + events[k].beat * song.tempo;
    }
    S.song = song;
    S.events = events;
    S.playing = true;
    S.startTime = start;
    S.score = 0;
    S.combo = 0;
    S.maxCombo = 0;
    S.perfect = 0;
    S.good = 0;
    S.miss = 0;
    S.pressed = {};
    S.touchKeys = {};
    S.mode = 'practice';

    this.setData({
      mode: 'practice',
      songTitle: song.title,
      playing: true,
      score: 0,
      combo: 0,
      acc: 100,
      libraryOpen: false,
      resultOpen: false
    });
  },

  stopPractice(silent) {
    S.playing = false;
    S.events = [];
    S.mode = 'free';
    S.song = null;
    audio.stopAll();
    S.pressed = {};
    S.touchKeys = {};
    if (!silent) {
      this.setData({
        mode: 'free',
        songTitle: '自由演奏',
        playing: false,
        resultOpen: false,
        combo: 0
      });
    }
  },

  exitPractice() {
    this.stopPractice();
  },

  /* ---------------- 曲库 / 设置 ---------------- */
  buildSongList() {
    const app = getApp();
    const fav = app.globalData.favorites;
    const list = SONGS.map(function (s) {
      return {
        id: s.id,
        title: s.title,
        composer: s.composer,
        difficulty: s.difficulty,
        category: s.category,
        duration: s.durationSec,
        fav: fav.indexOf(s.id) >= 0
      };
    });
    this.allSongs = list;
    this.applyFilter(list);
  },

  applyFilter(list) {
    const kw = (this.data.keyword || '').trim().toLowerCase();
    const level = this.data.level;
    const out = (list || this.allSongs || [])
      .filter(function (s) {
        if (level === 'fav') return s.fav;
        if (level === 'all') return true;
        return String(s.difficulty) === String(level);
      })
      .filter(function (s) {
        if (!kw) return true;
        return (s.title + ' ' + (s.composer || '')).toLowerCase().indexOf(kw) >= 0;
      })
      .map(function (s) {
        return Object.assign({}, s, {
          levelText: ['', '新手', '进阶', '高手'][s.difficulty] || '',
          durText: s.duration ? (Math.floor(s.duration / 60) + ':' + ('0' + Math.round(s.duration % 60)).slice(-2)) : ''
        });
      });
    this.setData({ songs: out });
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value }, () => this.applyFilter());
  },

  setLevel(e) {
    this.setData({ level: e.currentTarget.dataset.level }, () => this.applyFilter());
  },

  openLibrary() {
    this.setData({ libraryOpen: true, settingsOpen: false });
  },

  closeLibrary() {
    this.setData({ libraryOpen: false });
  },

  pickSong(e) {
    const id = e.currentTarget.dataset.id;
    const song = SONGS.filter(function (s) { return s.id === id; })[0];
    if (!song) return;
    if (!S.layout) {
      this.pendingSong = song;
      this.setData({ libraryOpen: false });
      return;
    }
    this.startPractice(song);
  },

  toggleFav(e) {
    e.stopPropagation();
    const id = e.currentTarget.dataset.id;
    const app = getApp();
    app.toggleFavorite(id);
    this.setData({ favorites: app.globalData.favorites.slice() });
    this.buildSongList();
  },

  openSettings() {
    this.setData({ settingsOpen: true, libraryOpen: false });
  },

  closeSettings() {
    this.setData({ settingsOpen: false });
  },

  noop() {},

  onNoteSystem(e) {
    const idx = Number(e.detail.value) || 0;
    const key = ['chinese', 'scientific', 'yamaha', 'solfege'][idx] || 'chinese';
    getApp().saveSettings({ noteSystem: key });
    this.setData({ noteSystem: key, noteSystemIndex: idx }, () => this.rebuildLayout());
  },

  onVolume(e) {
    const v = e.detail.value;
    getApp().saveSettings({ volume: v });
    audio.setVolume(v);
    this.setData({ volume: v });
  },

  onA4(e) {
    const v = e.detail.value;
    getApp().saveSettings({ a4: v });
    audio.setA4(v);
    this.setData({ a4: v });
  },

  closeResult() {
    this.setData({ resultOpen: false });
    this.stopPractice();
  },

  retryPractice() {
    const song = S.song;
    this.setData({ resultOpen: false });
    if (song) this.startPractice(song);
  }
});
