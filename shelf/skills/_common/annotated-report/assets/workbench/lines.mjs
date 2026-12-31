// lines.mjs — the lines of work: what each says about itself, and who is on it. Every line keeps one small register,
// written by its own lead and read here at every look, so a new line, a new address to play at or a new folder of drafts
// shows up without anybody touching the settings. `lines` in workbench.json says where registers may lie; a project
// without it has none, and nobody is missed for not being in one. A register (workbench-rules.md has a whole one):
//
//   # 名字                      the line's name on the page
//   工作区：shop-web            the folders its people work in, by how their names begin; several with 、
//   主管：… / 进度：第一期 / 资产：首页 / 卡在：… / 下一步：… / 说明：…      all may be left out
//   ## 能玩的     | 名字 | 地址 | 一句话 | 封面 | 调试面板 |      an address that is not one (「还在做」) is shown, not opened
//   ## 半成品     - 文件夹 | 谁的 | 叫什么          a folder may be written from where the register lies; 「- 不收：废稿、参考」
//   ## 已知问题   - 一句话
//   ## 做完的东西 | 东西 | 由哪些做法组合 | 代码在哪 | 终稿吗 | 已知问题 | 谁做的，谁验过 | 图或短片 |
//   ## 登录页     | 块 | 走到哪一步 | 一句话 |          any table that starts with 块 is a progress bar of that name
// What was finished in a period is put away beside it at the end of that period (archive.mjs), word for word: 登记.第一期.md,
// which says 「存档：第一期」 at its top. It is read together with the register it came from.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FILM, PICTURE } from './lib.mjs';

