# 落在 HG-Engine 上

原型用 HG-Engine（jackzz119/h5-game-engine，基于 PixiJS）做画面时读。技能本身不绑引擎；这里只讲原型的各部分在引擎里对应什么、哪些硬约束会卡住原型。引擎用法以 `engine/docs/` 为准，这里只放指针。

## 先守住的硬约束

来自 `hg-engine-protocol` 技能（原仓库根 CLAUDE.md），原型一样要守；全文以那份为准：

- **显存上限 400MB**：超过就崩溃重启。纹理、帧动画图集、粒子查找表、离屏渲染目标、后处理的乒乓渲染目标都算。art 和 stage 谁先开工谁在 `ART.md` 起一张显存预算表，另一个接着补。
- **默认 WebGL 1**：效果先按 WebGL 1 能跑来做；确实需要时可以在初始化时显式切到 WebGL 2，写明理由和退路。不要切到 webgpu：自定义 shader、后处理、GPU 粒子在那里都用不了。
- **字体用系统本地字体**：不为解决排版去加载云端字体。
- **时间单位是秒**（例外：粒子配置用毫秒，时间线用帧），Signal 是按需注册的，按钮这类交互节点按项目的节点继承规则选基类。

## 原型各部分在引擎里的位置

| 原型里的东西 | 引擎里用什么 | 先读 |
| --- | --- | --- |
| 规则引擎与模拟 | 不依赖引擎的纯 TypeScript 模块，浏览器和 Node 都能跑 | math.md |
| 回合剧本播放、一拍一拍的演出 | 时间线：单段演出用 `playOnce`，同一份编排换演员用对象绑定表。时间线跳转不会补中间的调用，所以整个回合要自己写一个能跳过、能加速的播放器来串 | `engine/docs/timeline.md` |
| 盘面、符号、面板、按钮 | 节点树与 UI 节点，锚点布局 | `engine/docs/architecture.md`、`engine/docs/ui-layout.md`、`engine/docs/node-selection.md` |
| 屏幕适配、舞台缩放 | Camera 与 Screen | `engine/docs/camera-screen.md` |
| 中奖发光、材质变化 | Material / HGShader，不走 Pixi Filter | `engine/docs/render/shader.md`、`engine/docs/render/rendering.md` |
| 金币、火花、光点 | GPU/CPU 粒子系统；没有吸引力场，贴图不能用图集子图，要弯回、吸走的碎片自己用网格节点写 | `engine/render/particle-system/README.md` |
| 飞行轨迹、拖尾 | 拖尾 | `engine/docs/render/trail.md` |
| 全屏闪白、模糊、色调 | 两级后处理（Camera 级、Screen 级）；引擎只给通道，没有现成效果，也不能降采样 | `engine/docs/render/rendering.md` 后处理一节 |
| 金额、倍数、多语文字 | 文本节点与自适应 | `engine/docs/text.md` |
| 输入、点击、长按 | 输入系统与交互节点 | `engine/docs/input.md` |
| 音效分层 | 原型用 `AudioManager` 就够；要混音器得自己建、绑频道、每帧 `process()`，缺一样就没声 | `engine/audio/`（暂无独立文档，读源码头部） |
| 骨骼动画 | 依赖里有 Spine 运行时；发布前要确认公司有 Spine 编辑器授权，没有就别用 | `engine/asset/SpineAdapter.ts` |
| 帧动画 | `AnimatedSpriteNode` | `engine/anim/frameAnim/` |

仓库里的 `demo-fishing/` 是在引擎上搭一个完整小游戏的现成样例，可以参考它怎么组织场景和资源，别照抄它的构建配置（别名指向 `dist/`，自带的 pixi 版本和引擎也不同）。

## 落在引擎上的经验

- 剧本播放层只做「读剧本 → 调时间线」，不在节点里写规则判断。理由：和 common.md §4 一样，数学和演出分开才验得了。
- 后处理多用一级（Camera 级或 Screen 级）就多两张渲染目标，同一级里加 pass 不多占；全屏效果优先合在一级里做完。
- 画布按 1 倍分辨率建，高清屏会糊；开工先验怎么绕。
- 符号图集按场景分批载入、离开功能段就释放，显存预算按「同时在场」算。
- 测试挂钩（verify.md §1）挂在 `window` 上，不进引擎的公共接口。
