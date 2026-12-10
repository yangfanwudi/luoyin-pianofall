# 第三方组件与素材

本项目的业务代码以 MIT 发布；以下第三方组件/素材保留各自许可。

## Spotify Basic Pitch

- 用途：浏览器内音频转音符（智能扒谱）。
- 源码：https://github.com/spotify/basic-pitch-ts
- 许可：Apache License 2.0
- 文件：
  - `site/vendor/basic-pitch/basic-pitch.js`（由 esbuild 打包，内含 TensorFlow.js）
  - `site/vendor/basic-pitch/model/model.json`
  - `site/vendor/basic-pitch/model/group1-shard1of1.bin`
- 版权：Copyright 2022 Spotify AB

## TensorFlow.js

- 用途：Basic Pitch 的推理运行时，随 bundle 一起分发。
- 源码：https://github.com/tensorflow/tfjs
- 许可：Apache License 2.0
- 版权：Copyright 2018 Google LLC

## Doinu

- 用途：公有领域儿歌旋律数据参考。
- 源码：https://github.com/Endika/doinu
- 许可：MIT
- 版权：Copyright (c) Endika
- 本项目使用/改写了其 `src/content/songs.ts` 中的部分公有领域传统旋律，并翻译了曲名。

## Bach to Basics

- 用途：导入/跟弹/练习交互的参考，不包含其代码。
- 源码：https://github.com/gigliof/bach-to-basics
- 许可：MIT

## HTML5 Audio Visualizer

- 用途：可视化器峰值帽做法的参考——每柱记录 capY、柱体回落后帽子逐帧下落（capHeight/capYPositionArray）；本项目按页面金→暗金配色重写，未复制其红黄绿配色与代码。
- 源码：https://github.com/wayou/HTML5_Audio_Visualizer
- 许可：MIT

## audiobuffer-to-wav

- 用途：录音棚 WAV 采集路径（v4.23 录音棚核心重构）的编码器做法参考——RIFF/WAVE 布局与「sample<0 乘 0x8000、否则乘 0x7FFF」的 16-bit 定标一致；编码器为项目自写（`site/js/practice-tools.js` 的 `wavEncode`），零依赖，未复制其代码。
- 源码：https://github.com/Jam3/audiobuffer-to-wav
- 许可：MIT

## fix-webm-duration

- 用途：MediaRecorder webm 停止后按墙钟时长补 Duration（EBML `Segment>Info>Duration` 覆写/插入 + 父元素 size vint 修正）的思路参考；补丁为项目自写最小实现（`site/js/practice-tools.js` 的 `patchWebmDuration`，≤200 行），未复制其代码。
- 源码：https://github.com/legokichi/fix-webm-duration
- 许可：MIT

## MidiWriterJS

- 用途：录音棚导出 MIDI 的 SMF 编码器（`site/js/practice-tools.js` 的 `smfEncode`；v4.23 C2 引入 note/tempo 轨，v4.24 MIDI v2 扩展 Track Name / ProgramChange / CC64 延音踏板）的 Track/NoteEvent 数据模型与事件形状参考；编码器为项目自写零依赖实现，未复制其代码。
- 源码：https://www.npmjs.com/package/midi-writer-js
- 许可：MIT

## Mutopia Project

