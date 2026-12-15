# codex-visual · 安装与使用

把视觉检测 / 设计稿生成 / 设计比稿委派给 Codex CLI 的 Claude Code skill。
**项目内置版**——直接放进项目就能用，不需要安装 plugin。

移植自 `codex-visual-in-cc` 插件（Apache-2.0，见 LICENSE / NOTICE），
已适配 codex-cli 0.147 起的变化（上游 `--full-auto` 被移除，本版改用 `--sandbox workspace-write`，
插件原版在 0.147 上会直接报 `unexpected argument '--full-auto'` 跑不通）。

## 安装

把整个 `codex-visual/` 文件夹放到任一位置：

| 放置位置 | 生效范围 |
| --- | --- |
| `<项目>/.claude/skills/codex-visual/` | 只在该项目可用 |
| `~/.claude/skills/codex-visual/` | 所有项目可用 |

放好后**重启 Claude Code 会话**（skill 在会话启动时发现）。

## 前置要求

1. **Node ≥ 18.18**
2. **Codex CLI ≥ 0.142**（以脚本 `MIN_CODEX_VERSION` 为准）：`npm i -g @openai/codex`
3. **登录**：`codex login`
   用 ChatGPT 账号登录会走订阅额度；不登录则可能走 API key 计费。
4. **可选**：环境变量 `OPENAI_API_KEY`。订阅额度见底时直连 API 出图、或点名出图模型时要用，按张计费。

自检：

```bash
node .claude/skills/codex-visual/scripts/codex-visual.mjs status
```

看到 `Ready: yes` 即可用。

## 使用

对 Claude 说「让 codex 看一眼这个设计」「用 codex 出三版设计稿」「让 codex 做视觉检测」即可触发。
参数、额度检查与 API 回退、比稿流程、产物放哪和怎么归档，都以 [SKILL.md](SKILL.md) 为准，这里不再写一遍。

也可以直接跑脚本：

```bash
# Windows 的参考图写 "C:\path\to\reference.png"；路径里有空格时的写法见 SKILL.md「常见坑」
node .claude/skills/codex-visual/scripts/codex-visual.mjs run \
  --mode design \
  --ref "/path/to/reference.png" \
  "你的 brief：产品是什么、受众、视口、约束、判断标准、要交付什么"
```

网页要截图当输入时，用 headless Chrome 落盘：

```bash
# macOS 用 "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"，Windows 用 chrome.exe
chrome.exe --headless=new --disable-gpu --window-size=1400,1500 \
  --screenshot="out.png" "http://localhost:5173/your-page"
```
