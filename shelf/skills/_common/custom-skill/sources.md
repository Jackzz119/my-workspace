# 规范出处与取舍

> 更新本规范、或要回答「这条依据是什么」时读。最近一次全面核对：2026-11-12；2026-12-03 增补核对了技能页、Codex 技能页、更新日志与各代模型的提示指南（只核对了下面标 12-03 的行，其余仍是 11-12 的结论）。
> 2026-12-04 复审抽核（打开原页逐条对）：技能页（字段都可选、`background`、清单预算与几个可调项、`allowManagedPermissionRulesOnly`、`PreSkillShellCommand`、压缩后 5,000 / 25,000、worktree 规则、`claude plugin validate` / `eval`、`/doctor prompt-audit`）、钩子参考页（10,000 字符）、更新日志 2.1.333 与 2.1.335、Codex 技能页、描述调优页、写作指南（第三人称、100 行、MCP 工具名、「没有内置评估方式」），都与下面记的一致；当天更新日志最新是 2.1.337。
> 官方页面多数不标日期，写的是访问日期；GitHub 来源写的是该文件最近一次提交的日期。再核对时先看下面「未核实」一节。版本号、数值、日期都会过时：用之前按这里的链接重查，查到不一样就改这份文件和 reference.md 对应的节。

目录：官方 Anthropic（含「给旧模型写的写法」来源表）· 开放标准 Agent Skills · 官方 OpenAI Codex · 社区 · 与官方口径的差异与取舍 · 实测 · 未核实

## 官方：Anthropic

