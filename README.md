# 落音 PianoFall

零基础也能弹一首像样的曲子。一个纯前端、零框架的在线钢琴与练习工具。

**在线地址：** https://piano.vocabfan.online/ （github.io 地址 301 跳转到该域名）

## 功能

- 🎹 三个八度钢琴键床，鼠标、触摸、电脑键盘都能弹，支持刮奏与延音。
- 📱 **手机横屏演奏台**：横屏时 21 个白键按宽度铺满、不再横向滚动；演奏模式隐藏曲库与说明，键床约 160px 并贴到屏幕底部，分数/退出/进度以浮层显示。多指和弦与手指刮奏由 Pointer Events 统一处理。
- 🌱 **新手 / 高手** 双模式：新手慢速 + 宽判定 + 幽灵手补音 + 键盘提示；高手原速 + 严格判定。
- 🎵 **91 首公有领域曲目**：儿歌、中国民歌、古典主题、完整曲、圣诞颂歌、世界民谣；支持搜索、难度/分类筛选、排序、收藏和随机一首。曲库默认只列 8 首，点“显示全部 91 首”展开。单遍不足 10 秒的片段已在加载时过滤掉；列表时长就是真实时长。
- 🎼 **完整曲**：43 首完整版——致爱丽丝（1:44，TROMPA MEI/CC BY 4.0）、悲怆第二乐章（4:00）、月光（4:36，弹琶音 + 自动旋律/低音）、土耳其进行曲（2:30）、卡农（2:56，Mutopia/CC BY 3.0）、圣母颂（3:38）、间奏曲 Op.118 No.2（4:00）、威尼斯船歌（2:39）、弦乐小夜曲（5:20）等；单遍 41 秒–5 分 20 秒，分类选「完整曲（长）」即可只看这批。
- 🎮 **演奏模式**：默认 3 首当前难度精选，点“查看全部 91 首”才展开长列表；下落方块 + Perfect/Good/Miss 判定 + 连击 + 评级 + 成绩分享卡。
- ⏱️ **预备拍**：演奏开始前先数 4·3·2·1（与曲速对齐的 click，慢曲自动减为 2 拍并把总长压在 4 秒内）；设置 → 演奏 里可随时关闭。
- 🥁 **节拍器**：自由演奏内置节拍器，BPM 40–208 以 ±4 步进，4 点拍号灯逐拍点亮；切模式或停止时自动熄灭。
- 🎙️ **录音棚**：自由演奏与演奏模式都能一键录音，默认采集 16-bit WAV PCM（AudioWorklet 优先，老浏览器回退 ScriptProcessor，再不行走 webm/mp4 容器）；默认干录音（节拍器/预备拍 click 不进录音，设置里可开「录音含节拍器」），开录前可带一小节预备拍；录音中显示 RMS 电平条、峰值保持与削波灯。停止后自动存入本机 Take 库（IndexedDB，最多 20 条，不上传），录音条可试听、下载音频、一键导出标准 MIDI 文件（浏览器内零依赖编码，可在任意 DAW/在线查看器打开；v4.24 起为 v2 格式：轨名 Luoyin Take、GM 钢琴音色 ProgramChange、延音踏板 CC64 事件、tempo 按演奏实际曲速写入），录音条另带波形图：点击 seek、播放进度描画、两端把手裁剪（拖动 / 键盘 ±10ms，应用后覆盖保存），并提供「下载 WAV（处理后）」（头尾静音自动裁 + 峰值归一化 -1dBFS + 淡入淡出）与「下载原始」双出口，「列表」支持重命名、加星、删除并显示本机占用。
- 🔁 **分段练习（A–B 循环）**：演奏中两次标记进入无缝循环，专练难点段；第三次点击铺回剩余部分自然结算。
- 🏆 **成果卡与个人最佳**：结算显示等级环、Perfect/Good/Miss 四格统计与节奏分布带，记录这首曲子该难度下的个人最佳；有 Miss 时可「从错处再练」，从第一个 Miss 的整拍位重开。
- 🎧 **本地音频伴奏**：导入 mp3 / wav / m4a / ogg / flac，播放 / 循环 / 调速 / 音量，全部在浏览器内处理，不上传。
- 🎼 **MIDI 导入**：拖入 `.mid` / `.midi`，自动提取主旋律并生成可练习谱。
- ✨ **智能扒谱**：基于 Spotify Basic Pitch，在浏览器内把独奏/清唱音频识别成可练习旋律（首次需加载约 1 MB 模型）。识别后从起音自动估计 BPM 与首拍相位、按真实拍点做 1/8 拍网格量化（不再写死 120BPM）；结果面板支持识别 BPM ±1 微调、「试听旋律」、「跟着音乐点拍」重锚定，节拍不明显或主旋律不突出时会给出提示；点「▶ 跟原曲练习」会自动把与扒谱同一段的音频载入伴奏 dock 并从相位处对齐播放（也可先在「音频伴奏」tab 预载）——扒谱结果与原曲音频同速对齐（谱面拍位由媒体时钟驱动：音频暂停谱面暂停、播完即收尾，退出后恢复自走时钟），演奏速率滑杆同步媒体速率。
- 📱 **PWA / App**：可安装到桌面/手机，二次打开离线可用。页面顶部介绍栏的「安装 App」在 Chrome/Edge 直接拉起系统安装提示，其他浏览器会打开**分平台指引弹层**（Windows / 安卓 / iPhone·iPad / Mac 四个标签，自动识别当前平台与浏览器，微信内置浏览器给出「在浏览器打开」引导，详见下文「安装到桌面 / 主屏幕」）。
- 🤖 **Android APK**：`tools/build-apk.py` 不打 Gradle，直接把 `site/` 打进 WebView 壳；产物 `output/luoyin-v5.0-debug.apk`（约 1 MB，离线可弹、锁定横屏）。详见 `../tools/android/README.md`。
- 🧩 **原生微信小程序**：`miniprogram-native/` 用 canvas + `wx.createWebAudioContext` 重写，个人主体可用，不依赖 web-view 与备案域名；91 首曲库、自由弹奏、演奏判定、收藏与分享。详见 `miniprogram-native/README.md`。
- 🧱 **微信小程序壳（备选）**：`miniprogram/` 提供 WebView 外壳，适合有企业主体 + 备案域名的情况（详见 `miniprogram/README.md`）。
- 🎨 **音名体系**：科学音高（C4 = 中央C，默认）、小字组（c1）、Yamaha（C3）、唱名（do re mi）随时切换。旧存档会在升级时一次性迁移到科学音高（可在设置里切回小字组）。
- 🎚️ **音准**：十二平均律，A4=440Hz 可微调；提供 A4 试听与 C 大调音阶自检。
- 🎯 **标准音参考（v4.16）**：设置 → 音准 里可播放正弦参考音（默认 A4=440Hz），实时显示音名 / 中国传统音组 / MIDI / 频率，带停止按钮；只走音量滑杆，不与钢琴发声冲突。