- 用途：`site/js/songs-full.js`、`site/js/songs-long.js`、`site/js/songs-famous.js` 中 37 首完整曲的 MIDI 来源与主旋律提取（v4.19 时点）。
- 站点：https://www.mutopiaproject.org/
- 许可：34 首曲目页标注 “Public Domain”；帕赫贝尔《卡农》为 **CC BY 3.0**（Jim Paterson / mfiles.co.uk）；贝多芬《月光》为 **CC BY-SA 2.5**（Stewart Holmes，Mutopia-2007/02/11-276）；《蓝色多瑙河》主题为 **CC BY-SA 4.0**（N. Kouremenos 编配，Mutopia-2014/03/24-519）。CC 曲目均保留作者、来源与相同方式共享要求。
- 曲目（37 首）：
  - 巴赫 / 佩措尔德《G 大调小步舞曲》BWV Anh. 114（Mutopia-75，Public Domain）
  - 莫扎特《土耳其进行曲》K.331 第三乐章（Mutopia-108，Public Domain）
  - 巴赫《G 弦上的咏叹调》BWV 1068（Mutopia-1534，Public Domain）
  - 肖邦《前奏曲》Op.28 No.4（Mutopia-468，Public Domain）
  - 贝多芬《悲怆》第二乐章（Mutopia-295，Public Domain）
  - 舒伯特《圣母颂》（Mutopia-1054，Public Domain）
  - 帕赫贝尔《卡农》（Mutopia-1700，**CC BY 3.0**，Jim Paterson / mfiles.co.uk）
  - 舒曼《梦幻曲》（Mutopia-504，Public Domain）
  - 贝多芬《月光》奏鸣曲 Op.27 No.2 第一乐章（Mutopia-276，**CC BY-SA 2.5**，Stewart Holmes）
  - 贝多芬《命运》交响曲 Op.67 第一乐章（Mutopia-497，Public Domain，Magnus Lewis-Smith）
  - 格里格《特罗尔德豪根的婚礼日》（Mutopia-781，Public Domain）
  - 柴可夫斯基《木偶士兵进行曲》（Mutopia-1806，Public Domain）
  - 肖邦《一分钟圆舞曲》Op.64 No.1（Mutopia-483，Public Domain）
  - 勃拉姆斯《间奏曲》Op.118 No.2（Mutopia-535，Public Domain）
  - 门德尔松《威尼斯船歌》Op.30 No.6（Mutopia-1741，Public Domain）
  - 萨蒂《裸体歌舞第一号》（Mutopia-37，Public Domain）
  - 勃拉姆斯《圆舞曲》Op.39 No.15（Mutopia-794，Public Domain）
  - 斯卡拉蒂《奏鸣曲》K.11（Mutopia-141，Public Domain）
  - 亨德尔《加沃特舞曲》（Mutopia-151，Aylesford，Public Domain）
  - 亨德尔《俏皮曲》（Mutopia-154，Aylesford，Public Domain）
  - 舒伯特《音乐瞬间》Op.94 No.3（Mutopia-1023，Public Domain）
  - 巴赫《二部创意曲》No.2 / No.4 / No.3 / No.5（Mutopia-58 / 67 / 70 / 55，Public Domain）
  - 贝多芬《前奏曲》WoO 55（Mutopia-939，Public Domain）
  - 柴可夫斯基《四季》一月·炉边（Mutopia-1171，Public Domain）
  - 肖邦《新练习曲》No.1（Mutopia-1895，Public Domain）
  - 贝多芬《奏鸣曲》Op.49 No.2 第二乐章小步舞曲（Mutopia-777，Public Domain）
  - 亨德尔《托卡塔》（Mutopia-152，Aylesford，Public Domain）
  - 贝多芬《奏鸣曲》Op.49 No.1 第一乐章（Mutopia-912，Public Domain）
  - 肖邦《圆舞曲》Op.69 No.2（Mutopia-511，Public Domain）
  - 莫扎特《弦乐小夜曲》K.525 第一乐章（Mutopia-900，Public Domain）
  - 勃拉姆斯《摇篮曲》完整版（Mutopia-481，Public Domain，Diego F. Guillén 改编）
  - 《友谊地久天长》完整版（Mutopia-1121，Public Domain，Felix Horetzky / Stan Sanderson）
  - 《绿袖子》完整版（Mutopia-1265，Public Domain，Ralf Axel Gehlert）
  - 《蓝色多瑙河》主题（Mutopia-519，**CC BY-SA 4.0**，N. Kouremenos 编配）
- 说明：本项目只提取单声部主旋律，按 1/4 拍量化，并把超出 C3–B5 的个别音折回八度；不是原谱的钢琴改编。《月光》为唯一三声部例外：可弹线为三连音琶音 789 音（C3–B5），原旋律 129 音（第 19 拍进入）与左手低音 245 音（F1–B2）作为自动伴奏发声，伴奏不生成下落方块、不参与判定（v4.20 角色互换；v4.19 为旋律可弹、琶音作伴奏）。

