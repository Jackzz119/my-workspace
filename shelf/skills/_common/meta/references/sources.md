# 规矩的出处与取舍

> 什么时候读：用户问某条规矩的依据，或要更新本技能时。执行任务时不用读。
> 最近一次核对：2026-11-28；模型和 effort 那几条是 2026-12-27。标★的是对照实验，其余是官方文档、厂商自述或一线经验。数值只说明方向，不当阈值用。

目录：用户定的 · 规矩 → 出处 · effort 的原文 · 来源打架时怎么取的 · 自己实测的（两次）· 没找到依据的

## 用户定的（改要先问用户）

用户 2026-11-24：一个主会话唯一对接、唯一出报告；要看得见的分工用名下子会话，不用顶层会话、不用子代理代替；方案定了才派；重要的开发和测试各用干净会话；验证了才收尾；收尾归主会话，用户一次归档；用户和子会话的交互主会话要知道；模型用户不指定时由主会话定；任何会话撞额度都要能接着做。这套是「最普遍任务」的做法，另备几套供试。

用户 2026-11-28：「分配任务」「派 sideagent」就是开名下子会话；大部分任务由主会话分派给子会话或子代理，一个 agent 一块 scope；用户没规定协同方式、模型、effort 时由主会话定；做完由彼此或专门的验证 agent 验；子会话负责它那块直到收尾，自己合入、写好文档、待定的事做完或进任务清单，主会话监督；总报告一份，子会话的结果收进同一个 artifact（跳转或展开），子会话不出报告。这一条把 11-24 的「收尾归主会话」改成了子会话自己收尾。

用户 2026-11-30：主会话出的每一份报告都是完整版，带上之前仍然有效的细节，用户只看最后一份。

用户 2026-12-01：触发改成自动，「基本大部分任务都需要用到 agent 协同」；小事和一条线的活不拆。

用户 2026-12-03：清子会话的目录、归档子会话是主会话的活，用户不做；用户手动归档主会话时，名下子会话最好都已经被主会话自己归档（closeout.md 第 4 节）。

用户 2026-12-09（在一份报告上批注；那份报告在子会话跑完之前就发了，不是最终版）：「每期主session的总报告要在子session完成所有任务后更新出最新的最终报告给用户，不能用旧报告糊弄」（SKILL.md 第 1 条、closeout.md 第 3 节）。

用户 2026-12-10：「现在更新规则是，过程中不需要提供annotation报告，用户只看最终报告，除非用户要求中间报告进度」。12-09 那条的「全部做完再出最终版」不变，改掉的是过程中可以先发进度报告的做法（SKILL.md 第 1 条、closeout.md 第 3 节、presets.md「分区迭代」）。

用户 2026-12-27：「我要的是质量，额度基本不考虑，除非我提出了，在我不特意规定用什么模型的时候agent可以自己定」：派活写明模型和 effort、开工后核一次、按活分档（flow.md「模型和 effort 怎么定」）；这一条把 11-28 之后写的「开发和测试与主会话同档」换掉了，因为主会话自己档位低时子会话会悄悄跟着低。同一天定的还有：比稿可以交给团队定稿（presets.md 第 5 节）、中途改主意怎么办、进度怎么报（都在 flow.md）。

## 规矩 → 出处