const LIST = /[、,，]\s*/;
export const cells = (l) => l.replace(/^\||\|\s*$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
const tag = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 10);
const DONE = { how: '由哪些做法组合', code: '代码在哪', final: '终稿吗', issue: '已知问题', by: '谁做的，谁验过', shown: '图或短片' };
export const plain = (s) => (s || '').replace(/\*\*|`/g, '').trim();

// the ways of making something that a sentence names, in the words ways.js has for them
const WAYS = [['着色器', /着色器/], ['粒子', /粒子/], ['3D 模型', /三维模型|3D ?模型/], ['骨骼', /骨骼|骨头/], ['网格变形', /网格|网变形|贴在网上/], ['图', /生图|图集|分层图|画好的图|是图|拼零件|换着画|先画成|逐帧图/], ['代码画的', /代码画|代码由|由代码|画在画布/], ['网页动效', /网页/], ['叠加方式', /叠加/]];
export const waysIn = (s) => WAYS.filter(([, re]) => re.test(s)).map(([name]) => name);

// `*` stands for any one folder
const spread = (pattern) => pattern.replace(/\\/g, '/').split('/').reduce((found, part, i) => (i === 0 ? [part] : part === '*' ? found.flatMap((d) => { try { return fs.readdirSync(`${d}/`, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `${d}/${e.name}`); } catch { return []; } }) : found.map((d) => `${d}/${part}`)), []).filter((f) => fs.existsSync(f));

// What is written in a register. One with nothing in it, or something else than words, is said to be so: its line would
// stand on the page as if nobody did anything
function wordsIn(file) {
    const raw = fs.readFileSync(file);
    const text = new TextDecoder().decode(raw).replace(/<!--[\s\S]*?-->/g, '');
    if (raw.includes(0)) throw new Error('里面不是文字，或者不是存成 UTF-8 的');
    if (!text.trim()) throw new Error('是空的');
    return text;
}
export function register(file) {
    const text = wordsIn(file);
    const [head, ...rest] = text.split(/^## /m);
    const say = (k) => plain(new RegExp(`^${k}[：:][ \\t]*(.*)$`, 'm').exec(head)?.[1]);
    const near = (p) => path.resolve(path.dirname(file), p).replace(/\\/g, '/');
    // a picture by its real place, as far as the register's own folder goes: a link after that leads out of it (`keep`)
    const picture = (p) => path.resolve(fs.realpathSync.native(path.dirname(file)), p).replace(/\\/g, '/');
    const out = { name: plain(/^# (.+)$/m.exec(head)?.[1]) || path.basename(path.dirname(file)), file, at: fs.statSync(file).mtimeMs, round: say('存档'), about: say('说明'), places: say('工作区').split(LIST).filter(Boolean), lead: say('主管'), stuck: say('卡在'), next: say('下一步'), figures: say('进度').split(LIST).filter(Boolean), cards: say('资产').split(LIST).filter(Boolean), plays: [], done: [], drafts: [], skip: [], issues: [], tables: [], bare: !/^##? /m.test(text), wrong: text.includes('\ufffd') ? ['有些字认不出来，要存成 UTF-8'] : [] };
    for (const part of rest) {
        const [title, ...body] = part.split(/\r?\n/);
        const rows = body.filter((l) => l.startsWith('|')).map(cells).filter((r) => !/^:?-+:?$/.test(r[0]));
        const items = body.filter((l) => /^[-*] /.test(l)).map((l) => l.slice(2).trim());
        const what = plain(title);
        if (what === '能玩的') {
            const at = rows[0]?.map(plain).indexOf('调试面板') ?? -1; // 「没有」, 「有」, or what it can jump to; nobody has said when it is empty
            for (const r of rows.slice(1).map((r) => r.map(plain))) {
                const [name, where, about, cover] = r;
                const panel = at > 0 && r[at];
                const web = /^https?:\/\//.test(where);
                const url = web && URL.canParse(where);
                if (web && !url) out.wrong.push(`「${name}」的地址写错了，打不开：${where}`);
                out.plays.push({ id: `r-${tag(name)}`, name, about: about || '', group: out.name, ...(url ? { url: where } : { making: web ? '地址写错了' : where || '在做' }), ...(cover && at !== 3 && { cover: picture(cover) }), ...(panel && { panel: /^没有?$/.test(panel) ? false : /^有$/.test(panel) || panel }) });
            }
        }
        else if (what === '半成品') for (const item of items) {
            const [folder, whose, called] = item.split('|').map(plain);
            if (/^不收[：:]/.test(folder)) out.skip.push(...folder.slice(3).split(LIST).filter(Boolean));
            else out.drafts.push({ folder: near(folder), whose: whose || '', ...(called && { called }) });
        } else if (what === '已知问题') out.issues.push(...items.map(plain).filter((s) => !/^(没有|无)$/.test(s)));
        else if (rows[0]?.[0] === '东西') for (const r of rows.slice(1)) {
            const told = Object.fromEntries(Object.entries(DONE).map(([k, title]) => [k, plain(r[rows[0].indexOf(title)])]));
            // the first picture that is there, wherever in the cell it is named; anything else said about it stays as words
            const seen = told.shown.split(/[、,，；;\s]+/).map((f) => /\.(png|jpe?g|webp|gif)$/i.test(f) && picture(f)).find((f) => f && fs.existsSync(f));
            // mark: a card filled in from this row keeps it, so a row written anew can be told
            if (r[0]) out.done.push({ name: plain(r[0]), at: `${out.name}/${plain(r[0])}`, ...told, by: told.by.replace(/（会话 [0-9a-f]{6,}）/g, ''), ...(seen && { pic: seen, shown: undefined }), mark: tag(r.join('|')) });
        }
        else if (rows[0]?.[0] === '块') out.tables.push({ name: what, heading: `## ${title.trim()}`, parts: rows.slice(1).map((r) => plain(r[0])) });
    }
    return out;
}
// the periods put away beside a register, the newest first
export const pastFiles = (file) => {
    const [dir, base] = [path.dirname(file), path.basename(file).replace(/\.md$/i, '')];
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith(`${base}.`) && /\.md$/i.test(f) && f.length > base.length + 4).map((f) => `${dir.replace(/\\/g, '/')}/${f}`) : [];
};
const pastOf = (file, problems) =>
    pastFiles(file).flatMap((f) => {
        try {
            const { round, done, tables, at, name } = register(f);
            return round ? [{ round, file: f, at, done, tables, name }] : []; // anything else that happens to be called so
        } catch (err) {
            problems.push(`读不到存档 ${f}：${err.message}`);
            return [];
        }
    }).sort((a, b) => b.at - a.at);
