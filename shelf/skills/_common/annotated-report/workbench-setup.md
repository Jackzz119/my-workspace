# 建工作台、配置、组件、底座的版本

新项目建工作台、改 `workbench.json`、写项目自己的组件、固定或换底座的版本、找回批注时读。

目录：[新项目怎么建](#新项目怎么建) · [哪些入库](#哪些入库) · [配置](#配置) · [组件](#组件) · [固定和换版本](#固定和换版本) · [批注的备份](#批注的备份) · [几个工作区](#几个工作区) · [改页面](#改页面) · [坑](#坑)

## 新项目怎么建

以下命令里的 `wb` 指 `node <本技能目录>/assets/workbench/wb.mjs`，在项目里任何目录跑都行，它会往上找 `ai/workbench/`。

1. `wb init ai/workbench --title "名字" --library <仓库外的目录>`，再照[配置](#配置)填 `workbench.json`。
2. `wb refresh` 读一遍项目，看它报的「没读到」。
3. `wb card …`、`wb add …` 填第一张卡，`wb check` 查素材。
4. 用户说要看，`wb start`，把网址给用户，不替用户打开。

`wb init` 会把项目固定在现在这一版底座上，以后技能更新改不到它，见[固定和换版本](#固定和换版本)。

### 哪些入库

- 入库：`workbench.json`、`cards/`、`prompts/`、`crew.json`、`parts/`、`tools/`。
- 不入库：`notes.json`（用户的留言原文）、`local.json`（只对这台电脑有效的设置）、`auto/`。`wb init` 会写好 `.gitignore`；老项目自己补上这三行。`notes.json` 已经入过库的，先问用户再从库里去掉。
- 不入库就没有 git 可以找回，靠[批注的备份](#批注的备份)。备份和素材库在同一块硬盘上，挡不住硬盘坏：素材库要放进这台电脑平时的备份。

## 配置

`workbench.json`，路径相对项目根，也可以写绝对路径：

- `title about port library limitMB everySeconds recent`；多个项目同时开要用不同的 `port`；`recent` 是「最近产物」列几张，不写是 24。
- `preset`：用哪一套叫法，`game`、`design`、`software`，不写就是 `game`。它定入口次序、格子叫什么、状态叫什么，不改数据。
- `pages[]`：顶上要哪几页、什么次序，如 `["overview", "cards", "reports"]`；不写就按 `preset`。
- `states[{id,name,tone}]`：改某个状态的名字或颜色。只改显示，状态仍由记录算出来。
- `repos[{name,path,branch,take,product}]`：读哪几个仓库的提交，`product` 列出产品代码在哪几个目录，用来判断进度跟没跟上（不写就算全部，`.md` 不算）；第一个也是代码片段的默认仓库。卡片按 `repo` 分开看，两个以上的仓库都有卡时，资产上面多一排切换；没写 `repo` 的算第一个。
- `work{command,people[]}`：谁在做什么。`command` 是项目自己的命令，刷新时在项目根跑，打印一个 JSON 列表，一个人一条；怎么去问，写成 `tools/` 里的小脚本。问不到的人手填进 `people`，格式一样；都没有就留空。一条里有：
    - `who` 名字；`session` 会话编号，用来带出模型和档位，不写就按 `crew.names` 里同名的找；也可以直接给 `by{model,effort}`。
    - `items[{title,state,note,at}]` 手上登记的事；`jobs[{title,state,idle,note,at,session,job}]` 派出去的活，`job` 是派活的编号；`said{text,at}` 最近说的一句。只读派出去的活会漏掉自己动手的人，这三样都要。
    - `failed[]` 哪几样没读到，写成「手上的事：原因」；页面会写明，不当成没在做。
    - `state` 认得这些词：`working`、`in_progress` 在做，`waiting` 在等，`needs_you` 等用户，`planned` 排着，`completed`、`done` 交了，`failed`、`stopped`、`closed`；`at` 是毫秒数或时间字符串。
- `crew`：从哪里认人、认模型。不配就全靠手填，页面照样能用。
    - `read[]`：会话记录在哪、怎么读，一种工具一条。记录要是一行一个 JSON 的 `.jsonl`。`path` 目录（`~` 是用户目录），`folders` 只看名字对得上的子目录（正则）；`id` 从文件名里取会话编号（正则，括号里的算，不写就是整个文件名）；`line` 是带模型那种行里一定有的一段字，`model`、`effort`、`at` 是字段路径，如 `message.model`；`title[]` 是标题的字段名；`self` 是工具告诉命令「你是哪个会话」的环境变量；`about[后缀,字段]` 是帮手的任务名写在旁边哪个文件里；`job` 是派活编号在派单里怎么写（正则，开头要有几个固定的字），用来把派出去的活和会话对上。先打开一份自己的记录看字段叫什么再填，填完跑 `wb who` 对一下。
    - `names{路径里的一段:名字}`：给会话起用户认得的名字；`models{型号:显示名}`；`efforts[]` 档位从低到高，不写就是 low、medium、high、xhigh、max；`minutes` 多久没动静算没在干活（默认 15）。
- `pictures[{name,path,book,depth}]`：出图目录。找里面的 `ledger.jsonl` 和旁边的 `jobs*.json`；写了 `book` 的把提示词收进 `prompts/<book>.json`，原图和参考图都留底；没写的只进「最近产物」，只留预览。
- `rounds[{id,name,about,file,tables,verdicts,holds,next,repo,staleHours}]`：会议记录（格式见 [meeting.md](meeting.md)）。`tables` 从别的文档按标题找验收表，`columns` 写第几列是什么（`id now waits did who pass`），`every: true` 是这个标题下面的每一张表都读；`holds` 列出大家在等的那几样，用来写「卡在哪」；下一期的写 `next: true`，不算进度。
- `tracks[{name,about,file,heading,parts[],repo,staleHours}]`：没有逐条清单的一条线，分几大块报进度。`parts` 是块名，每一块在 `heading` 那张表里都要有一行。`repo` 是和哪个仓库的提交比，不写就是第一个。
- `demos[]`：`wb demo` 写进来（`aka` 是跟在日期后面的原名），**每次存新版都带 `--cover`**：竖着的一张主画面截图，要一眼看出这版的画风，不用开始页，别和旁边那版长得一样；有现成短动图的加 `--clip`，鼠标停上去才放；补拍的用 `--shot` 写明。封面从上往下裁，要挪就写 `at`（同 CSS 的 object-position）。正在跑的那条不用给封面，跟着同一组里最新存的那版走；`repo` 写仓库名，页面从它的提交里列「最近改了」，`quiet` 是不列的提交（正则）；正在跑的写 `url`；同一份构建换个参数另列一条的，写 `from`（那份构建的编号）和 `query`；`fold` 是构建里要自动收起的调试面板的按钮选择器；能用地址参数固定随机结果的，把那串参数写进 `same`，并排时多一个「用同样的结果重开」。
- `made`：做图、做动画、做 3D 的项目才写，打开「由哪些做法组合」和视频来源的标记。`true` 用默认的词，`{ "ways": ["自己加的词"] }` 再加几个。没写就不显示，`wb check` 也不提醒。写法见 [workbench-cards.md](workbench-cards.md#由哪些做法组合)。
- `shell`：固定在哪一版底座，`wb pin` 和 `wb upgrade` 会写，不手改。
- `overview`：见 [workbench-overview.md](workbench-overview.md)。没写就没有总览，首页照旧。
- 旧配置里的 `notify` 和 `overview.hold` 已经不用：写着也不会发通知、不会计时，`wb check` 会提醒删掉。
- `parts[{id,file,at,when,command,whole}]`：项目自己的组件，见下。`at` 写 `overview` 或 `card`；`when` 是卡片上有哪一格才出现；`command` 打印它要的 JSON；`whole: true` 是由它画整张卡，画坏了退回原来的卡片页。
- `reportImagesMB`：一份报告上的附图总共能占多少，默认 30。

## 组件

项目自己的一块内容写成一个文件，放 `ai/workbench/parts/`，在配置里点名。两个以上项目都要用的，才搬进技能。

```js
export default {
    api: 1, id: 'env', title: '环境',
    check: (data) => (Array.isArray(data.list) ? '' : '少了 list'),
    draw: ({ h, note }, { list }) => h('ul', null, list.map((e) => note(e.id, e.name, h('li', null, e.line))))
};
```

- 只用递进来的：`h` 建元素、`md` 画 Markdown、`image` 按编号给图、`link` 给工作台里的地址、`note(编号,名字,元素)` 标成能写批注的一处、`decide` 记决定、`card` 所在的卡、`signal` 被撤掉时的信号。
- 约定 1.1 起还有（用到就写 `min: 1`）：
    - `about` 总览怎么说这张卡：`thing` 这件事、`asks` 要定的几件、`steps`、`doubt`、`known` 已经知道的问题、`sibling` 别的卡。没有总览时是空的。
    - `settle(编号, { skip, both })` 画一件要定的事，和总览上是同一条记录：`skip(一段原文)` 答真就不再放那段，`both` 写这一点还管着哪几件。
    - `picture({ name, img, crop })` 一张能点开的图，`report(编号)` 报告的地址（没有就是空的），`say()`「写好了说一声」那一行，`steps()` 走到哪一步，`whole(文字)` 长了会收起的原文，`linked(元素)` 把单号变成链接。
- `api` 对不上不载入。约定只加东西时大版本不变，小版本加一；用到新加的东西就写 `min`。
- 图片可以带 `crop: [左, 上, 宽, 高]`，是占整张图的百分比。「改前改后」的缩略图只露这一块，点开还是整张；没写、写错或超出边界就显示整张。
- 画坏了只在自己那一块写明，别的照常。死循环挡不住，所以要审代码。
- 只送配置点名的文件，软链接指到目录外面的不送。

## 固定和换版本

底座是技能里的 `assets/`。固定以后，项目跑的是留在素材库 `shells/<编号>/` 里的那一份，技能怎么更新都不影响它。编号由文件内容算出来；留着的那份被改过或不见了，命令会停下说明，不会悄悄换成别的。

```bash
wb version               # 固定在哪一版、技能里现在是哪一版、开着的是哪一版
wb pin                   # 固定在现在这一版
wb upgrade               # 换成技能里现在这一版；它会打印怎么退回
wb upgrade --to <编号>    # 退回留着的某一版
```

- **换版本要用户同意。** 换之前在数据的副本上跑新旧对比，有没说明的不同就先不换。
- 换完要 `wb stop`、`wb start` 才生效。页面开着的会给一个按钮，用户点了才换，写到一半的字留着。
- 配置里有 `overview` 时，不认识按钮开关的旧版不让退回：那一版不管开关，按钮会直接能点。要退先把 `overview` 从配置里拿掉，换回新版再放回去。
- 批注、决定、报告和素材都不在底座里，换版本和退回都不动它们。退回到还没有报告分期的旧版时，报告的期看不到，数据还在，换回来就有。

## 批注的备份

- 命令改批注之前自动留一份；工作台开着时，有变化就每 10 分钟留一份。留最新的 30 份，加每天最后一份。几个项目共用素材库时，各存各的，互相看不到。
- `wb backup` 现在留一份；`wb restore` 列出有哪几份；`wb restore <文件名>` 从那一份补回现在缺的。现在有的不动，处理过的不会变回没处理，用户删掉的不会回来。
- `notes.json` 坏了读不出来，命令会停下；工作台开着的话，页面上会写明存不了，用户写的先留成草稿，恢复以后自己接上。先 `wb restore` 看有哪几份，再告诉用户补回了什么。坏的那份另存成 `unreadable-*.txt`；它还在，`wb clean` 就一个都不删。
- 素材库里少了图或短片，批注照样恢复，命令会说哪一期缺哪几个，页面上也会写明。原来的网页还在，就再 `wb report` 一次补上。

## 几个工作区

一个仓库有几个 worktree 时，卡片跟着各自的分支，批注、决定、报告和总览只有一份，记在第一次开工作台的那个工作区里。`wb home` 看在哪，`wb home --here` 改成这个工作区。那个工作区要删掉时，先在留下来的工作区里跑 `wb home --here`，再 `wb restore`：那个工作区留的备份单独列在后面，照列出来的全名补。

## 改页面

- `app.js` 画页面，一个格子一个函数；每个能批注的地方带 `data-anchor`，同一屏里不能重复。
- 页面自己调批注层：`__annotate.note(元素, 判断)` 开写批注的框，`repaint()` 换页后重画标记，`find`、`here` 两个钩子让批注跟着页面走。
- `model.js` 只管画模型，不认识任何项目；画面留着不重建，页面重画时接着用，离开才释放。
- 服务只听本机，带转发标记的请求一律拒绝。写入只认自己页面发来的；旧版各在各的 `<编号>.localhost` 下，存档互不影响，也碰不到工作台。加接口时这几条别破。
- 报告的页面说什么都可能是假的：要拿去拼地址、当键名、当文件名的，只认工作台自己知道的值。规矩都在 `line.js`，报告和外层之间加一种话，先在那里写它能是什么，再在 `test/base.mjs` 的「报告说的话」加一条。
- 改完跑 `node assets/workbench/test/base.mjs`（不开浏览器，写组名只跑那几组）。

## 坑

- 命令在终端里好用、页面上却读不到 → 开服务的那个终端找不到这个工具（不在它的 PATH 里）。在小脚本里把工具的目录补上，不靠谁来开服务。
- 命令说等了很久、别的命令还没写完 → 照它写的那条命令看进程是谁。是 `wb.mjs` 就等；不是，再删它指出的那个 `.lock` 文件夹。
- 端口被占 → 多半是工作台已经开着，跑 `wb open` 看是不是这个项目的；配置改了不用重启，换了底座的版本才要。