| 规矩 | 出处 | 取了什么 |
| --- | --- | --- |
| 独立测试用同模型、新上下文、先按规格列检查再看代码、只验不修、逐条写未验证 | ★ <https://arxiv.org/abs/2610.28667> | 新上下文的验证者比开发自测多抓缺陷；换一家模型没有更好；坏测试会挡住对的实现，所以失败先分类 |
| 不给验证者看「测试已通过」 | ★ <https://arxiv.org/abs/2610.12822> | 看了会提高误放行 |
| 单元测试归开发，独立测试只做黑盒验收；不按工种切一个功能；验证者必须全套加负面用例 | <https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them> | 什么时候拆、什么时候不拆；验证者「跑两下就放行」 |
| 一条线的活不拆；开工就定单还是多 | ★ <https://arxiv.org/abs/2512.08296>、★ <https://arxiv.org/abs/2603.21489> | 顺序型任务多 agent 更差；先单后多成本近乎相加；并行写代码 2–4 人最好；worktree 硬隔离、先提交公共骨架、强耦合归一人 |
| 规格不清先调研，规格给全就直接做 | <https://cohere.com/blog/lessons-from-scaling-teams-of-frontier-coding-agents> | 「先调研」预设的适用边界 |
| 任务说明四要素与更多 | <https://www.anthropic.com/engineering/multi-agent-research-system>、<https://developers.openai.com/blog/run-long-horizon-tasks-with-codex>、<https://factory.ai/news/missions-architecture> | 目标、输出格式、来源、边界；完成判据带校验命令；先写验收合同再拆 |
| 结论词、长报告进文件、卡住不原样重试、台账加 git 优先于记忆 | <https://github.com/obra/superpowers/tree/main/skills/subagent-driven-development> | DONE / DONE_WITH_CONCERNS / NEEDS_CONTEXT / BLOCKED；监工丢位置重派是最贵的失败 |
| 说明里写禁止项、不写实现细节；主管不写代码；设计问题一个决定者 | <https://cursor.com/blog/self-driving-codebases>、<https://cursor.com/blog/agent-swarm-model-economics>、<https://www.anthropic.com/engineering/harness-design-long-running-apps> | 一个角色塞满计划、派活、审、合、判停会提前宣布完成 |
| 交回不是证据、看真实状态、结论从评审本人取 | ★ <https://arxiv.org/abs/2606.09863>、★ <https://www.lesswrong.com/posts/smE9h9RnaK7FWKBZ2/measuring-coding-agent-misalignment-in-the-wild-1>、★ <https://www.lesswrong.com/posts/HjDuFZnQrr7rimHmg/frontier-coding-agents-claim-work-they-didn-t-do> | 自称完成不可信；覆盖从日志核 |
| 空操作抽查 | ★ <https://arxiv.org/abs/2606.28430> | 能看到验收测试就会对着它做 |
| 三轮封顶、只审改动、过了就停 | <https://claude.dev/blog/solving-code-review-at-anthropic/>、<https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/>、★ <https://arxiv.org/abs/2607.24604> | 循环不收敛；强制多改一轮正确率反降；结论绑提交 |
| 测试与评审两把椅子 | <https://bun.com/blog/bun-in-rust>、<https://cognition.com/blog/multi-agents-working> | 评审只看改动并假定有错；先试跑几处再铺开 |
| 用户挑的比稿，不由 agent 选优胜 | ★ <https://arxiv.org/abs/2607.17531> | 外部判据有用，LLM 裁判会丢掉对的 |
| 团队定稿的比稿，做稿的人不给自己投票，加一位冷看 | ★ <https://arxiv.org/abs/2404.13076>；做法本身是用户 2026-12-27 定的 | 模型会认出并偏爱自己写的；定稿靠逐条过评判标准，不靠选优胜 |
| 最高档不是每件事都更好 | <https://platform.claude.com/docs/en/build-with-claude/effort>（2026-12-27 打开核对） | 见下面「effort 的原文」 |
| 派活写明、开工后核 | <https://developers.openai.com/codex/subagents.md>、<https://github.com/openai/codex/issues/32587>（2026-12-27 打开核对） | 不写就继承上一级的模型和 effort；那条 issue 报的是写明了也被悄悄忽略，查时还没关，只是用户报告，官方没确认 |
| 先写测试要点名受影响的测试 | ★ <https://arxiv.org/abs/2603.17973> | 光说「按 TDD 做」回归反升 |
| 换脑继续 | ★ <https://arxiv.org/abs/2610.07447> | 保留文件、清空对话 |
| 常见失败的占比 | ★ <https://arxiv.org/abs/2503.13657> | 重复步骤、说做不一、认不出完成、验错、没验全 |
| 压缩后只信落盘、非零退出标未确认 | ★ <https://arxiv.org/abs/2607.13071> | 摘要会把被杀的命令写成已完成 |
| 桌面端会话、消息、额度、归档、自动模式的限制 | <https://code.claude.com/docs/en/desktop>、<https://code.claude.com/docs/en/cross-session-messaging>、<https://code.claude.com/docs/en/agents>、<https://code.claude.com/docs/en/errors>、<https://code.claude.com/docs/en/permission-modes>、<https://code.claude.com/docs/en/claude-projects> | 见 host-claude-desktop.md |
| 先访谈写规格再开新会话做；要证据；写的人不评审；两次纠不对就换 | <https://code.claude.com/docs/en/best-practices> | 默认流程的骨架 |
| 同时 3–5 个会话 | <https://code.claude.com/docs/en/agent-teams>、<https://openai.com/index/open-source-codex-orchestration-symphony/> | 人能照看的上限 |
| 一个 agent 一块 scope，按上下文边界切，写单线程、读可并行 | <https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them>、<https://cognition.com/blog/dont-build-multi-agents> | 拆的理由是并行、隔离嘈杂输出、独立视角、限权；同一批文件同一时刻只一个写者 |
| 子会话自己收尾、主会话当校验关口 | ★ <https://research.google/blog/towards-a-science-of-scaling-agent-systems-when-and-why-agent-systems-work/>、<https://code.claude.com/docs/en/agent-teams>、<https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/magentic-one.html> | 没有中心校验时错误放大更多；成员和主管都会提前收工；主管记账本、核真实状态、不下场干活 |
| 子会话不出报告，详情落盘、交回传路径 | <https://openai.github.io/openai-agents-python/multi_agent/>、<https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents> | agents-as-tools：主管掌握最终答复；结构化回执加文件，避免汇总成「摘要的摘要」 |
| 收尾清单与关停成员 | <https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents>、<https://code.claude.com/docs/en/costs> | 常见失败是留坏环境、提前宣布完成；不关停的成员一直耗 token |
| LLM 评审只作补充 | ★ <https://arxiv.org/abs/2306.05685>、★ <https://arxiv.org/abs/2404.13076> | 和人的一致率高但有位置、冗长、偏爱自己等偏差；确定性检查优先 |
| 任务不可分时多开会话会卡在同一处 | <https://www.anthropic.com/engineering/building-c-compiler> | 靠认领与锁分活；不可分时全员撞同一个 bug、互相覆盖 |
| Codex 四种子会话与限制 | <https://learn.chatgpt.com/docs/agent-configuration/subagents>、<https://learn.chatgpt.com/docs/build-skills>、openai/codex 源码 | 见 host-codex.md |

