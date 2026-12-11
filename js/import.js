/* ============================================================
   落音 PianoFall v4.0 — 导入：本地伴奏 / MIDI / Basic Pitch 扒谱
   依赖 app 回调：ensureAudio / getMasterGain / showToast /
   addImportedSong / startSong
   智能扒谱 v2 第二期（2026-12-10）：转写接线节拍引擎——起音估 BPM/相位
   （js/practice-tools.js 第一期纯函数）+ 1/8 拍网格量化（原 1/4）+
   同音重触发拆分 + amplitude 力度携带（includeVelocity 开关，缺省关）+
   扒谱结果面板（识别 BPM ±1 微调 / 试听旋律 / 跟音乐点拍 / 开始练习 /
   加入曲库 / 跟原曲练习占位禁用态）。
   ============================================================ */
(function () {
  'use strict';

  var app = null;
  var audioEl = null;
  var dockFile = null;   // 音频 dock 当前载入的 File（跟原曲练习的同源校验）
  var mediaSource = null;
  var mediaGain = null;
  var currentUrl = null;
  var currentName = '';
  var lastMidiSong = null;
  var lastTranscribedSong = null;
  var bpLoadPromise = null;

  function $(id) { return document.getElementById(id); }
  function setStatus(id, text, cls) {
    var el = $(id);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'import-status' + (cls ? ' ' + cls : '');
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + String(s).padStart(2, '0');
  }

  function baseName(name) {
    return (name || '本地音频').replace(/\.[^.]+$/, '').slice(0, 40) || '本地音频';
  }

  function readAsArrayBuffer(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error || new Error('读取文件失败')); };
      fr.readAsArrayBuffer(file);
    });
  }

  function isAudioFile(file) {
    return file && (file.type.indexOf('audio/') === 0 || /\.(mp3|wav|m4a|ogg|flac|aac|webm)$/i.test(file.name));
  }

  // ---------------- 本地音频伴奏 ----------------
  function initAudioDock() {
    var play = $('audioDockPlay');
    var loop = $('audioDockLoop');
    var vol = $('audioDockVolume');
    var rate = $('audioDockRate');
    var remove = $('audioDockRemove');
    var progress = $('audioDockProgress');

    play.addEventListener('click', function () {
      if (!audioEl.src) return;
      app.ensureAudio();
      if (audioEl.paused) {
        audioEl.play().then(refreshAudioDock).catch(function () {
          app.showToast('浏览器拦截了自动播放，请再点一次播放');
        });
      } else {
        audioEl.pause();
      }
    });

    loop.addEventListener('click', function () {
      audioEl.loop = !audioEl.loop;
      loop.textContent = '循环: ' + (audioEl.loop ? '开' : '关');
      loop.setAttribute('aria-pressed', audioEl.loop ? 'true' : 'false');
    });

    vol.addEventListener('input', function () {
      var v = parseInt(vol.value, 10) / 100;
      if (mediaGain) mediaGain.gain.value = v;
    });

    rate.addEventListener('input', function () {
      var v = parseInt(rate.value, 10) / 100;
      audioEl.playbackRate = v;
      if ('preservesPitch' in audioEl) audioEl.preservesPitch = true;
      $('audioDockRateValue').textContent = Math.round(v * 100) + '%';
    });

    remove.addEventListener('click', clearAudio);

    progress.addEventListener('click', function (e) {
      if (!audioEl.duration) return;
      var rect = progress.getBoundingClientRect();
      var p = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      audioEl.currentTime = audioEl.duration * p;
    });

    audioEl.addEventListener('timeupdate', refreshAudioDock);
    audioEl.addEventListener('loadedmetadata', refreshAudioDock);
    audioEl.addEventListener('play', refreshAudioDock);
    audioEl.addEventListener('pause', refreshAudioDock);
    audioEl.addEventListener('ended', refreshAudioDock);
  }

  function refreshAudioDock() {
    if (!audioEl) return;
    var dock = $('audioDock');
    if (!dock) return;
    var duration = audioEl.duration || 0;
    var now = audioEl.currentTime || 0;
    $('audioDockName').textContent = currentName || '本地伴奏';
    $('audioDockTime').textContent = fmtTime(now) + ' / ' + fmtTime(duration);
    $('audioDockProgressFill').style.width = (duration ? Math.min(100, now / duration * 100) : 0) + '%';
    $('audioDockPlay').textContent = audioEl.paused ? '▶' : '❚❚';
    $('audioDockLoop').textContent = '循环: ' + (audioEl.loop ? '开' : '关');
    $('audioDockLoop').setAttribute('aria-pressed', audioEl.loop ? 'true' : 'false');
  }

  function attachAudio(file) {
    if (!isAudioFile(file)) {
      setStatus('audioImportStatus', '请选择音频文件（mp3 / wav / m4a / ogg / flac）。', 'error');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setStatus('audioImportStatus', '文件超过 25MB，请先压缩或截取一段。', 'error');
      return;
    }
    var ctx = app.ensureAudio();
    if (!ctx) {
      setStatus('audioImportStatus', '当前浏览器不支持 Web Audio，无法播放伴奏。', 'error');
      return;
    }
    try {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      currentUrl = URL.createObjectURL(file);
      currentName = baseName(file.name);
      audioEl.src = currentUrl;
      audioEl.load();
      dockFile = file;          // v4.25 跟原曲：记录 dock 当前音频（与扒谱同段才能对齐）
      refreshFollowBtn();

      if (!mediaSource) {
        mediaSource = ctx.createMediaElementSource(audioEl);
        mediaGain = ctx.createGain();
        mediaGain.gain.value = parseInt($('audioDockVolume').value, 10) / 100;
        mediaSource.connect(mediaGain);
        mediaGain.connect(app.getMasterGain());
      }

      $('audioDock').hidden = false;
      $('audioDockRate').value = 100;
      $('audioDockRateValue').textContent = '100%';
      audioEl.playbackRate = 1;
      refreshAudioDock();
      setStatus('audioImportStatus', '已载入：' + file.name + '。可在页面底部播放/循环/调速。', 'ok');
      audioEl.play().catch(function () {
        setStatus('audioImportStatus', '已载入。浏览器拦截了自动播放，请点底部播放键。', '');
      });
      // 伴奏载入后收起导入层，让底部播放器和琴键直接可用
      var modal = document.getElementById('importModal');
      if (modal) modal.hidden = true;
    } catch (e) {
      setStatus('audioImportStatus', '音频载入失败：' + (e.message || e), 'error');
    }
  }

  function clearAudio() {
    if (!audioEl) return;
    audioEl.pause();
    audioEl.removeAttribute('src');
    audioEl.load();
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = null;
    currentName = '';
    dockFile = null;          // v4.25 跟原曲：音频移除后跟原曲入口随之禁用
    refreshFollowBtn();
    $('audioDock').hidden = true;
    setStatus('audioImportStatus', '已移除伴奏。', '');
  }

  // ---------------- MIDI 解析 ----------------
  function readUint32(dv, p) { return dv.getUint32(p); }
  function readUint16(dv, p) { return dv.getUint16(p); }
  function readVarInt(dv, p, end) {
    var value = 0;
    var count = 0;
    while (p < end) {
      var b = dv.getUint8(p++);
      value = (value << 7) | (b & 0x7f);
      count++;
      if (!(b & 0x80)) break;
      if (count > 4) break;
    }
    return { value: value, pos: p };
  }
  function readString(dv, p, len) {
    var s = '';
    for (var i = 0; i < len; i++) {
      var c = dv.getUint8(p + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function parseMidiBuffer(arrayBuffer, fileName) {
    var dv = new DataView(arrayBuffer);
    if (arrayBuffer.byteLength < 14) throw new Error('不是有效的 MIDI 文件');
    if (readString(dv, 0, 4) !== 'MThd') throw new Error('文件头不是 MThd');
    var headerLen = readUint32(dv, 4);
    var format = readUint16(dv, 8);
    var trackCount = readUint16(dv, 10);
    var division = readUint16(dv, 12);
    if (division & 0x8000) throw new Error('暂不支持 SMPTE 时间格式的 MIDI');
    var ticksPerQuarter = division || 480;

    var pos = 8 + headerLen;
    var tracks = [];
    var tempos = [{ tick: 0, usPerQuarter: 500000 }];

    for (var t = 0; t < trackCount && pos + 8 <= arrayBuffer.byteLength; t++) {
      if (readString(dv, pos, 4) !== 'MTrk') break;
      var len = readUint32(dv, pos + 4);
      var start = pos + 8;
      var end = Math.min(arrayBuffer.byteLength, start + len);
      var p = start;
      var tick = 0;
      var running = 0;
      var notes = [];
      var active = {};
      var name = '';
      var lastTick = 0;

      while (p < end) {
        var v = readVarInt(dv, p, end);
        tick += v.value;
        p = v.pos;
        if (p >= end) break;
        var status = dv.getUint8(p);
        if (status === 0xFF) {
          p++;
          var type = dv.getUint8(p++);
          var ml = readVarInt(dv, p, end);
          p = ml.pos;
          var dataStart = p;
          if (type === 0x51 && ml.value === 3) {
            var us = (dv.getUint8(dataStart) << 16) | (dv.getUint8(dataStart + 1) << 8) | dv.getUint8(dataStart + 2);
            if (us > 0) tempos.push({ tick: tick, usPerQuarter: us });
          } else if (type === 0x03) {
            name = readString(dv, dataStart, ml.value);
          } else if (type === 0x2F) {
            p = dataStart + ml.value;
            break;
          }
          p = dataStart + ml.value;
          continue;
        }
        if (status === 0xF0 || status === 0xF7) {
          p++;
          var sl = readVarInt(dv, p, end);
          p = sl.pos + sl.value;
          continue;
        }
        if (status & 0x80) {
          running = status;
          p++;
        } else {
          status = running;
          if (!status) break;
        }
        var typeNibble = status & 0xF0;
        var channel = status & 0x0F;
        var d1, d2;
        if (typeNibble === 0xC0 || typeNibble === 0xD0) {
          d1 = dv.getUint8(p); p += 1;
        } else {
          d1 = dv.getUint8(p); d2 = dv.getUint8(p + 1); p += 2;
          if (typeNibble === 0x90 && d2 > 0) {
            var key = channel + ':' + d1;
            if (!active[key]) active[key] = { midi: d1, startTick: tick };
          } else if (typeNibble === 0x80 || (typeNibble === 0x90 && d2 === 0)) {
            var k = channel + ':' + d1;
            if (active[k]) {
              if (tick > active[k].startTick) {
                notes.push({ midi: active[k].midi, startTick: active[k].startTick, endTick: tick });
              }
              delete active[k];
            }
          }
        }
        lastTick = tick;
      }

      // 未闭合的音符补到轨道末尾
      Object.keys(active).forEach(function (k) {
        var n = active[k];
        if (lastTick > n.startTick) notes.push({ midi: n.midi, startTick: n.startTick, endTick: lastTick });
      });
      tracks.push({ name: name, notes: notes });
      pos = start + len;
    }

    var noteTracks = tracks.filter(function (tr) { return tr.notes.length > 0; });
    if (!noteTracks.length) throw new Error('这个 MIDI 里没有音符');

    var temposSorted = tempos.slice().sort(function (a, b) { return a.tick - b.tick; });
    function tickToSeconds(tick) {
      // 支持变速：按 tempo 分段累加
      var sec = 0;
      var lastTick = 0;
      var us = 500000;
      for (var i = 0; i < temposSorted.length; i++) {
        var ev = temposSorted[i];
        if (ev.tick > tick) break;
        sec += (ev.tick - lastTick) / ticksPerQuarter * (us / 1000000);
        lastTick = ev.tick;
        us = ev.usPerQuarter;
      }
      sec += (tick - lastTick) / ticksPerQuarter * (us / 1000000);
      return sec;
    }

    // 选主旋律轨：音符平均音高最高的那条
    var melodyTrack = noteTracks[0];
    var bestAvg = -1;
    noteTracks.forEach(function (tr) {
      var avg = tr.notes.reduce(function (sum, n) { return sum + n.midi; }, 0) / tr.notes.length;
      if (avg > bestAvg) { bestAvg = avg; melodyTrack = tr; }
    });

    // 单声部化：按时间排序，同/近起点取最高音，重叠处截断前一个音
    var raw = melodyTrack.notes.map(function (n) {
      return { midi: n.midi, start: tickToSeconds(n.startTick), end: tickToSeconds(n.endTick) };
    }).sort(function (a, b) { return a.start - b.start || b.midi - a.midi; });

    var mono = [];
    raw.forEach(function (n) {
      if (n.end <= n.start) return;
      var prev = mono[mono.length - 1];
      if (prev) {
        if (n.start < prev.end) {
          if (n.start - prev.start < 0.03) {
            if (n.midi > prev.midi) prev.midi = n.midi, prev.end = Math.max(prev.end, n.end);
            return;
          }
          prev.end = Math.min(prev.end, n.start);
          if (prev.end <= prev.start) return;
        } else if (n.start - prev.end < 0.04) {
          prev.end = n.start;
        }
      }
      mono.push({ midi: n.midi, start: n.start, end: n.end });
    });
    mono = mono.filter(function (n) { return n.end - n.start >= 0.04; });
    if (!mono.length) throw new Error('主旋律轨没有可用音符');

    var startTime = mono[0].start;
    // 默认以 120 BPM 作为谱面时间基准；音符相对时序保持不变
    var beatMs = 500;
    var beat = 0;
    var lastBeat = 0;
    var notes = [];
    mono.forEach(function (n) {
      var bStart = Math.round((n.start - startTime) / (beatMs / 1000) * 4) / 4;
      var bDur = Math.max(0.25, Math.round((n.end - n.start) / (beatMs / 1000) * 4) / 4);
      if (bStart > lastBeat + 0.5) {
        notes.push([null, 4, Math.round((bStart - lastBeat) * 4) / 4]);
        lastBeat = bStart;
      }
      if (bStart < lastBeat) bStart = lastBeat;
      var midi = clampMidi(n.midi);
      var nn = midiToNote(midi);
      notes.push([nn.note, nn.octave, bDur]);
      lastBeat = bStart + bDur;
    });

    var title = (melodyTrack.name || baseName(fileName)).trim().slice(0, 40) || baseName(fileName);
    return {
      name: '导入 · ' + title,
      title: title,
      composer: '本地 MIDI',
      category: '导入',
      difficulty: 2,
      key: '—',
      tempo: beatMs,
      repeat: 1,
      harmonyCycle: 16,
      harmony: [],
      notes: notes,
      imported: true,
      importedFrom: 'midi',
      source: '本地 MIDI 导入 · 主旋律轨：' + (melodyTrack.name || '未命名')
    };
  }

  function clampMidi(midi) {
    midi = Math.round(midi);
    while (midi < 48) midi += 12;
    while (midi > 83) midi -= 12;
    return Math.max(48, Math.min(83, midi));
  }

  function midiToNote(midi) {
    return Luoyin.midiToNote(midi);
  }

  function handleMidiFile(file) {
    if (!file) return;
    if (file.size > 512 * 1024) {
      setStatus('midiImportStatus', 'MIDI 文件超过 512KB，请先用编辑器裁短。', 'error');
      return;
    }
    setStatus('midiImportStatus', '正在解析 MIDI…', '');
    readAsArrayBuffer(file).then(function (buf) {
      var song = parseMidiBuffer(buf, file.name);
      lastMidiSong = song;
      var count = song.notes.filter(function (n) { return n[0]; }).length;
      setStatus('midiImportStatus', '解析成功：' + count + ' 个旋律音，约 ' +
        Math.round(song.notes.reduce(function (s, n) { return s + (n[2] || 1); }, 0) * song.tempo / 1000) + ' 秒。', 'ok');
      showImportActions('midiImportStatus', song, '开始练习 MIDI');
    }).catch(function (e) {
      setStatus('midiImportStatus', 'MIDI 解析失败：' + (e.message || e), 'error');
    });
  }

  // ---------------- Basic Pitch 扒谱 ----------------
  function loadBasicPitch() {
    if (window.LuoyinBasicPitch) return Promise.resolve(window.LuoyinBasicPitch);
    if (bpLoadPromise) return bpLoadPromise;
    bpLoadPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'vendor/basic-pitch/basic-pitch.js';
      s.onload = function () {
        if (window.LuoyinBasicPitch) resolve(window.LuoyinBasicPitch);
        else reject(new Error('扒谱组件已加载但没有导出接口'));
      };
      s.onerror = function () {
        reject(new Error('扒谱组件未安装或加载失败；仍可把音频当伴奏使用。'));
      };
      document.head.appendChild(s);
    });
    return bpLoadPromise;
  }

  function decodeMono22050(arrayBuffer, maxSeconds) {
    var ctx = app.ensureAudio();
    return new Promise(function (resolve, reject) {
      ctx.decodeAudioData(arrayBuffer.slice(0), function (buffer) {
        try {
          var seconds = Math.min(buffer.duration, maxSeconds || 60);
          var frames = Math.ceil(seconds * 22050);
          var offline = new OfflineAudioContext(1, frames, 22050);
          var src = offline.createBufferSource();
          src.buffer = buffer;
          src.connect(offline.destination);
          src.start(0, 0, seconds);
          offline.startRendering().then(resolve).catch(reject);
        } catch (e) { reject(e); }
      }, function (err) { reject(err || new Error('音频解码失败')); });
    });
  }

  // ---------------- 智能扒谱 v2 第二期：转写接线节拍引擎 ----------------
  // 量化网格默认 1/8 拍（v1 是 1/4）；网格锚定起音相位（第一期
  // estimateBeatPhaseFromOnsets）而非第一个音；confidence < 0.35 或估不出
  // 时 tempo 回落调用方兜底 BPM（120），面板提示跟音乐点拍校准。
  var TRANSCRIBE_GRID = 0.125;        // 1/8 拍
  var TRANSCRIBE_CONF_MIN = 0.35;     // 低置信回落阈值
  var TRANSCRIBE_BPM_MIN = 60;        // 与第一期估速滞后窗一致
  var TRANSCRIBE_BPM_MAX = 180;
  /** 同音重触发拆分：后段时长下限（秒）。 */
  var REPEAT_SPLIT_MIN_DUR = 0.09;

  /** practice-tools 纯函数层的惰性访问（index.html 加载顺序在 import.js 之前；按调用时读取，测试沙箱可注入）。 */
  function practiceApi() {
    return (typeof window !== 'undefined' && window.LuoyinPractice) || null;
  }

  /** 有效事件的音频时长上界（最后一段的终点）：估 BPM 脉冲列车的长度。 */
  function eventsDurationSec(sorted) {
    var d = 0;
    for (var i = 0; i < sorted.length; i++) {
      var end = sorted[i].startTimeSeconds + Math.max(0.06, sorted[i].durationSeconds);
      if (end > d) d = end;
    }
    return d;
  }

  /** 过滤非法事件 + 按起音排序 + 取起音数组（各音符 startTimeSeconds，估速/相位共用一份）。 */
  function prepareEvents(events) {
    var sorted = events.filter(function (n) { return n && isFinite(n.startTimeSeconds) && isFinite(n.durationSeconds); })
      .sort(function (a, b) { return a.startTimeSeconds - b.startTimeSeconds; });
    if (!sorted.length) return null;
    return {
      sorted: sorted,
      durationSec: eventsDurationSec(sorted),
      onsets: sorted.map(function (n) { return n.startTimeSeconds; })
    };
  }

  /**
   * 单声部化（v2 第二期）：v1 规则优先级不变——重叠时近同时(<0.04s)取更高音、
   * 其余截断前音。唯一变化在「小 gap 连接」分支：相邻同 pitchMidi、gap < 0.04s
   * 且后段时长 ≥ 0.09s 时按同音重触发拆成两音，不并入前音（Basic Pitch 常把
   * 同音两次触键粘成一长音，error.md E019「音高对触键错」在扒谱侧的对应处理）。
   * 每条单声部音符携带来源事件的 amplitude（力度用，可缺）。
   */
  function monoFromEvents(sorted) {
    var mono = [];
    sorted.forEach(function (n) {
      var start = n.startTimeSeconds;
      var end = start + Math.max(0.06, n.durationSeconds);
      var midi = Math.round(n.pitchMidi);
      var prev = mono[mono.length - 1];
      if (prev) {
        if (start < prev.end) {
          if (start - prev.start < 0.04) {
            if (midi > prev.midi) {
              prev.midi = midi;
              prev.end = Math.max(prev.end, end);
              if (typeof n.amplitude === 'number' && isFinite(n.amplitude)) prev.amp = Math.max(0, n.amplitude);
            }
            return;
          }
          prev.end = Math.min(prev.end, start);
          if (prev.end <= prev.start) return;
        } else if (start - prev.end < 0.04) {
          if (!(midi === prev.midi && end - start >= REPEAT_SPLIT_MIN_DUR)) {
            prev.end = start;   // 非「同音重触发」的小 gap 照旧连接前音
          }
        }
      }
      mono.push({
        midi: midi,
        start: start,
        end: end,
        amp: (typeof n.amplitude === 'number' && isFinite(n.amplitude)) ? Math.max(0, n.amplitude) : null
      });
    });
    return mono;
  }

  /**
   * 由（已排序有效的）事件构建扒谱歌曲：单声部化 → 相位网格 1/8 拍量化 →
   * 顺序谱面（含休止）。v2 第二期规则：
   *   - 网格锚定 phaseSec；谱面节拍 = 量化拍位 − 最早音的量化拍位（整体平移，
   *     谱面第 0 拍 = 最早的量化音位，与 v1「第一个音在 0 拍」的体感一致）；
   *     第 0 拍对应的真实音频时间记在 beat0AudioSec（第三期跟原曲时钟用）；
   *   - 任何 ≥ 1 格的间隙都写成休止（v1 只在 > 0.5 拍时写，≤0.5 拍的间隙被
   *     吞掉；1/8 网格下按真值保留，跟原曲时钟才对得上）；
   *   - includeVelocity 时把归一化 amplitude（除以本曲最大值）映射 1–127 写进
   *     第 4 元（可选位；缺 amplitude 的音符省略该元）；休止永远三元；
   *   - 量化拍位都是 1/8 的倍数（二进制精确），间隙/休止不再需要取整。
   */
  function buildSongFromEvents(sorted, title, bpm, phaseSec, includeVelocity, confidence, fallback) {
    var mono = monoFromEvents(sorted);
    if (!mono.length) throw new Error('主旋律没有可用音符');
    var grid = TRANSCRIBE_GRID;
    var toBeat = bpm / 60;
    var beatSec = 60 / bpm;
    var maxAmp = 0;
    mono.forEach(function (n) { if (n.amp !== null && n.amp > maxAmp) maxAmp = n.amp; });
    // 先量化出全部拍位（相对相位网格，可为负），再整体平移到谱面 0 拍起。
    // 量化统一走第一期 quantizeBeats（practice-tools 纯函数层）——±1 微调与
    // 点拍重锚定经 applyTranscribedBpm 重进本函数，即「重跑 quantizeBeats
    // 刷新拍数组」；practice-tools 缺失（脚本加载失败）时回退同式内联，
    // 保持「宁可粗糙可用，不假装估过速」的降级路径（E013 同源原则）。
    var ptQ = practiceApi();
    var placed = mono.map(function (n) {
      var q = (ptQ && typeof ptQ.quantizeBeats === 'function')
        ? ptQ.quantizeBeats(n.start, n.end, bpm, phaseSec, grid) : null;
      var sBeat, eBeat;
      if (q && typeof q.startBeat === 'number' && typeof q.endBeat === 'number') {
        sBeat = q.startBeat;
        eBeat = q.endBeat;
      } else {
        sBeat = Math.floor((n.start - phaseSec) * toBeat / grid) * grid;
        eBeat = Math.ceil((n.end - phaseSec) * toBeat / grid) * grid;
        if (eBeat - sBeat < grid) eBeat = sBeat + grid;   // 最小时值 1×grid
      }
      return { midi: n.midi, amp: n.amp, sBeat: sBeat, eBeat: eBeat };
    });
    var minBeat = Infinity;
    placed.forEach(function (p) { if (p.sBeat < minBeat) minBeat = p.sBeat; });
    var beat0AudioSec = Math.round((phaseSec + minBeat * beatSec) * 1e6) / 1e6;
    var notes = [];
    var lastBeat = 0;
    placed.forEach(function (p) {
      var bStart = Math.round((p.sBeat - minBeat) * 1e6) / 1e6;
      var bDur = Math.round((p.eBeat - p.sBeat) * 1e6) / 1e6;
      if (bStart - lastBeat >= grid) {
        notes.push([null, 4, Math.round((bStart - lastBeat) * 1e6) / 1e6]);
        lastBeat = bStart;
      } else if (bStart < lastBeat) {
        bStart = lastBeat;   // 量化空间重叠时从上一音尾接起（与 v1 相同的钳制）
      }
      var nn = midiToNote(clampMidi(p.midi));
      var vel = null;
      if (includeVelocity && p.amp !== null && maxAmp > 0) {
        vel = Math.round(1 + 126 * (p.amp / maxAmp));   // 归一化 → 1–127
      }
      notes.push(vel !== null ? [nn.note, nn.octave, bDur, vel] : [nn.note, nn.octave, bDur]);
      lastBeat = bStart + bDur;
    });
    var totalBeats = notes.reduce(function (sum, item) { return sum + (item[2] || 1); }, 0);
    return {
      name: '扒谱 · ' + title,
      title: title,
      composer: '本地音频',
      category: '导入',
      difficulty: 2,
      key: '—',
      tempo: 60000 / bpm,
      repeat: 1,
      harmonyCycle: 16,
      harmony: [],
      notes: notes,
      imported: true,
      importedFrom: 'audio',
      source: '本地音频 · Basic Pitch 智能扒谱（单旋律）',
      beat0AudioSec: beat0AudioSec,
      tempoConfidence: confidence,
      tempoFallback: fallback,
      totalBeats: totalBeats,
      durationSec: Math.round(totalBeats * (60000 / bpm) / 1000)
    };
  }

  /**
   * Basic Pitch note events → 歌曲对象（v2 第二期签名）。
   * @param {Array<{startTimeSeconds:number,durationSeconds:number,pitchMidi:number,
   *        amplitude?:number}>} events
   * @param {string} title
   * @param {number} [bpm] 兜底 BPM（估不出/低置信时用；转写路径传 120）
   * @param {{includeVelocity?:boolean}} [opts] 力度开关（扒谱路径开；MIDI 导入
   *        路径不走本函数，缺省关——notes 保持三元，旧断言路径不受影响）
   * @returns 歌曲对象：tempo 仍为 beatMs；新增数据携带字段 beat0AudioSec
   *          （谱面 0 拍的音频时间，秒）/ tempoConfidence (0–1) / tempoFallback。
   * 流程：有效事件排序 → 起音（各音符 startTimeSeconds）→
   * estimateTempoFromOnsets 估 BPM（confidence < 0.35 或估不出 → 回落兜底
   * BPM 并置 tempoFallback=true）→ estimateBeatPhaseFromOnsets 求相位（网格
   * 锚定相位而非第一个音）→ buildSongFromEvents 量化。
   * practice-tools 缺失（脚本加载失败）时退化为旧行为等价物：兜底 BPM、网格
   * 锚 t=0、1/8 网格——宁可粗糙可用，不假装估过速（E013 同源原则）。
   */
  function noteEventsToSong(events, title, bpm, opts) {
    opts = opts || {};
    var includeVelocity = opts.includeVelocity === true;
    bpm = (typeof bpm === 'number' && isFinite(bpm) && bpm > 0) ? bpm : 120;
    var prep = prepareEvents(events);
    if (!prep) throw new Error('没有识别到音符');
    var usedBpm = bpm;
    var confidence = 0;
    var fallback = true;
    var phase = 0;
    var pt = practiceApi();
    if (pt && typeof pt.estimateTempoFromOnsets === 'function') {
      var est = pt.estimateTempoFromOnsets(prep.onsets, prep.durationSec);
      if (est && est.confidence >= TRANSCRIBE_CONF_MIN) {
        usedBpm = est.bpm;
        confidence = est.confidence;
        fallback = false;
      } else if (est) {
        confidence = est.confidence;   // 低置信：回落兜底 BPM，置信度仍带给面板
      }
      if (typeof pt.estimateBeatPhaseFromOnsets === 'function') {
        var ph = pt.estimateBeatPhaseFromOnsets(prep.onsets, usedBpm, prep.durationSec);
        if (isFinite(ph)) phase = ph;
      }
    }
    return buildSongFromEvents(prep.sorted, title, usedBpm, phase, includeVelocity, confidence, fallback);
  }

  function transcribeFile(file) {
    if (!isAudioFile(file)) {
      setStatus('transcribeStatus', '请选择音频文件。', 'error');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setStatus('transcribeStatus', '文件超过 25MB，请先截取一段。', 'error');
      return;
    }
    setStatus('transcribeStatus', '正在加载扒谱组件…首次使用约 1MB 模型。', '');
    var progress = $('transcribeProgress');
    var bar = progress.querySelector('div');
    progress.hidden = false;
    bar.style.width = '0%';
    $('transcribeResult').hidden = true;

    loadBasicPitch().then(function (lib) {
      setStatus('transcribeStatus', '正在解码音频…', '');
      return readAsArrayBuffer(file).then(function (buf) {
        return decodeMono22050(buf, 60).then(function (audioBuffer) {
          setStatus('transcribeStatus', 'AI 正在识别音符…（60 秒内音频通常需要几秒到十几秒）', '');
          var basicPitch = new lib.BasicPitch('vendor/basic-pitch/model/model.json');
          var frames = [], onsets = [], contours = [];
          return basicPitch.evaluateModel(audioBuffer, function (f, o, c) {
            frames.push.apply(frames, f);
            onsets.push.apply(onsets, o);
            contours.push.apply(contours, c);
          }, function (p) {
            bar.style.width = Math.round(p * 100) + '%';
          }).then(function () {
            var poly = lib.noteFramesToTime(
              lib.addPitchBendsToNoteEvents(
                contours,
                lib.outputToNotesPoly(frames, onsets, 0.5, 0.3, 9)
              )
            );
            var song = finishTranscription(poly, baseName(file.name), file);
            transcribeCtx.file = file;   // 跟原曲练习的音频同源校验（dock 载入的必须是这一段）
            progress.hidden = true;
          });
        });
      });
    }).catch(function (e) {
      progress.hidden = true;
      setStatus('transcribeStatus', '扒谱失败：' + (e.message || e) + '（音频伴奏功能不受影响）', 'error');
    });
  }

  // ---------------- 扒谱结果面板（v2 第二期） ----------------
  // DOM 在 index.html #transcribeResult（识别 BPM ±1 / 试听旋律 / 跟音乐点拍 /
  // 开始练习 / 加入曲库 / 跟原曲练习占位禁用态）；这里只做状态与行为。
  var transcribeCtx = null;      // { events, title, bpm }：±1 微调与点拍重锚定的原料
  var transcribePreview = null;  // { gain, oscs, timer }：试听旋律的调度句柄
  var tapTimes = [];             // 跟音乐点拍的时间戳（ms；相邻差 = 间隔）
  var TRANSCRIBE_PREVIEW_LABEL = '♪ 试听旋律';
  var TRANSCRIBE_PREVIEW_STOP = '■ 停止试听';

  function fmtBpm1(bpm) {
    return (Math.round(bpm * 10) / 10).toFixed(1);
  }

  /** 用当前 events + 指定 BPM 重锚定相位并重建谱面（±1 微调与点拍共用）。 */
  function applyTranscribedBpm(bpm) {
    if (!transcribeCtx) return null;
    bpm = Math.max(TRANSCRIBE_BPM_MIN, Math.min(TRANSCRIBE_BPM_MAX, bpm));
    transcribeCtx.bpm = bpm;
    var prep = prepareEvents(transcribeCtx.events);
    if (!prep) return null;
    var phase = 0;
    var pt = practiceApi();
    if (pt && typeof pt.estimateBeatPhaseFromOnsets === 'function') {
      var ph = pt.estimateBeatPhaseFromOnsets(prep.onsets, bpm, prep.durationSec);
      if (isFinite(ph)) phase = ph;
    }
    // 人工校准（±1/点拍）按「已校准」口径：不再算低置信回落
    var rebuilt = buildSongFromEvents(prep.sorted, transcribeCtx.title, bpm, phase, true,
      lastTranscribedSong ? lastTranscribedSong.tempoConfidence : 0, false);
    // 就地替换数据字段：已加入曲库/正在练习的引用保持有效（SONGS 持同一引用）
    if (lastTranscribedSong) {
      var keys = ['notes', 'tempo', 'beat0AudioSec', 'tempoConfidence', 'tempoFallback', 'totalBeats', 'durationSec'];
      for (var i = 0; i < keys.length; i++) lastTranscribedSong[keys[i]] = rebuilt[keys[i]];
    } else {
      lastTranscribedSong = rebuilt;
    }
    return lastTranscribedSong;
  }

  /** 转写完成共用出口：transcribeFile 与 e2e 合成 events 直喂走同一条路径。 */
  function finishTranscription(poly, title, file) {
    var song = noteEventsToSong(poly, title, 120, { includeVelocity: true });
    lastTranscribedSong = song;
    transcribeCtx = { events: poly, title: title, bpm: 60000 / song.tempo, file: file || null };
    tapTimes = [];
    stopTranscribePreview();
    var count = song.notes.filter(function (n) { return n[0]; }).length;
    setStatus('transcribeStatus', '识别完成：' + count + ' 个旋律音。复杂混音/和弦可能不准确。', 'ok');
    showTranscribePanel();
    refreshFollowBtn();
    return song;
  }

  function showTranscribePanel() {
    var song = lastTranscribedSong;
    if (!song) return;
    var bpmEl = $('transcribeBpmValue');
    if (bpmEl) bpmEl.textContent = fmtBpm1(60000 / song.tempo);
    var hints = [];
    if (song.tempoFallback) hints.push('这段节拍不明显，建议跟音乐点拍校准');
    var count = 0;
    for (var i = 0; i < song.notes.length; i++) if (song.notes[i][0]) count++;
    if (count < 30) hints.push('这段主旋律不突出，试试副歌或独奏段落');
    var hintEl = $('transcribeHint');
    if (hintEl) hintEl.textContent = hints.join('；');
    var panel = $('transcribeResult');
    if (panel) panel.hidden = false;
  }

  function nudgeTranscribeBpm(delta) {
    if (!transcribeCtx) return;
    stopTranscribePreview();
    applyTranscribedBpm(transcribeCtx.bpm + delta);
    showTranscribePanel();
  }

  /** 试听旋律停止：断开预览总线 + 停掉已调度的振荡器 + 复位按钮文案。 */
  function stopTranscribePreview() {
    if (!transcribePreview) return;
    var pv = transcribePreview;
    transcribePreview = null;
    if (pv.timer) clearTimeout(pv.timer);
    pv.oscs.forEach(function (o) { try { o.stop(); } catch (e) { /* 已停的振荡器 stop 再调无害 */ } });
    try { pv.gain.disconnect(); } catch (e) { /* 重复 disconnect 无害 */ }
    var btn = $('transcribePreviewBtn');
    if (btn) btn.textContent = TRANSCRIBE_PREVIEW_LABEL;
  }

  /**
   * 轻量合成预览（试听旋律）：曲库既有试听 playSong 与库行元素/当前曲目条
   * 强耦合（需 SONGS 索引 + 行 DOM + setCurrentSongBar 副作用），不能干净复用，
   * 按任务书改用轻量合成预览：逐音 triangle 振荡器 + 包络，力度第 4 元映射
   * 音量，走主音量总线；再点一次或点其他动作即停。
   */
  function toggleTranscribePreview() {
    if (transcribePreview) { stopTranscribePreview(); return; }
    var song = lastTranscribedSong;
    if (!song || !song.notes || !song.notes.length) return;
    var ctx = app.ensureAudio();
    if (!ctx) { app.showToast('当前浏览器不支持 Web Audio，无法试听'); return; }
    var bus = ctx.createGain();
    try { bus.connect(app.getMasterGain() || ctx.destination); } catch (e) { bus.connect(ctx.destination); }
    var beat = (song.tempo || 500) / 1000;
    var t = ctx.currentTime + 0.08;
    var oscs = [];
    for (var i = 0; i < song.notes.length; i++) {
      var n = song.notes[i];
      var dur = (n[2] || 1) * beat;
      if (n[0]) {
        var f = Luoyin.frequency(n[0], n[1]);
        if (isFinite(f) && f > 0) {
          var osc = ctx.createOscillator();
          var env = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.value = f;
          var peak = 0.07 + 0.2 * ((typeof n[3] === 'number' ? n[3] : 64) / 127);
          env.gain.setValueAtTime(0.0001, t);
          env.gain.linearRampToValueAtTime(peak, t + 0.015);
          env.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.06, dur * 0.9));
          osc.connect(env);
          env.connect(bus);
          osc.start(t);
          osc.stop(t + Math.max(0.08, dur));
          oscs.push(osc);
        }
      }
      t += dur;
    }
    transcribePreview = {
      gain: bus,
      oscs: oscs,
      timer: setTimeout(stopTranscribePreview, (t - ctx.currentTime + 0.3) * 1000)
    };
    var btn = $('transcribePreviewBtn');
    if (btn) btn.textContent = TRANSCRIBE_PREVIEW_STOP;
  }

  /** 跟着音乐点拍：按钮即拍点；≥3 个有效间隔 → tapTempoBpm 重锚定相位并提示成功。 */
  function onTranscribeTap() {
    if (!transcribeCtx) return;
    var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (tapTimes.length && now - tapTimes[tapTimes.length - 1] > 2500) tapTimes = [];   // 停顿超 2.5s 视为新一轮
    tapTimes.push(now);
    var hint = $('transcribeHint');
    var pt = practiceApi();
    if (tapTimes.length >= 2 && pt && typeof pt.tapTempoBpm === 'function') {
      var intervals = [];
      for (var i = 1; i < tapTimes.length; i++) intervals.push(tapTimes[i] - tapTimes[i - 1]);
      var bpm = pt.tapTempoBpm(intervals);
      if (isFinite(bpm)) {
        stopTranscribePreview();
        applyTranscribedBpm(bpm);
        tapTimes = [];
        showTranscribePanel();   // 刷新识别 BPM 显示（重锚定后与点拍结果一致）
        if (hint) hint.textContent = '已按点拍重锚定：约 ' + fmtBpm1(transcribeCtx.bpm) + ' BPM' +
          (hint.textContent ? '；' + hint.textContent : '');
        return;
      }
    }
    if (hint) hint.textContent = '点拍中…跟着音乐节拍点，再点 ' + (4 - tapTimes.length) + ' 次即可重锚定';
  }

  function startTranscribedSong() {
    var song = lastTranscribedSong;
    if (!song) return;
    stopTranscribePreview();
    var index = app.addImportedSong(song);
    app.startSong(index);
  }

  function addTranscribedSong() {
    var song = lastTranscribedSong;
    if (!song) return;
    stopTranscribePreview();
    app.addImportedSong(song);
    app.showToast('已加入曲库，可在自由演奏里点选');
  }

  /**
   * 跟原曲练习入口（v2 第三期）：谱面拍位由媒体时钟驱动。
   * 前置：本会话已选过音频文件（transcribeCtx.file，扒谱完成即选中）；
   * 没有文件（如 e2e 直喂合成 events）则按钮禁用并提示先在「音频伴奏」tab
   * 选文件。dock 未载入该文件时点按自动走 attachAudio 载入（见下）。
   * 进入：把歌曲加入曲库 → app.startSongFollow（index.html 挂 followAudio，
   * 从相位处播放媒体并锚定谱面时钟）。dock 若开着循环先关掉（跟原曲按
   * 一遍练习，循环会让谱面跟着媒体倒带、判定状态错乱）。
   */
  function refreshFollowBtn() {
    var btn = $('transcribeFollowBtn');
    if (!btn) return;
    // 任务书口径：本会话已选过音频文件（transcribeCtx.file，扒谱完成即选中）
    // 即可点按；dock 未载入时点击自动 attachAudio（见 startFollowOriginal）。
    // 没有文件（如 e2e 直喂合成 events）→ 禁用并提示先在「音频伴奏」tab 选文件。
    var ok = !!(transcribeCtx && lastTranscribedSong &&
                typeof lastTranscribedSong.beat0AudioSec === 'number' && isFinite(lastTranscribedSong.beat0AudioSec) &&
                transcribeCtx.file);
    btn.disabled = !ok;
    btn.title = ok ? '扒谱结果与原曲音频同速对齐练习'
                   : '先在「音频伴奏」tab 选文件，再跟原曲练习';
  }

  function startFollowOriginal() {
    var song = lastTranscribedSong;
    if (!song || typeof song.beat0AudioSec !== 'number' || !isFinite(song.beat0AudioSec)) return;
    if (!transcribeCtx || !transcribeCtx.file) {
      app.showToast('先在「音频伴奏」tab 选文件，再跟原曲练习');
      return;
    }
    // 音频 dock 加载该文件（任务书：点按即可，不要求先手动到「音频伴奏」tab
    // 载入）：dock 未载入/载入的是别的文件时走既有 attachAudio 载入路径
    // （校验/建 URL/mediaSource 链/dock 显示），载入后与扒谱天然同源。
    if (dockFile !== transcribeCtx.file) attachAudio(transcribeCtx.file);
    stopTranscribePreview();
    if (audioEl && audioEl.loop) {
      var loopBtn = $('audioDockLoop');
      if (loopBtn) loopBtn.click();   // 走既有按钮路径：状态与文案一并复位
    }
    var index = app.addImportedSong(song);
    app.startSongFollow(index);
  }

  function wireTranscribePanel() {
    var down = $('transcribeBpmDown');
    var up = $('transcribeBpmUp');
    var previewBtn = $('transcribePreviewBtn');
    var tapBtn = $('transcribeTapBtn');
    var startBtn = $('transcribeStartBtn');
    var addBtn = $('transcribeAddBtn');
    var followBtn = $('transcribeFollowBtn');
    if (down) down.addEventListener('click', function () { nudgeTranscribeBpm(-1); });
    if (up) up.addEventListener('click', function () { nudgeTranscribeBpm(1); });
    if (previewBtn) previewBtn.addEventListener('click', toggleTranscribePreview);
    if (tapBtn) tapBtn.addEventListener('click', onTranscribeTap);
    if (startBtn) startBtn.addEventListener('click', startTranscribedSong);
    if (addBtn) addBtn.addEventListener('click', addTranscribedSong);
    if (followBtn) followBtn.addEventListener('click', startFollowOriginal);
    refreshFollowBtn();   // 初次接线即按当前状态定禁用（无扒谱/无音频 → 禁用）
    // 关闭导入弹层时收掉试听（按钮本体在弹层内，关闭前先停声）
    var closeBtn = document.querySelector('[data-close="importModal"]');
    if (closeBtn && closeBtn.addEventListener) closeBtn.addEventListener('click', stopTranscribePreview);
  }

  function showImportActions(statusId, song, label) {
    var host = $(statusId);
    if (!host) return;
    var old = host.parentNode.querySelector('.import-actions');
    if (old) old.remove();
    var wrap = document.createElement('div');
    wrap.className = 'import-actions';
    wrap.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;';
    var btnStart = document.createElement('button');
    btnStart.type = 'button';
    btnStart.className = 'btn btn-primary';
    btnStart.textContent = '▶ ' + label;
    btnStart.addEventListener('click', function () {
      var index = app.addImportedSong(song);
      app.startSong(index);
    });
    var btnAdd = document.createElement('button');
    btnAdd.type = 'button';
    btnAdd.className = 'btn';
    btnAdd.textContent = '加入曲库';
    btnAdd.addEventListener('click', function () {
      app.addImportedSong(song);
      app.showToast('已加入曲库，可在自由演奏里点选');
    });
    wrap.appendChild(btnStart);
    wrap.appendChild(btnAdd);
    host.parentNode.insertBefore(wrap, host.nextSibling);
  }

  // ---------------- 文件选择 / 拖拽 ----------------
  function wirePicker(zoneId, inputId, handler, accept) {
    var zone = $(zoneId), input = $(inputId);
    if (!zone || !input) return;
    zone.addEventListener('click', function () { input.click(); });
    zone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (file) handler(file);
      input.value = '';
    });
    zone.addEventListener('dragover', function (e) {
      e.preventDefault();
      zone.classList.add('dragover');
    });
    zone.addEventListener('dragleave', function () { zone.classList.remove('dragover'); });
    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      zone.classList.remove('dragover');
      var file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handler(file);
    });
  }

  function wireTabs() {
    document.querySelectorAll('#importTabs .tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.dataset.importTab;
        document.querySelectorAll('#importTabs .tab-btn').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        document.querySelectorAll('[data-import-panel]').forEach(function (p) {
          p.hidden = p.dataset.importPanel !== tab;
        });
        // 离开扒谱 tab 时收掉试听，避免无控台的余音
        if (tab !== 'transcribe') stopTranscribePreview();
      });
    });
  }

  function init(options) {
    app = options;
    audioEl = $('importedAudio');
    if (!audioEl) return;
    initAudioDock();
    wireTabs();
    wirePicker('audioDropZone', 'audioFileInput', attachAudio);
    wirePicker('midiDropZone', 'midiFileInput', handleMidiFile);
    wirePicker('transcribeDropZone', 'transcribeFileInput', transcribeFile);
    wireTranscribePanel();
  }

  window.LuoyinImport = {
    init: init,
    parseMidiBuffer: function (buf, name) { return parseMidiBuffer(buf, name); },
    _internal: { clampMidi: clampMidi, noteEventsToSong: noteEventsToSong, monoFromEvents: monoFromEvents, finishTranscription: finishTranscription, dockFile: function () { return dockFile; } }
  };
})();