> 自由演奏里的「试听」只放主旋律，不自动叠加和声/伴奏；伴奏只在「演奏模式」和「自动伴奏」中出现。

## 截图

![落音 PianoFall 封面：键床与「让不会弹钢琴的人，也能弹出一首像样的曲子」](https://cdn.jsdelivr.net/gh/yangfanwudi/luoyin-pianofall@a1ffb974dc61632c13bbe3a990d623562149fa16/assets/og-image.png)

> 当前为仓库内置的 OG 封面图（1200×630，`assets/og-image.png`）。应用本体是纯交互界面，运行界面请访问在线地址体验；`assets/` 目录另含 PWA 图标（192/512/maskable）与 favicon。

## 限制与已知问题

- 键床只展示三个八度（C3–B5），完整钢琴为 A0–C8；可整体左右移八度。
- 演奏模式判定按主旋律单音对齐，导入复杂 MIDI 时只提取主旋律，多声部和声不参与判定。
- 智能扒谱在浏览器内运行 Basic Pitch，长音频识别较慢；强混响/多乐器混合的音频识别效果有限。
- 微信小程序壳 `miniprogram/` 需要 AppID + 已备案业务域名，纯套壳可能过不了审核；`miniprogram-native/` 是不依赖 web-view 的备选。
- iOS Safari 对 WebAudio 的限制：首次弹奏需一次点击解锁音频上下文（站点已处理）。

## 本地运行

```powershell
# 任选一个静态服务器
python -m http.server 8765
# 打开 http://127.0.0.1:8765/
```

直接双击 `index.html` 也能弹琴；PWA/Service Worker 只在 HTTPS 或 localhost 下生效。

## 键盘映射

白键：`Z X C V B N M` + `Q W E R T Y U I O P`
黑键：`1 2 3 4 5` | `6 7 8 9 0` | `- =`
覆盖两个八度 + C/D/E。琴键下方有独立提示条，设置里可隐藏。

## 隐私

- 音频、MIDI、扒谱全部在浏览器本地处理，不会上传。
- 没有账号、没有统计、没有第三方追踪。
- 设置只保存在 `localStorage`。

## 开发

- 纯 HTML/CSS/JavaScript，无构建步骤；`site/` 即部署根目录。
- Basic Pitch 的浏览器 bundle 由 `tools/bp` 下的 esbuild 脚本生成，放在 `site/vendor/basic-pitch/`，仅在使用智能扒谱时懒加载。
- 曲库在 `site/js/songs.js`（原有 10 首）、`site/js/songs-extra.js`（v4.18 删 4 首后现存 13 首）、`site/js/songs-more.js`（删 2 首后现存 12 首）、`site/js/songs-library.js`（删 25 首后现存 48 首）、`site/js/songs-full.js`（v4.5：替换 4 首并新增 1 首完整版）、`site/js/songs-long.js`（v4.17/v4.18：替换 6 首占位——含月光/命运货不对板片段——并新增 20 首名家完整曲；v4.19：月光按原谱三声部重建并写入 `accompaniment`，肖邦新练习曲 No.1 改 1/3 拍网格，删除 5 首序列错乱坏曲；v4.20：月光可弹线改为三连音琶音，旋律/低音转自动伴奏并加 `drumsOff`）、`site/js/songs-famous.js`（v4.19：替换 8 首耳熟占位并新增 3 首，全部 ≥40 秒），再由 `site/js/songs-filter.js` 过滤掉单遍不足 10 秒的片段；v4.18 另删除 31 首 10–12 秒半句与次品（半句残曲/与完整曲同质重复），最终 **91 首（完整曲 43 首）**。分类为儿歌 / 民歌 / 古典 / 完整曲 / 圣诞 / 世界。
- `normalizeSongs()` 不自动补 `repeat`，列表、自由演奏、演奏模式都只放一遍。完整曲来自 Mutopia 的 MIDI 主旋律提取（致爱丽丝改用 TROMPA 的 MEI 编码），单遍 41 秒–5 分 20 秒。

### 目录

```
site/
├─ index.html
├─ js/config.js        音名 / 设置 / 难度 / 键位数据源（音高单一真源）
├─ js/songs.js         曲库（10）
├─ js/songs-extra.js   扩充曲库（17）
├─ js/songs-more.js    第二批扩充（14）
├─ js/songs-library.js 第三批扩充（73：民歌/古典/圣诞/世界）
├─ js/songs-full.js    完整曲 5 首（Mutopia/TROMPA 主旋律提取）
├─ js/songs-long.js    v4.17–v4.19 长曲（Mutopia；月光含三声部伴奏）
├─ js/songs-famous.js  v4.19 耳熟曲目长版（8 替换 + 3 新增）
├─ js/songs-filter.js  过滤 <10 秒的短片段
├─ js/import.js        音频伴奏 / MIDI / Basic Pitch
├─ js/practice-tools.js 预备拍计划 / SMF 编码 / WAV 编码 / webm 补丁 / Take 库封装（可单测纯函数层）
├─ tests/unit.mjs      音高 / 音名 / 键位 / 曲库 / MIDI / 录音棚（WAV、Take 库、SMF v2）单测
├─ vendor/basic-pitch/ 懒加载扒谱 bundle + 模型
├─ assets/             图标 / OG 图 / favicon
├─ manifest.webmanifest
├─ sw.js
└─ miniprogram/        微信小程序 WebView 外壳
```

### 测试

```powershell
node site/tests/unit.mjs      # 62 项：音高 / 音名 / 键位 / 曲库 / 旋律开头回归 / manifest / MIDI / 预备拍计划 / SMF 编码（含 v4.24 MIDI v2：轨名/音色/CC64）/ WAV 编码与 webm 补丁 / Take 库封装 / 波形峰值·静音检测·导出处理链 / 节拍引擎（估 BPM·相位·量化·点拍）/ 扒谱接线（noteEventsToSong v2）
python tools/e2e.py           # 195 项用例定义（Playwright + 本机 Chrome；v4.23 录音棚核心重构新增 Take 库/电平表/干录音路由，v4.24 新增 MIDI v2 对拍，v4.25 新增扒谱结果面板与跟原曲练习——用例定义静态计数，环境不支持的能力记 NOT TESTED 不误报，未在本步实跑）
node tools/e2e-pitch.mjs      # 32 项：音高专项（纯 CDP，逐键频率 / 参考音 / 交互）
```

- `tools/e2e-pitch.mjs` 不用 Playwright：它自己启动 Chrome 并走 DevTools 协议，在没有 Playwright 的环境（或子进程管道被限制的沙箱）里也能跑。
- 音高专项会捕获真正传给 `OscillatorNode.frequency` 的值，并用 `OfflineAudioContext` 对 36 个键做实信号测频（数字信号域，**不是**声学测量）；麦克风声学验收需人工用调音器确认。

## 安装到桌面 / 主屏幕（分平台）

打开站点后点页面顶部介绍栏的「安装 App」（演奏进行中或手机横屏时该栏会隐藏，退出后即可看到；也可以直接用浏览器菜单安装）：Chrome / Edge 会直接弹出系统安装提示；其他浏览器打开分平台指引弹层（自动识别平台并选中对应标签，当前浏览器一步会标出「← 你现在用的」）。手动步骤如下：

- **Windows · Chrome**：地址栏右侧「安装」图标 → 安装；或菜单 ⋮ → 投放、保存和分享 → 将页面安装为应用。
- **Windows · Edge**：地址栏右侧「应用可用」图标 → 安装；装好的应用在 `edge://apps` 或「设置 → 应用 → 查看应用」里管理。
- **安卓 · Chrome**：菜单 ⋮ → 「安装应用」（旧版叫「添加到主屏幕」）；Edge 在「…」→「添加到手机」；新版 Firefox Android 也在菜单里提供「安装」，找不到该项就用 Chrome。
- **iPhone / iPad · Safari**：工具栏「分享」（方框加向上箭头）→「添加到主屏幕」→「添加」；iOS 16.4+ 的 Chrome / Edge 也能从「分享」里装。
- **Mac · Safari 17+**：菜单栏「文件」→「添加到程序坞」；Chrome / Edge 同 Windows 步骤。
- **Firefox（Windows / Mac / iOS）**：暂不支持把网站安装为应用，指引弹层会明确提示换 Chrome / Edge / Safari；Android 上的 Firefox 见上一行（部分版本可装，找不到就换 Chrome）。
- **微信内置浏览器**：无法直接安装。点右上角「…」→「在浏览器打开」，或用指引弹层里的「复制链接」按钮粘贴到 Safari / Chrome，再按上面对应平台操作。
- 桌面 Chrome/Edge 没弹安装提示？确认：用 https:// 访问、本站未安装过、且曾在页面点击/停留过（浏览器要求累计交互约 30 秒）；指引弹层也能随时手动完成安装。
- 已安装（standalone 模式）时「安装 App」按钮自动隐藏；从任何入口安装成功都会触发 `appinstalled` 事件，按钮同步消失。
- **安卓旧图标/旧版本**：先卸载旧「落音」→ 清除站点数据 → 从 Chrome「安装应用」重新安装；Edge 图标右下角的小角标是 Edge 品牌叠加，不是故障，介意可改用 Chrome。

## App / 小程序

- **PWA（推荐）**：见上一节分平台安装说明，安装后像 App 一样全屏打开，二次打开可离线。
- **微信小程序**：仓库内的 `miniprogram/` 是 WebView 外壳，需要你自己的 AppID 和“业务域名”配置，详见 [miniprogram/README.md](miniprogram/README.md)。纯套壳可能过不了审核，需按实际类目评估。
- **原生 App**：当前交付为 PWA；如需 APK/IPA，可用 Capacitor 等工具把线上 URL 包进 WebView，再走签名/上架流程。

## 曲目与版权

所有曲目均为 **公有领域作品 / 民歌**，或由本项目做简化编配；不包含现代版权流行曲。
第三批 73 首以民歌通行旋律、圣诞颂歌、世界民谣和古典主题的单声部简化编配为主；古典与部分长曲只保留最容易被认出的段落，不冒充原曲完整版。
`js/songs-full.js`、`js/songs-long.js` 与 `js/songs-famous.js` 合计 43 首完整曲：致爱丽丝来自 [TROMPA MEI 编码](https://github.com/trompamusic-encodings/Beethoven_WoO59_BreitkopfHaertel)（CC BY 4.0）；37 首来自 [Mutopia Project](https://www.mutopiaproject.org/)（34 首公有领域；卡农 CC BY 3.0，Jim Paterson / mfiles.co.uk；月光 CC BY-SA 2.5，Stewart Holmes；蓝色多瑙河 CC BY-SA 4.0，N. Kouremenos）；3 首来自 [IMSLP](https://imslp.org/)（平安夜 CC BY-SA 4.0，R. D. Tennent；O Holy Night 与小伯利恒 CC BY 4.0，Guido Alici / Robert A. Hudson）；送别、茉莉花为传统旋律自制编配。旋律均为单声部主旋律提取并折回 C3–B5，不是原谱钢琴改编；《月光》为三声部原谱：可弹线为三连音琶音（789 音，C3–B5），旋律与左手低音（F1–B2）作为自动伴奏发声、不生成下落方块、不参与判定（v4.20 角色互换）。
`js/songs-filter.js` 会在加载时过滤单遍不足 10 秒的片段，避免“点开就结束”。
新手曲目旋律参考了 [Doinu](https://github.com/Endika/doinu)（MIT）的公有领域曲库，特此致谢。

## 第三方

- [Spotify Basic Pitch](https://github.com/spotify/basic-pitch-ts) — Apache-2.0（模型与浏览器端推理）
- [TensorFlow.js](https://www.tensorflow.org/js) — Apache-2.0（随 Basic Pitch bundle）
- [Doinu](https://github.com/Endika/doinu) — MIT（部分公有领域旋律数据）
- [Mutopia Project](https://www.mutopiaproject.org/) — 37 首完整曲（34 首公有领域 + 卡农 CC BY 3.0 + 月光 CC BY-SA 2.5 + 蓝色多瑙河 CC BY-SA 4.0）
- [IMSLP](https://imslp.org/) — 3 首完整曲（平安夜 CC BY-SA 4.0、O Holy Night / 小伯利恒 CC BY 4.0）
- [TROMPA MEI encodings](https://github.com/trompamusic-encodings/Beethoven_WoO59_BreitkopfHaertel) — CC BY 4.0（致爱丽丝 MEI 编码）
- [Bach to Basics](https://github.com/gigliof/bach-to-basics) — MIT（导入/练习交互参考）
- [HTML5 Audio Visualizer](https://github.com/wayou/HTML5_Audio_Visualizer) — MIT（可视化器峰值帽做法参考）

完整许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## License

代码以 MIT 协议发布，见 [LICENSE](LICENSE)。