## v4.18 曲库大扫除（Mutopia 新增/替换，历史记录）

> v4.19 已删除本节 5 首序列错乱的坏曲（德彪西月光、德彪西阿拉伯斯克、四季八月、Op.49 No.2 第一乐章、创意曲 No.8），当前有效曲目以上一节 37 首为准。

### 替换的占位片段（2 首）

- 贝多芬《月光》奏鸣曲 Op.27 No.2 第一乐章（Mutopia-276，**CC BY-SA 2.5**，Stewart Holmes 制谱；原作为公有领域，制谱数据要求保留署名与相同方式共享；钢琴独奏版，替换原 23.4 秒的货不对板占位）
- 贝多芬《命运》交响曲 Op.67 第一乐章（Mutopia-497，Public Domain，Magnus Lewis-Smith 钢琴缩谱；替换原 26.2 秒的货不对板占位）

### v4.17 末批 + v4.18 新增完整曲（20 首，均 Public Domain，Mutopia）

  - 萨蒂《裸体歌舞第一号》（Mutopia-37）
  - 勃拉姆斯《圆舞曲》Op.39 No.15（Mutopia-794）
  - 斯卡拉蒂《奏鸣曲》K.11（Mutopia-141）
  - 亨德尔《加沃特舞曲》（Mutopia-151，Aylesford）
  - 亨德尔《俏皮曲》（Mutopia-154，Aylesford）
  - 舒伯特《音乐瞬间》Op.94 No.3（Mutopia-1023）
  - 巴赫《二部创意曲》No.2 / No.4 / No.8 / No.3 / No.5（Mutopia-58 / 67 / 61 / 70 / 55）
  - 贝多芬《前奏曲》WoO 55（Mutopia-939）
  - 柴可夫斯基《四季》：一月·炉边（Mutopia-1171）、八月·收获（Mutopia-803）
  - 肖邦《新练习曲》No.1（Mutopia-1895）
  - 贝多芬《奏鸣曲》Op.49 No.2 第一乐章（Mutopia-776）与第二乐章小步舞曲（Mutopia-777）
  - 亨德尔《托卡塔》（Mutopia-152，Aylesford）
  - 贝多芬《奏鸣曲》Op.49 No.1 第一乐章（Mutopia-912）
  - 肖邦《圆舞曲》Op.69 No.2（Mutopia-511）

- 说明：每首都与 Mutopia 的 LilyPond 源逐音核对过开头旋律后才收录；提取规则与上节相同。跳过的候选及原因（K.545 为 CC BY-SA、分解和弦织体不适用 skyline、吉他二重奏版等）记录于 `output/曲目清单-v4.18.md`。v4.18 历史口径为 **38 首完整曲**；v4.19 删除 5 首坏曲并新增耳熟曲目后为 **43 首**（见下节）。

## IMSLP

- 用途：`site/js/songs-famous.js` 3 首圣诞完整曲的 MIDI 来源与主旋律提取。
- 站点：https://imslp.org/
- 曲目与许可：
  - 《平安夜》Silent Night（PMLP100250，**CC BY-SA 4.0**，R. D. Tennent，2025；四支竖笛版）
  - 《O Holy Night / 圣善夜》（PMLP07252，**CC BY 4.0**，Guido Alici 编配；女高音/男低音/合唱/钢琴版）
  - 《小伯利恒》O Little Town of Bethlehem（PMLP377240，**CC BY 4.0**，Robert A. Hudson，2015；混声合唱与乐队版）
- 说明：IMSLP 直连被 MTCaptcha bot check 拦截，实际下载字节取自 Internet Archive 对同一 imslp.org/images URL 的快照；三个文件大小与 IMSLP API imageinfo.size 一致（3106 / 13646 / 13613 B）。

## v4.19 曲库变更（月光三声部重制 + 耳熟曲目）

