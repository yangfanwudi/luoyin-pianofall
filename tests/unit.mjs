import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

function loadConfig() {
  const store = new Map();
  const context = {
    window: {},
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    },
    console
  };
  vm.createContext(context);
  vm.runInContext(read('js/config.js'), context, { filename: 'config.js' });
  return context.window.Luoyin;
}

function loadSongs(Luoyin) {
  const context = { Luoyin, console };
  vm.createContext(context);
  vm.runInContext(
    read('js/songs.js') + '\n' + read('js/songs-extra.js') + '\n' + read('js/songs-more.js') +
    '\n' + read('js/songs-library.js') + '\n' + read('js/songs-full.js') + '\n' + read('js/songs-long.js') +
    '\n' + read('js/songs-famous.js') +
    '\n' + read('js/songs-filter.js') +
    '\nglobalThis.__SONGS = SONGS;',
    context, { filename: 'songs.js' }
  );
  return context.__SONGS;
}

function loadImport(Luoyin, practiceTools) {
  const context = {
    // 智能扒谱 v2 第二期：noteEventsToSong 运行时按调用读取 window.LuoyinPractice（第一期节拍引擎）
    window: practiceTools ? { LuoyinPractice: practiceTools } : {},
    Luoyin,
    console,
    setTimeout,
    clearTimeout,
    document: { getElementById: () => null },
    OfflineAudioContext: class {},
    FileReader: class {}
  };
  vm.createContext(context);
  vm.runInContext(read('js/import.js'), context, { filename: 'import.js' });
  return context.window.LuoyinImport;
}

// v4.23：练习工具纯函数层（预备拍 countInPlan 等），window.LuoyinPractice + module.exports 双兼容
function loadPracticeTools() {
  const context = { window: {}, console };
  vm.createContext(context);
  vm.runInContext(read('js/practice-tools.js'), context, { filename: 'practice-tools.js' });
  return context.window.LuoyinPractice;
}

// ---------- v4.23 录音棚核心重构测试辅助 ----------

// 最小 IndexedDB fake：open → onupgradeneeded（建 store）→ onsuccess；
// transaction → objectStore → put/get/getAll/delete，request 用 setTimeout(0) 异步结算。
// 只实现 createTakesDb 用到的那条接口面（「抽接口」约定的注入后端）。
function makeFakeIdb() {
  const hasStore = { v: false };
  const data = new Map();
  class Req {
    constructor() { this.onsuccess = null; this.onerror = null; this.result = null; this.error = null; }
  }
  const fire = (req, err) => setTimeout(() => {
    if (err) { req.error = err; if (req.onerror) req.onerror(); }
    else if (req.onsuccess) req.onsuccess();
  }, 0);
  const store = {
    _data: data,
    put(rec) { const r = new Req(); data.set(rec.id, rec); r.result = rec.id; fire(r); return r; },
    get(id) { const r = new Req(); r.result = data.has(id) ? data.get(id) : undefined; fire(r); return r; },
    getAll() { const r = new Req(); r.result = Array.from(data.values()); fire(r); return r; },
    delete(id) { const r = new Req(); data.delete(id); r.result = undefined; fire(r); return r; }
  };
  const db = {
    objectStoreNames: { contains: (n) => hasStore.v && n === 'takes' },
    createObjectStore(name) { hasStore.v = true; return store; },
    transaction(name) {
      if (!(hasStore.v && name === 'takes')) throw new Error('NotFoundError');
      return { objectStore: () => store };
    }
  };
  return {
    open(name, version) {
      const r = new Req();
      setTimeout(() => {
        if (!hasStore.v && r.onupgradeneeded) {
          r.onupgradeneeded({ target: { result: db, transaction: { objectStore: () => store } } });
        }
        r.result = db;
        if (r.onsuccess) r.onsuccess();
      }, 0);
      return r;
    }
  };
}

// size vint 首字节 → 字节数（前导 1 的个数）
function vintLenOf(first) {
  let len = 0;
  let m = 0x80;
  while (m) { if (first & m) len++; else break; m >>= 1; }
  return len;
}

function ebmlVint(value) {   // 最短 size vint 编码（与 patchWebmDuration.writeVintInto 同规则）
  let len = 1;
  while (len < 8 && value > Math.pow(2, 7 * len) - 2) len++;
  const out = new Array(len).fill(0);
  let rest = value;
  for (let i = len - 1; i >= 1; i--) { out[i] = rest & 0xFF; rest = Math.floor(rest / 256); }
  let marker = 0;
  for (let m = 0; m < len; m++) marker = (marker >> 1) | 0x80;
  out[0] = (rest & 0xFF) | marker;
  return out;
}

// —— 最小 webm fixture（单元测试自己搭，不依赖真实 MediaRecorder 输出）——
// 布局：EBML头(4B id+1B size+1B内容) | Segment(id+size){ Info(id+size){TimecodeScale[,Duration]} Tracks Cluster }
const FIXTURE_EBML_HEAD_LEN = 6;      // 4(id) + 1(size) + 1(内容)
const FIXTURE_INFO_OFFSET = 0;        // Info 是 Segment 的第一个子元素
let FIXTURE_SEGMENT_BODY = 0;         // Info+Tracks+Cluster 的总字节数（构造时写入）
let FIXTURE_INFO_BODY = 0;            // Info 内容字节数（构造时写入）

function buildWebmFixture({ withDuration, segmentUnknown }) {
  // Info 内容：TimecodeScale = 1000000（0x0F4240，无符号 3 字节整数）
  const tcsValue = [0x2A, 0xD7, 0xB1, 0x83, 0x0F, 0x42, 0x40];
  const infoChildren = withDuration
    ? tcsValue.concat([0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0])   // Duration float64 = 0
    : tcsValue.slice();
  FIXTURE_INFO_BODY = infoChildren.length;
  const info = [0x15, 0x49, 0xA9, 0x66].concat(ebmlVint(infoChildren.length), infoChildren);
  const tracks = [0x16, 0x54, 0xAE, 0x6B, 0x81, 0x00];              // 带一个 0 填充的空 Tracks
  const cluster = [0x1F, 0x43, 0xB6, 0x75, 0x81, 0x00];             // 同上 Cluster
  const body = info.concat(tracks, cluster);
  FIXTURE_SEGMENT_BODY = body.length;
  const segSize = segmentUnknown ? [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF] : ebmlVint(body.length);
  const seg = [0x18, 0x53, 0x45, 0x83].concat(segSize, body);
  return new Uint8Array([0x1A, 0x45, 0xDF, 0xA3, 0x81, 0x42].concat(seg));   // EBML 头：id + size1 + 1 字节内容
}

