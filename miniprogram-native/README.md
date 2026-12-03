# 落音 · 原生微信小程序（v5.0 MVP）

不依赖 web-view、不依赖备案域名：琴键、下落方块、判定、合成器全部在小程序内实现。
个人主体小程序可以直接用。

## 在微信开发者工具里跑

1. 打开微信开发者工具 → 导入项目 → 选择本目录 `site/miniprogram-native`。
2. `project.config.json` 里的 `appid` 现在是 `touristappid`（游客模式），替换成你自己的 AppID 才能真机预览。
3. 基础库建议 **2.19.0 以上**（`wx.createWebAudioContext` 的最低版本）。
4. 编译后会自动横屏（`pages/play/play.json` 的 `pageOrientation: landscape`）。

## 已实现

- **自由弹奏**：21 键（C3–B5）画在 canvas 上，多指触摸、滑过琴键刮奏，WebAudio 实时合成，无音频文件。
- **曲库**：102 首（由站点曲库生成），搜索、难度筛选、收藏（本地存储）。
- **演奏模式**：下落方块 + Perfect/Good/Miss + 连击 + 分数/准确率，结算页可分享。
- **设置**：音名体系（小字组/科学/Yamaha/唱名）、音量、A4 430–450Hz，全部存本机。
- **分享**：`onShareAppMessage` / `onShareTimeline`。

## 目录

```
miniprogram-native/
├─ app.js / app.json / app.wxss
├─ project.config.json / sitemap.json
├─ data/songs.js           ← tools/gen-miniprogram-data.py 从站点生成，勿手改
├─ lib/piano.js            ← 音高/音名/键床几何/命中（纯函数）
├─ lib/audio.js            ← wx.createWebAudioContext 合成器
└─ pages/play/             ← 横屏演奏台（canvas + HUD + 曲库/设置/结算浮层）
```

## 预览

浏览器复刻的 canvas 绘制预览（同 `lib/piano.js` 的布局与配色，不是真机截图）：
`../../output/mp-preview.png`，页面在 `../../prototype/miniprogram-preview.html`。

## 已知限制

- **音频延迟未真机验证**：本机没有登录微信开发者工具，也没连真机；`WebAudioContext` 的节点支持与延迟需要在真机确认。如果真机无声，先看基础库版本，再看 `lib/audio.js` 的 `supported()`。
- 首版**不做**：导入本地音频、Basic Pitch 扒谱、自动伴奏、智能和弦模式（这些留在 H5 / APK）。
- 页面通过 canvas 自绘，不使用 WXML 键床；HUD 是 WXML 浮层。
- 竖屏下小程序仍按横屏页面显示（`pageOrientation: landscape`），暂不做竖屏布局。

## 本地能跑的验证

```powershell
node --check site/miniprogram-native/pages/play/play.js
node -e "const p=require('./site/miniprogram-native/lib/piano'); console.log(p.buildLayout(844,390,{noteSystem:'chinese',hudHeight:44}).whiteKeys.length)"  # 21
node tools/mp-smoke.js      # 离线冒烟：stub 掉 wx/canvas，跑一遍渲染与判定
```

- 曲库 102 首、C3–B5 共 36 个键（21 白 + 15 黑），命中测试通过。
- 离线 harness 模拟《小星星》42 个音全部 Perfect，得分 5650、准确率 100%。