### 月光三声部重制

- 来源：Mutopia-276（**CC BY-SA 2.5**，Stewart Holmes 制谱；原作为公有领域，制谱数据要求保留署名与相同方式共享）。
- 方法：解析 LilyPond 原谱的 `topmain` / `topsecondary` / `bottom` 三声部，并以 Mutopia 自带 MIDI 逐音校准（1142 音全覆盖、0 缺失）。
- 结果：旋律 125 次触键 / 276.0000 拍（VA 129 + VB 794 + 左手 245 事件中的旋律筛选）；伴奏 1043 条 = VB 三连音 794 + 左手低音 245 + VA 和弦内音 4；旋律音域 C3–E5，伴奏含 F1–B2 低音且不做八度折回。

### 耳熟曲目长版（10 首旋律；patches 8 + additions 3）

- 《送别》完整版：公有领域，李叔同词 / Ordway 曲，前奏 + 两遍歌词旋律自制编配。
- 《茉莉花》完整四句：中国传统民歌（江苏），公有领域，传统旋律骨架自制编配（不采用何仿版具体编配）。
- 《伦敦德里小调 / Danny Boy》：仅标题别名 patch，旋律沿用库内既有公有领域版本。
- 莫扎特《弦乐小夜曲》K.525 第一乐章：Mutopia-900，Public Domain，小提琴 I 主旋律提取。
- 《平安夜》Silent Night：IMSLP PMLP100250，**CC BY-SA 4.0**，R. D. Tennent。
- 《O Holy Night / 圣善夜》：IMSLP PMLP07252，**CC BY 4.0**，Guido Alici。
- 《小伯利恒》：IMSLP PMLP377240，**CC BY 4.0**，Robert A. Hudson。
- 《蓝色多瑙河》主题：Mutopia-2014/03/24-519，**CC BY-SA 4.0**，N. Kouremenos 编配。
- 《绿袖子》完整版：Mutopia-1265，Public Domain，Ralf Axel Gehlert 手风琴编配。
- 《友谊地久天长》完整版：Mutopia-2007/11/10-1121，Public Domain，Felix Horetzky 改编 / Stan Sanderson 制谱。
- 勃拉姆斯《摇篮曲》完整版：Mutopia-2014/08/05-481，Public Domain，Diego F. Guillén 改编。

## TROMPA MEI encodings

- 用途：`site/js/songs-full.js` 中《致爱丽丝》的 MEI 编码来源；MIDI 版本会把手部伴奏混进旋律，改用带 beam 的 MEI 后按“休止后的三音上行分解和弦”规则剔除伴奏。
- 源码：https://github.com/trompamusic-encodings/Beethoven_WoO59_BreitkopfHaertel
- 许可：CC BY 4.0（Werner Goebl / University of Music and Performing Arts Vienna，TROMPA Project）
- DOI：https://doi.org/10.5281/zenodo.4735563
- 说明：只提取右手单声部主旋律并折回 C3–B5。

## 曲目版权

- 所有曲目均为公有领域作品（传统民歌、古典作品）或本项目基于公有领域主题的简化编配。
- 不包含任何现代版权流行曲；B 站/Spotify 等平台的录音不进入曲库。
- 古典曲目标注“简化编配 / 主题片段”，不代表原曲完整版。
- `songs-full.js`、`songs-long.js` 与 `songs-famous.js` 合计 43 首完整曲来源已在 README 与本节列出（卡农 CC BY 3.0、月光 CC BY-SA 2.5、蓝色多瑙河 CC BY-SA 4.0、致爱丽丝 CC BY 4.0、平安夜 CC BY-SA 4.0、O Holy Night / 小伯利恒 CC BY 4.0，其余为公有领域）；`songs-filter.js` 会过滤 <10 秒的短片段，v4.18 另人工剔除 31 首 10–13 秒半句与同质重复片段。

## 字体 / 图标

- 网站使用系统字体，不加载第三方字体。
- 图标与 OG 图为项目自绘（Pillow 生成）。
