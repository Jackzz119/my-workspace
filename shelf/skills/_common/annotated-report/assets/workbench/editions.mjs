// editions.mjs — a report that goes on: one page, brought up to date as often as need be, and turned to its next edition
// only when the reader's notes on this one have been dealt with. Which editions there are is in notes.json, beside the
// notes, so turning is the swapping of one file. What an edition shows is in the library, by content: never changed, so an
// old edition stays as it was read.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { scriptsOf } from '../inline.mjs';
import { dealtOn, shownIn } from './line.js';
import { allBackups, backup, changeNotes, everyNote, locked, openData, readJson, settled, writeJson } from './lib.mjs';

export { shownIn };

const MB = 2 ** 20;
const ONE = 60;
const ALL = 500;
const FAT = 5;
const MANY = 200; // scripts in a page: the header that lets them run grows with each, and WebKit gives up near 290
export const WEEK = 7 * 864e5;
const PAGE = /\.html?$/i;
const MEDIA = /\.(png|jpe?g|webp|gif|svg|mp4|webm|mp3|m4a|ogg|wav|woff2?|pdf)$/i;
export const BLOB = /^[0-9a-f]{16}\.\w{2,5}$/;
export const isId = (id) => /^[a-z0-9-]{1,60}$/.test(id || '') && id !== 'overview' && !(id in {});
const reportsDir = (data) => path.join(data.library, 'reports');
export const blobPath = (data, id, blob) => path.join(reportsDir(data), id, 'files', blob);
export const oldDir = (data, id) => path.join(data.library, 'demos', id);

// ---- what there is ----
const fromBefore = (d) => ({ id: d.id, name: d.name || d.id, about: d.about, editions: [{ n: 1, at: d.when, updated: d.when, old: true }] });
export function reportsOf(data, all = everyNote(data)) {
    const known = Object.entries(all.reports || {}).map(([id, r]) => ({ id, ...r }));
    const old = (openData(data.root).config.demos || []).filter((d) => d.kind === 'report' && !all.reports?.[d.id]).map(fromBefore);
    return [...known, ...old];
}
export const current = (r) => r.editions.at(-1);