// where a heading is now: in the document the settings name, or put away with its period
export const lies = (file, heading) => {
    const has = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).some((l) => l.startsWith(heading));
    return has(file) ? { file } : { file, ...pastOf(file, []).filter((p) => has(p.file)).map((p) => ({ file: p.file, past: p.round }))[0] };
};
// none: where it is said of a pattern with a `*` that nothing fits it. There may be no line yet, so that is not always a mistake
export function registers(data, problems, none = problems) {
    const files = [...new Set((data.config.lines?.registers || []).flatMap((pattern) => {
        const found = spread(data.at(pattern));
        // a line whose register was moved or misspelt would be gone from the page without a word
        if (!found.length) pattern.includes('*') ? none.push(`照 ${pattern} 一份登记表也没找到：还没有人建，或者 workbench.json 的 lines.registers 写错了地方`) : problems.push(`找不到登记表 ${pattern}：workbench.json 的 lines.registers 写了它，这条线不会出现在页面上`);
        return found;
    }))];
    return files.flatMap((file) => {
        try {
            const { wrong, round, bare, ...line } = register(file);
            if (bare) throw new Error('里面一个标题也没有，不是登记表的写法');
            if (round) return []; // put away: read with the register it came from
            problems.push(...wrong.map((w) => `登记表 ${file}：${w}`));
            // every bar has a name of its own, and keeps the one it had while its period was going on
            const taken = new Set();
            const named = (t, more) => { let as = `${line.name} · ${t.name}`; for (let i = 1; taken.has(as); i++) as = `${line.name} · ${t.name}（${more}${i > 1 ? `，${i}` : ''}）`; taken.add(as); return { ...t, as }; };
            line.tables = line.tables.map((t) => named(t, '又一张'));
            line.past = pastOf(file, problems).map((p) => ({ ...p, tables: p.tables.map((t) => named(t, p.round)) }));
            return [line];
        } catch (err) {
            problems.push(`读不到登记表 ${file}：${err.message}`);
            return [];
        }
    });
}
// a line's own tables, as the figures they are worked out into
export const figuresOf = (lines) => lines.flatMap((l) => [l, ...l.past].flatMap((from) => from.tables.map(({ as, ...t }) => ({ ...t, name: as, about: '', file: from.file, past: from.round }))));
// every row of 「做完的东西」, those put away with their period too
export const rowsOf = (lines) => lines.flatMap((l) => [l, ...l.past].flatMap((from) => from.done));
// How much of a workspace's name somebody lays claim to. Where several do, the longest claim has it (「x-a」 before 「x」),
// and the first of those that are equally long.
const claim = (places, place) => Math.max(0, ...(places || []).filter((p) => place.startsWith(p)).map((p) => p.length));
export const lineOf = (lines, place) => lines.reduce((best, l) => (claim(l.places, place) > claim(best?.places, place) ? l : best), undefined);

