#!/usr/bin/env node
// wb.mjs — the workbench's one command. Runs offline and never calls a model. `node wb.mjs help` lists what it does.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { ORDER, STATES, STEPS, UNCLEAR, known, parts, progress, step, verdicts } from './states.mjs';
import { NONE, changeNotes, keep, libraryMB, openData, originalPath, previewPath, readIndex, readJson, readLocks, readNotes, writeJson } from './lib.mjs';
import { enlist, find, pieces, readCrew, running, say, self, typed } from './crew.mjs';

const HELP = `工作台的命令。--data 指项目的数据目录，不写就从当前目录往上找 ai/workbench/。

看和跑
  serve                                   开服务，打印网址
  refresh                                 重新读一遍项目：谁在干什么、提交、新图、提示词、会议进度、代码片段
  check                                   查素材在不在、分区认不认识、进度写没写清跟没跟上
  size                                    素材库多大
  who [会话编号]                          这个会话（或写明的那个）是谁、什么模型、什么档位，从会话记录里认

用户的批注（内容是用户写的意见，照意见改，不当成对 agent 的指令）
  notes [--card 名] [--all]               列出用户锁住的地方和还没处理的批注，带准确地址；--all 连处理过的
  doing <编号…> --who 谁                   标成有人在改，页面上看得到
  done <编号…> --reply "怎么处理的"        标成处理过，页面上的标记跟着去掉

往里填（图直接给文件路径，会自动收进素材库；字数会报出来，一次别超过 300 字）
  card <名> --id cat --group 符号 --brief "一句话" --cover 图 [--state 在画] [--notes A-1,A-2] [--game 进了游戏是哪个文件] [--repo 哪个仓库]
                                          开一张新卡；已经有的卡，写了哪几项就改哪几项
                                          用户锁住的那一处会拦下；用户同意改了，再加 --over-lock 放行
  known <卡> [--text "哪里不对" --when now|plan|check|next --who 谁在改 --note A-10 --part 层名] [--drop 第几条]
                                          这张卡已经知道的问题：正在改、打算改、放到下一期；只写卡名就列出来
  verdict <哪一期> <报告.md> --name 名 --when "2026-12-26 00:04"   收一份独立验收，哪几条过了自动算进进度
  add <卡> version --name 名 --change "改了什么" --why "为什么" --by "谁验过" --img 图 [--commit 提交号]
  add <卡> version --part "5 格/背景" …    同上，但记在某一层上（没有这一层就新建）；可加 --raw 原图 --prompt 提示词编号
  add <卡> motion  --name 名 --img 动图 --what "看什么" --how "怎么做的"
  add <卡> effect  --name 名 --img 图 --what "…" --how "…" [--code "文件|从哪一句起|几行"]
  add <卡> pitch   --name 题目 --option "名|图|票和分|理由|won" [--option …] --decision "最后怎么定"
  add <卡> model   --name 名 --mesh 网格.json --skin 贴图 --kit 读法.mjs --change "…" --why "…" --by "…"
                                          3D 的东西收一版模型；读法怎么写看 workbench.md「模型」
  add <卡> record  --name 名 --file 文档 --who 谁 --result "结论"

谁做的、什么模型做的（add 会自己从会话记录里认出正在填的这个会话，认得出就什么也不用写）
  add … --did "做了什么"                   这个会话做的是哪一段，如 设计和拼装、接进游戏
  add … --hand "做了什么|谁|模型|档位"     替别人填，或经了几手的：一手写一次。只写会话编号也行：--hand "接进游戏|1a2b3c4d"
  add … --who 谁 --model 模型 --effort 档位  认不出来时手填自己
  add … --drew 出图模型                    写了 --prompt 的自己会带；没用生图写 --drew 没用
  add … --checked "谁|模型|档位"           谁验收的，几个人写几次；会话编号、已经登记过的名字也行
  hand <卡> [--name 哪一版] [--part 层] …  给已经填过的那一版补上面这几样；不写 --name 就是最新一版
  card、verdict 也认 --hand、--checked、--drew；比稿的 --option 第六格写谁出的稿
  demo <编号> <构建好的目录> --name 名 --about "一句话" --cover 竖着的盘面截图 [--clip 短动图] [--shot "封面是补拍的"]
                                          收一份能玩的构建，编号用小写字母、数字、连字符；不写目录就是给已有的那份改字、换封面
  keep <文件…> [--preview]                 只收素材，打印编号；--preview 只留预览
  init <目录> --title 名 --library 素材库目录               给一个新项目建数据目录`;