## effort 的原文（Anthropic，2026-12-27 核对）

只有下面这些型号有这句话，别的型号不能直接套；型号换代就重新打开原文看。

| 型号 | 原文怎么说最高一档（`max`） |
| --- | --- |
| Claude Fable 5.2、Mythos 5.2 | 「It runs slower and costs more than at `xhigh`, often for only a small gain」；大部分提升在 `high` 就有了，再往上不均匀、看任务 |
| Claude Opus 4.7（4.8 沿用同一份） | 「On most workloads `max` adds significant cost for relatively small quality gains, and on some structured-output or less intelligence-sensitive tasks it can lead to overthinking」。「想过头」只在这里写到 |
| Claude Sonnet 5.6 | 先试 `high`、`xhigh`，再试 `max`：「can use many more tokens for no gain」 |
| Claude Haiku 5.5 | `xhigh`、`max` 只在自己测出质量提升时用 |
| Claude Opus 5.6 | 没有专门说 `max`；建议从默认的 `medium` 起，质量提升值这个价再往上调 |

官方的起步建议按质量和花费一起算，多数型号从 `medium` 或 `high` 起；本技能的档位表比它高，是用户定的「要质量、额度基本不考虑」。

## 来源打架时怎么取的

- 「按工种拆是反例」和「独立测试有用」不矛盾：反例是把单元测试、规划从开发手里拿走；有用的是对着要求的黑盒验收。
- 评审「只看 diff」和「要给需求」：是两把椅子，测试看要求加应用，评审看 diff 加要求（查漏做）。
- 集成「不要单一关口」和「要第三方合并」：前者说的是几百个工人，这里 2–4 个，串行由主会话合。
- 循环上限 5 轮与 3 轮：取 3。
- 「用子代理保护上下文」：官方最佳实践已不把它当理由；本技能用子代理只为并行和不打扰用户，用子会话是因为用户要看得见、要干净上下文和独立验证。
- 用户 11-28 的「一个 agent 一块 scope」和上一条不矛盾：取它说的分工（每块一个负责人、做到收尾），scope 按上下文边界划、不按工种接力；拆的理由仍是并行、看得见、独立验证，不为省上下文硬拆一条线的活。
- 11-24 的「收尾归主会话」和 11-28 的「子会话自己收尾」：取 11-28（用户新口径）。主会话仍是校验关口：放行、核 PR 状态、跑 closeout-check、在集成分支上抽验。

## 自己实测的（2026-11-24，Claude 桌面端，一个开发加一个测试子会话跑了三轮）

- 子会话回报叫醒的自动轮里 `start_session` 直接开被拒；用户说话的那一轮用卡片编号启动成功；卡片丢掉起点分支、分支名和短名，worktree 从集成分支切。
- 主会话任务的第一轮里直接开成功，`source_branch` 生效；app 复用了旧的 worktree 目录。
- 通知只带前 400 个字符；子会话挂着后台任务结束一轮也报结束、列表显示空闲，后台跑完会再报一次。
- `SendMessage` 的 `notify_when_idle` 订不了桌面端会话；发消息给子会话在自动轮里可以。
- 开发自测 44 项全过，独立测试第 1 轮就翻出一个会误删改动的毛病；第 2 轮过但报出一处新引入的，第 3 轮补。
- 测试会话只看到了开发交回的文件名，没打开（它的开场目录里列得到）。
- 子会话 worktree 里会话开场钩子会改账本文件，不还原归档时会留下 worktree。

## 自己实测的（2026-11-28，Claude 桌面端，两个开发子会话做完各自合入，主会话汇总）

- 两个子会话同一轮各要往决定清单编号；一个先占了号，另一个把号留给父会话编。之后改成主会话事先分好号写进说明。
- 子会话各出一页报告、主会话的总报告只带链接，用户反映看比稿理由要来回点；改成子会话只交回文件、总报告一页收齐。
- 子会话按当时的说明自己测完就合了，没有经过独立验证；之后的说明写明「开 PR 后停在合并前」。
- 收尾后用户归档主会话，侧栏还挂着一串子会话、磁盘上还留着它们的目录（2026-12-03）；之后归档子会话、删目录归主会话。

## 没找到依据的

- 「主管带用户可见子会话」这种形态没有对照实验，最接近的是 Anthropic Projects、OpenAI Symphony、Factory Missions 的产品自述。
- 多个子会话同时撞额度时各自会不会自动续、主会话会不会被叫醒，没有文档。