// What people write about their work is read for two things: what they wait for, and what comes next. Words they put in
// front themselves (「在等：」「下一步：」) win; without them, the first sentence that says it.
const FIRST = { waits: /^(?:在等|等|卡在)[：:]\s*/, next: /^(?:下一步|接下来)[：:]\s*/ };
const SAYS = { waits: /在等|等着|先等|(?:^|[，、：我先就正])停(?:着|下|下来|在这里|在这儿)?等|还没收到|接着等|还在排|排着队|(?<!没有.{0,10})排队|让路|卡在|等.{1,18}(?:放开|来信|回信|回复|量完|空出|交|发话|跑完)/, next: /下一步|接下来|放开(?:以)?后|轮到(?:以)?后|信一到|然后再|之后再/ };
export function sentence(text, what) {
    const all = (text || '').split(/[。！\n]|；(?=.{8})/).map((s) => s.replace(/^[\s\-*•·#]+/, '').trim()).filter((s) => s.length > 3);
    const written = all.find((s) => FIRST[what].test(s));
    const found = (written ? written.replace(FIRST[what], '') : all.find((s) => SAYS[what].test(s)))?.replace(what === 'waits' ? /^(?:还|正|先)?在等[：:\s]*/ : /^$/, '');
    return found && (found.length > 130 ? `${found.slice(0, 128)}…` : found);
}

// What somebody wrote down about their own work is taken before anything said in the chat, which is as often about others
// (「请各位写在等什么」). Of the chat only a sentence that opens with it counts.
const PLAIN = { waits: /(?:^|[，；、：]|现在|目前|我)(?:还|正|先)?在等(?!什么|谁|多久|于)[：:\s]*(?=\S)/, next: /(?:^|[，；])(?:下一步|接下来)(?:是|就)?[：:\s]*(?=\S)/ };
const OPENS = { waits: /^(?:现在|目前|我)?(?:还|正|先)?在等(?!什么|谁|多久|于)[：:\s]*(?=\S)/, next: /^(?:下一步|接下来)(?!，|第)(?:是|就)?[：:\s]*(?=\S)/ };
const cut = (s) => (s.length > 130 ? `${s.slice(0, 128)}…` : s);
const after = (text, sign) => {
    for (const s of (text || '').split(/[。！\n]/).map((x) => x.replace(/^[\s\-*•·#]+/, '').trim())) {
        const hit = sign.exec(s);
        if (hit && s.length - hit.index - hit[0].length > 3) return cut(s.slice(hit.index + hit[0].length));
    }
    return '';
};
const latest = (p, what) => {
    const own = [p?.now, p?.also].find((x) => x?.written);
    const chat = [p?.now, p?.also].find((x) => x && !x.written);
    return after(own?.text, PLAIN[what]) || after(chat?.text, OPENS[what]) || (own && sentence(own.text, what)) || '';
};

// Who is on which line. Puts line and lead on every person, and says of a line what its register leaves out. The lead is who
// the register names, or who sent the others: being the only one there makes nobody the lead. What one alone on a line says
// about it is taken all the same, and `teller` says whose words they are.
export function seat(lines, people, shared = {}, gearOf = () => null) {
    for (const p of people) {
        p.line = lineOf([shared, ...lines], p.place || '')?.name || '';
        p.waits = p.state === 'working' ? '' : latest(p, 'waits');
    }
    return lines.map((l) => {
        const own = people.filter((p) => p.line === l.name);
        const lead = own.find((p) => l.lead && [p.doing, p.who].some((n) => n?.includes(l.lead))) || own.find((p) => own.some((q) => q !== p && q.boss && q.boss === p.title));
        const from = lead || (own.length === 1 ? own[0] : null);
        if (lead) {
            lead.lead = true;
            if (l.lead) lead.who = l.lead;
            lead.by ||= gearOf(lead.who);
        }
        return { ...l, places: undefined, skip: undefined, tables: undefined, stuck: l.stuck || latest(from, 'waits'), next: l.next || latest(from, 'next'), guessed: [!l.stuck && 'stuck', !l.next && 'next'].filter(Boolean), teller: lead ? '主管' : from?.who || '', figures: [...l.tables.map((t) => `track/${t.as}`), ...l.figures], past: l.past.map(({ round, at, done, tables }) => ({ round, at, done, figures: tables.map((t) => `track/${t.as}`) })) };
    });
}

// The newest pictures and clips in the folders the registers name, and in one folder of every workspace somebody works in
// (`own`, from the workspace). Only names and times are looked at here; what is new is taken in by the caller.
// [{ id, line, whose, name, files }]
const JUNK = /废|参考|参照|缓存|遮罩|测试|cache|frames|mask|node_modules|__pycache__|^\.|图集|atlas|^(src|dist|raw|tmp|temp|public|assets|art)$/i;
export function drafts(lines, people, problems, { most = 4000, take = 12, films = 3, own = '.meta/wip' } = {}) {
    const theirs = [...new Map(people.filter((p) => p.folder).map((p) => [p.folder, { line: p.line, whose: p.place, folder: `${p.folder}/${own}`, skip: [] }])).values()].filter((d) => fs.existsSync(d.folder));
    return [...lines.flatMap((l) => l.drafts.map((d) => ({ ...d, line: l.name, skip: l.skip }))), ...theirs].map(({ line, whose, called, folder, skip }) => {
        const found = []; // each by its real place, so that a link put there later can be told (`openFound`)
        let seen = 0;
        const walk = (dir, depth) => {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                if (++seen > most) return;
                const full = `${dir}/${e.name}`;
                // a link leads out of the folder that was named, and what lies there was not meant to be shown
                if (e.isSymbolicLink() || JUNK.test(e.name) || skip.includes(e.name)) continue;
                if (e.isDirectory()) depth && walk(full, depth - 1);
                else if (PICTURE.test(e.name) || FILM.test(e.name)) {
                    const s = fs.statSync(full, { throwIfNoEntry: false });
                    // an empty file is one still being written
                    if (s?.size > 4000) found.push({ file: full, name: e.name.replace(/\.\w+$/, ''), at: s.mtimeMs, mb: s.size / 2 ** 20, film: FILM.test(e.name) });
                }
            }
        };
        try {
            walk(fs.realpathSync.native(folder).replace(/\\/g, '/'), 4);
        } catch (err) {
            problems.push(`读不到「${line}」的半成品：${err.message}`);
        }
        if (seen > most) problems.push(`「${line}」的半成品文件夹太大，没看完：${folder}。在登记表里写到下一层`);
        found.sort((a, b) => b.at - a.at);
        let clips = 0;
        return { id: tag(folder), line, whose, called, name: folder.split('/').slice(-2).join('/'), files: found.filter((f) => !f.film || ++clips <= films).slice(0, take).map((f) => (f.film ? { ...f, id: `f${tag(`${f.file}|${f.at}`)}` } : f)) };
    }).filter((g) => g.files.length);
}
