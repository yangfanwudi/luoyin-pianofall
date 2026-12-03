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

## Mutopia Project

- 用途：`site/js/songs-full.js` 4 首与 `site/js/songs-long.js` 11 首完整曲的 MIDI 来源与主旋律提取（合计 15 首）。
- 站点：https://www.mutopiaproject.org/
- 许可：14 首曲目页标注 “Public Domain”；帕赫贝尔《卡农》为 **CC BY 3.0**（Jim Paterson / mfiles.co.uk），使用时保留作者与来源署名。
- 曲目：
  - 巴赫 / 佩措尔德《G 大调小步舞曲》BWV Anh. 114（Mutopia-75，Public Domain）
  - 莫扎特《土耳其进行曲》K.331 第三乐章（Mutopia-108，Public Domain）
  - 巴赫《G 弦上的咏叹调》BWV 1068（Mutopia-1534，Public Domain）
  - 肖邦《前奏曲》Op.28 No.4（Mutopia-468，Public Domain）
  - 贝多芬《悲怆》第二乐章（Mutopia-295，Public Domain）
  - 舒伯特《圣母颂》（Mutopia-1054，Public Domain）
  - 帕赫贝尔《卡农》（Mutopia-1700，**CC BY 3.0**，Jim Paterson / mfiles.co.uk）
  - 舒曼《梦幻曲》（Mutopia-504，Public Domain）
  - 德彪西《月光》（Mutopia-1778，Public Domain）
  - 德彪西《阿拉伯斯克第一号》（Mutopia-1777，Public Domain）
  - 格里格《特罗尔德豪根的婚礼日》（Mutopia-781，Public Domain）
  - 柴可夫斯基《木偶士兵进行曲》（Mutopia-1806，Public Domain）
  - 肖邦《一分钟圆舞曲》Op.64 No.1（Mutopia-483，Public Domain）
  - 勃拉姆斯《间奏曲》Op.118 No.2（Mutopia-535，Public Domain）
  - 门德尔松《威尼斯船歌》Op.30 No.6（Mutopia-1741，Public Domain）
- 说明：本项目只提取单声部主旋律，按 1/4 拍量化，并把超出 C3–B5 的个别音折回八度；不是原谱的钢琴改编。`songs-long.js` 的 11 首曲目页许可信息已于 v4.17 逐页核对。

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
- `songs-full.js` 与 `songs-long.js` 合计 16 首完整曲来源已在 README 与本节列出（其中卡农为 CC BY 3.0，致爱丽丝为 CC BY 4.0，其余为公有领域）；`songs-filter.js` 会过滤 <10 秒的短片段。

## 字体 / 图标

- 网站使用系统字体，不加载第三方字体。
- 图标与 OG 图为项目自绘（Pillow 生成）。
