/* ============================================================
   落音 PianoFall v4.23 — 练习工具纯函数层（spec §4 F1/F3）
   经典 script：浏览器挂 window.LuoyinPractice；
   module.exports 分支兼容 Node 单测（site/tests/unit.mjs）。
   v4.23 C1：countInPlan（预备拍时序计划）。
   v4.23 C2：smfEncode / smfToBlob（自写 Standard MIDI File 编码，
   零依赖；数据模型参考 MidiWriterJS（MIT）的 Track/NoteEvent 思路，
   代码自写。音名单一真源仍是 Luoyin.noteToMidi，本文件不重复实现）。
   ============================================================ */
(function () {
  'use strict';

  /**
   * 预备拍计划（spec §4 F1 时序规则）。
   * @param {number} beatSec 每拍秒数（= play.beatMs / 1000）
   * @returns {null|{beats:number, clickStep:number, duration:number, numerals:string[]}}
   *   beats     预备拍数：默认 4；总长上限 4s，超限按 2 拍递减，下限 2 拍
   *             （月光新手 1.54s/拍 → 4 拍 6.16s 超限 → 2 拍 3.08s）
   *   clickStep click 间隔：慢拍（>0.8s/拍）用八分 click 细分（1 & 2 & …），数字仍按拍
   *   duration  预备拍总时长（秒）= beats × beatSec
   *   numerals  逐拍显示的数字（['4','3','2','1'] 或 ['2','1']）
   *   beatSec 非有限数或 ≤0 时返回 null：调用方跳过 count-in 走原路径（F1 降级）。
   *           与 error.md E013 同一原则——查不到/非法就返回"空"，绝不给能参与运算的假值。
   */
  function countInPlan(beatSec) {
    if (typeof beatSec !== 'number' || !isFinite(beatSec) || beatSec <= 0) return null;
    var beats = 4;
    while (beats > 2 && beats * beatSec > 4.0) beats -= 2;
    var sub = beatSec > 0.8 ? 2 : 1;
    return {
      beats: beats,
      clickStep: beatSec / sub,
      duration: beats * beatSec,
      numerals: beats === 4 ? ['4', '3', '2', '1'] : ['2', '1']
    };
  }

  /**
   * 自写 SMF（Standard MIDI File）编码器（spec §4 F3）。
   * @param {Array<{midi:number,on:number,off:number}>} notes 音符列表，
   *        on/off 为秒（audioCtx.currentTime 时钟）
   * @param {{ppq?:number,bpm?:number}} opts ppq 默认 480；bpm 默认 96
   *        （演奏中录制由调用方传 60000/play.beatMs，自由录制传 96）
   * @returns {Uint8Array} 完整 .mid 字节：MThd(format 0, 1 轨) + MTrk
   *        （tempo meta + note on/off 的 delta ticks + End of Track）。
   * 契约：
   *   - delta tick = round((t − t0) × bpm / 60 × ppq)，t0 = 最早的 on；
   *   - 同一 tick 上 off 先于 on（同音重触发不粘住）；
   *   - off 缺失 / 非有限 / ≤ on 的事件整条跳过——宁可少一个音，不要错误数据
   *     （error.md E013 同一原则）；midi 夹不到 0–127 的同样跳过。
   */
  function smfEncode(notes, opts) {
    opts = opts || {};
    var ppq = (typeof opts.ppq === 'number' && isFinite(opts.ppq) && opts.ppq > 0) ? Math.round(opts.ppq) : 480;
    var bpm = (typeof opts.bpm === 'number' && isFinite(opts.bpm) && opts.bpm > 0) ? opts.bpm : 96;
    var list = [];
    if (notes && notes.length) {
      for (var i = 0; i < notes.length; i++) {
        var n = notes[i];
        if (!n || typeof n.midi !== 'number' || !isFinite(n.midi)) continue;
        var midi = Math.round(n.midi);
        if (midi < 0 || midi > 127) continue;
        if (typeof n.on !== 'number' || !isFinite(n.on)) continue;
        if (typeof n.off !== 'number' || !isFinite(n.off) || n.off <= n.on) continue;
        list.push({ on: true, midi: midi, t: n.on });
        list.push({ on: false, midi: midi, t: n.off });
      }
    }
    var t0 = list.length ? list[0].t : 0;
    for (var j = 1; j < list.length; j++) { if (list[j].t < t0) t0 = list[j].t; }
    var ticksPerSec = bpm / 60 * ppq;
    for (var k = 0; k < list.length; k++) {
      list[k].tick = Math.max(0, Math.round((list[k].t - t0) * ticksPerSec));
    }
    list.sort(function (a, b) {
      if (a.tick !== b.tick) return a.tick - b.tick;
      if (a.on !== b.on) return a.on ? 1 : -1;   // 同 tick：off 先于 on
      return a.midi - b.midi;
    });

    var out = [];
    var push = function () { for (var q = 0; q < arguments.length; q++) out.push(arguments[q] & 0xFF); };
    var push32 = function (v) {
      push((v >> 24) & 0xFF, (v >> 16) & 0xFF, (v >> 8) & 0xFF, v & 0xFF);
    };
    var pushVar = function (v) {
      v = Math.max(0, Math.round(v));
      var buf = [v & 0x7F];
      v = Math.floor(v / 128);
      while (v > 0) { buf.push(v & 0x7F); v = Math.floor(v / 128); }
      for (var q = buf.length - 1; q >= 0; q--) out.push(q === 0 ? buf[q] : (buf[q] | 0x80));
    };

    // MThd：format 0、1 轨、division = ppq（ticks per quarter note）
    push(0x4D, 0x54, 0x68, 0x64);
    push32(6);
    push(0x00, 0x00, 0x00, 0x01, (ppq >> 8) & 0xFF, ppq & 0xFF);

    // MTrk：tempo meta（FF 51 03 微秒/四分音符）+ note on/off + EOT
    var track = [];
    var tpush = function () { for (var q = 0; q < arguments.length; q++) track.push(arguments[q] & 0xFF); };
    var tvar = function (v) {
      v = Math.max(0, Math.round(v));
      var buf = [v & 0x7F];
      v = Math.floor(v / 128);
      while (v > 0) { buf.push(v & 0x7F); v = Math.floor(v / 128); }
      for (var q = buf.length - 1; q >= 0; q--) track.push(q === 0 ? buf[q] : (buf[q] | 0x80));
    };
    var usPerQuarter = Math.round(60000000 / bpm);
    tvar(0);
    tpush(0xFF, 0x51, 0x03, (usPerQuarter >> 16) & 0xFF, (usPerQuarter >> 8) & 0xFF, usPerQuarter & 0xFF);
    var lastTick = 0;
    for (var m = 0; m < list.length; m++) {
      tvar(list[m].tick - lastTick);
      lastTick = list[m].tick;
      tpush(list[m].on ? 0x90 : 0x80, list[m].midi, list[m].on ? 0x64 : 0x40);
    }
    tvar(0);
    tpush(0xFF, 0x2F, 0x00);   // End of Track

    push(0x4D, 0x54, 0x72, 0x6B);
    push32(track.length);
    for (var p = 0; p < track.length; p++) out.push(track[p]);
    return new Uint8Array(out);
  }

  /** smfEncode 的浏览器落盘形态；无 Blob 环境（Node vm 沙箱）返回 null。 */
  function smfToBlob(notes, opts) {
    if (typeof Blob === 'undefined') return null;
    try {
      return new Blob([smfEncode(notes, opts)], { type: 'audio/midi' });
    } catch (e) {
      return null;
    }
  }

  var api = { countInPlan: countInPlan, smfEncode: smfEncode, smfToBlob: smfToBlob };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;             // Node 单测
  }
  if (typeof window !== 'undefined') {
    window.LuoyinPractice = api;      // 浏览器
  }
})();