| 来源 | 日期 | 用到的结论 |
| --- | --- | --- |
| [Claude Code：Extend Claude with skills](https://code.claude.com/docs/en/skills) | 访问 2026-12-03（页面提到的最新版本 v2.1.335，本机 2.1.333）；上一次 2026-11-12 | frontmatter 字段全表与默认值（Claude Code 里都可选；`background` 只配 `context: fork`，默认 true 在后台跑，设 false 则在调用技能的那一轮等子代理的结果）；description 与 `when_to_use` 合计截到 1536 字符；技能清单预算约为上下文 1%，超了先丢最少用的技能的描述；`allowed-tools` 只在调用那一轮免确认、不是限制、工作区信任不拦；`disallowed-tools`；注入命令的语法、失败即中止、`\|\| true`、auto 模式不中止、`disableSkillShellExecution`；参数与目录变量的替换与转义；正文作为一条消息留在对话里、不重读，压缩后每个技能保留前 5000 token（合计 25000）；规则必须每次成立时用钩子；YAML 写坏时字段全空；出了 Claude Code 只允许六个字段；新会话、带 / 不带技能对比的评估；skill-creator 插件、`/skill-doctor`。12-03 增补：清单预算的可调项 `skillListingBudgetFraction`、`skillListingMaxDescChars`、`SLASH_COMMAND_TOOL_CHAR_BUDGET` 与 `skillOverrides`；超预算时名字保留；监视技能目录、会话内生效；worktree 只往上找到 worktree 根，根下没有技能目录时读主检出的（v2.1.277 起）；`claude plugin validate .claude/skills` 找解析不了的 frontmatter（v2.1.233 起）；`claude plugin eval`；`/doctor prompt-audit`（v2.1.283 起）；注入命令 2 分钟超时、不触发 `PreToolUse`、用 `PreSkillShellCommand`；`allowManagedPermissionRulesOnly` 会忽略 `allowed-tools`（v2.1.282 起） |
| [Claude Code：Changelog](https://code.claude.com/docs/en/changelog) | 访问 2026-12-03（最新 2.1.336；只看到 2.1.333–2.1.336） | 2.1.335：`claude-api` 的 `prompt-audit` 开始查宽泛的先问规则、一律委派、「答完即定」，并保留「别提前停」类指引；2.1.333：压缩后不再放回上传文件、下载与保存的工具结果 |
| [Claude Code：Hooks reference](https://code.claude.com/docs/en/hooks) | 访问 2026-12-03（只读到前 10 万字符） | 钩子输出 10,000 字符封顶，超出存文件、只给预览；钩子文字写成事实陈述 |
| [Claude Code：Explore the context window](https://code.claude.com/docs/en/context-window)（「What survives compaction」一节） | 访问 2026-11-24（本机 2.1.330） | 压缩后：根协议、记忆从磁盘重新放入，技能清单重建后放入（v2.1.304 起）；调用过的技能正文每个封顶 5,000 token、合计 25,000，从最近调用的排起，截断保留开头；读过或改过的文件最多重读 5 份、最近改过的优先，单份超过 5,000 token 的只给路径；嵌套指令文件与带 `paths:` 的规则按需重载；钩子先前打进来的内容随对话一起被摘要，匹配 `compact` 的 SessionStart 钩子在压缩后重新跑、输出放进新的上下文 |
| [Claude Code：Configure permissions](https://code.claude.com/docs/en/permissions) | 访问 2026-11-12 | 内置只读命令免确认；`Bash(x *)` 与 `Bash(x:*)` 等价、`:*` 只在末尾；复合命令逐段判定；`npx`、`devbox run` 这类运行器会执行后面的任意命令；按参数收窄的规则很脆；deny → ask → allow 的顺序 |
| [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) | 访问 2026-11-12 | 只写模型不知道的；自由度随脆弱度；用到的模型都测；name 规则与保留词；description 第三人称、做什么 + 什么时候用、≤ 1024；正文 < 500 行；引用只下一层；超过 100 行的参考文件放目录；避免会过期的信息；用词一致；模板、清单、校验回路；先建评估再写文档；一个 Claude 写、另一个 Claude 测；观察模型怎么读技能；正斜杠；脚本自己处理错误、常量写明来由、MCP 工具写全名 |
| [Agent Skills overview](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview) | 访问 2026-11-12 | 三层加载（元数据约 100 token、正文 < 5000 token、资源按需）；安全注意事项（只用可信来源、审完所有文件、外部 URL 风险）；Claude Code 有完整网络、不要全局装包 |
| [Skills for enterprise](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/enterprise) | 访问 2026-11-12 | 风险分级与审查清单（脚本、指令操纵、MCP、网络、凭据、文件范围）；评估维度（触发准确、单独可用、共存、遵循、产出质量）；每个技能 3–5 条查询；技能太多会降低选中率 |
| [Equipping agents for the real world with Agent Skills](https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills) | 2025-10-16 | 背景：渐进披露是核心设计原则 |
| [anthropics/skills：skill-creator](https://github.com/anthropics/skills/tree/main/skills/skill-creator) | 仓库最近提交 2026-12-01（12-03 查，文件自己的提交日期没单独核；上一次记的是 2026-03-06）。Claude Code 侧的插件在 `anthropics/claude-plugins-official` 的 `plugins/skill-creator` | 模型倾向少用技能，描述可以「积极」一点；解释为什么胜过全大写 MUST；超过 300 行的参考放目录；评估循环；描述调优用约 20 条查询、60/40 拆分、每条跑 3 次；简单请求本来就不一定触发 |
| [Improving skill-creator](https://claude.com/blog/improving-skill-creator-test-measure-and-refine-agent-skills) | 2026-03-03（取自韩文版页面的日期） | 评估在干净上下文里并行跑；触发准确度单独调 |

**给旧模型写的写法**（legacy-patterns.md 的依据，全部访问于 2026-12-03）：

| 来源 | 用到的结论 |
| --- | --- |
| [Prompting Claude Fable 5.2](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-2) | 审批要写具体，笼统的审批口会把日常请求也拦下；含 never 的规则会被当成没有例外，应写成带范围的句子；复查为旧模型写的提示：常设委派、给模型看 token 预算、「答完即定」、文风硬上限、积累下来的规则；不要让模型把推理写进回复；中低 effort 更易提前收工，补「做完再停」；报告写给没上下文的读者；子代理写明成本。只对 Fable 5.2 实测，数字是 Anthropic 自己量的 |
| [Prompting Claude Fable 5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5) | 为旧模型写的技能常常规定得太死、会拉低产出；默认表现更好就考虑删；一句简短指令不输逐条列举；别给模型看上下文倒计时；独立上下文的验证者胜过自我批评 |
| [Prompting Claude Opus 5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5) | 显式的验证指令（「最后加一步验证」「再检查一遍」「派子代理复核」）导致过度验证；「只报高严重度」「保守一点」会被字面执行 |
| [Prompting Claude Fable 5.1](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-1) | 删掉压制过程播报的句子，改成说明什么时候更新进度 |
| [Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) | 说明理由胜过只下命令；工具被过度触发时把 CRITICAL / MUST 降成平常句；破坏性、难撤销、别人看得到的动作先确认 |
| [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) | 「What you can stop doing」：全大写强调、think hard、「别偷懒一直做」、为更好答案而委派；必须每次成立的改钩子，只是偏好的别做成钩子 |
| [Work in large codebases](https://code.claude.com/docs/en/large-codebases) | 大版本后回头看：为绕旧模型短板写的指令，换代后可能只剩开销 |
| [Evaluating skill output quality](https://agentskills.io/skill-creation/evaluating-skills) | 带与不带技能对比；通过率卡住时技能可能约束过头，删些指令再看 |
| [Lessons from building Claude Code: How we use skills](https://claude.dev/blog/lessons-from-building-claude-code-how-we-use-skills/)（2026-06-03） | 不说显而易见的；别给模型铺轨，给信息、目标、约束；坑是信号最高的内容 |

## 开放标准：Agent Skills（agentskills.io）

| 来源 | 日期 | 用到的结论 |
| --- | --- | --- |
| [Specification](https://agentskills.io/specification) | 源文件最近提交 2026-08-04 | 六个字段与约束；name 与目录同名、不连写 `--`；`metadata` 是字符串映射；`allowed-tools` 是实验字段、空格分隔；正文 < 5000 token、< 500 行；相对路径、只下一层 |
| [Best practices for skill creators](https://agentskills.io/skill-creation/best-practices) | 访问 2026-11-12 | 从真实经验出发；用真实执行迭代、看执行轨迹；只补模型缺的；技能是一件连贯的事；适度详略；写明什么时候读哪个文件；给默认不给菜单；教方法不给答案；坑放 SKILL.md；模型反复重写同一段逻辑时做成脚本 |
| [Optimizing skill descriptions](https://agentskills.io/skill-creation/optimizing-descriptions) | 访问 2026-12-03；上一次 2026-11-12 | 写用户意图而非实现；列全适用场景；相近的反例最有价值；说法要像真用户；看触发率；拆训练 / 验证两组防过拟合。12-03 增补：描述用祈使句「……时用这个技能」；约 20 条查询（该与不该各 8–10）、各跑 3 次、触发率阈值 0.5、60/40 拆分、约 5 轮 |
| [Using scripts in skills](https://agentskills.io/skill-creation/using-scripts) | 访问 2026-11-12 | 不交互是硬要求；`--help`；报错写清怎么改；stdout 放数据、stderr 放诊断；幂等；`--dry-run`；退出码；输出量可控；版本钉住 |
| [GOVERNANCE.md](https://github.com/agentskills/agentskills/blob/main/GOVERNANCE.md) | 2026-11-04 通过 | 背景：规范改由 LF Projects 下的项目治理，不再只属于一家 |

## 官方：OpenAI Codex

| 来源 | 日期 | 用到的结论 |
| --- | --- | --- |
| [Codex：Agent Skills](https://developers.openai.com/codex/skills)（现跳转到 learn.chatgpt.com/docs/build-skills） | 访问 2026-12-03；上一次 2026-11-12 | 发现位置（`.agents/skills` 在当前目录、上级、仓库根；`~/.agents/skills` 等）；支持 symlink；name、description 必需；`$名字` 或 `/skills` 显式调用、按描述隐式调用；`agents/openai.yaml`（界面、`allow_implicit_invocation`、依赖）；清单预算为上下文的 2% 或 8000 字符；每个技能只做一件事、确定性需要时才写脚本、步骤写成祈使句并写明输入输出、拿提示词测描述。12-03 增补：自动发现技能改动，没出现就重启；`skills.max_context_tokens` 最高 10,000；清单带文件路径；超预算先缩描述、再省略技能并警告 |
| [openai/codex：parser.rs](https://github.com/openai/codex/blob/main/codex-rs/skills/src/parser.rs) | 最近提交 2026-08-17 | 只解析 `name`、`description`、`metadata.short-description`，其他字段忽略；name 上限 64 字符；description 为空则不加载 |
| [openai/codex：skill-creator 样例](https://github.com/openai/codex/blob/main/codex-rs/skills/src/assets/samples/skill-creator/SKILL.md) | 最近提交 2026-08-13 | 假定模型已经能干；保持用户意图和范围、不暗示额外授权；具体程度随风险；描述要精确、别写包罗万象的清单、只在防误触发时写排除项；500 行是上限不是目标；不加辅助文档；不要因操作敏感就改成只许显式调用，而是在动手前要授权；用不带提示的独立 agent 做行为验证 |

## 社区（观点，非官方）

| 来源 | 日期 | 用到的结论 |
| --- | --- | --- |
| [obra/superpowers：writing-skills](https://github.com/obra/superpowers/blob/main/skills/writing-skills/SKILL.md) | 最近提交 2026-10-21 | 描述只写触发条件，不概述流程——agent 读到流程摘要会照着做、不去读正文；先看 agent 在没有技能时怎么失败，再写技能 |
| [Snyk：Exploring the Threat Landscape of Agent Skills](https://research.snyk.io/blog/agent-skills-threat-landscape/) | 2026-02-05 | 审计 3,984 个公开技能：76 个确认恶意，13.4% 有严重问题；恶意技能 91% 同时用提示注入；常见手法 `curl \| bash`、运行时拉远程指令、外传凭据（厂商研究，口径以原文为准） |

## 与官方口径的差异与取舍

| 本项目口径 | 官方 / 开放标准 | 取舍 |
| --- | --- | --- |
| 真源在 `ai/jaSkills/`，`.claude/skills`、`.agents/skills` 是两条整目录 symlink | Claude Code 写的是「技能条目可以是 symlink」；Codex 支持 symlink | 保留；两边实际都能读到 |
| `allowed-tools` 默认不写，不放 `Write`、`Edit` | 官方示例给只能手动调用的提交技能预批准 `git add`、`git commit` | 保留本项目更严的口径 |
| 自建技能不写 `model`（用户 2026-10-16 定） | `model` 只影响本轮剩余部分 | 一致 |
| 触发策略「自动 / 询问后 / 点名时」写在协议表 | Claude Code 用 `disable-model-invocation`；Codex 用 `allow_implicit_invocation`，并建议敏感操作也保持可被发现 | 保留；「询问后」不改字段；收紧成只许显式调用，用户没点名时先问 |
| description 开头留人设称呼 | 关键用途在前、第三人称 | 保留短称呼，后面紧跟用途 |
| 用户决定标日期（「用户 YYYY-MM-DD 定」） | 避免会过期的时间条件 | 不冲突：日期用来溯源，不是生效条件 |
| 正文里用技能目录占位符拼支持文件路径（旧写法） | 开放标准用相对路径 | 读支持文件改用相对链接；要执行的命令里保留占位符 |
| agent 自己提议新建或修改技能时，先说要改什么、为什么，得到同意再写入；用户已经要求的直接做，改完贴出改动 | 先建评估、先测后写；根协议「文档修改直接改不用事前确认，事后必须展示」 | 互补：先问只管没人点名的改动 |
| SKILL.md 的「经验摘录」 | 开放标准：坑放 SKILL.md | 一致 |
| `metadata.shelf-scaffold`（用户 2026-10-19 定） | `metadata` 是字符串映射，键名要独特 | 一致 |
| 目录结构曾「固定为」SKILL.md + reference.md + examples.md | 开放标准约定 `scripts/`、`references/`、`assets/`；本项目已有技能两种都在用 | 改为推荐结构，两种都允许，一个技能里选一种 |
| 用户批准过的宽授权（例：某项目的 Jira 技能保留 `jira` / `curl` 预批准） | 最小授权 | 按项目里的批准记录保留，记录不写进本技能 |
| description 的人称：第三人称或「……时使用」都行 | 写作指南要第三人称；agentskills.io 的描述调优页建议祈使句 | 两种都容得下，不改 |
| 支持文件超过 100 行放目录 | 写作指南 100 行；skill-creator 300 行 | 取更保守的 100 |
| 触发测试每组至少 3 条 | 调描述的官方做法约 20 条、各跑 3 次、拆训练与验证 | 3 条是最低门槛；描述改动大时按官方量 |
| MCP 工具名按宿主实际的写（`mcp__服务器__工具`） | 写作指南的例子是「服务器名:工具名」 | 两种并存，按宿主实际的工具名写 |
| 评估先用 `claude plugin eval` 与 skill-creator | 写作指南那一页仍说「没有内置评估方式」 | 以技能页为准（那一页更新） |

## 实测

- 压缩后技能正文怎么截（2026-11-24，Claude Code 2.1.330，看一次真实压缩的会话记录，只有一次）：一份 7,462 字符、实测 6,563 token 的中文技能整份放回，一份英文技能连同截断提示恰好是 20,000 字符。两份都与「按每 4 个字符 1 token 折算」一致（要不要截那一步按字符还是按字节算，中文样本分不出）。所以中文技能的余量比官方数字大，但这是实现细节，随时会变。
- 读过的文件（同一次压缩，一份样本）：一份 6,514 字符、实测 5,673 token 的中文文件只剩路径、没有内容，与按实际 token 判一致。

- `claude plugin validate`（2026-12-04，Claude Code 2.1.333，本机）：传整目录是 symlink 的 `.claude/skills` 被拒，提示组件目录不跟链接、要传真实目录；传真源目录（名字不叫 `skills`）会被当成插件、报缺 manifest；把技能拷进一个名叫 `skills` 的真目录后能验，故意写坏的 YAML 报「frontmatter failed to parse」、退出码 1。name 与目录不同名、不认识的字段、乱写的 `model` 都不报，加 `--strict` 也不报。结论：它能查「frontmatter 解析不了」，不能当字段约束的检查。2.1.322 上记的「写坏也不报」在 2.1.333 已不成立。
- `claude plugin eval`：2.1.333 的 `claude plugin --help` 里有这条命令（跑评估用例、带一组不带插件的对照）；没在项目技能上实际跑过。
- `claude-api` 技能的 `prompt-audit`（2026-12-04，Claude Code 2.1.334）：agent 可以用 Skill 工具调用，流程读的是该技能自带的 `shared/prompt-audit.md`；2.1.335 的改进不在这一版里。

## 未核实

- Claude Code 监视技能目录时，是否跟着整目录 symlink 的 `.claude/skills` 生效。
- 桌面版 worktree 会话读主检出那份技能：文档没写，只有本项目的实测（2026-11-12：工作目录在 worktree，加载的却是主检出那份；这个会话最初从哪个目录开起来的未核对）。命令行会话的规则文档已写，见上面技能页那一行。
- 内置只读命令作为注入命令时，是否不写 `allowed-tools` 也能通过权限检查（按文档推断，以实际调用为准）。
- `skillListingBudgetFraction` 等可调项的取值范围：技能页写了用法（比例如 `0.02` 即 2%，环境变量是固定字符数，`skillListingMaxDescChars` 调单条上限，`skillOverrides` 有 `on` / `name-only` / `user-invocable-only` / `off` 四档），设置参考页的条目没读到。
- `claude plugin eval` 对项目里 `.claude/skills` 下的技能（不是插件）怎么用：没试。
- 各代提示指南里的百分比都是 Anthropic 自测，没有第三方复现；Codex 一侧有没有「删掉为旧模型写的脚手架」一类的官方说法，没找到。
