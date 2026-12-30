// use.mjs — what in the library somebody still needs, and what nothing has pointed at for a while. `wb clean` lists that. It
// is only a list: nothing in here deletes anything, and it may hold what is needed after all. A card that is broken half-way,
// or a project whose workbench is from before projects signed in here, names things that are not seen.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WEEK, unused } from './editions.mjs';
import { FILM, libraryMB, locked, originalPath, patient, previewPath, readIdle, readIndex, readJson, writeIdle, writeIndex, writeJson, writeText } from './lib.mjs';

const MB = 2 ** 20;
const TEXT = /\.(md|txt|jsonl?|csv|py|m?js|html?|css|svg)$/i;
// what is in a file is the number it is kept under; a picture and its preview share it
const NUMBER = /(?<![0-9a-f])[0-9a-f]{16}(?![0-9a-f])/g;
// files are read byte by byte, and a name is looked for as it looks in them
const bytes = (s) => Buffer.from(s).toString('latin1');
// A build goes by its folder: in the settings, in its own address (http://<folder>.localhost), in the one of the page a note
// was written on, in a path. So the folders there are, wherever one of them stands after a quote or a slash.
const buildsOf = (library) => (fs.existsSync(path.join(library, 'demos')) ? fs.readdirSync(path.join(library, 'demos')) : []);
const anyBuild = (library) => {
    const all = buildsOf(library).map((d) => bytes(d).replace(/\W/g, '\\$&'));
    return new RegExp(all.length ? `["/\\\\](${all.join('|')})(?![\\w-])` : '(?!)', 'gi');
};
// a note from before notes said which pictures they are on has at least the name of what it was written on, at the end of its place
const PLACE = /"addr":\s*"(?:[^"\\]|\\.)*?([^"/\\]+)"/g;
const bare = (name) => name.split(' \u00c2\u00b7 ').at(-1).replace(/\.\w+$/, ''); // read byte by byte, 「 · 」 looks like this: what is before it is where the picture was found
const equal = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

// ---- who takes from this library ----
const git = (dir, args, input = '') => {
    try {
        return execFileSync('git', ['-C', dir, '--literal-pathspecs', ...args], { input, windowsHide: true, maxBuffer: 2 ** 30, env: { ...process.env, LC_ALL: 'C' }, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
        throw new Error(err.code === 'ENOENT' ? '这台电脑上找不到 git，看不了别的分支还要哪些' : `${dir}：${String(err.stderr || err.message).trim().split('\n')[0]}`);
    }
};
// Where a project is: its repository and its folder in there, so that every worktree and branch of it is found; or just the folder.
const inRepo = (dir) => fs.existsSync(path.join(dir, '.git')) || (dir !== path.dirname(dir) && inRepo(path.dirname(dir)));
const address = (root) => {
    if (!inRepo(root) || !String(git(root, ['ls-files', '--', 'workbench.json'])).trim()) return { root };
    const [repo, at] = String(git(root, ['rev-parse', '--git-common-dir', '--show-prefix'])).split('\n');
    return { root, repo: fs.realpathSync.native(path.resolve(root, repo)), at: at.replace(/\/$/, '') };
};
const usersFile = (library) => path.join(library, 'used-by.json');
const users = (library) => ({ projects: [], gone: [], ...readJson(usersFile(library), {}) });
const there = (root) => fs.existsSync(path.join(root, 'workbench.json'));
// Every project that takes from this library is written down in it: what is still needed is looked for in all of them.
export function signIn(data) {
    const me = path.resolve(data.root);
    try {
        if (!fs.existsSync(data.library) || users(data.library).projects.some((p) => p.roots.includes(me))) return;
        const { repo, at } = address(me);
        locked(data.library, () => {
            const all = users(data.library);
            let mine = repo && all.projects.find((p) => p.repo === repo && p.at === at);
            if (!mine) all.projects.push((mine = { name: data.config.title, ...(repo && { repo, at }), roots: [] }));
            mine.roots.push(me);
            all.gone = all.gone.filter((r) => !equal(r, me));
            writeJson(usersFile(data.library), all);
        });
    } catch {} // the next command tries again; cleaning up looks at this project either way, and says what it cannot read
}
// Said by a person: that project is no more, and needs nothing from here
export function sayGone(data, root) {
    root = path.resolve(root);
    if (there(root)) throw new Error(`${root} 还在，里面有工作台的数据。它要什么会自己去看，不用说它没了`);
    locked(data.library, () => {
        const all = users(data.library);
        if (!all.gone.some((r) => equal(r, root))) all.gone.push(root);
        writeJson(usersFile(data.library), all);
    });
}

// ---- what is named anywhere ----
// In the data of every project that takes from this library, in each of its worktrees and at the end of each of its branches;
// in the reader's notes and the copies of them; in reports; in what the page plays back; in documents that are kept
// themselves. What cannot be read may be the very one that needs it: then this throws, and there is no list.
export function inUse(data) {
    const { library } = data;
    const named = new Map(); // number → where
    const builds = new Set();
    const build = anyBuild(library);
    const written = new Set(); // names of what notes are on
    const looked = [];
    const hear = (text, where) => {
        for (const n of text.match(NUMBER) || []) if (!named.has(n)) named.set(n, where);
        for (const [, d] of text.matchAll(build)) builds.add(d.toLowerCase());
        for (const [, w] of text.matchAll(PLACE)) written.add(bare(w));
    };
    const read = (file) => {
        try {
            return patient(() => fs.readFileSync(file, 'latin1')); // only looked through for numbers and names
        } catch (err) {
            if (err.code === 'ENOENT') return ''; // taken away since it was listed: it names nothing
            throw new Error(`${file}：${err.message}`);
        }
    };
    const own = fs.realpathSync.native(library);
    const walk = (dir, where, only = () => true, been = new Set()) => {
        const real = fs.realpathSync.native(dir);
        if (been.has(real) || (real === own && been.size)) return;
        been.add(real);
        for (const name of fs.readdirSync(dir)) {
            if (/^(\.git|node_modules|\.lock.*|.*\.tmp)$/.test(name)) continue;
            const full = path.join(dir, name);
            const stat = fs.statSync(full, { throwIfNoEntry: false });
            if (stat?.isDirectory()) walk(full, where, only, been);
            else if (stat && only(name)) hear(read(full), `${where} 的 ${name}`);
        }
    };

    // the projects: those that signed in, and those that left copies of notes or reports here before there was a record
    const repos = new Map();
    const folders = new Map();
    const lost = [];
    const { projects, gone } = users(library);
    const over = (root) => gone.some((r) => equal(r, root));
    const add = (root, name) => {
        const a = address(root);
        a.repo ? repos.set(`${a.repo}|${a.at}`, { ...a, name }) : folders.set(root, name);
    };
    add(path.resolve(data.root), data.config.title);
    for (const p of projects) {
        const here = p.roots.filter(there);
        if (p.repo && fs.existsSync(p.repo)) repos.set(`${p.repo}|${p.at}`, p);
        else if (here.length) here.forEach((r) => add(r, p.name));
        else if (!p.roots.every(over)) lost.push([p.name, p.roots.find((r) => !over(r))]);
        if (!p.repo) here.forEach((r) => add(r, p.name)); // in a repository by now, perhaps
    }
    const copies = path.join(library, 'backups');
    const before = [...(fs.existsSync(copies) ? fs.readdirSync(copies).map((d) => path.join(copies, d, 'whose.json')).filter((f) => fs.existsSync(f)).map((f) => readJson(f)) : []), ...[data.home, ...readJson(path.join(library, 'reports', 'used-by.json'), [])].filter(Boolean).map((root) => ({ root }))];
    for (const { root, name } of before) {
        if (projects.some((p) => p.roots.some((r) => equal(r, root))) || over(root)) continue;
        there(root) ? add(root, name || path.basename(path.resolve(root, '../..'))) : lost.push([name, root]);
    }
    if (lost.length) throw new Error(`这几个地方也用这个素材库，现在读不到，不知道它们还要哪些：\n${[...new Map(lost.map(([name, root]) => [root, `  ${root}${name ? `（${name}）` : ''}`])).values()].join('\n')}\n先把它们找回来，或者问用户。用户确定哪个不要了，跑 wb clean --gone <路径> 再来`);

    for (const [root, name] of folders) walk(root, name), looked.push(`${name}：1 个文件夹`);
    for (const { repo, at, name } of repos.values()) {
        const trees = String(git(repo, ['worktree', 'list', '--porcelain'])).split('\n\n').filter((t) => /^worktree /.test(t.trimStart())).map((t) => ({ dir: /^worktree (.+)$/m.exec(t)[1], bare: /^bare$/m.test(t), held: /^locked/m.test(t) }));
        let n = 0;
        for (const t of trees.filter((x) => !x.bare)) {
            const dir = path.join(t.dir, at);
            if (fs.existsSync(dir)) walk(dir, `${name}（${path.basename(t.dir)}）`), n++;
            // taken away, its branch is still read below; locked, it may only be away for now
            else if (t.held && !fs.existsSync(t.dir)) throw new Error(`${t.dir}：${name} 的这个工作区锁着，现在读不到`);
        }
        const refs = String(git(repo, ['for-each-ref', '--format=%(refname)'])).split('\n').filter(Boolean);
        const stashed = refs.includes('refs/stash') ? String(git(repo, ['log', '-g', '--format=%H %P', 'refs/stash', '--'])).split(/\s+/).filter(Boolean) : [];
        const files = new Map(String(git(repo, ['rev-list', '--objects', '--no-walk', '--all', '--stdin'], [...stashed, '--', at || '.'].join('\n') + '\n')).split('\n').filter((l) => l.includes(' ')).map((l) => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)]));
        const sizes = files.size ? String(git(repo, ['cat-file', '--batch-check'], [...files.keys()].join('\n') + '\n')).split('\n').map((l) => l.split(' ')) : [];
        const bad = sizes.find(([, kind]) => kind === 'missing');
        if (bad) throw new Error(`${repo}：读不出 ${files.get(bad[0])}`);
        const some = []; // so many at a time: a few megabytes each
        for (const [hash, kind, size] of sizes) if (kind === 'blob') (some.at(-1)?.n < 2 ** 25 ? some.at(-1) : (some.push({ n: 0, list: [] }), some.at(-1))).list.push(hash), (some.at(-1).n += +size);
        for (const { list } of some) {
            const out = git(repo, ['cat-file', '--batch'], list.join('\n') + '\n');
            for (let i = 0; i < out.length; ) {
                const end = out.indexOf(10, i);
                const [hash, , size] = out.toString('latin1', i, end).split(' ');
                hear(out.toString('latin1', end + 1, end + 1 + +size), `${name} 某条分支上的 ${files.get(hash)}`);
                i = end + 2 + +size;
            }
        }
        looked.push(`${name}：${n} 个工作区，${refs.length} 条分支`);
    }

    // what lies in the library besides: the copies of the notes, the reports' pages, snapshots, whatever people put down there
    const told = (f) => TEXT.test(f) && !/^(index|idle|used-by|unused)\.json$/.test(f);
    const NAMES = { backups: '批注的备份', reports: '报告', snapshots: '总览快照和静态页' };
    for (const e of fs.readdirSync(library, { withFileTypes: true })) {
        if (e.isDirectory()) /^(originals|previews|demos|shells|cleanup|history|\.lock.*)$/.test(e.name) || walk(path.join(library, e.name), NAMES[e.name] || `素材库里的 ${e.name}`, told);
        else if (told(e.name) && e.name !== 'history.jsonl') hear(read(path.join(library, e.name)), `素材库里的 ${e.name}`);
    }
    const played = shownDays(library).flatMap((e) => e.img || []);
    if (played.length) hear(played.join(' '), '「现在」页的回放');
    // a document that is needed needs what it names, and so on
    const { assets } = readIndex(library);
    const opened = new Set();
    for (let more = true; more; ) {
        more = false;
        for (const [id, a] of Object.entries(assets)) if (TEXT.test(id) && !opened.has(id) && (named.has(id.slice(0, 16)) || onPurpose(a))) opened.add(id), (more = true), hear(read(originalPath(library, id)), `素材库里的「${a.name}」`);
    }
    return { named, builds, written, looked };
}
// the events of the days the page plays back
const DAYS = 10;
const shownDays = (library) => {
    const file = path.join(library, 'history.jsonl');
    const all = fs.existsSync(file) ? patient(() => fs.readFileSync(file, 'utf8')).split('\n').flatMap((l) => { try { const e = JSON.parse(l); return e?.at ? [[new Date(e.at).toLocaleDateString('sv'), e]] : []; } catch { return []; } }) : [];
    const days = new Set([...new Set(all.map(([day]) => day))].sort().slice(-DAYS));
    return all.filter(([day]) => days.has(day)).map(([, e]) => e);
};

// ---- what nothing names ----
// Put away on purpose (`wb keep`, what the reader pasted into a note). An original from before that was written down may be too.
const onPurpose = (a) => a.stay === true || (a.stay === undefined && !!a.original);
const sizeOf = (file) => {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    return !stat ? 0 : stat.isDirectory() ? libraryMB(file) * MB : stat.size;
};
const filesOf = (library, key) => (/[/]/.test(key) ? [path.join(library, key), ...(key.startsWith('snapshots/') ? [path.join(library, key.replace(/总览-(.+)\.html$/, '$1.json'))] : [])] : [originalPath(library, key), previewPath(library, key)]);
function loose(library, { named, builds, written }) {
    const { assets } = readIndex(library);
    const has = (d) => fs.existsSync(path.join(library, d));
    const out = Object.entries(assets).filter(([id, a]) => !named.has(id.slice(0, 16)) && !written.has(bare(bytes(a.name || '')))).map(([id, a]) => ({ key: id, kind: a.film || FILM.test(id) ? '短片' : TEXT.test(id) ? '文档' : a.original ? '原图' : '预览图', name: a.name, from: a.from, made: a.made, ...(onPurpose(a) && { stay: true }) }));
    for (const d of buildsOf(library)) if (!builds.has(bytes(d).toLowerCase())) out.push({ key: `demos/${d}`, kind: '试玩版', name: d, made: fs.statSync(path.join(library, 'demos', d)).mtime.toISOString() });
    // taken in, and stopped before it was written down
    const known = new Set(Object.keys(assets).flatMap((id) => [id, `${id.slice(0, 16)}.webp`]));
    for (const d of ['originals', 'previews']) if (has(d)) for (const sub of fs.readdirSync(path.join(library, d)).filter((s) => /^[0-9a-f]{2}$/.test(s))) for (const f of fs.readdirSync(path.join(library, d, sub))) if (/^[0-9a-f]{16}\.\w+$/.test(f) && !known.has(f) && !named.has(f.slice(0, 16))) out.push({ key: `${d}/${sub}/${f}`, kind: '没登记的文件', name: f });
    // a month old: nobody brings notes back from it any more
    if (has('snapshots')) for (const f of fs.readdirSync(path.join(library, 'snapshots'))) if (/^总览-\d{8}-\d{4}\.html$/.test(f)) out.push({ key: `snapshots/${f}`, kind: '总览快照', name: f, since: fs.statSync(path.join(library, 'snapshots', f)).mtimeMs, wait: 30 * 864e5 });
    return out.map((x) => ({ ...x, bytes: filesOf(library, x.key).reduce((n, f) => n + sizeOf(f), 0) }));
}
// since when, as far as anybody looked; what is needed again is struck off, and starts over
const since = (library, use, now) =>
    locked(library, () => {
        const idle = readIdle(library);
        const all = loose(library, use).map((x) => ({ wait: WEEK, ...x, since: x.since ?? idle.since[x.key] ?? now }));
        writeIdle(library, { at: now, first: idle.first ?? now, since: Object.fromEntries(all.filter((x) => x.kind !== '总览快照').map((x) => [x.key, x.since])) });
        return { all, first: idle.first ?? now };
    });
// Once a day while the project is read anyway, so that a list can say how long. What it cannot read is said when somebody cleans up.
export function noteIdle(data, now = Date.now()) {
    if (now - (readIdle(data.library).at || 0) < 20 * 36e5) return;
    try {
        since(data.library, inUse(data), now);
    } catch {}
}

// ---- the list ----
const listFile = (library, n, ext = 'json') => path.join(library, 'cleanup', `${n}.${ext}`);
export function listUnused(data, { now = Date.now() } = {}) {
    const { library } = data;
    const use = inUse(data);
    const { all, first } = since(library, use, now);
    const names = new Map(Object.entries(readJson(path.join(data.home || data.root, 'notes.json'), {}).reports || {}).map(([id, r]) => [id, r.name || id]));
    const items = [...all, ...unused(data, { now }).map(({ key, bytes, since: s }) => ({ key: `reports/${key}`, kind: '报告的图和短片', name: `${names.get(key.split('/')[0]) || key.split('/')[0]} · ${key.split('/')[1]}`, bytes, since: s, wait: WEEK }))].sort((a, b) => b.bytes - a.bytes);
    for (const x of items) x.left = x.from ? fs.existsSync(x.from) : undefined; // is what it was taken from still there
    const go = groups(items.filter((x) => !x.stay && now - x.since >= x.wait)).flatMap(([, list]) => list); // numbered as the page has them, for somebody to say which are to stay
    const out = { at: now, first, looked: use.looked, go: go.map((x, i) => ({ n: i + 1, ...x })), soon: items.filter((x) => !x.stay && now - x.since < x.wait), stay: items.filter((x) => x.stay) };
    if (!items.length) return out;
    // the same things unused since the same day are the same list
    out.number = crypto.createHash('sha256').update((out.go.length ? out.go : items).map((x) => `${x.key} ${x.since}`).sort().join('\n')).digest('hex').slice(0, 6);
    fs.mkdirSync(path.join(library, 'cleanup'), { recursive: true });
    writeJson(listFile(library, out.number), { number: out.number, at: now, project: data.config.title, looked: out.looked, items: out.go.map(({ left, wait, ...x }) => x) });
    writeText((out.page = listFile(library, out.number, 'html')), pageOf(data, out));
    return out;
}
// taken off what is kept on purpose: from here on it counts like anything else
export const letGo = (data, ids) =>
    locked(data.library, () => {
        const index = readIndex(data.library);
        const strange = ids.filter((id) => !index.assets[id]);
        if (strange.length || !ids.length) throw new Error(ids.length ? `素材库里没有：${strange.join('、')}` : '写明是哪几个编号');
        for (const id of ids) index.assets[id].stay = false;
        writeIndex(data.library, index);
        return ids.map((id) => index.assets[id].name);
    });

// ---- how much room there is ----
const gb = (bytes) => (bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(1)} GB` : bytes >= MB ? `${(bytes / MB).toFixed(bytes < 100 * MB ? 1 : 0)} MB` : `${Math.ceil(bytes / 1024)} KB`);
// said early, while there still is some: `say` is empty as long as there is enough
export function room(data) {
    const used = libraryMB(data.library) * MB;
    const limit = (data.config.limitMB || 0) * MB;
    let free;
    try {
        const s = fs.statfsSync(data.library);
        free = s.bavail * s.bsize;
    } catch {}
    const say = [limit && used >= limit * 0.85 && `素材库用了 ${gb(used)}，上限是 ${gb(limit)}，到了上限新的就收不进来`, free !== undefined && free < (data.config.freeGB ?? 5) * 2 ** 30 && `放素材库的硬盘只剩 ${gb(free)}`].filter(Boolean).join('；');
    return { used, limit, free, say };
}

// ---- the list as a page: opened from the disk, beside the pictures it shows ----
const safe = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const day = (ms) => new Date(ms).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
export const howLong = (x, { at, first }) => (x.kind === '总览快照' ? `${day(x.since)}存的` : x.since === first ? `从第一次查（${day(first)}）起就没人用，更早的没有记录` : `从${day(x.since)}起没人用，${Math.floor((at - x.since) / 864e5)} 天`);
// the folder it was taken from, as much of it as tells what it is
export const whence = (x) => (x.from ? `来自 ${x.from.split('/').slice(-3, -1).join('/')}` : '');
export const total = (list) => gb(list.reduce((n, x) => n + x.bytes, 0));
export const groups = (list) => {
    const by = {};
    for (const x of list) (by[x.kind] ||= []).push(x);
    const size = ([, l]) => l.reduce((n, x) => n + x.bytes, 0);
    return Object.entries(by).sort((a, b) => size(b) - size(a));
};
function pageOf(data, out) {
    const { library } = data;
    const url = (f) => path.relative(path.join(library, 'cleanup'), f).split(path.sep).map(encodeURIComponent).join('/').replace(/%2E%2E/g, '..');
    const seen = (x) => {
        if (x.kind === '短片') return `<video src="${url(originalPath(library, x.key))}" preload="metadata" muted controls></video>`;
        const f = filesOf(library, x.key).reverse().find((y) => /\.(png|jpe?g|webp|gif)$/i.test(y) && fs.existsSync(y)) || (x.key.startsWith('reports/') && /\.(png|jpe?g|webp|gif)$/i.test(x.key) && path.join(library, 'reports', x.key.split('/')[1], 'files', x.key.split('/')[2]));
        return f ? `<img src="${url(f)}" loading="lazy" alt="">` : `<span>${safe(x.kind)}</span>`;
    };
    const card = (x) => `<li>${seen(x)}<b>${x.n ? `${x.n}. ` : ''}${safe(x.name)}</b><small>${gb(x.bytes)}，${safe(howLong(x, out))}</small>${x.from ? `<small>${safe(whence(x))}</small>` : ''}${x.left === false ? '<small class="only">原来的文件已经没有了，这是最后一份</small>' : ''}</li>`;
    const part = (title, about, list) => (list.length ? `<section><h2>${title}：${list.length} 样，${total(list)}</h2><p>${about}</p>${groups(list).map(([kind, l]) => `<h3>${safe(kind)} ${l.length} 样，${total(l)}</h3><ul>${l.map(card).join('')}</ul>`).join('')}</section>` : '');
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>没人用的素材 ${out.number}</title><style>
:root{color-scheme:light dark}body{font:15px/1.6 system-ui,sans-serif;max-width:1200px;margin:0 auto;padding:24px}h1{font-size:24px}h2{font-size:19px;margin:32px 0 4px}h3{font-size:15px;margin:20px 0 8px}
ul{list-style:none;margin:0;padding:0;display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(170px,1fr))}li{display:flex;flex-direction:column;gap:2px;border:1px solid #8884;border-radius:8px;padding:8px;overflow-wrap:anywhere}
img,video{width:100%;height:130px;object-fit:contain;background:#8882;border-radius:4px}li>span{display:grid;place-items:center;height:130px;background:#8882;border-radius:4px}small{opacity:.8}.only{color:#b45309;opacity:1}b{font-weight:600}</style></head><body>
<h1>没人用的素材</h1><p>${safe(data.config.title)}，${new Date(out.at).toLocaleString('zh-CN')} 列的，清单号 ${out.number}。在卡片、版本、报告、批注里都没找到它们。</p>
<p><b>这一版只列清单，不删东西，也别照着它手动删。</b>有的可能还有人要，只是没找到：比如哪张卡片的文件坏了，或者别的项目用旧版的工作台、共用这个素材库。</p>
${part('没人用满 7 天的', '总览快照是满 30 天的。', out.go)}${part('没人用，还不到日子的', '刚换下来的，过几天再看。', out.soon)}${part('留底的', '特意留下的，或者是以前收的、看不出是不是特意留的原件。', out.stay)}
</body></html>
`;
}