export async function run() {
  const L = loadConfig();
  const results = [];
  const pending = [];
  // v4.23 录音棚核心重构：check 支持返回 Promise 的异步用例（fake IDB 需要异步结算）；
  // run() 变为 async，末尾等全部异步用例落定后再返回结果。
  const check = (name, fn) => {
    try {
      const r = fn();
      if (r && typeof r.then === 'function') {
        const item = { name, ok: false, error: '（异步用例未落定）' };
        results.push(item);
        r.then(
          () => { item.ok = true; item.error = undefined; },
          (e) => { item.error = e && e.message ? e.message : String(e); }
        );
        pending.push(r.catch(() => {}));
      } else {
        results.push({ name, ok: true });
      }
    } catch (e) { results.push({ name, ok: false, error: e.message }); }
  };

  check('A4 = 440Hz', () => assert.ok(Math.abs(L.frequency('A', 4) - 440) < 1e-9));
  check('C4 = 261.63Hz', () => assert.ok(Math.abs(L.frequency('C', 4) - 261.6255653) < 1e-6));
  check('C3 = 130.81Hz', () => assert.ok(Math.abs(L.frequency('C', 3) - 130.8127827) < 1e-6));
  check('小字组音名', () => {
    assert.equal(L.noteLabel('C', 3, 'chinese'), 'c');
    assert.equal(L.noteLabel('C', 4, 'chinese'), 'c1');
    assert.equal(L.noteLabel('C#', 4, 'chinese'), '♯c1');
    assert.equal(L.noteLabel('B', 5, 'chinese'), 'b2');
  });
  check('默认科学音高', () => {
    assert.equal(L.DEFAULT_SETTINGS.noteSystem, 'scientific');
    assert.equal(L.noteLabel('C', 4), 'C4');
  });
  check('应用版本号同步', () => {
    assert.equal(L.VERSION, '4.25.0');
  });
  check('manifest 图标存在且 maskable 已更新', () => {
    const manifest = JSON.parse(read('manifest.webmanifest'));
    const icons = manifest.icons || [];
    const maskable = icons.filter((i) => String(i.purpose || '').indexOf('maskable') >= 0);
    assert.equal(maskable.length, 1);
    assert.equal(maskable[0].src, 'assets/maskable-512-v2.png');
    for (const icon of icons) assert.ok(existsSync(join(root, icon.src)), icon.src);
  });
  check('科学音高 / Yamaha', () => {
    assert.equal(L.noteLabel('C', 4, 'scientific'), 'C4');
    assert.equal(L.noteLabel('C', 4, 'yamaha'), 'C3');
  });
  check('音域显示', () => assert.equal(L.formatRange(3, 3, 'chinese'), 'c – b2'));

  // ---------- v4.16 音高系统：频率 / MIDI / 命名 / 黑键 ----------
  const PITCH_NAMES = L.NOTE_NAMES;
  const refFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  check('U1 36 键频率等于 440·2^((n−69)/12)', () => {
    for (let oct = 3; oct <= 5; oct++) {
      for (let i = 0; i < 12; i++) {
        const n = PITCH_NAMES[i];
        const midi = (oct + 1) * 12 + i;
        assert.ok(Math.abs(L.frequency(n, oct) - refFreq(midi)) < 1e-9, n + oct);
      }
    }
  });
  check('U2 十二音 × 三个八度的 MIDI 表', () => {
    for (let oct = 3; oct <= 5; oct++) {
      for (let i = 0; i < 12; i++) {
        assert.equal(L.noteToMidi(PITCH_NAMES[i], oct), (oct + 1) * 12 + i, PITCH_NAMES[i] + oct);
      }
    }
  });
  check('U3 计划文档 8 个标准频率', () => {
    const table = { 60: 261.6256, 62: 293.6648, 64: 329.6276, 65: 349.2282, 67: 391.9954, 69: 440, 71: 493.8833, 72: 523.2511 };
    Object.keys(table).forEach((midi) => {
      assert.ok(Math.abs(L.frequencyMidi(Number(midi), 440) - table[midi]) < 1e-4, 'MIDI ' + midi);
    });
  });
  check('U4 相邻八度严格 2 倍', () => {
    ['C', 'A', 'G#'].forEach((n) => {
      const a = L.frequency(n, 3), b = L.frequency(n, 4), c = L.frequency(n, 5);
      assert.ok(Math.abs(b / a - 2) < 1e-12, n + ' c→c1');
      assert.ok(Math.abs(c / b - 2) < 1e-12, n + ' c1→c2');
    });
  });
  check('U5 黑键集合与半音关系', () => {
    // 注意：NOTE_NAMES 来自 vm 沙箱，跨 realm 的 deepEqual 会因原型不同而失败，改用字符串比较
    assert.equal(PITCH_NAMES.filter((n) => n.includes('#')).join(','), 'C#,D#,F#,G#,A#');
    // E–F、B–C 之间没有黑键
    assert.equal(L.noteToMidi('F', 4) - L.noteToMidi('E', 4), 1);
    assert.equal(L.noteToMidi('C', 5) - L.noteToMidi('B', 4), 1);
    const pairs = { 'C#': 'C', 'D#': 'D', 'F#': 'F', 'G#': 'G', 'A#': 'A' };
    Object.keys(pairs).forEach((acc) => {
      assert.equal(L.noteToMidi(acc, 4) - L.noteToMidi(pairs[acc], 4), 1, acc + ' 高一个半音');
      assert.ok(Math.abs(L.frequency(acc, 4) / L.frequency(pairs[acc], 4) - Math.pow(2, 1 / 12)) < 1e-12,
        acc + ' 频率比');
    });
  });
  check('U6 中国传统音组名', () => {
    assert.equal(L.groupName(3), '小字组');
    assert.equal(L.groupName(4), '小字一组');
    assert.equal(L.groupName(5), '小字二组');
    assert.equal(L.groupName(2), '大字组');
    assert.equal(L.groupName(1), '大字一组');
    assert.equal(L.groupName(0), '大字二组');
    assert.equal(L.groupName(4) + ' ' + L.noteLabel('A', 4, 'chinese'), '小字一组 a1');
  });
  check('U7 非法音名契约（不许静默变成 MIDI 0）', () => {
    assert.equal(L.noteToMidi('H', 4), null);
    assert.equal(L.noteToMidi('C', 'x'), null);
    assert.ok(Number.isNaN(L.frequency('H', 4)));
    assert.ok(Number.isNaN(L.frequencyMidi(null, 440)));
  });
  check('U8 键位表 offset 与音名一一对应', () => {
    for (let off = 0; off <= 28; off++) {
      const note = PITCH_NAMES[off % 12];
      const octave = 3 + Math.floor(off / 12);
      assert.equal(L.noteToMidi(note, octave) - 48, off, 'offset ' + off);
    }
  });
  check('U9 midiToNote 与 noteToMidi 往返 0–127', () => {
    for (let m = 0; m <= 127; m++) {
      const n = L.midiToNote(m);
      assert.equal(L.noteToMidi(n.note, n.octave), m, 'midi ' + m);
    }
  });
  check('U10 延音余音默认 50 且载入夹取 0–100', () => {
    assert.equal(L.DEFAULT_SETTINGS.sustain, 50);
    L.saveSettings({ sustain: 140 });
    assert.equal(L.loadSettings().sustain, 100);
    L.saveSettings({ sustain: -20 });
    assert.equal(L.loadSettings().sustain, 0);
    L.saveSettings({ sustain: 50 });
    assert.equal(L.loadSettings().sustain, 50);
  });
  check('键位表单一来源', () => {
    const seen = new Set();
    for (let i = 0; i <= 28; i++) {
      const code = L.codeForOffset(i);
      assert.ok(code, 'offset ' + i + ' has code');
      assert.ok(!seen.has(code), 'duplicate code ' + code);
      seen.add(code);
      assert.equal(L.keyLabelForOffset(i), L.codeLabel(code));
    }
  });
  check('难度参数', () => {
    assert.equal(L.difficultyConfig('novice').rate, 60);
    assert.equal(L.difficultyConfig('expert').rate, 100);
    assert.ok(L.difficultyConfig('novice').perfect > L.difficultyConfig('expert').perfect);
  });

  // ---------- v4.23 F1 预备拍：countInPlan（js/practice-tools.js，纯函数） ----------
  const PT = loadPracticeTools();
  check('countInPlan 预备拍计划（慢拍减拍/总长上限 4s/八分 click/numerals）', () => {
    // 常规快拍：4 拍 4·3·2·1，总长 ≤ 4s，click 逐拍不细分
    const fast = PT.countInPlan(0.6);
    assert.equal(fast.beats, 4);
    assert.equal(fast.duration, 2.4);
    assert.ok(fast.duration <= 4.0);
    assert.equal(fast.clickStep, 0.6);
    assert.equal(fast.numerals.join(','), '4,3,2,1');
    // 慢拍减拍：月光新手 1.54s/拍 → 4 拍 6.16s 超限 → 减为 2 拍 2·1
    const slow = PT.countInPlan(1.54);
    assert.equal(slow.beats, 2);
    assert.equal(slow.duration, 3.08);
    assert.ok(slow.duration <= 4.0);
    assert.equal(slow.numerals.join(','), '2,1');
    // 总长上限 4s + 八分 click：1.1s/拍 → 4 拍 4.4s 超限减为 2 拍；>0.8s 细分成八分（步长减半）
    const mid = PT.countInPlan(1.1);
    assert.equal(mid.beats, 2);
    assert.ok(mid.duration <= 4.0);
    assert.ok(Math.abs(mid.clickStep - 0.55) < 1e-9);
    // 细分边界：0.8s 恰好不细分（4 拍 3.2s ≤ 4s），0.9s 细分
    const edge = PT.countInPlan(0.8);
    assert.equal(edge.beats, 4);
    assert.equal(edge.clickStep, 0.8);
    const justOver = PT.countInPlan(0.9);
    assert.equal(justOver.beats, 4);
    assert.ok(Math.abs(justOver.clickStep - 0.45) < 1e-9);
    // numerals 与拍数一致；极慢拍下限 2 拍；非法入参返回 null（调用方跳过 count-in，F1 降级）
    assert.equal(PT.countInPlan(0.35).numerals.join(','), '4,3,2,1');
    assert.equal(PT.countInPlan(3).beats, 2);
    assert.equal(PT.countInPlan(0), null);
    assert.equal(PT.countInPlan(-1), null);
    assert.equal(PT.countInPlan(NaN), null);
  });

  // ---------- v4.23 F3 录音棚：SMF 编码（js/practice-tools.js，自写零依赖） ----------
  check('smfEncode MIDI 文件（MThd/division 480/tempo meta/note on-off delta）', () => {
    const toHex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join(' ');
    // bpm 60、ppq 480：tick = t × 480；两音 C4(0–1s) 与 E4(0.5–1.5s)
    const bytes = PT.smfEncode(
      [{ midi: 60, on: 0, off: 1 }, { midi: 64, on: 0.5, off: 1.5 }],
      { ppq: 480, bpm: 60 }
    );
    const hex = toHex(bytes);
    // 头字节 MThd + format 0 + 1 轨 + division 480 (0x01E0)
    assert.ok(hex.startsWith('4d 54 68 64 00 00 00 06 00 00 00 01 01 e0'),
      'MThd/division: ' + hex.slice(0, 44));
    assert.ok(hex.includes('4d 54 72 6b'), 'MTrk 块头');
    // tempo meta：bpm 60 → 1,000,000 μs/四分音符 = 0x0f4240
    assert.ok(hex.includes('ff 51 03 0f 42 40'), 'tempo meta 60bpm');
    // note on/off（delta 0 起、velocity on 0x64 / off 0x40）
    assert.ok(hex.includes('00 90 3c 64'), 'C4 note on @delta0');
    assert.ok(hex.includes('81 70 90 40 64'), 'E4 note on @delta240');
    assert.ok(hex.includes('81 70 80 3c 40'), 'C4 note off @tick480');
    assert.ok(hex.includes('81 70 80 40 40'), 'E4 note off @tick720');
    // 同 tick off 先于 on：60(off)@480 与 64(on)@480 若同时出现，off 应在前
    // 轨尾 End of Track
    assert.ok(hex.endsWith('00 ff 2f 00'), 'EOT: ' + hex.slice(-12));
    // bpm 换算 + 非法事件过滤：off ≤ on 与 off 缺失的整条跳过
    const bad = PT.smfEncode(
      [{ midi: 60, on: 1, off: 1 }, { midi: 62, on: 0 }, { midi: 62, on: 0, off: 0.5 }],
      { ppq: 480, bpm: 120 }
    );
    const badHex = toHex(bad);
    assert.ok(badHex.includes('ff 51 03 07 a1 20'), 'tempo meta 120bpm（500000μs）');
    assert.ok(badHex.includes('90 3e 64'), 'D4(62=0x3e) note on 保留');
    assert.ok(!badHex.includes('90 3c 64'), 'C4（off ≤ on）整条跳过');
    assert.ok(badHex.endsWith('00 ff 2f 00'), 'bad case EOT');
    // smfToBlob 在 Node vm 沙箱（无 Blob）返回 null，不抛错
    assert.equal(PT.smfToBlob([{ midi: 60, on: 0, off: 1 }], { ppq: 480, bpm: 60 }), null);
  });

  // ---------- v4.24 录音棚三期：SMF MIDI v2 扩展（轨名 / ProgramChange / CC64，opt-in） ----------
  check('smfEncode v2：Track Name / ProgramChange（GM piano=1 → wire 0）/ SetTempo 不变', () => {
    const bytes = PT.smfEncode(
      [{ midi: 60, on: 0, off: 1 }],
      { ppq: 480, bpm: 60, trackName: 'Luoyin Take', program: 1 }
    );
    assert.ok(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
    assert.ok(hex.startsWith('4d 54 68 64'), 'MThd 仍在头部');
    assert.ok(hex.includes('ff 03 0b 4c 75 6f 79 69 6e 20 54 61 6b 65'), 'Track Name meta「Luoyin Take」');
    assert.ok(hex.includes('c0 00'), 'ProgramChange wire 0（GM 1-based piano=1 = Acoustic Grand）');
    assert.ok(hex.includes('ff 51 03 0f 42 40'), 'SetTempo 60bpm = 1e6 µs（按实际曲速）');
    assert.ok(hex.includes('90 3c 64'), 'note on 仍在');
    assert.ok(hex.includes('80 3c 40'), 'note off 仍在');
  });
  check('smfEncode v2：CC64 延音踏板 on/off（非法入参按 E013 跳过，opt-in 不污染 v1）', () => {
    // 事件：CC on@0.5 / off@0.8（完整）+ on@0.9/off@0.3（off≤on → 只写 on）
    // + null（跳过）+ {on:0.7} 缺 off（只写 on）→ CC on ×3、CC off ×1
    const bytes = PT.smfEncode(
      [{ midi: 60, on: 0, off: 1 }],
      { ppq: 480, bpm: 60, trackName: 'Luoyin Take', program: 1,
        cc64: [{ on: 0.5, off: 0.8 }, { on: 0.9, off: 0.3 }, null, { on: 0.7 }] }
    );
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
    const count = (s) => (hex.match(new RegExp(s, 'g')) || []).length;
    assert.equal(count('b0 40 7f'), 3, 'CC64 on（value 127）×3');
    assert.equal(count('b0 40 00'), 1, 'CC64 off（value 0）×1');
    const onAt = hex.indexOf('b0 40 7f');
    const offAt = hex.indexOf('80 3c 40');
    assert.ok(onAt > 0 && offAt > onAt, '首个 CC on（tick 240）在 note off（tick 480）之前');
    // opt-in 校验：不传 v2 参数 → v1 产物逐字节不含 CC/轨名/ProgramChange
    const v1 = PT.smfEncode([{ midi: 60, on: 0, off: 1 }], { ppq: 480, bpm: 60 });
    const hexV1 = Array.from(v1, (b) => b.toString(16).padStart(2, '0')).join(' ');
    assert.ok(!hexV1.includes('b0 40'), 'v1 无 CC64');
    assert.ok(!hexV1.includes('ff 03'), 'v1 无 Track Name meta');
    assert.ok(!hexV1.includes('c0'), 'v1 无 ProgramChange');
  });

  // ---------- v4.23 录音棚核心重构：WAV 编码 / webm Duration 补丁 / Take 库 ----------
  check('wavEncode WAV 头字节（RIFF/WAVE/fmt/PCM/声道/采样率/byteRate/blockAlign/data）', () => {
    // 2 声道 8000Hz、每声道 8000 帧（=1000ms）：首帧写 0.5/-1 定标样本
    const c0 = new Float32Array(8000); c0[0] = 0.5; c0[1] = -1;
    const c1 = new Float32Array(8000); c1[0] = 0.25; c1[1] = 1;
    const buf = {
      sampleRate: 8000,
      numberOfChannels: 2,
      getChannelData: (i) => (i === 0 ? c0 : c1)
    };
    const u8 = PT.wavEncode(buf);
    const toHex = (a) => Array.from(a, (b) => b.toString(16).padStart(2, '0')).join(' ');
    const hex = toHex(u8);
    assert.ok(hex.startsWith('52 49 46 46'), 'RIFF magic: ' + hex.slice(0, 12));
    // 字节 8 起是 WAVE（hex 字符串每字节 3 字符，8×3 = 24）
    assert.ok(hex.slice(24, 36).startsWith('57 41 56 45'), 'WAVE magic');
    assert.ok(hex.includes('66 6d 74 20 10 00 00 00 01 00 02 00'), 'fmt + PCM + 2ch');
    assert.ok(hex.includes('40 1f 00 00'), 'sampleRate 8000');
    assert.ok(hex.includes('00 7d 00 00'), 'byteRate 32000');
    assert.ok(hex.includes('04 00 10 00'), 'blockAlign 4 / bits 16');
    assert.ok(hex.includes('64 61 74 61 00 7d 00 00'), 'data chunk size 32000');
    // RIFF size = 36 + dataSize = 36 + 32000 = 32036
    const riffSize = u8[4] | (u8[5] << 8) | (u8[6] << 16) | (u8[7] << 24);
    assert.equal(riffSize, 36 + 32000);
    assert.equal(u8.length, 44 + 32000);
    // 交错样本（前 2 帧）：ch0=0.5→~16383、ch1=0.25→~8191；-1→0x8000；1→0x7FFF
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    assert.ok(dv.getInt16(44, true) > 16000 && dv.getInt16(44, true) <= 16384, '0.5 定标: ' + dv.getInt16(44, true));
    assert.equal(dv.getInt16(48, true), -32768, '-1 定标');
    assert.ok(dv.getInt16(46, true) > 8000 && dv.getInt16(46, true) <= 8192, '0.25 定标');
    assert.equal(dv.getInt16(50, true), 32767, '1 定标');
    assert.equal(PT.wavDurationMs(u8), 1000, '8000 帧 @8000Hz = 1000ms');
  });
  check('wavEncode 单声道/钳制/时长与非法入参（E013：不产假字节）', () => {
    const buf = {
      sampleRate: 44100,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(4410)   // 全 0：100ms
    };
    const u8 = PT.wavEncode(buf);
    assert.ok(u8 && u8.length === 44 + 8820);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    assert.equal(dv.getUint16(22, true), 1, '单声道');
    assert.equal(dv.getInt16(44, true), 0, '静音样本');
    assert.equal(PT.wavDurationMs(u8), 100, '100ms');
    // 越界钳制：1.5 → 32767；NaN → 0
    const clip = PT.wavEncode({
      sampleRate: 8000, numberOfChannels: 1,
      getChannelData: () => new Float32Array([1.5, NaN, -2, 0])
    });
    const dv2 = new DataView(clip.buffer, clip.byteOffset, clip.byteLength);
    assert.equal(dv2.getInt16(44, true), 32767);
    assert.equal(dv2.getInt16(46, true), 0, 'NaN→0');
    assert.equal(dv2.getInt16(48, true), -32768);
    // 非法入参
    assert.equal(PT.wavEncode(null), null);
    assert.equal(PT.wavEncode({ sampleRate: 0, numberOfChannels: 1, getChannelData: () => new Float32Array(1) }), null);
    assert.equal(PT.wavEncode({ sampleRate: 8000, numberOfChannels: 3, getChannelData: () => new Float32Array(1) }), null);
    assert.equal(PT.wavToBlob([{ fake: 1 }]), null, 'vm 沙箱无 Blob：wavToBlob 返回 null 而非抛错');
    assert.equal(PT.wavDurationMs(new Uint8Array(10)), null, '过短字节');
    assert.equal(PT.wavDurationMs(new Uint8Array(64)), null, '非 RIFF 字节');
  });
  check('patchWebmDuration 已有 Duration=0 时原位覆盖（长度不变）', () => {
    const webm = buildWebmFixture({ withDuration: true, segmentUnknown: false });
    const before = webm.length;
    const out = PT.patchWebmDuration(webm, 1500);
    assert.equal(out.length, before, '原位覆盖不改长度');
    // 找到 Duration 数据位置并核对 float64 == 1500（用 DataView 生成期望字节）
    const dv = new DataView(new ArrayBuffer(8));
    dv.setFloat64(0, 1500, false);
    const want = Array.from(new Uint8Array(dv.buffer), (b) => b.toString(16).padStart(2, '0')).join(' ');
    const hex = Array.from(out, (b) => b.toString(16).padStart(2, '0')).join(' ');
    assert.ok(hex.includes('44 89 88 ' + want), 'Duration 覆盖为 1500ms');
  });
  check('patchWebmDuration 缺 Duration 时插入并修正 Info/Segment 尺寸', () => {
    const webm = buildWebmFixture({ withDuration: false, segmentUnknown: false });
    const out = PT.patchWebmDuration(webm, 1500);
    assert.equal(out.length, webm.length + 11, '恰好新增 11 字节（44 89 88 + 8 字节 float）');
    // 新 Segment 尺寸 = 旧 + 11；Info 尺寸 = 旧 + 11 —— 用测试本地的 vint 读取器核对
    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    // 走到 Segment：跳过 EBML 头（固定 fixture 长度，见 buildWebmFixture）
    const segPos = FIXTURE_EBML_HEAD_LEN;
    assert.equal(out[segPos] === 0x18 && out[segPos + 1] === 0x53, true, 'Segment ID 起点');
    const segVintPos = segPos + 4;
    const segVintLen = vintLenOf(out[segVintPos]);
    let segSize = out[segVintPos] & (0xFF >> segVintLen);
    for (let i = 1; i < segVintLen; i++) segSize = segSize * 256 + out[segVintPos + i];
    assert.equal(segSize, FIXTURE_SEGMENT_BODY + 11, 'Segment 尺寸修正 +11');
    const infoPos = segVintPos + segVintLen + FIXTURE_INFO_OFFSET;
    assert.equal(out[infoPos] === 0x15 && out[infoPos + 1] === 0x49, true, 'Info ID 起点');
    const infoVintLen = vintLenOf(out[infoPos + 4]);
    let infoSize = out[infoPos + 4] & (0xFF >> infoVintLen);
    for (let i = 1; i < infoVintLen; i++) infoSize = infoSize * 256 + out[infoPos + 4 + i];
    assert.equal(infoSize, FIXTURE_INFO_BODY + 11, 'Info 尺寸修正 +11');
    // 尾部无残留损坏：文件末尾仍是 Cluster 的 0x00 填充
    assert.equal(out[out.length - 1], 0x00, '尾部数据保持');
  });
  check('patchWebmDuration 非法/垃圾输入原样返回（宁可时长不变不损坏音频）', () => {
    const junk = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(PT.patchWebmDuration(junk, 100), junk, '非 EBML 结构原样返回');
    assert.equal(PT.patchWebmDuration(null, 100), null);
    assert.equal(PT.patchWebmDuration(buildWebmFixture({ withDuration: true, segmentUnknown: false }), NaN).length > 0, true, 'NaN 时长不改写内容');
    const known = buildWebmFixture({ withDuration: true, segmentUnknown: false });
    const out = PT.patchWebmDuration(known, NaN);
    assert.equal(out.length, known.length, 'NaN 不改长度');
  });
  check('createTakesDb 存储封装（fake IDB：put/get/rename/star/list/delete 往返）', async () => {
    const db = PT.createTakesDb(makeFakeIdb());
    await db.init();
    await db.put({ id: 't1', name: 'Take 1 · 09:05', createdAt: 1, durationMs: 1000, mime: 'audio/wav', blob: {}, starred: false });
    const got = await db.get('t1');
    assert.equal(got.name, 'Take 1 · 09:05');
    await db.put({ id: 't2', name: 'Take 2 · 09:06', createdAt: 2, durationMs: 2000, mime: 'audio/wav', blob: {}, starred: false });
    const rows = await db.list();
    assert.equal(rows.length, 2);
    await db.rename('t1', '我的第一条');
    assert.equal((await db.get('t1')).name, '我的第一条');
    await db.setStar('t2', true);
    assert.equal((await db.get('t2')).starred, true);
    await db.delete('t1');
    assert.equal((await db.list()).length, 1);
    await assert.rejects(() => db.get('missing').then((r) => { if (!r) throw new Error('Take 不存在'); }), /不存在/);
    await db.delete('t2');
    assert.equal((await db.list()).length, 0);
  });
  check('createTakesDb 无 indexedDB 环境 reject（调用方按保存失败降级）', async () => {
    const db = PT.createTakesDb(null);
    await assert.rejects(() => db.list(), /indexedDB 不可用/);
  });
  check('nextTakeNumber/takeClock/fmtBytes 纯函数契约', () => {
    assert.equal(PT.nextTakeNumber([]), 1);
    assert.equal(PT.nextTakeNumber([{ name: 'Take 1 · 09:05' }, { name: 'Take 3 · 10:00' }]), 4, '删除中间条目后不复用编号');
    assert.equal(PT.nextTakeNumber([{ name: '我的第一条' }]), 1, '非 Take 命名不计数');
    assert.equal(PT.nextTakeNumber(null), 1);
    assert.equal(PT.takeClock(new Date(2026, 11, 10, 9, 5).getTime()), '09:05');
    assert.equal(PT.takeClock(new Date(2026, 11, 10, 23, 59).getTime()), '23:59');
    assert.equal(PT.fmtBytes(0), '0 B');
    assert.equal(PT.fmtBytes(512), '512 B');
    assert.equal(PT.fmtBytes(2048), '2.0 KB');
    assert.equal(PT.fmtBytes(5 * 1024 * 1024), '5.0 MB');
    assert.equal(PT.fmtBytes(-1), '', '非法输入返回空');
    assert.equal(PT.fmtBytes(NaN), '');
    assert.equal(PT.TAKES_MAX, 20);
  });

  // ---------- v4.23 录音棚二期：peaks / 静音检测 / 区间切分 / 导出处理链 ----------
  check('computePeaks 每像素桶 min/max（含空桶与非均分桶）', () => {
    // 4 样本 4 桶：值一一对应
    const p4 = PT.computePeaks([new Float32Array([0, 0.5, 1, -1])], 4);
    assert.equal(p4.length, 4);
    assert.equal(p4[0].min, 0); assert.equal(p4[0].max, 0);
    assert.equal(p4[1].min, 0.5); assert.equal(p4[1].max, 0.5);
    assert.equal(p4[2].max, 1);
    assert.equal(p4[3].min, -1);
    // 桶数 > 样本数：无样本的桶为空桶 {0,0}（3 桶装 2 样本 → 首桶空、后两桶各 1 样本）
    // Float32 精度：0.3/-0.7 存入后有舍入，用容差断言
    const p3 = PT.computePeaks([new Float32Array([0.3, -0.7])], 3);
    assert.equal(p3.length, 3);
    assert.equal(p3[0].min, 0); assert.equal(p3[0].max, 0, '空桶 {0,0}');
    assert.ok(Math.abs(p3[1].max - 0.3) < 1e-6);
    assert.ok(Math.abs(p3[2].min - (-0.7)) < 1e-6);
    // 更稀疏分布（7 桶装 2 样本）：只有末桶非空（from=floor(6·2/7)=1）
    const p7 = PT.computePeaks([new Float32Array([0.3, -0.7])], 7);
    assert.equal(p7[0].min, 0); assert.equal(p7[0].max, 0, '空桶 {0,0}');
    assert.ok(Math.abs(p7[6].min - (-0.7)) < 1e-6); assert.ok(Math.abs(p7[6].max - (-0.7)) < 1e-6);
    // 双声道联合：跨声道取 min/max（Float32 舍入用容差）
    const p2 = PT.computePeaks([new Float32Array([-0.9]), new Float32Array([0.8])], 1);
    assert.ok(Math.abs(p2[0].min - (-0.9)) < 1e-6);
    assert.ok(Math.abs(p2[0].max - 0.8) < 1e-6);
    // 非法入参 → null（E013）
    assert.equal(PT.computePeaks(null, 4), null);
    assert.equal(PT.computePeaks([new Float32Array(2)], 0), null);
    assert.equal(PT.computePeaks([new Float32Array(2), new Float32Array(3)], 2), null, '声道长度不一致');
  });
  check('detectSilenceBounds -40dBFS/50ms 窗/滞回（头尾裁剪边界对齐窗）', () => {
    // 8000Hz：前 0.2s 静音 + 中间 0.5s 幅度 0.5 正弦 + 尾 0.1s 静音（共 0.8s）
    const rate = 8000, n = rate * 0.8;
    const data = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      data[i] = (t >= 0.2 && t < 0.7) ? 0.5 * Math.sin(2 * Math.PI * 440 * t) : 0;
    }
    const b = PT.detectSilenceBounds([data], rate, {});
    assert.ok(b, '返回区间');
    // 窗边界对齐（winLen=400）：start ∈ [0.15s, 0.25s]，end ∈ [0.65s, 0.75s]
    assert.ok(b.start >= rate * 0.15 && b.start <= rate * 0.25, 'start=' + b.start);
    assert.ok(b.end >= rate * 0.65 && b.end <= rate * 0.75, 'end=' + b.end);
    // 无静音纯信号：全长保留
    const full = new Float32Array(rate);
    for (let i = 0; i < rate; i++) full[i] = 0.3 * Math.sin(2 * Math.PI * 440 * i / rate);
    const b2 = PT.detectSilenceBounds([full], rate, {});
    assert.equal(b2.start, 0);
    assert.ok(b2.end >= rate * 0.9, 'end 接近全长: ' + b2.end);
    // 全静音 → {0,0}（跨 realm 对象不能 deepStrictEqual，逐字段比较）
    const silent = new Float32Array(rate);
    const bs = PT.detectSilenceBounds([silent], rate, {});
    assert.equal(bs.start, 0);
    assert.equal(bs.end, 0);
    // 非法入参 → null
    assert.equal(PT.detectSilenceBounds(null, 8000, {}), null);
    assert.equal(PT.detectSilenceBounds([silent], 0, {}), null);
    // 自定义阈值：-10dBFS（≈0.316）下 0.2 幅度视作静音
    const quiet = new Float32Array(rate);
    for (let i = 0; i < rate; i++) quiet[i] = 0.2;
    const bq = PT.detectSilenceBounds([quiet], rate, { thresholdDb: -10 });
    assert.equal(bq.start, 0);
    assert.equal(bq.end, 0);
  });
  check('processTakeAudio 导出处理链 + WAV 重编码（裁剪→归一化→fade→时长）', () => {
    // 8000Hz、1s：前 0.2s 静音 + 0.6s 峰值 0.5 正弦 + 尾 0.2s 静音
    const rate = 8000, n = rate;
    const data = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      data[i] = (t >= 0.2 && t < 0.8) ? 0.5 * Math.sin(2 * Math.PI * 440 * t) : 0;
    }
    const buf = { sampleRate: rate, numberOfChannels: 1, getChannelData: () => data };
    const proc = PT.processTakeAudio(buf, {});
    assert.ok(proc, '处理成功');
    // ① 静音裁：时长 ∈ [500, 700]ms（窗边界对齐 + 滞回误差 ≤2 窗）
    assert.ok(proc.durationMs >= 500 && proc.durationMs <= 700, 'durationMs=' + proc.durationMs);
    // ② 归一化：中段峰值 ≈ -1dBFS = 0.8913（fade 区间内不算）
    let peak = 0;
    const ch = proc.channels[0];
    for (let i = 0; i < ch.length; i++) { const a = ch[i] < 0 ? -ch[i] : ch[i]; if (a > peak) peak = a; }
    assert.ok(Math.abs(peak - 0.8912506) < 0.01, 'peak=' + peak);
    assert.ok(Math.abs(proc.applied.gain - 0.8912506 / 0.5) < 1e-6, 'gain=' + proc.applied.gain);
    // ③ fade：首样本 = 0（淡入起点）；默认 fadeMs 自适应 ∈ [50,500]
    assert.equal(ch[0], 0);
    assert.ok(proc.applied.fadeLen >= Math.round(rate * 0.05) && proc.applied.fadeLen <= Math.round(rate * 0.5), 'fadeLen=' + proc.applied.fadeLen);
    // fade 区间内单调（线性淡入前 10% 递增）
    assert.ok(ch[Math.floor(proc.applied.fadeLen * 0.5)] < ch[proc.applied.fadeLen], '淡入单调');
    // ④ WAV 重编码：处理产物 → 鸭子 buffer → wavEncode → wavDurationMs 闭环
    const duck = { sampleRate: proc.sampleRate, numberOfChannels: 1, getChannelData: (i) => proc.channels[i] };
    const wav = PT.wavEncode(duck);
    const dur = PT.wavDurationMs(wav);
    assert.ok(dur !== null && Math.abs(dur - proc.durationMs) <= 2, '重编码时长 ' + dur + ' vs ' + proc.durationMs);
    // 显式 fadeMs=50；全静音 → null（没有可保存内容）
    const p2 = PT.processTakeAudio(buf, { fadeMs: 50 });
    assert.equal(p2.applied.fadeLen, Math.round(rate * 0.05));
    const silent = { sampleRate: rate, numberOfChannels: 1, getChannelData: () => new Float32Array(rate) };
    assert.equal(PT.processTakeAudio(silent, {}), null, '全静音返回 null');
    assert.equal(PT.processTakeAudio(null, {}), null);
  });
  check('sliceBuffer 按样本区间切鸭子 buffer（subarray 引用 + 越界夹取）', () => {
    const src = new Float32Array([0, 1, 2, 3, 4, 5]);
    const buf = { sampleRate: 8000, numberOfChannels: 1, getChannelData: () => src };
    const cut = PT.sliceBuffer(buf, 1, 4);
    assert.equal(cut.getChannelData(0).length, 3);
    assert.equal(cut.getChannelData(0)[0], 1);
    assert.equal(cut.getChannelData(0)[2], 3);
    // 越界夹取：start<0 → 0；end>len → len
    const cut2 = PT.sliceBuffer(buf, -5, 99);
    assert.equal(cut2.getChannelData(0).length, 6);
    // 非法：空区间/倒序/坏 buffer → null
    assert.equal(PT.sliceBuffer(buf, 3, 3), null);
    assert.equal(PT.sliceBuffer(buf, 4, 2), null);
    assert.equal(PT.sliceBuffer(null, 0, 1), null);
  });

  // ---------- 智能扒谱 v2 第一期：节拍引擎纯函数（js/practice-tools.js） ----------
  // 用例直接构造合成起音数组（不需要音频文件）；Math.random 允许用于随机列车。
  check('BP_FPS=86 与节拍引擎非法入参契约（E013：null/NaN，不给假值）', () => {
    assert.equal(PT.BP_FPS, 86);
    assert.equal(PT.estimateTempoFromOnsets(null, 20), null);
    assert.equal(PT.estimateTempoFromOnsets([], 20), null);
    assert.equal(PT.estimateTempoFromOnsets([0, 0.5, NaN, 1.5], 21), null, '有效起音 <4 → null');
    assert.equal(PT.estimateTempoFromOnsets([0, 0.5, 1, 1.5], 0), null, 'duration 非法 → null');
    assert.ok(Number.isNaN(PT.estimateBeatPhaseFromOnsets([], 120, 20)), '无有效起音 → NaN');
    assert.ok(Number.isNaN(PT.estimateBeatPhaseFromOnsets([0.5, 1.5], 0, 20)), 'bpm 非法 → NaN');
    assert.ok(Number.isNaN(PT.estimateBeatPhaseFromOnsets([0.5, 1.5], 120, 0)), 'duration 非法 → NaN');
    assert.equal(PT.quantizeBeats(0, 1, 0, 0), null, 'bpm 非法 → null');
    assert.equal(PT.quantizeBeats(NaN, 1, 120, 0), null);
    assert.equal(PT.quantizeBeats(1, 0.9, 120, 0), null, 'end ≤ start → null');
    assert.equal(PT.quantizeBeats(0, 1, 120, NaN), null, 'phase 非法 → null');
    assert.ok(Number.isNaN(PT.tapTempoBpm([])));
    assert.ok(Number.isNaN(PT.tapTempoBpm(null)));
    assert.ok(Number.isNaN(PT.tapTempoBpm([500])), '不足 3 个间隔 → NaN');
    assert.ok(Number.isNaN(PT.tapTempoBpm([500, NaN, 500])), '非有限间隔过滤后不足 3 → NaN');
  });
  check('estimateTempoFromOnsets：120BPM 匀速起音估出 120±2 且高置信', () => {
    const onsets = [];
    for (let k = 0; k <= 40; k++) onsets.push(k * 0.5);   // 0..20s，每 0.5s 一拍
    const r = PT.estimateTempoFromOnsets(onsets, 21);
    assert.ok(r, '返回估计');
    assert.ok(r.bpm >= 118 && r.bpm <= 122, 'bpm=' + r.bpm);
    // 修订 d（2026-12-11）：confidence = 网格覆盖率(1.0) × 峰显著度(~0.5——
    // 匀速周期列车在整倍数滞后上次峰≈主峰) → ~0.5；阈值对齐修订语义，
    // 高于 import.js 的 0.35 低置信回落线。
    assert.ok(r.confidence >= 0.4 && r.confidence <= 1, 'confidence=' + r.confidence);
  });
  check('estimateTempoFromOnsets：90BPM 匀速起音估出 90±2（57/58 帧交替容忍）', () => {
    const onsets = [];
    for (let k = 0; k <= 30; k++) onsets.push(k * (2 / 3)); // 0..20s，每 2/3s 一拍
    const r = PT.estimateTempoFromOnsets(onsets, 21);
    assert.ok(r, '返回估计');
    assert.ok(r.bpm >= 88 && r.bpm <= 92, 'bpm=' + r.bpm);
  });
  check('estimateTempoFromOnsets：150BPM 匀速起音估出 150±2（34/35 帧交替容忍）', () => {
    const onsets = [];
    for (let k = 0; k <= 50; k++) onsets.push(k * 0.4);   // 0..20s，每 0.4s 一拍
    const r = PT.estimateTempoFromOnsets(onsets, 21);
    assert.ok(r, '返回估计');
    assert.ok(r.bpm >= 148 && r.bpm <= 152, 'bpm=' + r.bpm);
  });
  check('estimateTempoFromOnsets：八度反例（0.25 相位带休止）网格覆盖率仍判 120±2、相位 0.25±0.03', () => {
    // 2026-12-11 主代理原型实测踩坑：硬取整脉冲 + 按滞后得分消歧的朴素版会把
    // 这种带休止的旋律跌成 60；网格覆盖率法必须仍判 120（120 覆盖率 100%
    // vs 60 仅 ~53%），且相位锚在 0.25。
    const onsets = [];
    for (let i = 0; i < 8; i++) onsets.push(0.25 + i * 0.5);   // 0.25..3.75
    for (let i = 0; i < 6; i++) onsets.push(4.25 + i * 0.5);   // 0.5s 间歇后 4.25..6.75
    for (let i = 0; i < 5; i++) onsets.push(7.75 + i * 0.5);   // 1s 间歇后 7.75..9.75
    const r = PT.estimateTempoFromOnsets(onsets, 10.5);
    assert.ok(r, '返回估计');
    assert.ok(r.bpm >= 118 && r.bpm <= 122, 'bpm=' + r.bpm + '（朴素法跌成 60）');
    const phase = PT.estimateBeatPhaseFromOnsets(onsets, r.bpm, 10.5);
    assert.ok(Math.abs(phase - 0.25) <= 0.03, 'phase=' + phase);
  });
  check('estimateBeatPhaseFromOnsets：相位 +0.23s 的列车误差 ≤0.03s', () => {
    const onsets = [];
    for (let k = 0; k < 40; k++) onsets.push(0.23 + k * 0.5);
    const phase = PT.estimateBeatPhaseFromOnsets(onsets, 120, 20.5);
    assert.ok(Math.abs(phase - 0.23) <= 0.03, 'phase=' + phase);
  });
  check('estimateTempoFromOnsets：confidence 匀速列车显著高于随机列车', () => {
    const onsets = [];
    for (let k = 0; k <= 40; k++) onsets.push(k * 0.5);
    const uni = PT.estimateTempoFromOnsets(onsets, 21);
    // 5 次随机列车取最高置信，避免单次偶然高企（随机列车各次 bpm 亦无意义）
    let maxRand = 0;
    for (let trial = 0; trial < 5; trial++) {
      const rand = [];
      for (let k = 0; k < 40; k++) rand.push(Math.random() * 20);
      const r = PT.estimateTempoFromOnsets(rand, 21);
      if (r && r.confidence > maxRand) maxRand = r.confidence;
    }
    assert.ok(uni.confidence > maxRand + 0.2, '匀速 ' + uni.confidence + ' vs 随机max ' + maxRand);
  });
  check('tapTempoBpm：[500,500,500]→120，夹取 40–240', () => {
    assert.equal(PT.tapTempoBpm([500, 500, 500]), 120);
    assert.equal(PT.tapTempoBpm([300, 300, 300]), 200, '60000/300=200 在范围内不夹');
    assert.equal(PT.tapTempoBpm([150, 150, 150]), 240, '400 → 上夹 240');
    assert.equal(PT.tapTempoBpm([2500, 2500, 2500]), 40, '24 → 下夹 40');
  });
  check('tapTempoBpm：[480,520,500] 走中位数路径 → 120', () => {
    assert.equal(PT.tapTempoBpm([480, 520, 500]), 120);
    assert.ok(Math.abs(PT.tapTempoBpm([600, 500, 480, 520]) - 60000 / 510) < 1e-6,
      '偶数个取中间两值均值：60000/510');
  });
  check('quantizeBeats：0.999 拍处起音向下取整到 grid（0.875），end 向上取整', () => {
    // bpm120、phase0：0.4995s = 0.999 拍 → floor(0.999/0.125)=7 → 0.875 拍
    const q = PT.quantizeBeats(0.4995, 1.2, 120, 0);
    assert.ok(q, '返回量化区间');
    assert.equal(q.startBeat, 0.875);
    assert.equal(q.endBeat, 2.5, '1.2s=2.4 拍 → ceil(19.2)=20 → 2.5');
  });
  check('quantizeBeats：整格点不下压 / grid 参数 / 最小时值 1×grid', () => {
    // 0.5s = 恰好 1.0 拍：floor(8)=8 → 1.0，不被压到 0.875
    assert.equal(PT.quantizeBeats(0.5, 1.2, 120, 0).startBeat, 1);
    // 显式 grid=1/4：0.45s=0.9 拍 → floor(3.6)=3 → 0.75；1.1s=2.2 拍 → ceil(8.8)=9 → 2.25
    const g4 = PT.quantizeBeats(0.45, 1.1, 120, 0, 0.25);
    assert.equal(g4.startBeat, 0.75);
    assert.equal(g4.endBeat, 2.25);
    // 最小时值：end 紧贴 start 时 ceil−floor 恰好 1 格
    const tight = PT.quantizeBeats(0.5, 0.50001, 120, 0);
    assert.equal(tight.endBeat - tight.startBeat, 0.125, '≥ 1×grid（默认 1/8）');
  });

  // ---------- 智能扒谱 v2 第二期：noteEventsToSong 接线（估速/相位/1/8 量化/力度/重触发拆分） ----------
  // 合成 events 不需要音频文件；imp._internal.noteEventsToSong 即页面同函数。
  const imp = loadImport(L, PT);
  check('noteEventsToSong v2：120BPM 合成事件 → tempo≈120、相位锚定、1/8 网格量化', () => {
    const events = [];
    for (let k = 0; k < 8; k++) {
      events.push({ pitchMidi: 60, startTimeSeconds: k * 0.5, durationSeconds: 0.4, amplitude: 0.5 });
    }
    const song = imp._internal.noteEventsToSong(events, '测试', 120, { includeVelocity: true });
    // tempo = 60000/估得 BPM；120±2 → 491.8..508.5ms
    assert.ok(song.tempo >= 491.8 && song.tempo <= 508.5, 'tempo=' + song.tempo);
    assert.equal(song.tempoFallback, false);
    // 修订 d 置信度口径（2026-12-11）：覆盖率 1.0 × 峰显著度 ~0.5 → ~0.5，
    // 高于 import.js 的 0.35 低置信回落线（旧口径 0.82 的 >0.5 断言不再适用）。
    assert.ok(song.tempoConfidence >= 0.4, 'confidence=' + song.tempoConfidence);
    // 相位 = 0（起音全在 0.5s 倍数上）；网格 1/8 拍：第 j 个音恰起于第 j 拍（间隙 = 休止 0.125）
    let pos = 0, j = 0;
    for (const item of song.notes) {
      if (item[0] === null) { pos += item[2]; continue; }
      assert.equal(item[0] + item[1], 'C4');
      assert.ok(Math.abs(pos - j) < 1e-6, 'note ' + j + ' start=' + pos);
      pos += item[2];
      j++;
    }
    assert.equal(j, 8, '8 个旋律音');
    assert.ok(Math.abs(song.notes[0][2] - 0.875) < 1e-9, 'dur=' + song.notes[0][2] + '（0.4s=0.8 拍上取整到 1/8 网格）');
    // 网格锚定相位：首个音位在相位 0 → beat0AudioSec = 0（不再是「第一个音的原始秒」）
    assert.ok(Math.abs(song.beat0AudioSec - 0) < 1e-9, 'beat0AudioSec=' + song.beat0AudioSec);
    // 力度：全曲同幅 → 归一化 1 → 127；休止保持三元
    assert.equal(song.notes[0][3], 127);
    const rest = song.notes.find((n) => n[0] === null);
    assert.ok(rest && rest.length === 3, '休止三元（无力度元）');
  });
  check('noteEventsToSong v2：起音不足/低置信 → tempo 回落 120 且置 tempoFallback', () => {
    const events = [
      { pitchMidi: 64, startTimeSeconds: 0.2, durationSeconds: 0.3, amplitude: 0.4 },
      { pitchMidi: 67, startTimeSeconds: 1.1, durationSeconds: 0.3, amplitude: 0.4 },
      { pitchMidi: 71, startTimeSeconds: 2.4, durationSeconds: 0.3, amplitude: 0.4 }
    ];
    const song = imp._internal.noteEventsToSong(events, '稀疏', 120, { includeVelocity: true });
    assert.equal(song.tempo, 500, '回落 120BPM → beatMs 500');
    assert.equal(song.tempoFallback, true);
    assert.equal(song.tempoConfidence, 0);
    // 相位锚定 + 整体平移：谱面 0 拍 = 最早量化音位（首条为音符，无前导静默）
    assert.ok(song.notes[0][0] !== null, '首条为音符');
    for (const item of song.notes) {
      if (item[0] !== null) assert.ok(item[3] >= 1 && item[3] <= 127, '力度 1–127');
    }
  });
  check('noteEventsToSong v2：同音重触发拆分（gap<0.04s 且后段≥0.09s → 前音保持自然终点；否则照 v1 连接）', () => {
    // v1 的「小 gap 连接」= prev.end 延到后音起点后仍 push 两音（bundle 实勘
    // noteFramesToTime 是纯映射不合并）——所以「拆成两音」的可观察语义是：
    // 合格对的前音不再延伸吞掉 gap，两音各保留自然时值。
    const mk = (durB) => ([
      { pitchMidi: 60, startTimeSeconds: 0, durationSeconds: 0.5, amplitude: 0.5 },
      { pitchMidi: 60, startTimeSeconds: 0.52, durationSeconds: durB, amplitude: 0.5 }
    ]);
    // 拆：gap 0.02<0.04 且后段 0.12≥0.09 → 前音尾保持 0.5（自然终点）
    const splitMono = imp._internal.monoFromEvents(mk(0.12));
    assert.equal(splitMono.length, 2, '合格对保留两音');
    assert.ok(Math.abs(splitMono[0].end - 0.5) < 1e-9, '前音自然终点 end=' + splitMono[0].end);
    assert.ok(Math.abs(splitMono[1].start - 0.52) < 1e-9 && Math.abs(splitMono[1].end - 0.64) < 1e-9, '后音自持时值');
    // 不拆：后段 0.05s < 0.09 → 照 v1 连接：前音尾延到后音起点（仍两音）
    const joinedMono = imp._internal.monoFromEvents(mk(0.05));
    assert.equal(joinedMono.length, 2, 'v1 连接语义仍 push 两音');
    assert.ok(Math.abs(joinedMono[0].end - 0.52) < 1e-9, '前音尾延到后音起点 end=' + joinedMono[0].end);
    // 不同音的小 gap：照旧连接（拆分只限同音）
    const diffMono = imp._internal.monoFromEvents([
      { pitchMidi: 60, startTimeSeconds: 0, durationSeconds: 0.5, amplitude: 0.5 },
      { pitchMidi: 64, startTimeSeconds: 0.52, durationSeconds: 0.3, amplitude: 0.5 }
    ]);
    assert.ok(Math.abs(diffMono[0].end - 0.52) < 1e-9, '不同音小 gap 照 v1 连接');
  });
  check('noteEventsToSong v2：amplitude 归一化 → 1–127 第 4 元；缺 amplitude 省略；开关缺省关', () => {
    const song = imp._internal.noteEventsToSong([
      { pitchMidi: 60, startTimeSeconds: 0, durationSeconds: 0.3, amplitude: 0.25 },
      { pitchMidi: 64, startTimeSeconds: 0.6, durationSeconds: 0.3, amplitude: 0.5 },
      { pitchMidi: 67, startTimeSeconds: 1.2, durationSeconds: 0.3 }   // 无 amplitude
    ], '力度', 120, { includeVelocity: true });
    const pitched = song.notes.filter((n) => n[0] !== null);
    assert.equal(pitched[0][3], 64, '0.25/0.5 归一化 0.5 → 1+126×0.5=64');
    assert.equal(pitched[1][3], 127, '最大幅 → 127');
    assert.equal(pitched[2].length, 3, '缺 amplitude 的音省略第 4 元');
    // 开关缺省关：notes 全部三元（MIDI 导入路径不受影响的同一保证）
    const off = imp._internal.noteEventsToSong([
      { pitchMidi: 60, startTimeSeconds: 0, durationSeconds: 0.3, amplitude: 0.5 },
      { pitchMidi: 64, startTimeSeconds: 0.6, durationSeconds: 0.3, amplitude: 0.25 }
    ], '关', 120);
    assert.ok(off.notes.every((n) => n.length === 3), '缺省 includeVelocity=false');
  });
  check('noteEventsToSong v2：practice-tools 缺失时退化（兜底 120/锚 t=0/内联同式量化，不假装估过速）', () => {
    const impBare = loadImport(L, null);   // 沙箱不注入 LuoyinPractice
    const events = [];
    for (let k = 0; k < 8; k++) {
      events.push({ pitchMidi: 60, startTimeSeconds: k * 0.5, durationSeconds: 0.4, amplitude: 0.5 });
    }
    const song = impBare._internal.noteEventsToSong(events, '裸沙箱', 120, { includeVelocity: true });
    assert.equal(song.tempo, 500, '无 PT → 兜底 120BPM → beatMs 500');
    assert.equal(song.tempoFallback, true);
    assert.equal(song.tempoConfidence, 0);
    assert.ok(Math.abs(song.beat0AudioSec - 0) < 1e-9, '相位缺省锚 t=0');
    // 内联回退量化与 quantizeBeats 同式：0.4s=0.8 拍上取整 → 时值 0.875
    let j = 0;
    for (const item of song.notes) {
      if (item[0] === null) continue;
      assert.ok(Math.abs(item[2] - 0.875) < 1e-9, 'dur=' + item[2]);
      j++;
    }
    assert.equal(j, 8, '8 个旋律音');
  });

  const songs = loadSongs(L);
  check('曲库数量 91', () => assert.equal(songs.length, 91));
  check('曲库分类齐全', () => {
    const cats = new Set(songs.map((s) => s.category).filter(Boolean));
    ['儿歌', '民歌', '古典', '完整曲', '圣诞', '世界'].forEach((c) => assert.ok(cats.has(c), '缺分类 ' + c));
  });
  check('没有短于 10 秒的曲目', () => {
    for (const s of songs) {
      const sec = s.notes.reduce((sum, n) => sum + (n[2] || 1), 0) * s.tempo / 1000;
      assert.ok(sec >= 10, s.title + ' 只有 ' + sec.toFixed(1) + ' 秒');
    }
  });
  check('完整曲 43 首且不短于 40 秒', () => {
    const full = songs.filter((s) => s.full);
    assert.equal(full.length, 43, '完整曲数量 ' + full.length);
    for (const s of full) {
      const sec = s.notes.reduce((sum, n) => sum + (n[2] || 1), 0) * s.tempo / 1000;
      assert.ok(sec >= 40, s.title + ' 只有 ' + sec.toFixed(1) + ' 秒');
    }
  });
  check('曲名不重复', () => {
    const seen = new Set();
    for (const s of songs) {
      assert.ok(!seen.has(s.title || s.name), '重复曲名 ' + (s.title || s.name));
      seen.add(s.title || s.name);
    }
  });
  check('曲目数据完整', () => {
    const names = new Set(L.NOTE_NAMES);
    for (const s of songs) {
      assert.ok(s.title || s.name, 'title');
      assert.ok(s.notes && s.notes.length, 'notes ' + s.name);
      const diff = s.difficulty || 1;
      assert.ok(diff >= 1 && diff <= 3, 'difficulty ' + s.name);
      assert.ok(s.tempo > 0, 'tempo ' + s.name);
      for (const n of s.notes) {
        if (n[0] === null) continue;
        assert.ok(names.has(n[0]), 'bad note ' + n[0] + ' in ' + s.name);
        assert.ok(n[1] >= 3 && n[1] <= 5, 'octave ' + n[1] + ' in ' + s.name);
        const dur = n[2] || 1;
        assert.ok(dur > 0, 'duration in ' + s.name);
      }
    }
  });

  // ---------- 旋律开头回归：本轮修复曲目的前 N 个发音音（忽略休止） ----------
  // 时值取 n[2] || 1；跨 VM 的 notes 数组用 JSON.stringify 比较。
  // 同一曲目重复出现，是不同修复报告给出的截断/含休止写法，逐条校验同一旋律。
  const MELODY_HEADS = [
    { id: 'pachelbel-canon', name: '帕赫贝尔 · 卡农', expectedHead: 'F#5:2,E5:2,D5:2,C#5:2,B4:2,A4:2,B4:2,C#5:2,D5:0.5,C#5:0.5,D5:0.5,D4:0.5,C#4:0.5,A4:0.5,E4:0.5,F#4:0.5' },
    { id: 'fate-1', name: '贝多芬 · 命运（第一乐章）', expectedHead: 'G4:0.5,G4:0.5,G4:0.5,D#4:2,F4:0.5,F4:0.5,F4:0.5,D4:4,G4:0.5,G4:0.5,G4:0.5,G#4:0.5,G#4:0.5,G#4:0.5,G4:0.5,D#5:0.5' },
    { id: 'troldhaugen-wedding', name: '格里格 · 特罗尔德豪根的婚礼日', expectedHead: 'A4:0.25,B4:0.25,A4:0.25,F#4:0.5,A4:0.5,D5:0.5,F#5:0.5,E5:0.5,D5:0.5,F#4:0.5,A4:0.5,B4:2.75,F#4:0.5,G#4:0.5,A4:0.5,B4:0.5' },
    { id: 'brahms-waltz-39-15', name: '勃拉姆斯 · 圆舞曲 Op.39 No.15', expectedHead: 'C5:1.5,G#4:0.5,G#4:0.5,C5:0.5,C5:1.5,G#4:0.5,G#4:0.5,C5:0.5,C#5:0.5,D#5:0.25,C#5:0.25,C5:1,A#4:1,C5:1.5,G#4:0.5,G#4:0.5' },
    { id: 'handel-gavotte', name: '亨德尔 · 加沃特舞曲', expectedHead: 'G4:0.5,A4:0.5,B4:1,A4:0.5,G4:0.5,D5:1,E5:0.5,F#5:0.5,G5:3,G5:0.5,F#5:0.5,F#5:0.5,E5:0.5,E5:0.5,D5:0.5,D5:0.5' },
    { id: 'schubert-moments-3', name: '舒伯特 · 音乐瞬间 Op.94 No.3', expectedHead: 'A#4:0.25,G#4:0.5,G#4:0.25,A#4:0.25,G#4:0.5,G4:0.5,G#4:0.25,A#4:0.25,C5:1,G#4:0.25,A#4:0.25,C5:1,A#4:0.25,G#4:0.5,G#4:0.25,A#4:0.25' },
    { id: 'tchaikovsky-january', name: '柴可夫斯基 · 四季：一月（炉边）', expectedHead: 'F#4:0.5,G#4:0.25,A4:0.25,G#4:0.5,B4:0.5,E4:0.5,A4:0.5,B4:0.5,C#5:0.5,E5:1,C#5:1,C#5:0.5,D5:0.25,E5:0.25,F#5:0.5,C#5:0.5' },
    { id: 'beethoven-op49-2-menuet', name: '贝多芬 · 奏鸣曲 Op.49 No.2（第二乐章 小步舞曲）', expectedHead: 'G4:0.75,F#4:0.25,F#4:2,F#4:0.75,G4:0.25,G4:2,G4:0.75,B4:0.25,D5:1.5,E5:0.5,D5:0.5,C5:0.5,B4:1,G4:0.5,G4:0.75,F#4:0.25' },
    { id: 'farewell-full', name: '送别（完整版）', expectedHead: 'G4:1,E4:1,G4:1,C5:1,A4:1,C5:1,G4:2,G4:1,C4:1,D4:1,E4:1,D4:1,C4:1,D4:2,G4:1,E4:1' },
    { id: 'jasmine-full', name: '茉莉花（完整四句）', expectedHead: 'E4:1,E4:0.5,G4:0.5,A4:0.5,C5:0.5,C5:0.5,A4:0.5,G4:1,G4:0.5,A4:0.5,G4:1,E4:1,E4:0.5,G4:0.5,A4:0.5,C5:0.5' },
    { id: 'auld-lang-syne-full', name: '友谊地久天长（完整版）', expectedHead: 'A4:0.5,D5:0.75,D5:0.25,D5:0.5,F#5:0.5,E5:0.5,D5:0.5,E5:0.5,F#5:0.5,D5:0.25,D5:0.75,F#5:0.5,A5:0.5,B5:1.5,D5:0.5,A5:0.75' },
    { id: 'o-holy-night', name: 'O Holy Night（圣善夜）', expectedHead: 'E4:1,E4:0.75,E4:0.25,G4:1,G4:0.75,G4:0.25,A4:0.75,A4:0.25,F4:0.75,A4:0.25,C5:2,G4:0.75,G4:0.25,E4:0.75,D4:0.25,C4:1' },
    { id: 'fate-1', name: '贝多芬 · 命运（第一乐章）', expectedHead: 'G4:0.5,G4:0.5,G4:0.5,D#4:2,rest:0.5,F4:0.5,F4:0.5,F4:0.5,D4:4,rest:0.5,G4:0.5,G4:0.5,G4:0.5,rest:0.5,G#4:0.5,G#4:0.5' },
    { id: 'pachelbel-canon', name: '帕赫贝尔 · 卡农', expectedHead: 'F#5:2,E5:2,D5:2,C#5:2,B4:2,A4:2,B4:2,C#5:2,D5:0.5,C#5:0.5,D5:0.5,D4:0.5,C#4:0.5,A4:0.5,E4:0.5,F#4:0.5' },
    { id: 'minuet', name: '巴赫 · 小步舞曲', expectedHead: 'D5:1,G4:0.5,A4:0.5,B4:0.5,C5:0.5,D5:1,G4:1,G4:1,E5:1,C5:0.5,D5:0.5,E5:0.5,F#5:0.5,G5:1,G4:1,G4:1' },
    { id: 'song-12', name: '月光光', expectedHead: 'C4:1,C4:1,C4:1,D4:1,E4:2,D4:2,C4:1,E4:1,D4:1,D4:1,C4:4,D4:1,D4:1,D4:1,D4:1,A3:2' },
    { id: 'song-29', name: '小夜曲', expectedHead: 'A4:0.333333,A#4:0.333333,A4:0.333333,D5:1.5,A4:0.5,G4:0.333333,A4:0.333333,G4:0.333333,D5:1,G4:0.5,A4:1.5,G4:0.5,G4:0.333333,F4:0.333333,E4:0.333333,F4:2' },
    { id: 'song-32', name: '绣荷包', expectedHead: 'A4:1,A4:1,G4:1,E4:1,G4:1,A4:1,G4:1,A4:1,C5:1,A4:1,G4:1,A4:1,A4:1,G4:1,E4:1,D4:1' },
    { id: 'song-33', name: '太阳出来喜洋洋', expectedHead: 'D5:1,E5:1,D5:1,C5:1,D5:2,E5:1,C5:1,D5:1,E5:1,D5:1,D5:1,C5:1,A4:1,G4:1,A4:1,C5:1' },
    { id: 'song-34', name: '黄杨扁担', expectedHead: 'E4:1,G4:1,E4:1,G4:1,E4:1,G4:1,E4:1,G4:1,G4:1,E4:1,G4:2,A4:1,A4:1,G4:1,E4:1,G4:2' },
    { id: 'song-35', name: '槐花几时开', expectedHead: 'C5:1,C5:1,C5:1,A4:1,A4:1,G4:1,C5:1,A4:1,A4:1,G4:1,A4:1,G4:1,E4:4,G4:2,G4:2,E4:1' },
    { id: 'song-36', name: '龙船调', expectedHead: 'E5:1,C5:1,C5:1,C5:1,E5:1,C5:1,D5:2,C5:1,D5:1,E5:1,G5:4,G5:1,E5:1,D5:1,C5:1,D5:1' },
    { id: 'song-37', name: '无锡景', expectedHead: 'A4:1,A4:1,G4:1,A4:1,D5:2,C5:1,D5:1,C5:1,A4:1,G4:2,A4:1,C5:1,C5:1,C5:1,A4:1,G4:1' },
    { id: 'song-38', name: '达坂城的姑娘', expectedHead: 'A4:0.5,A4:0.5,A4:0.5,A4:0.5,C5:1,C5:1,D5:0.5,E5:0.5,D5:0.5,C5:0.5,C5:1,A4:1,D5:0.5,E5:0.5,C5:1,D5:0.5' },
    { id: 'song-39', name: '阿里郎', expectedHead: 'G4:1.5,A4:0.5,G4:0.5,A4:0.5,C5:1.5,D5:0.5,C5:0.5,D5:0.5,E5:1,D5:0.5,E5:0.5,C5:0.5,A4:0.5,G4:1.5,A4:0.5,G4:0.5' },
    { id: 'song-40', name: '桔梗谣', expectedHead: 'E4:1,E4:1,E4:1,E4:1,E4:1,D4:0.5,E4:0.5,G4:1,G4:1,A4:0.5,G4:0.5,E4:1.5,D4:0.5,C4:1,E4:2,E4:1' },
    { id: 'song-41', name: '卖报歌', expectedHead: 'G4:1,G4:1,G4:2,G4:1,G4:1,G4:2,E4:1,G4:1,A4:1,G4:1,E4:2,D4:1,E4:1,G4:2,G4:1,E4:1' },
    { id: 'song-45', name: '舒伯特 · 鳟鱼', expectedHead: 'A4:0.5,D5:0.5,D5:0.5,F#5:0.5,F#5:0.5,D5:1,A4:0.5,A4:0.5,A4:0.75,A4:0.25,E5:0.25,D5:0.25,C#5:0.25,B4:0.25,A4:1,A4:0.5' },
    { id: 'song-46', name: '舒伯特 · 野玫瑰', expectedHead: 'E4:0.5,E4:0.5,E4:0.5,E4:0.5,G4:0.25,F4:0.25,F4:0.25,E4:0.25,D4:1,D4:0.5,D4:0.5,E4:0.5,F4:0.5,G4:1,C5:0.5,E4:0.5' },
    { id: 'song-56', name: '斯卡布罗集市', expectedHead: 'A4:2,A4:1,E5:1,E5:1,E5:1,B4:1.5,C5:0.5,B4:1,A4:3,E5:1,G5:1,A5:2,G5:1,E5:1,F#5:1,D5:1' },
    { id: 'song-57', name: '伦敦德里小调 / Danny Boy', expectedHead: 'B4:0.5,C5:0.5,D5:0.5,E5:1.5,D5:0.5,E5:0.5,A5:0.5,G5:0.5,E5:0.5,D5:0.5,C5:0.5,A4:1.5,C5:0.5,E5:0.5,F5:0.5,G5:1.5' },
    { id: 'song-58', name: '夏天最后的玫瑰', expectedHead: 'C4:0.75,D4:0.25,E4:1,C5:0.5,B4:0.5,A4:0.75,G4:0.25,G4:0.5,E4:1.5,C4:0.75,D4:0.25,E4:1,G4:0.5,E4:0.5,D4:0.75,C4:0.25' },
    { id: 'song-59', name: '红河谷', expectedHead: 'G4:1,C5:1,E5:2,E5:1,E5:1,E5:2,D5:1,E5:1,D5:1,C5:3,C5:2,G4:1,C5:1,E5:2,C5:1,E5:1' },
    { id: 'song-60', name: '牧场上的家', expectedHead: 'G4:1,G4:1,C5:1,D5:1,E5:2,C5:0.5,B4:0.5,A4:1,F5:1,F5:1,F5:2,E5:0.5,F5:0.5,G5:1.5,C5:0.5,C5:1' },
    { id: 'song-62', name: '桑塔露琪亚', expectedHead: 'G4:1,G4:1.5,C5:0.5,C5:0.5,B4:0.5,B4:2,F4:1,F4:1.5,A4:0.5,A4:0.5,G4:0.5,G4:2,E4:1,A4:1,G4:1,G4:0.5' },
    { id: 'song-63', name: '我的太阳', expectedHead: 'G4:0.5,F4:0.5,E4:0.5,D4:1,C4:1,C4:0.5,D4:0.5,E4:0.5,C4:0.5,B3:1,A3:1,A3:0.5,B3:0.5,C4:0.5,D4:0.5,B3:0.75' },
    { id: 'song-64', name: '重归苏莲托', expectedHead: 'E4:0.5,F#4:0.5,G4:0.5,A4:0.5,B4:0.5,G4:0.5,B4:1,B4:2,A4:0.5,B4:0.5,C5:0.5,A4:0.5,C5:0.5,A4:0.5,E5:1,E5:2' },
    { id: 'fate-1', name: '贝多芬 · 命运（第一乐章）', expectedHead: 'G4:0.5,G4:0.5,G4:0.5,D#4:2' },
    { id: 'pachelbel-canon', name: '帕赫贝尔 · 卡农', expectedHead: 'F#5:2,E5:2,D5:2,C#5:2,B4:2,A4:2,B4:2,C#5:2' }
  ];
  check('曲目旋律开头回归', () => {
    for (const entry of MELODY_HEADS) {
      const song = songs.find((s) =>
        (entry.id && s.id === entry.id) || s.title === entry.name || s.name === entry.name);
      assert.ok(song, '找不到曲目 ' + entry.id + ' / ' + entry.name);
      // expectedHead 里出现 rest:* 占位时同样剔除，保持“只比发音音”的口径
      const want = entry.expectedHead.split(',').filter((t) => !t.startsWith('rest:'));
      const got = song.notes
        .filter((n) => n[0] !== null)
        .slice(0, want.length)
        .map((n) => n[0] + n[1] + ':' + (n[2] || 1));
      assert.equal(JSON.stringify(got), JSON.stringify(want), entry.name + ' (' + entry.id + ') 开头音');
    }
  });

  check('MIDI 导入解析', () => {
    const buf = readFileSync(join(root, 'tests/fixtures/c-major.mid'));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const song = imp.parseMidiBuffer(ab, 'c-major.mid');
    assert.equal(song.imported, true);
    assert.ok(song.notes.filter((n) => n[0]).length === 8, 'note count');
    assert.ok(song.notes.every((n) => n.length === 3), 'MIDI 导入路径不带力度元（includeVelocity 缺省关）');
    const firstTwo = song.notes.filter((n) => n[0]).slice(0, 2).map((n) => [n[0], n[1]]);
    assert.equal(JSON.stringify(firstTwo), JSON.stringify([['C', 4], ['D', 4]]));
  });
  check('MIDI 非法文件报错', () => {
    const ab = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]).buffer;
    assert.throws(() => imp.parseMidiBuffer(ab, 'bad.mid'));
  });

  // 异步用例（fake IDB 等）全部落定后再出结果
  if (pending.length) await Promise.all(pending);
  return results;
}

if (process.argv[1] && process.argv[1].endsWith('unit.mjs')) {
  run().then((results) => {
    let failed = 0;
    for (const r of results) {
      if (!r.ok) failed++;
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.ok ? '' : ' — ' + r.error));
    }
    console.log(`\n${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
  });
}
