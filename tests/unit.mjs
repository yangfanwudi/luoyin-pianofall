import { readFileSync } from 'node:fs';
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
    assert.equal(L.noteLabel('C', 3), 'c');
    assert.equal(L.noteLabel('C', 4), 'c1');
    assert.equal(L.noteLabel('C#', 4), '♯c1');
    assert.equal(L.noteLabel('B', 5), 'b2');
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