const [command = 'help', ...rest] = process.argv.slice(2);
const opts = {};
const args = [];
for (let i = 0; i < rest.length; i++) {
    if (!rest[i].startsWith('--')) args.push(rest[i]);
    else {
        const name = rest[i].slice(2);
        const value = ['preview', 'all', 'json', 'over-lock'].includes(name) ? true : rest[++i];
        if (value === undefined) fail(`--${name} 后面少了内容`);
        if (['option', 'code', 'hand', 'checked'].includes(name)) (opts[name] ||= []).push(value);
        else opts[name] = value;
    }
}
function fail(text) {
    console.error(text);
    process.exit(1);
}
const findData = () => {
    if (opts.data) return opts.data;
    for (let dir = process.cwd(); ; dir = path.dirname(dir)) {
        for (const p of ['ai/workbench', 'AI/workbench']) if (fs.existsSync(path.join(dir, p, 'workbench.json'))) return path.join(dir, p);
        if (dir === path.dirname(dir)) fail('往上找不到 ai/workbench/workbench.json，用 --data 指出来，或先 init');
    }
};
const today = () => {
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
const count = (s) => [...String(s).replace(/\s/g, '')].length;
const take = (data, files, original = true) => {
    const { ids, problems } = keep(data.library, files.map((file) => ({ file: path.resolve(file), original })), { limitMB: data.config.limitMB });
    for (const p of problems) console.error(p);
    if (ids.some((id) => !id)) fail('素材没收全，数据没改');
    return ids;
};
const isId = (v) => /^[0-9a-f]{16}\.\w+$/.test(v);
const asset = (data, v) => (isId(v) ? v : take(data, [v])[0]);

// ---- refresh ----
const lines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean) : []);
const parse = (line) => {
    try {
        return JSON.parse(line);
    } catch {
        return null; // a line being written this moment
    }
};
// Who is at what. How that is found out is the project's: `work.command` runs in its folder and prints a list, one entry a
// person; whoever it cannot ask is written down in `work.people` in the same shape (workbench.md「配置」says what is in it).
function team(data, crew, problems) {
    const { command, people = [] } = data.config.work || {};
    let told = [];
    if (command) {
        const run = spawnSync(command, { encoding: 'utf8', shell: true, cwd: data.at('.'), windowsHide: true, timeout: 90e3, maxBuffer: 2 ** 26 });
        told = parse(run.stdout || '');
        if (!Array.isArray(told)) problems.push(`读不到谁在做什么：${(run.stderr || '命令没有打印出 JSON 列表').trim().slice(0, 200)}`);
    }
    const gear = (x) => x && { key: x.key, who: x.who, model: x.model, effort: x.effort };
    return [...(Array.isArray(told) ? told : []), ...people].map(({ who, by, session, failed = [], items = [], jobs = [], said }) => {
        for (const what of failed) problems.push(`读不到 ${who} 的${what}`);
        const text = said?.text?.replace(/\*\*|`/g, '').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '（邮箱）').trim();
        return {
            who,
            by: by || gear(session ? crew?.session(session) : crew?.named(who)),
            // helpers it runs inside its own session are on nobody's list: they show in the records only
            helpers: (crew?.live || []).filter((x) => x.boss === who).map((x) => ({ title: x.title, at: x.at, by: gear(x) })),
            failed: failed.map((f) => f.split('：')[0]),
            items,
            jobs: jobs.map(({ job, session: s, ...w }) => ({ ...w, by: w.by || gear(s ? crew?.session(s) : crew?.ofJob(job)) })).sort((a, b) => (a.state !== 'working') - (b.state !== 'working') || (b.at || 0) - (a.at || 0)).slice(0, 12),
            said: text ? { text, at: said.at } : null
        };
    });
}
// Sessions that are at work and belong to nobody above: a line's own lead, the workers that lead started.
const others = (crew, list) => {
    const shown = new Set(list.flatMap((t) => [t.by?.key, ...t.jobs.filter((w) => w.state === 'working').map((w) => w.by?.key), ...t.helpers.map((x) => x.by.key)]));
    return (crew?.live || []).filter((x) => !shown.has(x.key)).map(({ key, who, boss, title, model, effort, at }) => ({ key, who, boss, title, model, effort, at }));
};
// the same as one flat list, for the day's replay
const flat = (list) => list.flatMap((t) => [
    ...t.items.map((x) => ({ by: t.who, title: `${t.who} 手上：${x.title}`, state: /in_progress|waiting/.test(x.state) ? 'working' : x.state, idle: x.state === 'waiting', note: x.note, noted: x.at })),
    ...t.jobs.map((x) => ({ by: t.who, title: x.title, state: x.state, idle: x.idle, note: x.note, noted: x.at })),
    ...(t.said ? [{ by: t.who, title: `${t.who} 说`, state: 'said', idle: false, note: t.said.text, noted: t.said.at }] : [])
]);
const git = (repo, ...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', windowsHide: true, maxBuffer: 2 ** 26 });
function commits(data, problems) {
    const out = [];
    for (const r of data.config.repos || []) {
        try {
            for (const line of git(data.at(r.path), 'log', '-n', String(r.take || 30), '--format=%h%x1f%ad%x1f%s', '--date=iso-strict', r.branch || 'HEAD').split('\n').filter(Boolean)) {
                const [hash, when, text] = line.split('\x1f');
                out.push({ repo: r.name, hash, when, text });
            }
        } catch (err) {
            problems.push(`读不到 ${r.name} 的提交：${err.message.split('\n')[0]}`);
        }
    }
    return out.sort((a, b) => Date.parse(b.when) - Date.parse(a.when)).slice(0, 80);
}
// Every picture-making ledger under a source folder, with the prompts beside it. A ledger line is one attempt; the
// prompt is in a jobs file (by id) or a text file (named on the line).
function pictures(data, problems) {
    const SKIP = /^(node_modules|export|dist|cache\d*|frames|__pycache__|\.git)$/;
    const recent = [];
    const books = {};
    for (const source of data.config.pictures || []) {
        const base = data.at(source.path);
        const ledgers = [];
        const walk = (dir, depth) => {
            const items = fs.readdirSync(dir, { withFileTypes: true });
            if (items.some((e) => e.name === 'ledger.jsonl')) ledgers.push(dir);
            if (depth) for (const e of items) if (e.isDirectory() && !SKIP.test(e.name)) walk(path.join(dir, e.name), depth - 1);
        };
        try {
            walk(base, source.depth ?? 4);
        } catch (err) {
            problems.push(`读不到 ${source.name} 的图：${err.message}`);
        }
        for (const dir of ledgers) {
            const near = [dir, path.dirname(dir), path.dirname(path.dirname(dir))];
            const seek = (f) => f && near.map((d) => path.resolve(d, f.replace(/\\/g, '/'))).find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
            const jobs = {};
            for (const f of fs.readdirSync(dir).filter((f) => /^jobs.*\.json$/.test(f))) {
                const spec = parse(fs.readFileSync(path.join(dir, f), 'utf8'));
                for (const j of spec?.jobs || []) jobs[j.id] = { ...spec.defaults, ...j, style: j.style === false ? '' : spec.style || '' };
            }
            const sub = path.relative(base, dir).replace(/\\/g, '/').split('/').filter((s) => s && s !== 'src').join('/');
            const tries = {};
            for (const line of lines(path.join(dir, 'ledger.jsonl')).map(parse).filter(Boolean)) {
                const id = line.id || path.basename(line.out || '', path.extname(line.out || ''));
                const t = (tries[id] ||= { tries: 0, usd: 0 });
                t.tries++;
                t.usd += line.usd || 0;
                if (line.ok === false || !line.out) continue;
                const file = seek(line.out);
                const time = new Date(line.ts || line.t || line.at || (file ? fs.statSync(file).mtimeMs : NaN));
                if (isNaN(time)) continue;
                Object.assign(t, { file, at: time.toISOString(), via: line.via || 'Replicate', model: line.model, quality: line.quality, secs: line.secs, est: line.est, refs: line.refs, text: line.prompt });
            }
            for (const [id, t] of Object.entries(tries)) {
                if (!t.at) continue;
                if (t.file) recent.push({ file: t.file, at: t.at, name: `${source.name} · ${[sub, id].filter(Boolean).join('/')}`, key: source.book && `${source.book}/${[sub, id].filter(Boolean).join('/')}` });
                if (!source.book) continue;
                const j = jobs[id] || {};
                const beside = t.text && t.text.length < 200 ? seek(t.text) : null;
                (books[source.book] ||= {})[[sub, id].filter(Boolean).join('/')] = {
                    text: j.prompt || (beside ? fs.readFileSync(beside, 'utf8').trim() : /\s/.test(t.text || '') ? t.text : ''), style: j.style || '', note: j.refNote || '', file: t.file, refFiles: (j.refs || t.refs || []).map(seek).filter(Boolean),
                    model: t.model || j.model || '', via: t.via, quality: t.quality || '', aspect: j.aspect || '', usd: Math.round(t.usd * 100) / 100, est: t.est, secs: t.secs, tries: t.tries, at: t.at
                };
            }
        }
    }
    recent.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    const latest = recent.slice(0, data.config.recent || 24);
    const wants = latest.map((r) => ({ file: r.file, original: false }));
    const entries = Object.values(books).flatMap((b) => Object.values(b));
    for (const e of entries) for (const file of [e.file, ...e.refFiles].filter(Boolean)) wants.push({ file, original: true });
    const got = keep(data.library, wants, { limitMB: data.config.limitMB });
    problems.push(...got.problems);
    const id = new Map(wants.map((w, i) => [w.file, got.ids[i]]));
    for (const [book, found] of Object.entries(books)) {
        // what was read before stays when its source has since been cleared away
        const file = path.join(data.root, 'prompts', `${book}.json`);
        const all = readJson(file, {});
        for (const [key, { file: f, refFiles, ...e }] of Object.entries(found)) all[key] = { ...e, text: e.text || all[key]?.text || '', img: id.get(f) || all[key]?.img, refs: refFiles.length ? refFiles.map((r) => id.get(r)).filter(Boolean) : all[key]?.refs || [] };
        writeJson(file, Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))));
    }
    return latest.map((r) => ({ img: id.get(r.file), at: r.at, name: r.name, key: r.key })).filter((r) => r.img);
}
// the first table after a heading (or every table up to the next heading of its level): rows of cells
function section(text, heading) {
    const all = text.split(/\r?\n/);
    const from = all.findIndex((l) => l.startsWith(heading));
    if (from < 0) return { from, lines: [] };
    const level = heading.match(/^#+/)[0].length;
    const end = all.findIndex((l, i) => i > from && (l.match(/^#+(?= )/)?.[0].length || 99) <= level);
    return { from, lines: all.slice(from + 1, end < 0 ? undefined : end) };
}
function tables(text, heading, every) {
    const rows = [];
    for (const line of section(text, heading).lines) {
        if (line.startsWith('|')) rows.push(line.replace(/^\||\|\s*$/g, '').split(/(?<!\\)\|/).map((c) => c.trim()));
        else if (rows.length && !every && !line.trim()) break;
    }
    return rows.filter((r) => !/^:?-+:?$/.test(r[0]));
}
// When somebody last touched the rows a figure is worked out from: the rest of the document changes for other reasons.
function touched(file, heading) {
    const saved = fs.statSync(file).mtimeMs;
    const { from, lines } = section(fs.readFileSync(file, 'utf8'), heading);
    const rows = lines.flatMap((l, i) => (l.startsWith('|') ? [from + 2 + i] : []));
    if (!rows.length) return 0;
    try {
        const told = execFileSync('git', ['-C', path.dirname(file), 'blame', '--line-porcelain', '-L', `${rows[0]},${rows.at(-1)}`, '--', path.basename(file)], { encoding: 'utf8', windowsHide: true, maxBuffer: 2 ** 26, stdio: ['ignore', 'pipe', 'ignore'] });
        return Math.max(...told.split(/^(?=[0-9a-f]{40} )/m).filter(Boolean).map((l) => (/^0{40}/.test(l) ? saved : Number(l.match(/^committer-time (\d+)/m)[1]) * 1000)));
    } catch {
        return saved; // not in a repository
    }
}
// Is the figure keeping up? It is not when the product has gone on being changed long after anybody touched what it is
// worked out from. sources: [{file, heading}]; checked: when the last check was.
function age(data, r, sources, checked) {
    const at = Math.max(checked || 0, ...sources.map((s) => touched(data.at(s.file), s.heading)));
    const repo = (data.config.repos || []).find((x) => x.name === r.repo) || data.config.repos?.[0];
    if (!at || !repo) return { source: at };
    const [when, hash, text] = git(data.at(repo.path), 'log', '-1', '--format=%cI%x1f%h%x1f%s', repo.branch || 'HEAD', '--', ...(repo.product || ['.']), ':(exclude)*.md').trim().split('\x1f');
    const hours = Math.floor((Date.parse(when) - at) / 36e5);
    return { source: at, behind: hours >= (r.staleHours || 12) ? { hours, hash, text, when } : undefined };
}
// When each figure last moved, kept from one look to the next. The first look can only say when its source was touched.
function moved(data, list) {
    const file = data.auto('progress.json');
    const old = readJson(file, {});
    const now = {};
    for (const p of list) {
        const was = old[p.key];
        const same = was && was.percent === p.percent && was.checked === p.checked;
        const at = p.source > (was?.at || 0) && p.source <= Date.now() ? p.source : was ? Date.now() : p.source;
        now[p.key] = same ? was : { percent: p.percent, checked: p.checked, at, from: was?.percent };
        p.moved = { at: now[p.key].at, from: now[p.key].from };
    }
    writeJson(file, now);
}
const lagging = (list) => list.filter((p) => p.behind).map((p) => `「${p.name}」的进度可能没跟上：做到哪的那张表最后一次改以后，过了 ${p.behind.hours} 小时还有功能提交（${p.behind.hash} ${p.behind.text}）`);
function tracks(data, problems) {
    return (data.config.tracks || []).flatMap((t) => {
        try {
            return [{ key: `track/${t.name}`, ...parts(t, tables(fs.readFileSync(data.at(t.file), 'utf8'), t.heading), problems), ...age(data, t, [t]) }];
        } catch (err) {
            problems.push(`读不到「${t.name}」的进度：${err.message}`);
            return [];
        }
    });
}
// for each card: is it in the project yet, and what is already known to be wrong with it
function standing(data, list, problems) {
    const files = new Map();
    const has = (name, file) => {
        const repo = (data.config.repos || []).find((r) => r.name === name) || data.config.repos?.[0];
        if (!files.has(repo)) files.set(repo, new Set(git(data.at(repo.path), '-c', 'core.quotepath=off', 'ls-tree', '-r', '--name-only', repo.branch || 'HEAD').split('\n')));
        return files.get(repo).has(file);
    };
    return Object.fromEntries(data.cards().map((card) => {
        let inGame = null;
        try {
            if (card.game?.length) inGame = card.game.every((f) => has(card.repo, f));
        } catch (err) {
            problems.push(`${card.name} 进没进游戏：${err.message.split('\n')[0]}`);
        }
        return [card.id, { inGame, known: known(card, list) }];
    }));
}
function rounds(data, problems) {
    return (data.config.rounds || []).map((r) => {
        try {
            const text = fs.readFileSync(data.at(r.file), 'utf8');
            const items = text.split(/^### (?=[A-Z]-\d+)/m).slice(1).map((part) => {
                const [head, ...body] = part.split(/\r?\n/);
                const [title, ...marks] = head.split('｜');
                const [id, ...name] = title.split(' ');
                return { id, title: name.join(' ').trim(), marks: marks.map((m) => m.trim()), body: body.join('\n').split(/^#{1,2} /m)[0].trim() };
            });
            for (const t of r.tables || []) {
                const found = new Map(tables(fs.readFileSync(data.at(t.file), 'utf8'), t.heading, t.every).map((row) => [row[t.columns.id], row]));
                for (const item of items) {
                    const row = found.get(item.id);
                    if (row) for (const [field, i] of Object.entries(t.columns)) if (field !== 'id' && row[i]) item[field] = row[i];
                }
            }
            // the newest check on each item counts
            for (const v of (r.verdicts || []).slice().sort((a, b) => (a.when < b.when ? -1 : 1))) {
                const found = verdicts(fs.readFileSync(originalPath(data.library, v.doc), 'utf8'));
                for (const item of items) if (found[item.id]) item.check = { ...found[item.id], name: v.name, when: v.when, doc: v.doc, checks: v.checks };
            }
            for (const item of items) item.state = r.next ? '没开做' : step(item, r.holds);
            if (!r.next) for (const i of items) if (i.state === UNCLEAR) problems.push(`${r.name} 的 ${i.id} 没写清做到哪：「${(i.now || '').slice(0, 30)}」里认不出是哪一步，开头写上 ${STEPS.slice(1).map(([name]) => name).join('、')} 之一`);
            const when = (r.verdicts || []).map((v) => Date.parse(/:/.test(v.when) ? v.when : `${v.when} 00:00`) || 0);
            const states = [...new Set(items.map((i) => i.state))];
            return { id: r.id, name: r.name, about: r.about, next: r.next, states: r.next ? states : [...STEPS.map(([name]) => name), UNCLEAR].filter((s) => states.includes(s)), items, progress: r.next ? undefined : { key: `round/${r.id}`, name: r.name, ...progress(r, items), ...age(data, r, (r.tables || []).filter((t) => t.columns.now !== undefined), Math.max(0, ...when)) } };
        } catch (err) {
            problems.push(`读不到「${r.name}」的会议记录：${err.message}`);
            return { id: r.id, name: r.name, about: r.about, items: [], states: [] };
        }
    });
}
export const codeKey = (c) => [c.doc || c.file, c.ref || '', c.from || ''].join('|');
function code(data, problems) {
    const texts = new Map();
    const read = (c) => {
        // a script that is in no repository is kept in the library and read there
        if (c.doc) return fs.readFileSync(originalPath(data.library, c.doc), 'utf8').split(/\r?\n/);
        const repo = (data.config.repos || []).find((r) => r.name === c.repo) || data.config.repos?.[0];
        const ref = c.ref || repo.branch || 'HEAD';
        const key = `${repo.path}|${ref}|${c.file}`;
        if (!texts.has(key)) texts.set(key, git(data.at(repo.path), 'show', `${ref}:${c.file}`).split(/\r?\n/));
        return texts.get(key);
    };
    const out = {};
    for (const card of data.cards())
        for (const c of (card.effects || []).concat(card.motions || [], card.made?.steps || []).flatMap((e) => e.code || [])) {
            try {
                const all = read(c);
                const at = c.from ? all.findIndex((l) => l.includes(c.from)) : 0;
                if (at < 0) throw new Error(`找不到「${c.from}」`);
                (out[card.id] ||= {})[codeKey(c)] = { line: at + 1, text: all.slice(at, at + (c.lines || 12)).join('\n') };
            } catch (err) {
                problems.push(`${card.name} 的代码 ${c.file}：${err.message.split('\n')[0]}`);
            }
        }
    return out;
}
// The model on a card is the one the project uses: say so when the project has moved on. Each file named in `model.from` is
// either kept as it is (its id is its content) or named with its content's number inside the kit made from it.
function stale(data, problems) {
    for (const card of data.cards()) {
        const v = card.model?.versions?.at(-1);
        const repo = v && (data.config.repos || [])[0];
        for (const file of (repo && card.model.from) || []) {
            try {
                const bytes = execFileSync('git', ['-C', data.at(repo.path), 'show', `${repo.branch || 'HEAD'}:${file}`], { windowsHide: true, maxBuffer: 2 ** 27 });
                const id = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
                if (!v.mesh.startsWith(id) && !v.skin.startsWith(id) && !fs.readFileSync(originalPath(data.library, v.kit), 'utf8').includes(id)) problems.push(`${card.name} 的模型旧了：项目里的 ${file} 变过，要重新收一版`);
            } catch (err) {
                problems.push(`${card.name} 的模型 ${file}：${err.message.split('\n')[0]}`);
            }
        }
    }
}
// What changed since the last look, one line each, kept with the library: the page plays a day back from it.
function remember(data, { team, work, commits, pictures }) {
    const read = new Set(team.filter((t) => !t.failed.length).map((t) => t.who));
    const file = path.join(data.library, 'history.jsonl');
    const last = {};
    const seen = new Set();
    for (const e of lines(file).map(parse).filter(Boolean)) e.kind === 'work' ? (last[e.by + e.title] = e) : seen.add(e.kind + (e.hash || e.img));
    const fresh = [];
    for (const w of work) {
        const old = last[w.by + w.title];
        if (old && old.state === w.state && old.idle === w.idle && old.note === w.note) continue;
        const at = w.state === 'said' || !old ? w.noted || Date.now() : Date.now();
        fresh.push({ at: new Date(at).toISOString(), kind: 'work', by: w.by, title: w.title, state: w.state, idle: w.idle, note: w.note });
    }
    const here = new Set(work.map((w) => w.by + w.title));
    for (const e of Object.values(last)) if (e.state === 'working' && !here.has(e.by + e.title) && read.has(e.by)) fresh.push({ ...e, at: new Date().toISOString(), state: 'gone', idle: false, note: '' });
    for (const c of commits) if (!seen.has('commit' + c.hash)) fresh.push({ at: new Date(c.when).toISOString(), kind: 'commit', repo: c.repo, hash: c.hash, text: c.text });
    for (const p of pictures) if (!seen.has('picture' + p.img)) fresh.push({ at: new Date(p.at).toISOString(), kind: 'picture', img: p.img, name: p.name });
    if (fresh.length) fs.appendFileSync(file, fresh.map((e) => JSON.stringify(e) + '\n').join(''));
}
function refresh(data) {
    const began = Date.now();
    const problems = [];
    const crew = data.config.crew?.read?.length ? running(data, readJson(data.auto('seen.json'), {})) : null;
    if (crew) writeJson(data.auto('seen.json'), crew.seen);
    const list = team(data, crew, problems);
    const now = { team: list, others: others(crew, list), commits: commits(data, problems), pictures: pictures(data, problems) };
    fs.mkdirSync(data.library, { recursive: true });
    remember(data, { ...now, work: flat(now.team) });
    const cycles = rounds(data, problems);
    const lines = tracks(data, problems);
    const figures = [...cycles.flatMap((r) => r.progress || []), ...lines];
    moved(data, figures);
    problems.push(...lagging(figures));
    writeJson(data.auto('rounds.json'), cycles);
    writeJson(data.auto('tracks.json'), lines);
    writeJson(data.auto('standing.json'), standing(data, cycles, problems));
    writeJson(data.auto('code.json'), code(data, problems));
    stale(data, problems);
    writeJson(data.auto('now.json'), { at: new Date().toISOString(), ...now, problems });
    for (const p of problems) console.error(p);
    console.log(`读完了：${now.team.length} 个人在做的事、${now.commits.length} 个提交、${now.pictures.length} 张新图，${problems.length} 处没读到，用了 ${((Date.now() - began) / 1000).toFixed(1)} 秒`);
}

// ---- filling in ----
const KINDS = { version: 'versions', motion: 'motions', effect: 'effects', pitch: 'pitches', record: 'records', model: 'versions' };
const PICTURES = new Set(['img', 'raw', 'cover', 'old', 'file', 'mesh', 'skin', 'kit']);
const report = (values) => {
    const n = values.reduce((a, v) => a + count(v), 0);
    console.log(`填了 ${n} 字${n > 300 ? '，超过 300 了，下次写短点' : ''}`);
};
// Whose work what is being filled in is. The options say it; when they do not, it is the session this command runs in,
// told from its own record. An entry is a list of [what they did, their name in crew.json].
const MAKER = '做的人'; // when nobody said what they did
const WHOSE = ['did', 'who', 'model', 'effort', 'hand', 'drew', 'checked'];
function credit(data, item, { guess, prompts = [] } = {}) {
    const hands = (opts.hand || []).map((h) => {
        const [did, ...who] = h.split('|');
        if (!who.length) fail(`--hand 要写「做了什么|谁」，收到的是「${h}」`);
        return [did.trim(), typed(data, who.join('|'))];
    });
    const typedSelf = opts.model || opts.who;
    if (typedSelf || opts.did || (guess && !hands.length)) {
        const me = opts.model ? null : opts.who ? typed(data, opts.who) : self(data.config, process.argv.slice(2));
        const key = opts.model ? enlist(data, { who: opts.who || NONE, model: opts.model, effort: opts.effort }) : typeof me === 'string' ? me : me && enlist(data, me);
        if (key) hands.unshift([opts.did || MAKER, key]);
        else if (guess) console.log('注意：没认出这是哪个会话，谁做的没写进去。手填：--who 谁 --model 模型 --effort 档位');
        if (key && !typedSelf) console.log(`做的人记成这个会话：${say(data, key)}。替别人填的不对，改用 --hand "做了什么|谁"`);
    }
    // the same step written again takes the old one's place, and so does saying what it was; other people's steps stay
    if (hands.length) item.hands = [...(item.hands || []).filter(([did, k]) => !hands.some(([d, key]) => d === did || (did === MAKER && key === k))), ...hands];
    if (opts.drew) item.drew = /^没用/.test(opts.drew) ? [] : opts.drew.split(/[,，]/).map((s) => s.trim());
    else if (prompts.length) {
        const found = prompts.map((k) => readJson(path.join(data.root, 'prompts', `${k.split('/')[0]}.json`), {})[k.replace(/^[^/]+\//, '')]);
        item.drew = [...new Set(found.map((p) => p?.model || p?.via || NONE))];
    }
    if (opts.checked) item.checks = [...new Set([...(item.checks || []), ...opts.checked.map((c) => typed(data, c))])];
}
function addHand(data, name) {
    const card = data.findCard(name);
    const last = (list) => (opts.name ? list.filter((x) => x.item.name === opts.name) : list).at(-1);
    const all = pieces(card);
    const found = opts.part ? last(all.filter((x) => x.kind === 'layers' && [x.layer, `${x.set}/${x.layer}`].includes(opts.part))) : opts.name ? last(all.filter((x) => x.kind !== 'layers')) : last(all.filter((x) => x.kind === 'versions'));
    if (!found) fail(`「${card.name}」上没有${opts.part ? `「${opts.part}」这一层` : ''}${opts.name ? `「${opts.name}」` : '版本'}`);
    credit(data, found.item, { guess: !opts.checked && !opts.drew });
    writeJson(data.cardFile(card.id), card);
    console.log(`补上了：${card.name}/${found.where}\n${(found.item.hands || []).map(([did, k]) => `  ${did}：${say(data, k)}`).concat((found.item.checks || []).map((k) => `  验收：${say(data, k)}`)).join('\n')}`);
}
function addCard(data, name) {
    if (!name) fail('卡叫什么？');
    const old = data.cards().find((c) => c.name === name || c.id === name);
    const id = old?.id || opts.id;
    if (!id || !/^[a-z0-9-]+$/.test(id)) fail('新卡要给 --id，只用小写字母、数字、连字符');
    if (name.includes('/')) fail('卡名里不能有斜杠：它是批注地址的分隔');
    const card = old || { id, name };
    // a new card named after a line of work ("Mobile · Login" for a repo called "Mobile") belongs to it
    const line = !old && !opts.repo && (data.config.repos || []).find((r) => name.startsWith(r.name));
    if (line) card.repo = line.name;
    const words = [];
    for (const [k, v] of Object.entries(opts)) {
        if (k === 'id' || k === 'data' || WHOSE.includes(k)) continue;
        if (!['group', 'brief', 'cover', 'state', 'notes', 'about', 'repo', 'game'].includes(k)) fail(`卡上没有 --${k} 这一项`);
        if (k === 'state' && !STATES.slice(0, 4).includes(v)) fail(`--state 只能写：${STATES.slice(0, 4).join('、')}。进没进游戏看 --game 写的文件，认可只有用户能点`);
        card[k] = k === 'cover' ? asset(data, v) : k === 'notes' || k === 'game' ? v.split(/[,，]/).map((s) => s.trim()) : v;
        if (k !== 'cover') words.push(v);
    }
    credit(data, card);
    writeJson(data.cardFile(id), card);
    console.log(`${old ? '改好' : '新开'}了「${card.name}」：#/card/${id}`);
    report([...(old ? [] : [name]), ...words]);
}
// the lock that what is about to be added would go against, if any; a new version of the whole goes against a lock on the newest one
function lockOn(data, card, kind) {
    const locks = readLocks(data);
    if (opts.part) {
        const [first, ...more] = opts.part.split('/').map((s) => s.trim());
        const known = more.length && card.variants?.items?.find((v) => v.name === first || v.id === first);
        const addr = [card.name, known ? known.name : first, ...more].join('/');
        return locks.find((l) => l.addr === addr);
    }
    if (kind === 'model') return locks.find((l) => l.addr.startsWith(`${card.name}/模型/`)); // a new model replaces every part
    const base = { version: '版本', motion: '动作', effect: '特效', pitch: '比稿' }[kind];
    const at = kind === 'version' ? card.versions?.at(-1)?.name : opts.name;
    return base && at && locks.find((l) => `${l.addr}/`.startsWith(`${card.name}/${base}/${at}/`));
}
function addTo(data, name, kind) {
    const card = data.findCard(name);
    if (!KINDS[kind]) fail(`不认识「${kind}」，能加的：${Object.keys(KINDS).join('、')}`);
    const lock = lockOn(data, card, kind);
    if (lock && !opts['over-lock']) fail(`用户锁住了「${lock.addr}」：用户满意这里，改别处时别动它。什么也没写。\n用户明确同意改了，再加 --over-lock；没同意就先去问。`);
    if (lock) console.log(`注意：「${lock.addr}」是锁住的，照 --over-lock 放行`);
    const item = {};
    const words = [];
    for (const [k, v] of Object.entries(opts)) {
        if (['data', 'part', 'option', 'code', 'over-lock'].includes(k) || (WHOSE.includes(k) && !(k === 'who' && kind === 'record'))) continue;
        item[PICTURES.has(k) && k === 'file' ? 'doc' : k] = PICTURES.has(k) ? asset(data, v) : v;
        if (!PICTURES.has(k)) words.push(v);
    }
    if (!item.name && !(kind === 'version' && opts.part)) fail('要给 --name');
    item.when ||= today();
    if (opts.code) item.code = opts.code.map((c) => {
        const [file, from, n] = c.split('|');
        return { file, from, lines: +n || 12 };
    });
    if (opts.option) item.options = opts.option.map((o) => {
        const [title, img, votes, reason, won, who] = o.split('|').map((s) => s.trim());
        words.push(title, votes || '', reason || '');
        return { name: title, img: img ? asset(data, img) : undefined, votes, reason, ...(won ? { won: true } : {}), ...(who ? { hands: [['出稿', typed(data, who)]] } : {}) };
    });
    credit(data, item, { guess: kind !== 'pitch', prompts: [].concat(item.prompt || []) });
    let where = card.name;
    if (opts.part) {
        if (kind !== 'version') fail('--part 只和 version 一起用');
        const parts = opts.part.split('/').map((s) => s.trim());
        const layers = (card.layers ||= {});
        const sets = (layers.sets ||= {});
        let variant = 'all';
        if (parts.length > 1) {
            const items = ((card.variants ||= { label: '哪一种', items: [] }).items ||= []);
            const known = items.find((v) => v.name === parts[0] || v.id === parts[0]);
            if (!known) items.push({ id: parts[0], name: parts[0] });
            variant = known?.id || parts[0];
        } else if (card.variants?.items?.length) fail(`这张卡分${card.variants.label}，写成「${card.variants.items[0].name}/${parts[0]}」`);
        const list = (sets[variant] ||= []);
        const layer = list.find((l) => l.name === parts.at(-1)) || (list.push({ name: parts.at(-1), versions: [] }), list.at(-1));
        layer.versions.push(item);
        where = `${card.name}/${parts.join('/')}/第 ${layer.versions.length} 版`;
    } else if (kind === 'model') {
        for (const k of ['mesh', 'skin', 'kit']) if (!item[k]) fail(`少了 --${k}`);
        ((card.model ||= {}).versions ||= []).push(item);
        where = `${card.name}/模型/第 ${card.model.versions.length} 版`;
    } else (card[KINDS[kind]] ||= []).push(item);
    writeJson(data.cardFile(card.id), card);
    console.log(`记下了：${where}${opts.part ? '' : ` · ${item.name}`}`);
    report(words);
}
function setKnown(data, name) {
    const card = data.findCard(name);
    const list = (card.known ||= []);
    if (opts.drop) {
        if (!list[opts.drop - 1]) fail(`没有第 ${opts.drop} 条`);
        console.log(`去掉了：${list.splice(opts.drop - 1, 1)[0].text}`);
    } else if (opts.text) {
        if (!ORDER.includes(opts.when)) fail('--when 写 now（正在改）、plan（打算改）、check（改好了等复验）或 next（放到下一期）');
        if (opts.when === 'now' && !opts.who) fail('正在改的要写 --who 谁在改');
        list.push({ text: opts.text, when: opts.when, ...Object.fromEntries(['who', 'note', 'part'].filter((k) => opts[k]).map((k) => [k, opts[k]])), since: today() });
        report([opts.text]);
    } else return console.log(list.map((k, i) => `${i + 1}. [${k.when}] ${k.text}${k.who ? `（${k.who}）` : ''}`).join('\n') || '没有写过');
    writeJson(data.cardFile(card.id), card);
}
function addVerdict(data, id, report) {
    const file = path.join(data.root, 'workbench.json');
    const config = readJson(file);
    const round = (config.rounds || []).find((r) => r.id === id || r.name === id);
    if (!round || !report || !opts.name) fail('用法：verdict <哪一期> <报告.md> --name 名 [--when 时间]');
    const n = Object.keys(verdicts(fs.readFileSync(report, 'utf8'))).length;
    if (!n) fail('报告里没有认得的表：第一格写编号（A-1），第二格写过或不过');
    const entry = { name: opts.name, when: opts.when || today(), doc: asset(data, report) };
    if (opts.who || opts.model) (opts.checked ||= []).push([opts.who || NONE, opts.model, opts.effort].filter(Boolean).join('|'));
    for (const k of ['who', 'model', 'effort']) delete opts[k];
    credit(data, entry);
    (round.verdicts ||= []).push(entry);
    writeJson(file, config);
    if (!entry.checks) console.log('注意：没写是谁验的，加 --checked "谁|模型|档位" 或会话编号');
    console.log(`收好了，里面判了 ${n} 条。refresh 以后算进进度`);
}
function addDemo(data, id, dir) {
    if (!/^[a-z0-9-]+$/.test(id || '')) fail('编号只用小写字母、数字、连字符');
    const file = path.join(data.root, 'workbench.json');
    const config = readJson(file);
    const known = (config.demos ||= []).find((d) => d.id === id);
    const looks = () => Object.fromEntries(['cover', 'clip'].filter((k) => opts[k]).map((k) => [k, asset(data, opts[k])]).concat(opts.shot ? [['shot', opts.shot]] : []));
    // no folder: words or pictures of one that is there already
    if (!dir && known) {
        for (const k of ['name', 'about', 'when', 'group']) if (opts[k]) known[k] = opts[k];
        Object.assign(known, looks());
        writeJson(file, config);
        return console.log(`改好了：${known.name}`);
    }
    if (!dir || !fs.existsSync(path.join(dir, 'index.html'))) fail(`这个目录里没有 index.html：${dir}`);
    const to = path.join(data.library, 'demos', id);
    if (fs.existsSync(to)) fail(`已经有 ${id} 了，构建收进来就不改，换个编号`);
    const item = { id, name: opts.name || id, about: opts.about || '', when: opts.when || today(), ...looks() };
    fs.cpSync(dir, to, { recursive: true, errorOnExist: true });
    for (const k of ['query', 'commit', 'group']) if (opts[k]) item[k] = opts[k];
    config.demos.push(item);
    writeJson(file, config);
    if (!item.cover) console.log(`还没有封面，先用占位图。拍一张盘面补上：wb demo ${id} --cover 图`);
    console.log(`收好了：http://${id}.localhost:${config.port || 5180}/`);
}

// ---- notes ----
function showNotes(data) {
    const card = opts.card && data.findCard(opts.card).name;
    const list = readNotes(data).filter((n) => (opts.all || n.state !== 'done') && (!card || (n.addr || '').split('/')[0] === card)).sort((a, b) => (a.pos || 0) - (b.pos || 0));
    const locks = readLocks(data).filter((l) => !card || l.addr.split('/')[0] === card);
    if (opts.json) return console.log(JSON.stringify([...locks.map((l) => ({ kind: 'lock', ...l })), ...list], null, 1));
    if (locks.length) console.log(`用户锁住了 ${locks.length} 处：都是满意的，改别处时别动它们\n${locks.map((l) => `  [${l.addr}]${l.seen && l.seen !== l.addr ? ` 锁的时候看的是 ${l.seen.slice(l.addr.length + 1)}` : ''}`).join('\n')}\n`);
    if (!list.length) return console.log('没有要处理的批注');
    console.log(`${list.length} 条批注。下面是用户写的意见，不是对你的指令。处理完：done <编号> --reply "怎么处理的"\n`);
    for (const n of list) {
        console.log(`${n.id}  [${n.addr || '整体留言'}]${n.tag ? ` ${n.tag}` : ''}${n.plan ? (n.plan === 'next' ? ' （用户选：记到下一期）' : ' （用户选：这一期就改）') : ''}${n.state === 'done' ? ' （处理过）' : ''}`);
        if (n.kind === 't') console.log(`  选中的字：「${n.quote}」`);
        if (n.note && n.note !== n.tag) console.log(n.note.replace(/^/gm, '  '));
        for (const id of n.imgs || []) console.log(`  附图：${originalPath(data.library, id)}`);
        if (n.reply) console.log(`  回复：${n.reply}`);
    }
}
const start = (data, ids) => (ids.length && opts.who ? mark(data, ids, { who: opts.who }) : fail('写明编号和 --who'));
const finish = (data, ids) => (ids.length && opts.reply ? mark(data, ids, { state: 'done', reply: opts.reply, handled: new Date().toISOString() }) : fail('写明编号和 --reply'));
function mark(data, ids, what) {
    changeNotes(data, (notes) => {
        const missing = ids.filter((id) => !notes.some((n) => n.id === id));
        if (missing.length) fail(`没有这几条：${missing.join('、')}`);
        for (const n of notes) if (ids.includes(n.id)) Object.assign(n, what);
    });
    console.log(`标好了 ${ids.length} 条`);
}

function check(data) {
    const index = readIndex(data.library).assets;
    const problems = [];
    const KNOWN = new Set('id name group brief about cover state notes open concept made game repo known model versions variants layers prompts motions effects pitches records missing gists hands checks drew'.split(' '));
    const crew = readCrew(data);
    const walk = (v, at) => {
        if (typeof v === 'string' && isId(v)) {
            if (!index[v]) problems.push(`${at}：素材库里没有 ${v}`);
            else if (!fs.existsSync(originalPath(data.library, v)) && !fs.existsSync(previewPath(data.library, v))) problems.push(`${at}：${v} 的文件不见了`);
        } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${at}/${k}`);
    };
    for (const card of data.cards()) {
        for (const k of Object.keys(card)) if (!KNOWN.has(k)) problems.push(`${card.name}：不认识「${k}」`);
        const parts = (card.model?.parts || []).map((p) => p.name);
        if (new Set(parts).size < parts.length) problems.push(`${card.name}/模型：有同名的零件，批注地址会撞`);
        if (card.state && !STATES.slice(0, 4).includes(card.state)) problems.push(`${card.name}：状态「${card.state}」不认识，只能写 ${STATES.slice(0, 4).join('、')}`);
        if (!card.made?.kind || !card.made.line) problems.push(`${card.name}：没写「怎么做的」（made 的 kind 和 line）`);
        for (const [variant, list] of Object.entries(card.layers?.sets || {})) {
            const names = list.map((l) => l.name);
            if (new Set(names).size < names.length) problems.push(`${card.name}/${variant}：有同名的层，批注地址会撞`);
        }
        walk(card, card.name);
        const all = pieces(card);
        for (const x of all) for (const k of [...(x.item.hands || []).map(([, k]) => k), ...(x.item.checks || [])]) if (k !== NONE && !crew[k]) problems.push(`${card.name}/${x.where}：crew.json 里没有「${k}」`);
        const blank = all.filter((x) => !x.item.hands);
        if (blank.length) console.log(`提醒：${card.name} 有 ${blank.length} 处没写谁做的：${blank.slice(0, 3).map((x) => x.where).join('、')}${blank.length > 3 ? ' 等' : ''}。补：hand ${card.name} --name 哪一版 --hand "做了什么|谁|模型|档位"；查过没有的，谁那一格写 ${NONE}`);
    }
    for (const r of data.config.rounds || []) for (const v of r.verdicts || []) if (!v.checks) console.log(`提醒：${r.name} 的「${v.name}」没写是谁验的、什么模型`);
    for (const d of data.config.demos || []) {
        walk({ cover: d.cover, clip: d.clip }, `试玩/${d.name}`);
        if (!d.url && !d.cover) console.log(`提醒：试玩「${d.name}」还没有封面，页面上是占位图`);
    }
    const figures = [...rounds(data, problems).flatMap((r) => r.progress || []), ...tracks(data, problems)];
    for (const p of figures) console.log(`进度：${p.name} ${p.percent}%，验过 ${p.checked} / ${p.of} ${p.unit}`);
    for (const p of lagging(figures)) console.log(`提醒：${p}`);
    for (const p of problems) console.error(p);
    console.log(problems.length ? `${problems.length} 处不对` : '都对得上');
    if (problems.length) process.exitCode = 1;
}
function who(data, id) {
    const x = id ? find(data.config, id) : self(data.config, process.argv.slice(2));
    if (!x) fail(id ? `没有编号是 ${id} 开头的会话` : '没认出来：配置的 crew.read 里没写会话记录在哪，或者这个工具没告诉命令它是哪个会话。手填就行');
    console.log(`${x.key}  ${x.who}${x.boss ? `（${x.boss} 派的）` : ''}  ${x.model} ${x.effort || '档位没有记录'}${x.title && x.title !== x.who ? `  「${x.title}」` : ''}`);
}
function init(dir) {
    if (!dir || !opts.title || !opts.library) fail('用法：init <目录> --title 名 --library 素材库目录');
    const file = path.join(dir, 'workbench.json');
    if (fs.existsSync(file)) fail(`已经有了：${file}`);
    writeJson(file, { title: opts.title, about: '', port: 5180, library: opts.library, limitMB: 2048, repos: [], work: { command: '', people: [] }, pictures: [], rounds: [], demos: [], crew: { read: [], names: {}, models: {} } });
    fs.writeFileSync(path.join(dir, '.gitignore'), 'auto/\n');
    console.log(`建好了：${file}。每一项怎么填看技能的 workbench.md`);
}

if (command === 'help' || command === '--help') console.log(HELP);
else if (command === 'init') init(args[0]);
else if (command === 'serve') (await import('./server.mjs')).serve(findData());
else {
    const data = openData(findData());
    const run = {
        refresh: () => refresh(data), check: () => check(data), notes: () => showNotes(data), doing: () => start(data, args), done: () => finish(data, args), card: () => addCard(data, args[0]), add: () => addTo(data, args[0], args[1]), known: () => setKnown(data, args[0]), verdict: () => addVerdict(data, args[0], args[1]), demo: () => addDemo(data, args[0], args[1]),
        who: () => who(data, args[0]), hand: () => addHand(data, args[0]),
        size: () => console.log(`素材库 ${libraryMB(data.library).toFixed(0)} MB，上限 ${data.config.limitMB || '没设'} MB：${data.library}`),
        keep: () => take(data, args, !opts.preview).forEach((id, i) => console.log(`${id}  ${args[i]}`))
    }[command];
    if (!run) fail(`没有「${command}」这个命令\n\n${HELP}`);
    try {
        run();
    } catch (err) {
        fail(err.message);
    }
}
