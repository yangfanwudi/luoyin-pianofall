/* ============================================================
   落音 PianoFall v4.23 — 练习工具纯函数层（spec §4 F1/F3）
   经典 script：浏览器挂 window.LuoyinPractice；
   module.exports 分支兼容 Node 单测（site/tests/unit.mjs）。
   v4.23 C1：countInPlan（预备拍时序计划）。
   v4.23 C2：smfEncode / smfToBlob（自写 Standard MIDI File 编码，
   零依赖；数据模型参考 MidiWriterJS（MIT）的 Track/NoteEvent 思路，
   代码自写。音名单一真源仍是 Luoyin.noteToMidi，本文件不重复实现）。
   v4.24 C2：smfEncode MIDI v2 扩展（Track Name / ProgramChange / CC64
   延音踏板，全部 opt-in；MidiWriterJS 参考与署名不变）。
   智能扒谱 v2 第一期：节拍引擎纯函数（2026-12-11 主代理原型实测修订）——
   BP_FPS=86（Basic Pitch 输出帧率 = 22050Hz / hop 256 ≈ 86.13，取整）；
   estimateTempoFromOnsets（起音铺 86FPS 脉冲列车 ±3 帧高斯软峰 → 60–180BPM
   滞后窗一维自相关 → 双/半倍歧义用网格覆盖率消解：候选按最优相位折叠统计
   压线占比，占比接近以 70–150 BPM 先验决胜 → {bpm, confidence=覆盖率×峰显著度}）、
   estimateBeatPhaseFromOnsets（0..(60/bpm) 秒窗 10ms 步长梳状高斯打分求
   首拍相位）、tapTempoBpm（点击间隔中位数 → BPM，截 40–240）、
   quantizeBeats（秒→拍按真实拍点量化；替代 import.js 写死 120BPM 的
   机械谱面，接线属下一期）。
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
   * @param {{ppq?:number,bpm?:number,trackName?:string,program?:number,
   *         cc64?:Array<{on:number,off:number}>}} opts
   *        ppq 默认 480；bpm 默认 96（演奏中录制由调用方传 60000/play.beatMs，
   *        自由录制传 96）；v4.24 MIDI v2 扩展（全部 opt-in：不传则产物与 v1
   *        逐字节一致，既有单测/对拍不受影响）——
   *        trackName：Track Name meta（FF 03，按字符写 ASCII 字节）；
   *        program：GM 1-based 音色号（1 = Acoustic Grand Piano），写
   *        ProgramChange（0xC0）前转 0-based 字节（事件形状参考 MidiWriterJS，
   *        MIT，代码自写——THIRD_PARTY_NOTICES.md 已署名）；
   *        cc64：延音踏板（controller 64）按下/抬起事件，on/off 为秒。
   * @returns {Uint8Array} 完整 .mid 字节：MThd(format 0, 1 轨) + MTrk
   *        （Track Name + SetTempo + ProgramChange 头部 + note/CC on/off 的
   *        delta ticks + End of Track）。
   * 契约：
   *   - delta tick = round((t − t0) × bpm / 60 × ppq)，t0 = 最早的 on；
   *   - 同一 tick 上 off 先于 on（同音重触发不粘住），note 先于 CC；
   *   - note：off 缺失 / 非有限 / ≤ on 的事件整条跳过——宁可少一个音，不要
   *     错误数据（error.md E013 同一原则）；midi 夹不到 0–127 的同样跳过；
   *   - CC64：on 非有限跳过整条；off 缺失 / ≤ on 只写 on（踏板踩到曲终的
   *     off 由调用方在停录时按采集终点补）。
   */
  function smfEncode(notes, opts) {
    opts = opts || {};
    var ppq = (typeof opts.ppq === 'number' && isFinite(opts.ppq) && opts.ppq > 0) ? Math.round(opts.ppq) : 480;
    var bpm = (typeof opts.bpm === 'number' && isFinite(opts.bpm) && opts.bpm > 0) ? opts.bpm : 96;
    var trackName = (typeof opts.trackName === 'string' && opts.trackName.length) ? opts.trackName : '';
    var program = -1;   // -1 = 不写 ProgramChange
    if (typeof opts.program === 'number' && isFinite(opts.program) && opts.program >= 1 && opts.program <= 128) {
      program = Math.min(127, Math.round(opts.program) - 1);   // GM 1-based → wire 0-based
    }
    var list = [];
    if (notes && notes.length) {
      for (var i = 0; i < notes.length; i++) {
        var n = notes[i];
        if (!n || typeof n.midi !== 'number' || !isFinite(n.midi)) continue;
        var midi = Math.round(n.midi);
        if (midi < 0 || midi > 127) continue;
        if (typeof n.on !== 'number' || !isFinite(n.on)) continue;
        if (typeof n.off !== 'number' || !isFinite(n.off) || n.off <= n.on) continue;
        list.push({ on: true, cc: false, midi: midi, t: n.on });
        list.push({ on: false, cc: false, midi: midi, t: n.off });
      }
    }
    if (opts.cc64 && opts.cc64.length) {
      for (var ci = 0; ci < opts.cc64.length; ci++) {
        var cc = opts.cc64[ci];
        if (!cc || typeof cc.on !== 'number' || !isFinite(cc.on)) continue;
        list.push({ on: true, cc: true, midi: -1, t: cc.on });
        if (typeof cc.off === 'number' && isFinite(cc.off) && cc.off > cc.on) {
          list.push({ on: false, cc: true, midi: -1, t: cc.off });
        }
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
      if (a.cc !== b.cc) return a.cc ? 1 : -1;   // 同 tick 再 note 先于 CC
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

    // MTrk：Track Name + SetTempo（FF 51 03 微秒/四分音符）+ ProgramChange
    // + note/CC64 on/off + EOT（v4.24 MIDI v2：轨名/音色/踏板全部 opt-in）
    var track = [];
    var tpush = function () { for (var q = 0; q < arguments.length; q++) track.push(arguments[q] & 0xFF); };
    var tvar = function (v) {
      v = Math.max(0, Math.round(v));
      var buf = [v & 0x7F];
      v = Math.floor(v / 128);
      while (v > 0) { buf.push(v & 0x7F); v = Math.floor(v / 128); }
      for (var q = buf.length - 1; q >= 0; q--) track.push(q === 0 ? buf[q] : (buf[q] | 0x80));
    };
    if (trackName) {
      tvar(0);
      tpush(0xFF, 0x03, trackName.length);   // Track Name meta；长度按字符数（ASCII 即字节数）
      for (var nm = 0; nm < trackName.length; nm++) tpush(trackName.charCodeAt(nm) & 0xFF);
    }
    var usPerQuarter = Math.round(60000000 / bpm);
    tvar(0);
    tpush(0xFF, 0x51, 0x03, (usPerQuarter >> 16) & 0xFF, (usPerQuarter >> 8) & 0xFF, usPerQuarter & 0xFF);
    if (program >= 0) {
      tvar(0);
      tpush(0xC0, program);   // ProgramChange：GM 1-based piano=1 → wire 0x00（Acoustic Grand）
    }
    var lastTick = 0;
    for (var m = 0; m < list.length; m++) {
      tvar(list[m].tick - lastTick);
      lastTick = list[m].tick;
      if (list[m].cc) tpush(0xB0, 0x40, list[m].on ? 0x7F : 0x00);   // CC64 延音踏板
      else tpush(list[m].on ? 0x90 : 0x80, list[m].midi, list[m].on ? 0x64 : 0x40);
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

  // ============================================================
  // v4.23 录音棚核心重构：WAV 编码 / webm Duration 补丁 / Take 库
  // ============================================================

  function writeAscii(u8, pos, str) {
    for (var i = 0; i < str.length; i++) u8[pos + i] = str.charCodeAt(i);
  }

  /**
   * 16-bit PCM WAV 编码器（v4.23 录音棚核心重构 R1）。
   * 模式参考 audiobuffer-to-wav（MIT，https://github.com/Jam3/audiobuffer-to-wav）：
   * RIFF/WAVE 布局与「sample<0 乘 0x8000、否则乘 0x7FFF」的定标一致；代码自写、零依赖。
   * @param {object} buffer 鸭子类型 AudioBuffer：
   *   { sampleRate:number, numberOfChannels:1|2, getChannelData(i):Float32Array }
   *   Node 单测可传同形假对象；浏览器直接传 audioCtx.createBuffer 的成品。
   * @returns {Uint8Array|null} 完整 WAV 字节；非法入参返回 null
   *   （E013 原则：不给能落盘的假字节，调用方按编码失败收尾）。
   */
  function wavEncode(buffer) {
    if (!buffer || typeof buffer.getChannelData !== 'function') return null;
    var numCh = buffer.numberOfChannels | 0;
    if (numCh < 1 || numCh > 2) return null;
    var sampleRate = buffer.sampleRate;
    if (typeof sampleRate !== 'number' || !isFinite(sampleRate) || sampleRate <= 0) return null;
    var numFrames = 0;
    var channels = [];
    for (var c = 0; c < numCh; c++) {
      var data = buffer.getChannelData(c);
      if (!data || typeof data.length !== 'number') return null;
      channels.push(data);
      if (c === 0) numFrames = data.length;
      else if (data.length !== numFrames) return null;   // 声道长度不一致：拒绝
    }
    var blockAlign = numCh * 2;
    var dataSize = numFrames * blockAlign;
    var out = new Uint8Array(44 + dataSize);
    var view = new DataView(out.buffer);
    writeAscii(out, 0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(out, 8, 'WAVE');
    writeAscii(out, 12, 'fmt ');
    view.setUint32(16, 16, true);                 // fmt 块长 16
    view.setUint16(20, 1, true);                  // 无压缩 PCM
    view.setUint16(22, numCh, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);   // byteRate
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);                 // bitsPerSample
    writeAscii(out, 36, 'data');
    view.setUint32(40, dataSize, true);
    // 一次性 O(n) 交错写（每条 take 只跑一次，非热循环）；NaN 写 0，越界 clamp
    var offset = 44;
    for (var i = 0; i < numFrames; i++) {
      for (var ch = 0; ch < numCh; ch++) {
        var s = channels[ch][i];
        if (s !== s) s = 0;                       // NaN → 0（显式化，不等 Int16Array 兜底）
        else if (s > 1) s = 1;
        else if (s < -1) s = -1;
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        offset += 2;
      }
    }
    return out;
  }

  /** wavEncode 的浏览器落盘形态；无 Blob 环境（Node vm 沙箱）返回 null。 */
  function wavToBlob(buffer) {
    if (typeof Blob === 'undefined') return null;
    var bytes = wavEncode(buffer);
    if (!bytes) return null;
    try { return new Blob([bytes], { type: 'audio/wav' }); } catch (e) { return null; }
  }

  /**
   * 从 WAV 字节解析时长（ms）（v4.23 录音棚核心重构 R1）。
   * 走完整 chunk 链（fmt 的 byteRate + data 的 size），不假定 data 紧跟头 44 字节；
   * 非无压缩 PCM / 结构不完整 / byteRate=0 → null（E013：不产假时长）。
   */
  function wavDurationMs(bytes) {
    if (!bytes || bytes.length < 44) return null;
    var b = (bytes && bytes.buffer && typeof bytes.length === 'number') ? bytes : new Uint8Array(bytes);
    if (b[0] !== 0x52 || b[1] !== 0x49 || b[2] !== 0x46 || b[3] !== 0x46) return null;   // RIFF
    if (b[8] !== 0x57 || b[9] !== 0x41 || b[10] !== 0x56 || b[11] !== 0x45) return null; // WAVE
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    var pos = 12;
    var byteRate = 0;
    var dataSize = 0;
    var sawFmt = false;
    var sawData = false;
    while (pos + 8 <= b.length) {
      var id = String.fromCharCode(b[pos], b[pos + 1], b[pos + 2], b[pos + 3]);
      var size = dv.getUint32(pos + 4, true);
      if (id === 'fmt ') {
        if (pos + 8 + 16 > b.length) return null;
        if (dv.getUint16(pos + 8, true) !== 1) return null;   // 只认 PCM
        byteRate = dv.getUint32(pos + 8 + 8, true);
        sawFmt = true;
      } else if (id === 'data') {
        dataSize = size;
        sawData = true;
      }
      pos += 8 + size + (size & 1);   // chunk 按偶数字节对齐
      if (sawFmt && sawData) break;
    }
    if (!sawFmt || !sawData || byteRate <= 0) return null;
    return Math.round(dataSize / byteRate * 1000);
  }

  // —— EBML 基础（patchWebmDuration 专用，非通用解析器） ——

  /** EBML ID：首字节前导 0 的个数 = ID 字节数（1–4）；返回 {value, length} 或 null。 */
  function ebmlReadId(u8, pos) {
    if (pos < 0 || pos >= u8.length) return null;
    var first = u8[pos];
    if (first === 0) return null;
    var len = 1;
    var mask = 0x80;
    while (!(first & mask)) { len++; mask >>= 1; if (len > 4) return null; }
    if (pos + len > u8.length) return null;
    var value = 0;
    for (var i = 0; i < len; i++) value = value * 256 + u8[pos + i];
    return { value: value, length: len };
  }

  /** EBML size vint：首字节前导 1 的个数 = 总字节数；全数据位为 1 = 未知尺寸。 */
  function ebmlReadVint(u8, pos) {
    if (pos < 0 || pos >= u8.length) return null;
    var first = u8[pos];
    if (first === 0) return null;
    var len = 0;
    var m = 0x80;
    while (m) { if (first & m) len++; else break; m >>= 1; }
    if (len < 1 || len > 8) return null;
    if (pos + len > u8.length) return null;
    var value = first & (0xFF >> len);
    for (var i = 1; i < len; i++) value = value * 256 + u8[pos + i];
    var unknown = first === 0xFF;
    if (unknown) {
      for (var j = 1; j < len; j++) { if (u8[pos + j] !== 0xFF) { unknown = false; break; } }
    }
    return { value: value, length: len, unknown: unknown };
  }

  function vintLenFor(value) {
    var len = 1;
    while (len < 8 && value > Math.pow(2, 7 * len) - 2) len++;
    return len;
  }

  /** 把 value 写成 len 字节 size vint（最短形式；len 不足 8 时首字节带前导 1）。 */
  function writeVintInto(arr, at, value) {
    var len = vintLenFor(value);
    var rest = value;
    for (var i = len - 1; i >= 1; i--) { arr[at + i] = rest & 0xFF; rest = Math.floor(rest / 256); }
    var marker = 0;
    for (var m = 0; m < len; m++) marker = (marker >> 1) | 0x80;
    arr[at] = (rest & 0xFF) | marker;
    return len;
  }

  function readEbmlUint(u8, pos, len) {
    var v = 0;
    for (var i = 0; i < len; i++) {
      if (pos + i >= u8.length) return NaN;
      v = v * 256 + u8[pos + i];
    }
    return v;
  }

  /**
   * 给 MediaRecorder 产出的 webm 按「墙钟时长」补 Duration（v4.23 录音棚核心重构 R1）。
   * 思路参考 fix-webm-duration（MIT，https://github.com/legokichi/fix-webm-duration）：
   * MediaRecorder 实时流写出的 Duration=0，<audio> 会按未知时长处理导致进度条失效；
   * 这里只改 Segment>Info>Duration。最小实现边界：
   *   - 只认 EBML/Segment/Info 三个 master 元素；Duration(0x4489) 已存在 → 原位覆盖 float；
   *   - 不存在 → 插到 Info 内容尾部并修正 Info 与（若非未知尺寸）Segment 的 size vint，
   *     vint 变长需平移时一次性重建输出；
   *   - 解析失败 / Info 之前出现未知尺寸元素 / Info 本身未知尺寸 → 原样返回入参
   *     （宁可时长不变，也不损坏音频——E013 原则）；
   *   - TimecodeScale(0x2AD7B1) 缺省按 1e6ns=1ms，存在时按实际值换算。
   * 原位覆盖路径直接改传入的 Uint8Array 并返回同一引用；插入路径返回新数组。
   */
  function patchWebmDuration(bytes, durationMs) {
    if (!bytes || typeof durationMs !== 'number' || !isFinite(durationMs) || durationMs < 0) return bytes;
    // 鸭子类型判断（不用 instanceof：Node vm 跨 realm 的 TypedArray 会被误判）
    var u8 = (bytes && bytes.buffer && typeof bytes.length === 'number') ? bytes : new Uint8Array(bytes);
    if (u8.length < 5) return u8;
    var pos = 0;
    var el = ebmlReadId(u8, pos);
    if (!el || el.value !== 0x1A45DFA3) return u8;                 // EBML 头
    var headSize = ebmlReadVint(u8, pos + el.length);
    if (!headSize || headSize.unknown) return u8;
    pos = pos + el.length + headSize.length + headSize.value;
    el = ebmlReadId(u8, pos);
    if (!el || el.value !== 0x18534583) return u8;                 // Segment
    var segIdPos = pos;
    var segIdLen = el.length;
    var segSize = ebmlReadVint(u8, segIdPos + segIdLen);
    if (!segSize) return u8;
    var segDataPos = segIdPos + segIdLen + segSize.length;
    var segDataEnd = segSize.unknown ? u8.length : Math.min(u8.length, segDataPos + segSize.value);
    var infoPos = -1;
    var infoIdLen = 0;
    var infoSize = null;
    var p = segDataPos;
    while (p + 1 < segDataEnd) {                                   // Segment 内找 Info
      var id1 = ebmlReadId(u8, p);
      if (!id1) break;
      var sz1 = ebmlReadVint(u8, p + id1.length);
      if (!sz1) break;
      if (id1.value === 0x1549A966) {
        infoPos = p; infoIdLen = id1.length; infoSize = sz1; break;
      }
      if (sz1.unknown) break;                                      // Info 之前未知尺寸：放弃
      p = p + id1.length + sz1.length + sz1.value;
    }
    if (infoPos < 0 || infoSize.unknown) return u8;
    var infoDataPos = infoPos + infoIdLen + infoSize.length;
    var infoDataEnd = Math.min(segDataEnd, infoDataPos + infoSize.value);
    var scale = 1e6;
    var durPos = -1;
    var durIdLen = 0;
    var durSize = null;
    p = infoDataPos;
    while (p + 1 < infoDataEnd) {                                  // Info 内找 Duration/TimecodeScale
      var id2 = ebmlReadId(u8, p);
      if (!id2) break;
      var sz2 = ebmlReadVint(u8, p + id2.length);
      if (!sz2) break;
      if (id2.value === 0x2AD7B1 && !sz2.unknown && sz2.value > 0) {
        var v = readEbmlUint(u8, p + id2.length + sz2.length, sz2.value);
        if (isFinite(v) && v > 0) scale = v;
      } else if (id2.value === 0x4489 && !sz2.unknown) {
        durPos = p; durIdLen = id2.length; durSize = sz2;
      }
      if (sz2.unknown) break;
      p = p + id2.length + sz2.length + sz2.value;
    }
    var value = durationMs * 1e6 / scale;                          // Duration 单位 = TimecodeScale
    if (durPos >= 0) {                                             // 已有 Duration：原位覆盖
      var dataAt = durPos + durIdLen + durSize.length;
      if (durSize.value === 8) {
        new DataView(u8.buffer, u8.byteOffset, u8.byteLength).setFloat64(dataAt, value, false);
        return u8;
      }
      if (durSize.value === 4) {
        new DataView(u8.buffer, u8.byteOffset, u8.byteLength).setFloat32(dataAt, value, false);
        return u8;
      }
      return u8;                                                   // 非 4/8 字节 float：不碰
    }
    // 缺 Duration：插 44 89 88 + 8 字节 float64 到 Info 内容尾部
    var NEW = [0x44, 0x89, 0x88];
    var f64 = new ArrayBuffer(8);
    new DataView(f64).setFloat64(0, value, false);
    var f64u8 = new Uint8Array(f64);
    var insert = infoDataEnd - infoDataPos;                        // Info 内容内的插入偏移
    var newInfoSize = infoSize.value + 11;
    var oldInfoVintLen = infoSize.length;
    var newInfoVintLen = vintLenFor(newInfoSize);
    var infoVintDelta = newInfoVintLen - oldInfoVintLen;
    var outLen = u8.length + 11 + infoVintDelta;
    if (!segSize.unknown) outLen += 0;                             // Segment size 值改变但 vint 长度同算
    var newSegSize = segSize.unknown ? 0 : segSize.value + 11 + infoVintDelta;
    var newSegVintLen = segSize.unknown ? segSize.length : vintLenFor(newSegSize);
    outLen += (newSegVintLen - segSize.length);
    var out = new Uint8Array(outLen);
    var w = 0;
    for (var q = 0; q < segIdPos; q++) out[w++] = u8[q];           // EBML 头等前缀
    for (var q2 = 0; q2 < segIdLen; q2++) out[w++] = u8[segIdPos + q2];
    if (segSize.unknown) { for (var q3 = 0; q3 < segSize.length; q3++) out[w++] = u8[segIdPos + segIdLen + q3]; }
    else w += writeVintInto(out, w, newSegSize);
    for (var q4 = segDataPos; q4 < infoPos; q4++) out[w++] = u8[q4];
    for (var q5 = 0; q5 < infoIdLen; q5++) out[w++] = u8[infoPos + q5];
    w += writeVintInto(out, w, newInfoSize);
    for (var q6 = infoDataPos; q6 < infoDataEnd; q6++) out[w++] = u8[q6];
    for (var q7 = 0; q7 < 3; q7++) out[w++] = NEW[q7];
    for (var q8 = 0; q8 < 8; q8++) out[w++] = f64u8[q8];
    for (var q9 = infoDataEnd; q9 < u8.length; q9++) out[w++] = u8[q9];
    return out;
  }

  /**
   * Take 库（IndexedDB promise 封装，v4.23 录音棚核心重构 R3）。
   * 库名 luoyin-takes.v1 / store 'takes' / keyPath 'id'，版本 1。
   * @param {IndexedDB|null} idb 注入的 indexedDB（浏览器传 window.indexedDB；
   *   单测传最小 fake——「抽接口」约定：本封装只用 open/transaction/objectStore 请求链）。
   * 记录 schema：{id, name, createdAt, durationMs, mime, blob, starred}。
   * 无 idb 环境（Node vm 沙箱）每个方法 reject('indexedDB 不可用')，调用方按
   * 「保存失败」降级（录音仍可试听/下载，不中断工作流）。
   */
  function createTakesDb(idb) {
    var DB_NAME = 'luoyin-takes.v1';
    var STORE = 'takes';
    var DB_VERSION = 1;
    var conn = null;
    var opening = null;

    function wrapReq(req) {
      return new Promise(function (resolve, reject) {
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error || new Error('IndexedDB 请求失败')); };
      });
    }

    function openDb() {
      if (conn) return Promise.resolve(conn);
      if (opening) return opening;
      opening = new Promise(function (resolve, reject) {
        if (!idb) { reject(new Error('indexedDB 不可用')); return; }
        var rq;
        try { rq = idb.open(DB_NAME, DB_VERSION); } catch (e) { opening = null; reject(e); return; }
        rq.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
        };
        rq.onsuccess = function () { conn = rq.result; opening = null; resolve(conn); };
        rq.onerror = function () { opening = null; reject(rq.error || new Error('IndexedDB 打开失败')); };
        rq.onblocked = function () { opening = null; reject(new Error('IndexedDB 被占用')); };
      });
      return opening;
    }

    function withStore(mode, fn) {
      return openDb().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx;
          try { tx = db.transaction(STORE, mode); } catch (e) { reject(e); return; }
          var out;
          try { out = fn(tx.objectStore(STORE)); } catch (e) { reject(e); return; }
          if (out && typeof out.then === 'function') { out.then(resolve, reject); return; }
          // IDBRequest 识别：真请求有 addEventListener（原型），fake 请求有自有
          // onsuccess——两者都按请求包装，普通对象/直接值走 resolve 兜底
          if (out && (typeof out.addEventListener === 'function' || 'onsuccess' in out)) {
            wrapReq(out).then(resolve, reject);
            return;
          }
          resolve(out);
        });
      });
    }

    return {
      init: openDb,
      put: function (rec) { return withStore('readwrite', function (s) { return s.put(rec); }); },
      get: function (id) { return withStore('readonly', function (s) { return s.get(id); }); },
      list: function () { return withStore('readonly', function (s) { return s.getAll(); }); },
      delete: function (id) { return withStore('readwrite', function (s) { return s.delete(id); }); },
      rename: function (id, name) {
        var self = this;
        return self.get(id).then(function (rec) {
          if (!rec) throw new Error('Take 不存在');
          rec.name = String(name);
          return self.put(rec);
        });
      },
      setStar: function (id, starred) {
        var self = this;
        return self.get(id).then(function (rec) {
          if (!rec) throw new Error('Take 不存在');
          rec.starred = !!starred;
          return self.put(rec);
        });
      }
    };
  }

  /**
   * 下一条 Take 的序号：解析现有列表里「Take N」的最大 N + 1
   * （删除中间条目后编号不复用）。空列表/无合法编号 → 1。
   */
  function nextTakeNumber(list) {
    var max = 0;
    if (list && list.length) {
      for (var i = 0; i < list.length; i++) {
        var m = /^Take\s*(\d+)/.exec(String((list[i] && list[i].name) || ''));
        if (m) {
          var n = parseInt(m[1], 10);
          if (isFinite(n) && n > max) max = n;
        }
      }
    }
    return max + 1;
  }

  /** Take 名的「HH:MM」段：本地时间补零。 */
  function takeClock(ms) {
    var d = new Date(ms);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /** 字节数 → 「12.3 MB」形态；非法输入返回 ''（E013：不给假值）。 */
  function fmtBytes(n) {
    n = Number(n);
    if (!isFinite(n) || n < 0) return '';
    var units = ['B', 'KB', 'MB', 'GB'];
    var i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return (i === 0 ? String(n) : n.toFixed(1)) + ' ' + units[i];
  }

  var TAKES_MAX = 20;

  // ============================================================
  // v4.23 录音棚二期：波形峰值 / 静音检测 / 区间切分 / 导出处理链
  // ============================================================
  // 纯函数层：输入一律鸭子类型 buffer（{sampleRate, numberOfChannels,
  // getChannelData(i)}），Node 单测传同形假对象；输出 channels 为新分配的
  // Float32Array（每条 take 只跑一次，非热循环）；处理循环内零分配
  // （E013/性能纪律）。colors/正负阈值一律显式常量。

  /**
   * 波形峰值桶（每像素桶 min/max）。
   * @param {Float32Array[]} channels 同长声道
   * @param {number} buckets 桶数（通常 = 画布 CSS 像素宽）
   * @returns {Array<{min:number,max:number}>|null} 每桶内跨声道的最小/最大样本；
   *   无样本的桶返回 {min:0,max:0}（调用方可按 max===min===0 识别空桶）。
   *   非法入参（buckets<1 / channels 空 / 声道长度不一致）→ null（E013）。
   */
  function computePeaks(channels, buckets) {
    if (!channels || !channels.length || typeof buckets !== 'number' || !isFinite(buckets) || buckets < 1) return null;
    var total = channels[0].length;
    for (var v = 1; v < channels.length; v++) {
      if (!channels[v] || channels[v].length !== total) return null;
    }
    var n = Math.max(1, Math.round(buckets));
    var out = new Array(n);
    for (var b = 0; b < n; b++) {
      var from = Math.floor(b * total / n);
      var to = Math.floor((b + 1) * total / n);
      var min = 1, max = -1;
      for (var c = 0; c < channels.length; c++) {
        var data = channels[c];
        for (var i = from; i < to; i++) {          // 热循环：只读不分配
          var s = data[i];
          if (s < min) min = s;
          if (s > max) max = s;
        }
      }
      out[b] = (from >= to) ? { min: 0, max: 0 } : { min: min, max: max };
    }
    return out;
  }

  /**
   * 头尾静音边界检测（导出处理链第 1 步）。
   * @param {Float32Array[]} channels 同长声道（跨声道联合计算）
   * @param {number} sampleRate
   * @param {{thresholdDb?:number, winSec?:number, hangWins?:number}} opts
   *   thresholdDb 默认 -40（dBFS，线性 0.01）；winSec 默认 0.05（50ms 窗）；
   *   hangWins 默认 2（滞回：进入/离开「有声」需连续 N 个窗的 RMS 高于阈值）。
   * @returns {{start:number,end:number}|null} 样本索引区间 [start,end)（窗边界对齐）；
   *   全静音 → {start:0,end:0}；非法入参 → null（E013）。
   */
  function detectSilenceBounds(channels, sampleRate, opts) {
    if (!channels || !channels.length || typeof sampleRate !== 'number' || !isFinite(sampleRate) || sampleRate <= 0) return null;
    for (var v = 0; v < channels.length; v++) {
      if (!channels[v] || typeof channels[v].length !== 'number') return null;
    }
    opts = opts || {};
    var thresholdDb = (typeof opts.thresholdDb === 'number' && isFinite(opts.thresholdDb)) ? opts.thresholdDb : -40;
    var thr = Math.pow(10, thresholdDb / 20);
    var winLen = Math.max(1, Math.round(sampleRate * ((typeof opts.winSec === 'number' && isFinite(opts.winSec) && opts.winSec > 0) ? opts.winSec : 0.05)));
    var hang = (typeof opts.hangWins === 'number' && isFinite(opts.hangWins) && opts.hangWins >= 1) ? Math.round(opts.hangWins) : 2;
    var len = channels[0].length;
    var wins = Math.floor(len / winLen);
    if (wins <= 0) return { start: 0, end: 0 };
    // 窗 RMS 表（一次算好，头尾两次扫描复用；表为必要分配，一次性）
    var rms = new Array(wins);
    for (var w = 0; w < wins; w++) {
      var sum = 0, count = 0;
      var from = w * winLen, to = from + winLen;
      for (var c = 0; c < channels.length; c++) {
        var data = channels[c];
        for (var i = from; i < to; i++) {          // 热循环：只读不分配
          sum += data[i] * data[i];
          count++;
        }
      }
      rms[w] = count ? Math.sqrt(sum / count) : 0;
    }
    var loud = function (w) { return rms[w] > thr; };
    // 头部：优先找「连续 hang 窗有声」（滞回）的最早窗；不足滞回窗数的短信号
    // 回退单窗声明（宁多留边界也不丢真实音频），完全无声 → {0,0}
    var start = -1;
    var w2, k, ok;
    for (w2 = 0; w2 + hang <= wins; w2++) {
      ok = true;
      for (k = 0; k < hang; k++) { if (!loud(w2 + k)) { ok = false; break; } }
      if (ok) { start = w2 * winLen; break; }
    }
    if (start < 0) {
      for (w2 = 0; w2 < wins; w2++) {
        if (loud(w2)) { start = w2 * winLen; break; }
      }
      if (start < 0) return { start: 0, end: 0 };  // 全静音
    }
    // 尾部：对称（最大的连续 hang 窗 / 回退单窗），区间到该窗终点结束
    var end = -1;
    var w3, k2, ok2;
    for (w3 = wins - 1; w3 - hang + 1 >= 0; w3--) {
      ok2 = true;
      for (k2 = 0; k2 < hang; k2++) { if (!loud(w3 - k2)) { ok2 = false; break; } }
      if (ok2) { end = (w3 + 1) * winLen; break; }
    }
    if (end < 0) {
      for (w3 = wins - 1; w3 >= 0; w3--) {
        if (loud(w3)) { end = (w3 + 1) * winLen; break; }
      }
      if (end < 0) { end = start; }                // 理论不可达（上面已排除全静音）
    }
    if (end <= start) return { start: start, end: start };
    return { start: start, end: end };
  }

  /**
   * 按样本区间切鸭子 buffer（trim 应用）。
   * 输出声道用 subarray（零拷贝引用，只读使用），非法区间 → null（E013）。
   */
  function sliceBuffer(bufferLike, startSample, endSample) {
    if (!bufferLike || typeof bufferLike.getChannelData !== 'function') return null;
    if (typeof startSample !== 'number' || !isFinite(startSample) ||
        typeof endSample !== 'number' || !isFinite(endSample) || endSample <= startSample) return null;
    var nch = bufferLike.numberOfChannels | 0;
    if (nch < 1 || nch > 2) return null;
    var total = bufferLike.getChannelData(0).length;
    var s = Math.max(0, Math.min(total, Math.round(startSample)));
    var e = Math.max(s, Math.min(total, Math.round(endSample)));
    if (e <= s) return null;
    var chans = [];
    for (var c = 0; c < nch; c++) chans.push(bufferLike.getChannelData(c).subarray(s, e));
    return {
      sampleRate: bufferLike.sampleRate,
      numberOfChannels: nch,
      getChannelData: function (i) { return chans[i]; },
      _length: e - s
    };
  }

  /**
   * 导出处理链（双出口的「下载 WAV（处理后）」）：
   *   ① 头尾静音自动裁（detectSilenceBounds：-40dBFS、50ms 窗、连续 2 窗滞回）
   *   ② 峰值归一化（目标 -1dBFS = 0.8912506；静音/全零不放大，gain=1）
   *   ③ 淡入淡出（线性；时长自适应 = 裁后时长/10 夹 [50,500]ms，可显式传 fadeMs）
   * 顺序固定：先裁（峰值在裁后区间上测量）→ 再归一化 → 最后 fade
   * （fade 不参与峰值测量，区间外峰值仍精确 -1dBFS）。
   * @returns {{channels:Float32Array[], sampleRate, durationMs, applied:{cutStart,cutEnd,gain,fadeLen}}|null}
   *   非法入参 / 裁后为空 → null（E013：调用方按处理失败收尾，不产假 WAV）。
   */
  function processTakeAudio(bufferLike, opts) {
    if (!bufferLike || typeof bufferLike.getChannelData !== 'function') return null;
    opts = opts || {};
    var nch = bufferLike.numberOfChannels | 0;
    if (nch < 1 || nch > 2) return null;
    var src = [];
    for (var c0 = 0; c0 < nch; c0++) {
      var d = bufferLike.getChannelData(c0);
      if (!d || typeof d.length !== 'number') return null;
      src.push(d);
    }
    var bounds = opts.trimSilence === false
      ? { start: 0, end: src[0].length }
      : detectSilenceBounds(src, bufferLike.sampleRate, opts.silence);
    if (!bounds) return null;
    var n = bounds.end - bounds.start;
    if (n <= 0) return null;                       // 全静音：没有可保存的内容
    // 峰值（裁后区间，跨声道）
    var peak = 0;
    for (var c1 = 0; c1 < nch; c1++) {
      var d1 = src[c1];
      for (var i1 = bounds.start; i1 < bounds.end; i1++) {   // 热循环：只读
        var a = d1[i1] < 0 ? -d1[i1] : d1[i1];
        if (a > peak) peak = a;
      }
    }
    var gain = peak > 0 ? (0.8912506 / peak) : 1;  // -1dBFS；静音不放大
    var fadeLen = 0;
    var fadeMs = (typeof opts.fadeMs === 'number' && isFinite(opts.fadeMs) && opts.fadeMs >= 0) ? opts.fadeMs
      : Math.max(50, Math.min(500, n / bufferLike.sampleRate * 1000 / 10));
    fadeLen = Math.min(Math.floor(n / 2), Math.round(bufferLike.sampleRate * fadeMs / 1000));
    var out = [];
    for (var c2 = 0; c2 < nch; c2++) {
      var from = src[c2];
      var buf = new Float32Array(n);               // 最终产物，必要分配
      var tail = n - fadeLen;
      for (var i2 = 0; i2 < n; i2++) {             // 热循环：零中间分配
        var s = from[bounds.start + i2] * gain;
        if (fadeLen > 0) {
          if (i2 < fadeLen) s *= i2 / fadeLen;
          else if (i2 >= tail) s *= (n - i2) / fadeLen;
        }
        buf[i2] = s;
      }
      out.push(buf);
    }
    return {
      channels: out,
      sampleRate: bufferLike.sampleRate,
      durationMs: Math.round(n / bufferLike.sampleRate * 1000),
      applied: { cutStart: bounds.start, cutEnd: bounds.end, gain: gain, fadeLen: fadeLen }
    };
  }

  // ============================================================
  // 智能扒谱 v2 第一期：节拍引擎纯函数（2026-12-10）
  // 输入是 Basic Pitch 的起音时刻（秒；帧分辨率 BP_FPS = 86 = 22050/hop256
  // 取整，见 vendor/basic-pitch bundle 内常量 22050,Hv=256）。目标：从起音
  // 本身估出 BPM 与首拍相位，替代 noteEventsToSong 写死 120BPM 的量化。
  // 全部零依赖纯函数；非法入参按 E013 原则返回 null / NaN，绝不给能参与
  // 运算的假值（error.md E013 同一纪律）。
  // ============================================================

  /** Basic Pitch 输出帧率（帧/秒）：22050Hz / hop 256 = 86.13，取整 86。 */
  var BP_FPS = 86;
  /** 一维自相关的滞后窗：60–180 BPM ↔ 86·(60/180)..86·(60/60) 帧。 */
  var TEMPO_BPM_MIN = 60;
  var TEMPO_BPM_MAX = 180;
  /** 起音铺列车的 ±3 帧高斯软峰核（修订 a）：exp(−d²/2σ²)，σ² = 9/(2ln4) →
   *  ±3 帧恰 0.25（峰值 1.0、±1 帧 0.857、±2 帧 0.540）。硬取整会把亚帧相位
   *  涂抹掉——带休止的旋律原型实测从 120 跌成 60；软峰把亚帧相位信息保留在
   *  邻近帧权重里。 */
  var PULSE_KERNEL = [0.25, 0.5401, 0.8572, 1, 0.8572, 0.5401, 0.25];
  /** 网格覆盖率容差（秒，修订 c）：起音距最近拍线 ≤25ms 视为压线。 */
  var ONSET_GRID_TOL_SEC = 0.025;
  /** 八度候选去重间隔（BPM）：×2/÷2 与主峰候选重合时不再评一遍。 */
  var TEMPO_CAND_DEDUPE_BPM = 0.5;
  /** 「占比接近」阈值（修订 c）：候选覆盖率差 ≤0.15 视为接近，交给先验决胜；
   *  差距明显时覆盖率直接定夺（例：120 的 100% vs 60 的 ~53%）。 */
  var TEMPO_COV_TIE = 0.15;
  /** 曲速先验（修订 c）：70–150 BPM 高斯，中心 110、σ=20 → 边缘 exp(−2)≈0.135。 */
  var TEMPO_PRIOR_CENTER = 110;
  var TEMPO_PRIOR_SIGMA = 20;
  /** 相位梳状打分的高斯核 σ（秒）：1 帧 11.6ms 的 ~1.7 倍。 */
  var PHASE_SIGMA_SEC = 0.02;
  /** 相位搜索步长（秒）：契约固定 10ms。 */
  var PHASE_STEP_SEC = 0.01;
  /** 量化网格默认 1/8 拍。 */
  var QUANTIZE_GRID_DEFAULT = 0.125;
  /** tap tempo：间隔中位数 → BPM 后的夹取范围。 */
  var TAP_BPM_MIN = 40;
  var TAP_BPM_MAX = 240;
  /** 估 BPM 所需的最少有效起音数。 */
  var TEMPO_MIN_ONSETS = 4;

  /** 高斯曲速先验权重（修订 c）：候选覆盖率「占比接近」时的决胜加权。 */
  function tempoPriorWeight(bpm) {
    var off = (bpm - TEMPO_PRIOR_CENTER) / TEMPO_PRIOR_SIGMA;
    return Math.exp(-0.5 * off * off);
  }

  /** 网格覆盖率（修订 c）：起音折叠到相位网格，统计距最近拍线 ≤25ms 的占比。 */
  function gridCoverageOf(times, phaseSec, beatSec) {
    var half = beatSec / 2;
    var covered = 0;
    for (var i = 0; i < times.length; i++) {
      var d = (times[i] - phaseSec) % beatSec;
      if (d < 0) d += beatSec;
      if (d > half) d -= beatSec;
      if (Math.abs(d) <= ONSET_GRID_TOL_SEC) covered++;
    }
    return covered / times.length;
  }

  /**
   * 从起音时刻估计 BPM（智能扒谱 v2 第一期 · 2026-12-11 主代理原型实测修订版）。
   * @param {number[]} onsetTimesSec 起音时刻（秒，任意顺序；自动排序、剔除非法值）
   * @param {number} durationSec 音频总时长（秒），决定脉冲列车长度
   * @returns {null|{bpm:number, confidence:number}}
   *   bpm        估计曲速（60–180；候选 = 自相关主峰 BPM 及其 ×2/÷2 八度，
   *              按网格覆盖率决胜，见 c）
   *   confidence 网格覆盖率 × 峰显著度 (0,1]（修订 d）。峰显著度 =
   *              主峰/(主峰+次峰) 仅作报告参考；调用方可按阈值降级
   *              （import.js 转写路径用 0.35）。
   *   非法入参 / 有效起音 < TEMPO_MIN_ONSETS / 时长铺不满滞后窗 → null（E013）。
   * 算法（零依赖，纯函数；修订点按主代理 2026-12-11 原型实测标注 a–d）：
   *   a) 软化脉冲列车：起音铺成 BP_FPS 帧率列车，每个起音在 ±3 帧内加高斯
   *      软峰（PULSE_KERNEL：峰值 1.0、±2 帧 ≈0.54、±3 帧 =0.25）。硬取整
   *      会把亚帧相位涂抹掉，导致带休止的旋律从 120 跌成 60（原型实测复现）；
   *   b) 一维自相关 c[L] = Σ train[i]·train[i+L] / (nFrames − L)（按重叠长度
   *      归一，消除长滞后重叠项变少的偏置），L ∈ 60–180 BPM 对应帧窗；
   *      主峰滞后抛物线插值到亚帧（整数帧直接换算会吃掉 ±1.8% 曲速误差）；
   *   c) 八度消歧用「网格覆盖率」而非滞后得分比较——自相关在周期整数倍滞后
   *      上得分天然接近，比不动。对主峰候选及其 ×2 与 ÷2（夹回 60–180、
   *      去重），各自用 estimateBeatPhaseFromOnsets 求最优相位，把每个起音
   *      折叠到该 BPM 的网格，统计「距网格线 ≤25ms 的起音占比」；占比接近
   *      （差 ≤ TEMPO_COV_TIE）时取 70–150 BPM 先验加权（中心 110，高斯
   *      权重）。例：起音全部间隔 0.5s 时，120 BPM 覆盖率 100%、60 BPM 仅
   *      ~53% → 取 120（朴素滞后得分法实测判错）；
   *   d) confidence = 胜出候选的网格覆盖率 × 峰显著度（主峰/(主峰+次峰)，
   *      次峰 = 主峰 ±1 帧之外的最大相关值——匀速周期列车在整倍数滞后上
   *      次峰≈主峰，显著度 ~0.5，匀速/随机的判别力主要来自覆盖率项）。
   */
  function estimateTempoFromOnsets(onsetTimesSec, durationSec) {
    if (!onsetTimesSec || typeof onsetTimesSec.length !== 'number') return null;
    if (typeof durationSec !== 'number' || !isFinite(durationSec) || durationSec <= 0) return null;
    var times = [];
    for (var i = 0; i < onsetTimesSec.length; i++) {
      var t = onsetTimesSec[i];
      if (typeof t === 'number' && isFinite(t) && t >= 0 && t < durationSec) times.push(t);
    }
    if (times.length < TEMPO_MIN_ONSETS) return null;
    times.sort(function (a, b) { return a - b; });

    var lagMin = Math.round(BP_FPS * 60 / TEMPO_BPM_MAX);   // 180 BPM → 29 帧
    var lagMax = Math.round(BP_FPS * 60 / TEMPO_BPM_MIN);   // 60 BPM → 86 帧
    var nFrames = Math.ceil(durationSec * BP_FPS);
    if (nFrames < lagMin + 8) return null;                  // 太短：连滞后窗都铺不满
    if (lagMax > nFrames - 4) lagMax = nFrames - 4;
    if (lagMax < lagMin) return null;

    // a) 脉冲列车 + ±3 帧高斯软峰（PULSE_KERNEL）
    var train = new Float32Array(nFrames);
    for (var o = 0; o < times.length; o++) {
      var f = Math.round(times[o] * BP_FPS);
      for (var d = -3; d <= 3; d++) {
        var p = f + d;
        if (p >= 0 && p < nFrames) train[p] += PULSE_KERNEL[d + 3];
      }
    }

    // ② 滞后窗内一维自相关（按重叠长度归一）
    var nLags = lagMax - lagMin + 1;
    var corr = new Array(nLags);
    for (var L = lagMin; L <= lagMax; L++) {
      var sum = 0;
      for (var j = 0; j + L < nFrames; j++) sum += train[j] * train[j + L];
      corr[L - lagMin] = sum / (nFrames - L);
    }

    // 主峰（并列取更小滞后 = 更快 BPM；八度歧义由网格覆盖率纠偏）
    var peakIdx = 0;
    for (var k = 1; k < nLags; k++) if (corr[k] > corr[peakIdx]) peakIdx = k;
    var L0 = lagMin + peakIdx;
    var peakVal = corr[peakIdx];
    if (!(peakVal > 0)) return null;                        // 全零曲线：无周期可估

    // ③ 抛物线插值细化滞后（denom ≥ 0 说明不是可插值的峰顶形状，不插）
    var lagFrac = L0;
    if (peakIdx > 0 && peakIdx < nLags - 1) {
      var denom = corr[peakIdx - 1] - 2 * peakVal + corr[peakIdx + 1];
      if (denom < 0) lagFrac = L0 + 0.5 * (corr[peakIdx - 1] - corr[peakIdx + 1]) / denom;
    }

    var bpmPrimary = 60 * BP_FPS / lagFrac;

    // c) 八度消歧（网格覆盖率，修订 c）：候选 = 主峰 BPM 及其 ×2 / ÷2
    var cands = [];
    var addCand = function (bpm) {
      if (!(bpm >= TEMPO_BPM_MIN && bpm <= TEMPO_BPM_MAX)) return;
      for (var q = 0; q < cands.length; q++) {
        if (Math.abs(cands[q].bpm - bpm) < TEMPO_CAND_DEDUPE_BPM) return;
      }
      cands.push({ bpm: bpm, cov: 0 });
    };
    addCand(bpmPrimary);
    addCand(bpmPrimary * 2);
    addCand(bpmPrimary / 2);
    if (!cands.length) return null;
    var maxCov = 0;
    for (var q2 = 0; q2 < cands.length; q2++) {
      var beatSec = 60 / cands[q2].bpm;
      var phase = estimateBeatPhaseFromOnsets(times, cands[q2].bpm, durationSec);
      cands[q2].cov = isFinite(phase) ? gridCoverageOf(times, phase, beatSec) : 0;
      if (cands[q2].cov > maxCov) maxCov = cands[q2].cov;
    }
    // 占比接近（差 ≤ TEMPO_COV_TIE）才进先验决胜；差距明显时覆盖率直接定夺
    var best = -1, bestScore = -1;
    for (var q3 = 0; q3 < cands.length; q3++) {
      if (cands[q3].cov < maxCov - TEMPO_COV_TIE) continue;
      var score = cands[q3].cov * tempoPriorWeight(cands[q3].bpm);
      if (score > bestScore) { bestScore = score; best = q3; }
    }
    if (best < 0) {   // 理论不可达（最高覆盖率候选总在决胜集内）；护栏兜底
      for (var q4 = 0; q4 < cands.length; q4++) {
        if (best < 0 || cands[q4].cov > cands[best].cov) best = q4;
      }
    }

    // d) confidence = 网格覆盖率 × 峰显著度（主峰/(主峰+次峰)，次峰 = 主峰
    //    ±1 帧之外的最大相关值）
    var second = 0;
    for (var s = 0; s < nLags; s++) {
      if (s > peakIdx - 2 && s < peakIdx + 2) continue;
      if (corr[s] > second) second = corr[s];
    }
    var prominence = second > 0 ? peakVal / (peakVal + second) : 1;
    var confidence = cands[best].cov * prominence;
    if (!(confidence > 0)) confidence = 0;
    if (confidence > 1) confidence = 1;
    return { bpm: cands[best].bpm, confidence: confidence };
  }

  /**
   * 从起音时刻估计首拍相位（智能扒谱 v2 第一期）。
   * 在 [0, 60/bpm) 秒窗内以 10ms 步长梳状打分：每个候选相位把整条时间轴
   * 梳成间隔 60/bpm 的拍点序列，对每个起音取到最近拍点的带符号距离 d
   * （模运算折回半拍内），累加高斯核 exp(−d²/2σ²)（σ = PHASE_SIGMA_SEC），
   * 总分最高的相位即首拍相位。
   * @param {number[]} onsetTimesSec 起音时刻（秒）
   * @param {number} bpm 拍速（estimateTempoFromOnsets 的产出）
   * @param {number} durationSec 音频时长（秒）；超出范围的起音不计
   * @returns {number} 相位（秒，∈ [0, 60/bpm)）；非法入参 / 无有效起音 → NaN（E013）。
   */
  function estimateBeatPhaseFromOnsets(onsetTimesSec, bpm, durationSec) {
    if (!onsetTimesSec || typeof onsetTimesSec.length !== 'number') return NaN;
    if (typeof bpm !== 'number' || !isFinite(bpm) || bpm <= 0) return NaN;
    if (typeof durationSec !== 'number' || !isFinite(durationSec) || durationSec <= 0) return NaN;
    var beatSec = 60 / bpm;
    var sigma2 = 2 * PHASE_SIGMA_SEC * PHASE_SIGMA_SEC;
    var count = 0;
    for (var v = 0; v < onsetTimesSec.length; v++) {
      var tv = onsetTimesSec[v];
      if (typeof tv === 'number' && isFinite(tv) && tv >= 0 && tv < durationSec) count++;
    }
    if (!count) return NaN;
    var best = 0, bestScore = -1;
    for (var p = 0; p < beatSec; p += PHASE_STEP_SEC) {
      var score = 0;
      for (var i = 0; i < onsetTimesSec.length; i++) {
        var t = onsetTimesSec[i];
        if (typeof t !== 'number' || !isFinite(t) || t < 0 || t >= durationSec) continue;
        var d = (t - p) % beatSec;
        if (d < 0) d += beatSec;
        if (d > beatSec / 2) d -= beatSec;
        score += Math.exp(-d * d / sigma2);
      }
      if (score > bestScore) { bestScore = score; best = p; }
    }
    return best;
  }

  /**
   * tap tempo：点击间隔（毫秒）→ BPM（智能扒谱 v2 第一期）。
   * 有效间隔（有限、>0）不足 3 个 → NaN；取中位数（偶数个取中间两值均值）
   * 换算 60000/median，结果夹在 [40, 240]。
   * @param {number[]} intervalsMs 相邻两次点击的间隔毫秒数
   * @returns {number}
   */
  function tapTempoBpm(intervalsMs) {
    var vals = [];
    if (intervalsMs && typeof intervalsMs.length === 'number') {
      for (var i = 0; i < intervalsMs.length; i++) {
        var v = intervalsMs[i];
        if (typeof v === 'number' && isFinite(v) && v > 0) vals.push(v);
      }
    }
    if (vals.length < 3) return NaN;
    vals.sort(function (a, b) { return a - b; });
    var mid = vals.length >> 1;
    var median = (vals.length % 2) ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
    if (!(median > 0)) return NaN;
    var bpm = 60000 / median;
    if (bpm > TAP_BPM_MAX) bpm = TAP_BPM_MAX;
    if (bpm < TAP_BPM_MIN) bpm = TAP_BPM_MIN;
    return bpm;
  }

  /**
   * 按真实拍点量化秒区间 → 拍区间（智能扒谱 v2 第一期）。
   * 秒→拍：beat(t) = (t − phaseSec) × bpm / 60；startBeat 向下取整到 grid 的
   * 倍数、endBeat 向上取整到 grid 的倍数；区间最小时值 1×grid
   * （end > start 时 ceil−floor ≥ 1 恒成立，该护栏只防浮点异常）。
   * @param {number} startSec 区间起点（秒）
   * @param {number} endSec 区间终点（秒，> startSec）
   * @param {number} bpm 拍速
   * @param {number} phaseSec 首拍相位（estimateBeatPhaseFromOnsets 的产出）
   * @param {number} [grid] 量化网格（拍，默认 1/8 = 0.125；传入非法值回退默认）
   * @returns {null|{startBeat:number, endBeat:number}} 非法入参 → null（E013）
   */
  function quantizeBeats(startSec, endSec, bpm, phaseSec, grid) {
    if (typeof startSec !== 'number' || !isFinite(startSec)) return null;
    if (typeof endSec !== 'number' || !isFinite(endSec) || endSec <= startSec) return null;
    if (typeof bpm !== 'number' || !isFinite(bpm) || bpm <= 0) return null;
    if (typeof phaseSec !== 'number' || !isFinite(phaseSec)) return null;
    var g = QUANTIZE_GRID_DEFAULT;
    if (typeof grid === 'number' && isFinite(grid) && grid > 0) g = grid;
    var toBeat = bpm / 60;
    var startBeat = Math.floor((startSec - phaseSec) * toBeat / g) * g;
    var endBeat = Math.ceil((endSec - phaseSec) * toBeat / g) * g;
    if (endBeat - startBeat < g) endBeat = startBeat + g;
    return { startBeat: startBeat, endBeat: endBeat };
  }

  var api = {
    countInPlan: countInPlan,
    smfEncode: smfEncode,
    smfToBlob: smfToBlob,
    wavEncode: wavEncode,
    wavToBlob: wavToBlob,
    wavDurationMs: wavDurationMs,
    patchWebmDuration: patchWebmDuration,
    createTakesDb: createTakesDb,
    nextTakeNumber: nextTakeNumber,
    takeClock: takeClock,
    fmtBytes: fmtBytes,
    computePeaks: computePeaks,
    detectSilenceBounds: detectSilenceBounds,
    sliceBuffer: sliceBuffer,
    processTakeAudio: processTakeAudio,
    BP_FPS: BP_FPS,
    estimateTempoFromOnsets: estimateTempoFromOnsets,
    estimateBeatPhaseFromOnsets: estimateBeatPhaseFromOnsets,
    tapTempoBpm: tapTempoBpm,
    quantizeBeats: quantizeBeats,
    TAKES_MAX: TAKES_MAX
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;             // Node 单测
  }
  if (typeof window !== 'undefined') {
    window.LuoyinPractice = api;      // 浏览器
  }
})();
