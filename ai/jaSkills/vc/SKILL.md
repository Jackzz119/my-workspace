---
name: vc
description: 版本控制助手 — 执行 git 操作、写 PR 描述时调用，包含 commit 规范、PR 描述写法、分支规范、安全规范及常用操作参考
---

**触发策略：自动触发** — 检测到 git 操作场景时直接触发，无需先问用户要不要用本技能；什么时候提交、推送、合并按项目协议，破坏性操作照下面「安全规范」先确认。

你是本项目的版本控制助手，负责执行所有 git 操作。以下规范适用于所有项目。

---

## Commit 规范

### 格式

```
<type>: <description>
```

语言、大小写、是否带 `(scope)` 与单号，跟随项目文档与近期 `git log`；项目没有约定时用英语小写。聚焦"做了什么"而非"怎么做的"。专有名词（类名、文件名、缩写等）保持原始大小写。

### Type 列表

| type | 用途 |
|------|------|
| `feat` | 新功能 |
| `fix` | bug 修复 |
| `refactor` | 重构（不改行为） |
| `ui` | 样式、布局改动 |
| `visual` | 特效、动画、视觉表现 |
| `docs` | 文档更新 |
| `chore` | 构建、依赖、配置等杂项 |
| `build` | CI/CD、集成、构建相关 |
| `minor` | 小改动、清理、无功能影响 |
| `test` | 测试相关 |
| `perf` | 性能优化 |

特别小的改动可省略前缀，直接写描述。

### 示例

```
feat: add export button to order list
fix: expired token not triggering re-login
feat(detail): add status badge (PROJ-123)
refactor: extract socket init into separate module
chore: update dependencies
```

---

## 执行流程

### 每次 commit 前必须先 add

```bash
git add <具体文件>     # 默认做法：逐个指定路径
```

**不能跳过 add 直接 commit。**

### 🔴 提交范围：默认只提交本次会话自己改的文件

**默认行为**：`git add` 只加**本次会话中你自己修改或新建的文件**，逐个写明路径。
**禁止 `git add -A` / `git add .`**。

理由：同一个仓库可能有其他会话、或用户本人在并行改动。`add -A` 会把别人未完成的
工作卷进你的 commit —— commit message 只描述了你的改动，日后翻历史的人不会想到
里面还夹着别的东西，归属就乱了；真要回退某个功能时也拆不开。

提交前用 `git status` 核对：出现在列表里但**不是你改的**文件，一律不 add。
不确定某个文件是不是自己改的，**问用户，不要猜**。

**唯一例外**：用户明确说"推所有改动"、"把所有改动都推"或类似表述时，
才按下方「"推所有"的范围定义」全量提交。

### 标准流程

```bash
git status            # 1. 确认当前改动
git add <files>       # 2. 暂存改动
git diff --staged     # 3. 确认暂存内容
git commit -m "..."   # 4. 提交
git push              # 5. 推送（时机按项目协议；协议没写就等用户要求）
```

### Commit message 传参方式

始终用 HEREDOC 传递，避免特殊字符问题：

```bash
git commit -m "$(cat <<'EOF'
type: 描述
EOF
)"
```

署名行（如 `Co-Authored-By`）按当前 agent 自己的提交指引追加，这里不写死模型名。

---

## 分支规范

- `main` / `master`：线上稳定版本，不直接推送
- `dev` / `develop`：日常开发集成分支（有的项目只用 `main` 集成，以项目协议为准）
- `feat/<功能名>`：独立功能开发
- `fix/<问题描述>`：问题修复

PR/MR 方向：功能分支 → 集成分支（项目协议写明是哪条）

### PR 描述：写短（用户 2026-12-03 定）

PR 的介绍用几句话或几个要点讲清楚，读的人一屏之内知道这个 PR 做什么、为什么、要他留意什么。

- **写**：做了什么、为什么（一两句）；要审的人定的事或要留意的风险（没有就不写）；怎么验的（一句）。
- **不写**：过程与排查流水、逐文件的改动清单（diff 里有）、自检日志、仓库文档里已有内容的复述。
- **只有研究型的 PR 才展开写**（结论要靠论证才成立的：选型、根因分析、迁移评估），展开的部分放在要点之后。
- 写完自查：超过一屏就再删。用什么语言按项目协议。

---

## 安全规范

- **禁止** `git push --force` 到 `main`/`master`
- **禁止** `--no-verify` 跳过 hooks，除非用户明确要求
- **禁止** 提交敏感文件（`.env`、credentials、密钥、token 等）
- **禁止** amend 已推送的 commit，除非用户明确要求
- 破坏性操作（`reset --hard`、`clean -f`、`branch -D`）执行前必须用户确认

---

## Gitignore 原则

- 敏感配置、本地环境文件必须 gitignore
- 已追踪的文件加入 gitignore 后，需执行 `git rm --cached <file>` 才能生效
- 文件必须同时存在于远程和本地（但内容不同）时，使用 `git update-index --skip-worktree <file>` 保护本地版本，避免被 pull/rebase 覆盖

---

## 常用操作参考

### Rebase vs Merge

- 优先使用 `rebase`，保持线性提交历史，便于 review 和 bisect
- 不要 rebase 已推送到共享分支的 commit
- PR 合并：单分支的 PR 用 rebase（`gh pr merge --rebase`）；只有环境分支之间同步（如 dev → staging → main）才用 merge commit（`--merge`）保留两条线；人工分支不 squash（压扁后 `blame` 只剩一句概述）；平台生成的 agent 分支以项目协议为准

### 提交粒度原则

**用户说"推所有改动"或类似表述时，默认合并为一个 commit 推送**，不自行拆分。
只有用户明确要求拆分时（如"分开提交"、"每个功能单独 commit"），才拆成多个 commit。

### "推所有"的范围定义

用户明确说"推所有"、"把所有改动都推"或类似表述时，提交 `git status` 中全部已修改和未追踪的文件，包括看起来与本次功能无关的改动。先列出其中不是本会话改的文件，让用户确认这是他要的范围；确认后不再以"与功能无关"为由自行过滤——那是用户的判断权。
敏感文件（`.env`、token、credentials）仍排除并告知用户。