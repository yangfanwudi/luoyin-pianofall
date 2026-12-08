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

function loadImport(Luoyin) {
  const context = {
    window: {},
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

export function run() {
  const L = loadConfig();
  const results = [];
  const check = (name, fn) => {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, error: e.message }); }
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
    assert.equal(L.VERSION, '4.23.0');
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

  const imp = loadImport(L);
  check('MIDI 导入解析', () => {
    const buf = readFileSync(join(root, 'tests/fixtures/c-major.mid'));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const song = imp.parseMidiBuffer(ab, 'c-major.mid');
    assert.equal(song.imported, true);
    assert.ok(song.notes.filter((n) => n[0]).length === 8, 'note count');
    const firstTwo = song.notes.filter((n) => n[0]).slice(0, 2).map((n) => [n[0], n[1]]);
    assert.equal(JSON.stringify(firstTwo), JSON.stringify([['C', 4], ['D', 4]]));
  });
  check('MIDI 非法文件报错', () => {
    const ab = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]).buffer;
    assert.throws(() => imp.parseMidiBuffer(ab, 'bad.mid'));
  });

  return results;
}

if (process.argv[1] && process.argv[1].endsWith('unit.mjs')) {
  const results = run();
  let failed = 0;
  for (const r of results) {
    if (!r.ok) failed++;
    console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.ok ? '' : ' — ' + r.error));
  }
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
