// 落音小程序 · 音高 / 音名 / 键床布局（纯函数，可单独测试）
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const WHITE_PC = [0, 2, 4, 5, 7, 9, 11];
const BLACK_AFTER = [0, 1, 3, 4, 5]; // 每个八度里，白键 i 后面有黑键
const START_OCTAVE = 3;
const OCTAVES = 3;
const WHITE_COUNT = OCTAVES * 7; // 21 键，C3-B5

const SOLFEGE = {
  C: 'do', 'C#': '♯do', D: 're', 'D#': '♯re', E: 'mi', F: 'fa',
  'F#': '♯fa', G: 'sol', 'G#': '♯sol', A: 'la', 'A#': '♯la', B: 'si'
};

function midiOf(note, octave) {
  const i = NOTE_NAMES.indexOf(note);
  if (i < 0) return 60;
  return 12 * (octave + 1) + i;
}

function freqOf(midi, a4) {
  return (a4 || 440) * Math.pow(2, (midi - 69) / 12);
}

// 小字组：中央 C（C4）= c1，C3 = c；黑键用 ♯c1
function noteLabel(note, octave, system) {
  const flat = note.replace('#', '♯');
  if (system === 'scientific') return flat + octave;
  if (system === 'yamaha') return flat + (octave - 1);
  if (system === 'solfege') {
    const s = SOLFEGE[note] || flat;
    return octave >= 4 ? s + (octave - 3) : s;
  }
  const letter = flat.toLowerCase();
  if (octave <= 3) return letter;
  return letter + (octave - 3);
}

/**
 * 生成横屏键床几何。坐标单位是 canvas CSS px。
 * @param {number} width
 * @param {number} height
 * @param {object} opts { noteSystem, hudHeight }
 */
function buildLayout(width, height, opts) {
  const o = opts || {};
  const padX = 8;
  const gap = 2;
  const hud = o.hudHeight || 44;
  const whiteW = (width - padX * 2 - gap * (WHITE_COUNT - 1)) / WHITE_COUNT;
  const keyH = Math.max(140, Math.min(170, Math.round((height - hud) * 0.44)));
  const keyTop = height - keyH;
  const blackW = whiteW * 0.62;
  const blackH = keyH * 0.62;
  const keys = [];
  const whiteKeys = [];

  let wi = 0;
  for (let oi = 0; oi < OCTAVES; oi++) {
    const octave = START_OCTAVE + oi;
    for (let i = 0; i < WHITE_PC.length; i++) {
      const note = NOTE_NAMES[WHITE_PC[i]];
      const x = padX + wi * (whiteW + gap);
      const key = {
        noteId: note + octave,
        note: note,
        octave: octave,
        midi: midiOf(note, octave),
        x: x,
        y: keyTop,
        w: whiteW,
        h: keyH,
        black: false,
        label: noteLabel(note, octave, o.noteSystem)
      };
      keys.push(key);
      whiteKeys.push(key);
      wi++;
    }
  }

  // 黑键压在白键分界线上，后加入，命中时优先
  let idx = 0;
  for (let oi = 0; oi < OCTAVES; oi++) {
    const octave = START_OCTAVE + oi;
    for (let i = 0; i < WHITE_PC.length; i++) {
      if (BLACK_AFTER.indexOf(i) < 0) { idx++; continue; }
      const note = NOTE_NAMES[WHITE_PC[i] + 1];
      const boundary = whiteKeys[idx].x + whiteW + gap / 2;
      keys.push({
        noteId: note + octave,
        note: note,
        octave: octave,
        midi: midiOf(note, octave),
        x: boundary - blackW / 2,
        y: keyTop,
        w: blackW,
        h: blackH,
        black: true,
        label: noteLabel(note, octave, o.noteSystem)
      });
      idx++;
    }
  }

  return {
    width: width,
    height: height,
    padX: padX,
    whiteW: whiteW,
    gap: gap,
    keyTop: keyTop,
    keyH: keyH,
    blackW: blackW,
    blackH: blackH,
    laneTop: hud,
    laneBottom: keyTop,
    keys: keys,
    whiteKeys: whiteKeys
  };
}

function hitTest(layout, x, y) {
  if (!layout || y < layout.keyTop) return null;
  const keys = layout.keys;
  // 黑键在上层，先命中；再命中白键
  for (let i = keys.length - 1; i >= 0; i--) {
    const k = keys[i];
    if (!k.black) continue;
    if (y <= layout.keyTop + layout.blackH && x >= k.x && x <= k.x + k.w) return k;
  }
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k.black) continue;
    if (x >= k.x && x <= k.x + k.w && y >= k.y) return k;
  }
  return null;
}

module.exports = {
  NOTE_NAMES,
  WHITE_PC,
  WHITE_COUNT,
  START_OCTAVE,
  OCTAVES,
  midiOf,
  freqOf,
  noteLabel,
  buildLayout,
  hitTest
};