// ---- taking a page in ----
const ATTR = /(\s(?:src|poster|data-src|href)\s*=\s*)(["'])([^"']*)\2/gi;
const local = (ref) => {
    if (!ref || /^([a-z][\w+.-]*:|\/|#|\?)/i.test(ref)) return null;
    try {
        return path.posix.normalize(decodeURIComponent(ref.split(/[?#]/)[0]));
    } catch {
        return null;
    }
};
const refs = (html) => [...new Set([...html.matchAll(ATTR)].map((m) => local(m[3])).filter(Boolean))];
// Pictures named where they are not taken in from: a srcset, or a style's url(…). Only said, so nobody wonders at the gap.
const unseen = (html) => {
    const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>|<[a-z][^<>]*?\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => (m[1] || m[2] || m[3] || '').replace(/&quot;|&#39;/g, '"'));
    const urls = styles.flatMap((s) => [...s.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)].map((m) => m[2]));
    const sets = [...html.matchAll(/<(?:img|source)\b[^<>]*?\ssrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].flatMap((m) => (m[1] || m[2] || '').split(/,\s+|,(?=[^,]*$)/).map((x) => x.trim().split(/\s+/)[0]));
    return [...new Set([...urls, ...sets].map(local).filter(Boolean))];
};
const inside = (dir, name) => {
    const full = path.join(dir, name);
    if (name.startsWith('..') || !fs.existsSync(full)) return null;
    const real = fs.realpathSync(full);
    return real.startsWith(fs.realpathSync(dir) + path.sep) && fs.statSync(real).isFile() ? real : null;
};
const size = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).reduce((sum, f) => sum + (fs.statSync(path.join(dir, f), { throwIfNoEntry: false })?.size || 0), 0) : 0);
const there = (data, id, blob, bytes) => { const s = fs.statSync(blobPath(data, id, blob), { throwIfNoEntry: false }); return !!s && (bytes === undefined || s.size === bytes); };
const blobOf = (bytes, ext) => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16) + ext.toLowerCase();
function store(data, id, bytes, ext, blob = blobOf(bytes, ext)) {
    const to = blobPath(data, id, blob);
    if (!there(data, id, blob, bytes.length)) {
        const temp = `${to}.${process.pid}.tmp`;
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(temp, bytes);
        settled(temp);
        fs.renameSync(temp, to);
    }
    return blob;
}
// Takes in a page, or a folder with an index.html: the page, the pages and pictures and clips it names. A picture's address
// becomes its content's, so what has not changed keeps its address, and a clip half played is never swapped for another.
export function takeIn(data, id, from) {
    const stat = fs.statSync(from, { throwIfNoEntry: false });
    if (!stat) throw new Error(`没有这个文件：${from}`);
    const [dir, first] = stat.isDirectory() ? [from, 'index.html'] : [path.dirname(from), path.basename(from)];
    if (!PAGE.test(first) || !fs.existsSync(path.join(dir, first))) throw new Error(`要一个网页，或者里面有 index.html 的目录：${from}`);
    const pages = new Map();
    const media = new Map();
    const [missing, refused] = [new Set(), new Set()];
    for (const todo = [first]; todo.length; ) {
        const name = todo.pop();
        if (pages.has(name)) continue;
        const html = fs.readFileSync(path.join(dir, name), 'utf8');
        pages.set(name, html);
        for (const ref of refs(html)) {
            const at = path.posix.join(path.posix.dirname(name), ref);
            const file = inside(dir, at);
            if (!file) missing.add(at);
            else if (PAGE.test(at)) todo.push(at);
            else if (!MEDIA.test(at)) refused.add(at);
            else media.set(at, file);
        }
    }
    let room = ALL * MB - size(path.join(reportsDir(data), id, 'files'));
    const warn = [];
    const files = {};
    const sizes = {};
    for (const [name, file] of media) {
        const bytes = fs.statSync(file).size;
        if (bytes > ONE * MB) throw new Error(`${name} 有 ${(bytes / MB).toFixed(0)} MB，一个文件最多 ${ONE} MB。压小了再来`);
        const content = fs.readFileSync(file);
        const blob = blobOf(content, path.extname(name));
        // what is there already is counted in what there is, and what this page has twice is stored once
        if (!there(data, id, blob, bytes) && (room -= bytes) < 0) throw new Error(`这份报告所有期的图和短片加起来超过 ${ALL} MB 了。里面没人用的用 wb clean 清掉；都还在用，就把图和短片压小，或者另开一份报告`);
        files[name] = store(data, id, content, '', blob);
        sizes[files[name]] = bytes;
    }
    const written = {};
    for (const [name, html] of pages) {
        const text = html.replace(ATTR, (all, lead, q, ref) => {
            const at = local(ref);
            const blob = at && files[path.posix.join(path.posix.dirname(name), at)];
            return blob ? `${lead}${q}/r/${id}/f/${blob}${/#[^#]*$/.exec(ref)?.[0] || ''}${q}` : all;
        });
        const bytes = Buffer.from(text);
        if (bytes.length > FAT * MB) warn.push(`${name} 有 ${(bytes.length / MB).toFixed(1)} MB，图或短片是直接嵌在网页里的。放成旁边的文件会快很多`);
        written[name] = store(data, id, bytes, '.html');
        sizes[written[name]] = bytes.length;
    }
    const gaps = [...new Set([...pages.values()].flatMap(unseen))];
    if (gaps.length) warn.push(`srcset 或样式的 url(…) 里用到的没有收进来，页面上那几处会是空的：${gaps.join('、')}。改用 <img src>，或者直接嵌进网页`);
    for (const r of refused) warn.push(`没收 ${r}：只收图、短片、声音、字体、PDF 和网页`);
    const scripts = Math.max(...[...pages.values()].map((html) => scriptsOf(html).length));
    if (scripts > MANY) warn.push(`这份报告的脚本太多，在有的浏览器里打不开：有 ${scripts} 个，超过 ${MANY} 个就会提醒。把它们合成几个再生成`);
    for (const m of missing) warn.push(`网页里用到的 ${m} 找不到，页面上那一处会写明`);
    const { [first]: page, ...rest } = written;
    return { page, files: { ...files, ...rest }, sizes, missing: [...missing], scripts: scripts > MANY ? scripts : undefined, warn };
}

// ---- putting it down ----
const whole = (data, id, got) => {
    const lost = Object.entries(got.sizes).filter(([blob, bytes]) => !there(data, id, blob, bytes)).map(([blob]) => blob);
    if (lost.length) throw new Error(`刚收进来的文件少了 ${lost.length} 个，可能正好有人把它们清进了回收处。什么也没改，再跑一次就好`);
};
const same = (e, got) => e.page === got.page && JSON.stringify(Object.entries(e.files || {}).sort()) === JSON.stringify(Object.entries(got.files).sort());
const sameGaps = (e, got) => JSON.stringify(e.missing || []) === JSON.stringify(got.missing);
const fill = (e, got, at) => {
    delete e.old;
    Object.assign(e, { updated: at, page: got.page, files: got.files });
    got.missing.length ? (e.missing = got.missing) : delete e.missing;
    got.scripts ? (e.scripts = got.scripts) : delete e.scripts;
};
const record = (data, all, id) => {
    const had = all.reports?.[id];
    if (had) return had;
    const old = reportsOf(data, all).find((r) => r.id === id);
    if (!old) return null;
    const { id: _, ...r } = old;
    return ((all.reports ||= {})[id] = r);
};
// one step for a page's files and its record: nobody cleans up in between, in this project or another with the same library
const step = (data, work) => data.one(() => locked(data.library, () => (sign(data), work())));
// Files that came in again: no edition that uses them says any more that they are missing
const closeGaps = (data, id, r) => {
    const closed = [];
    for (const e of r.editions) {
        const has = (name) => { const b = name === '网页本身' ? e.page : Object.hasOwn(e.files || {}, name) && e.files[name]; return !!b && there(data, id, b); };
        const back = (e.missing || []).filter(has);
        if (!back.length) continue;
        closed.push({ n: e.n, back });
        e.missing = e.missing.filter((name) => !back.includes(name));
        if (!e.missing.length) delete e.missing;
    }
    return closed;
};
const words = (r, { name, about, round }) => Object.assign(r, JSON.parse(JSON.stringify({ name, about, round })));

// Brings the edition the caller names up to date. Never turns: there is nothing to say here that would.
export function update(data, id, from, { on, ...more }) {
    const got = from ? takeIn(data, id, from) : null;
    const out = step(data, () => changeNotes(data, (_, all) => {
        const at = new Date().toISOString();
        let r = record(data, all, id);
        if (!r) {
            if (on !== 1) throw new Error(`还没有「${id}」这份报告。新建写 --on 1`);
            if (!got) throw new Error('新建一份报告要写网页或目录');
            r = (all.reports ||= {})[id] = { name: more.name || id, editions: [{ n: 1, at }] };
        }
        const now = current(r);
        if (now.n !== on) throw new Error(`「${id}」现在是报告第 ${now.n} 期，你手里的是报告第 ${on} 期的内容。什么也没改。先看报告第 ${now.n} 期写了什么，再照它更新`);
        words(r, more);
        if (!got) return { n: on, same: true };
        whole(data, id, got);
        const closed = closeGaps(data, id, r);
        if (same(now, got) && sameGaps(now, got)) return { n: on, same: true, closed };
        fill(now, got, same(now, got) ? now.updated : at); // only the gaps closed: the words are from when they were
        return { n: on, closed };
    }));
    return { ...out, warn: got?.warn || [] };
}
// Turns to the next edition: one file changes. Said twice, it is done once.
export function turn(data, id, from, { on, ...more }) {
    const got = takeIn(data, id, from);
    const out = step(data, () => {
        const done = changeNotes(data, (notes, all) => {
            const r = record(data, all, id);
            if (!r) throw new Error(`还没有「${id}」这份报告`);
            const now = current(r);
            if (now.n === on + 1 && same(now, got)) return { n: now.n, already: true, carried: [] };
            if (now.n !== on) throw new Error(`「${id}」现在是报告第 ${now.n} 期，不是报告第 ${on} 期。什么也没改`);
            const mine = notes.filter((n) => n.report === id && n.state !== 'deleted');
            if (!mine.some((n) => n.state === 'done' && dealtOn(n) === on)) throw new Error(`报告第 ${on} 期还没有一条批注处理过，不能翻期。只是内容更新，用 wb report ${id} … --on ${on}`);
            whole(data, id, got);
            closeGaps(data, id, r);
            const at = new Date().toISOString();
            words(r, more);
            now.turned = at;
            r.editions.push({ n: on + 1, at });
            fill(current(r), got, at);
            return { n: on + 1, carried: mine.filter((n) => n.state !== 'done') };
        });
        backup(data); // the new edition is in a copy too, not only in the one file
        return done;
    });
    return { ...out, warn: got.warn };
}

// ---- after a copy was put back ----
export function joinReports(now = {}, copy = {}, added = {}) {
    const out = { ...copy, ...now };
    for (const id of Object.keys(out)) {
        if (!now[id] || !copy[id]) continue;
        const by = new Map(copy[id].editions.map((e) => [e.n, e]));
        for (const e of now[id].editions) by.set(e.n, { ...(by.get(e.n)?.turned ? { turned: by.get(e.n).turned } : {}), ...e });
        out[id] = { ...now[id], editions: [...by.values()].sort((a, b) => a.n - b.n) };
    }
    const count = (r) => Object.values(r).reduce((s, x) => s + x.editions.length, 0);
    added.reports = count(out) - count(now);
    return out;
}
const blobsOf = (e) => [e.page, ...Object.values(e.files || {})].filter(Boolean);
// editions that do not follow one another: nothing can be made of them
export function badReports(reports = {}) {
    for (const [id, r] of Object.entries(reports))
        for (const [i, e] of r.editions.entries()) {
            if (e.n !== i + 1) return `「${id}」缺报告第 ${i + 1} 期`;
            if (!e.turned !== (i === r.editions.length - 1)) return `「${id}」报告第 ${e.n} 期${e.turned ? '翻过去了，后面却没有下一期' : '后面还有一期，它却没有翻过'}`;
        }
    return null;
}
// Files the library no longer has: each is written down as missing in the editions that use it, and named. The reader's
// notes are worth more than a clip, so nothing waits for them.
export function markLost(data, reports = {}) {
    const out = [];
    for (const [id, r] of Object.entries(reports))
        for (const e of r.editions) {
            const lost = e.old ? (fs.existsSync(oldDir(data, id)) ? [] : ['整份网页']) : [...(e.page && !there(data, id, e.page) ? ['网页本身'] : []), ...Object.entries(e.files || {}).filter(([, b]) => !there(data, id, b)).map(([name]) => name)];
            if (!lost.length) continue;
            e.missing = [...new Set([...(e.missing || []), ...lost])];
            out.push({ id, n: e.n, last: e === current(r), lost });
        }
    return out;
}

// ---- what nothing points at any more ----
const signFile = (data) => path.join(reportsDir(data), 'used-by.json');
const sign = (data) => {
    const list = readJson(signFile(data), []);
    const me = path.resolve(data.home || data.root);
    if (!list.includes(me)) writeJson(signFile(data), [...list, me]);
};
// Every file some edition of a report shows, in any project that uses this library: <report>/<file>
export function usedFiles(data) {
    const used = new Set();
    const take = (file) => { for (const [id, r] of Object.entries(readJson(file).reports || {})) for (const e of r.editions) for (const b of blobsOf(e)) used.add(`${id}/${b}`); };
    // whatever cannot be read might be the one that needs a file: then there is no list
    const { copies: books, unreadable } = allBackups(data); // every project's that uses this library
    if (unreadable.length) throw new Error(`有批注文件以前坏过，坏的那份留在这里，读不出它还要哪些图和短片：\n${unreadable.map((f) => `  ${f}`).join('\n')}\n没法列。看过、确定不要它了，把它挪走再来`);
    const { gone = [] } = readJson(path.join(data.library, 'used-by.json'), {}); // said to be no more (use.mjs); what the copies of its notes name still counts
    for (const root of readJson(signFile(data), [])) {
        if (fs.existsSync(path.join(root, 'notes.json'))) books.push(path.join(root, 'notes.json'));
        if (!fs.existsSync(path.join(root, 'workbench.json')) && !gone.some((r) => path.relative(r, root) === '')) throw new Error(`${root} 也用这个素材库，现在读不到它，不知道它还要哪些，没法列。先把它找回来，或者问用户。用户确定不要了，跑 wb clean --gone <路径> 再来`);
    }
    for (const f of books) try { take(f); } catch (err) { throw new Error(`这一份读不出来，不知道它还要哪些，没法列：${err.message}`); }
    return used;
}
export function unused(data, { now = Date.now() } = {}) {
    return step(data, () => {
        const used = usedFiles(data);
        const log = path.join(reportsDir(data), 'unused.json');
        const since = readJson(log, {});
        const next = {};
        const out = [];
        for (const id of fs.readdirSync(reportsDir(data)).filter((d) => isId(d) && fs.existsSync(path.join(reportsDir(data), d, 'files'))))
            for (const blob of fs.readdirSync(path.join(reportsDir(data), id, 'files')).filter((f) => BLOB.test(f.replace(/\.\d+\.tmp$/, '')))) {
                const key = `${id}/${blob}`;
                if (used.has(key)) continue;
                next[key] = Math.min(since[key] ?? now, now); // no later than now: a clock that was ahead wrote that
                out.push({ key, bytes: fs.statSync(blobPath(data, id, blob)).size, since: next[key] });
            }
        writeJson(log, next);
        return out;
    });
}
