// use.mjs — what in the library somebody still needs, and what nothing has pointed at for a while. `wb clean` lists that.
// What the reader then names, number by number, goes into the recycle place (recycle.mjs), and only what lay there for a month
// can be deleted, named one by one again. Nothing is moved as long as something cannot be seen: a card that is broken
// half-way, or a project whose workbench is from before projects signed in here, may name the very thing that would go.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { branchesWith, eachFile, filesAt, git, isCut, movedTo, once, opens, pasts, readAll, sinceLeft, standing, stashes, takesBack } from './branches.mjs';
import { WEEK, reportsOf, unused, usedFiles } from './editions.mjs';
import { FILM, backupDir, folderMB, homeOf, libraryMB, locked, originalPath, patient, previewPath, readIdle, readIndex, readJson, recyclePath, samePlace, writeIdle, writeIndex, writeJson, writeText } from './lib.mjs';
import { REST, binsIn, bringBack, deleteBin, inPlace, isAsset, noLinks, placesOf, putAway, settle, soundIndex } from './recycle.mjs';

const MB = 2 ** 20;
const TEXT = /\.(md|txt|jsonl?|csv|py|m?js|html?|css|svg)$/i;
// what is in a file is the number it is kept under; a picture and its preview share it
const NUMBER = /(?<![0-9a-f])[0-9a-f]{16}(?![0-9a-f])/gi;
// files are read byte by byte, and a name is looked for as it looks in them
const bytes = (s) => Buffer.from(s).toString('latin1');
// The same text with what is written another way in it undone: %E7%8C%AB in an address, \u732b in JSON, &#29483; in a page.
// Undone again as long as that changes anything; each of them is looked through, the text as it is first.
const OTHERWISE = /%[0-9a-f]{2}|(?:\\u[0-9a-f]{4})+|\\\/|&#(?:x[0-9a-f]{1,6}|\d{1,7});/gi;
const undone = (m) => {
    if (m === '\\/') return '/';
    if (m[0] === '%') return String.fromCharCode(parseInt(m.slice(1), 16));
    if (m[0] === '\\') return bytes(String.fromCharCode(...m.slice(2).split(/\\u/i).map((x) => parseInt(x, 16))));
    const code = /^&#x/i.test(m) ? parseInt(m.slice(3), 16) : +m.slice(2, -1);
    return code <= 0x10ffff ? bytes(String.fromCodePoint(code)) : m;
};
const readings = (text) => {
    // two bytes a letter, as Windows writes some lists
    const wide = /^(\xff\xfe|\xfe\xff)/.test(text) && Buffer.from(text.slice(0, text.length & ~1), 'latin1');
    const all = [wide ? bytes((text[0] === '\xfe' ? wide.swap16() : wide).toString('utf16le')) : text];
    for (let next; all.length < 6 && (next = all.at(-1).replace(OTHERWISE, undone)) !== all.at(-1); ) all.push(next);
    return all;
};
// A build goes by its folder: in the settings, in its own address (http://<folder>.localhost), in the one of the page a note
// was written on, in a path. So the folders there are, wherever one of them stands after a quote or a slash. A browser
// writes a name in Chinese another way in an address, and a Mac may take a letter with its accent apart.
const buildsOf = (library) => (fs.existsSync(path.join(library, 'demos')) ? fs.readdirSync(path.join(library, 'demos')) : []);
const asHost = (d) => { try { return new URL(`http://${d}.localhost/`).hostname.replace(/\.localhost$/, ''); } catch { return d; } };
const anyBuild = (library) => {
    const forms = new Map();
    for (const d of [...buildsOf(library), ...binsIn(library).bins.filter((b) => b.key.startsWith('demos/')).map((b) => b.key.slice(6))])
        for (const f of new Set([d, d.normalize('NFC'), d.normalize('NFD'), asHost(d)].map((x) => bytes(x).toLowerCase()))) forms.set(f, [...(forms.get(f) || []), d]);
    // the longest first: 「弹簧二」 is not 「弹簧」
    const all = [...forms.keys()].sort((a, b) => b.length - a.length).map((f) => f.replace(/\W/g, '\\$&'));
    return { forms, find: new RegExp(all.length ? `["'\`/\\\\](${all.join('|')})(?![\\w-])` : '(?!)', 'gi') };
};
// A report's page used to be kept as a build, and the old one may still lie under the report's own name. It was made by
// ../build-report.mjs: the list of its contents is in it, and the layer for notes. (A build that only goes by the same name
// has no such list, even where notes can be written on it.) Whoever writes that name mostly means the report: its line in
// the notes, its address (the old one leads there too, see server.mjs), a folder with what it was made from. A path through
// demos/ means the build, and so do a file beside the page, an address somewhere else, and whatever says neither.
const OLD_PAGE = [/<nav class="toc"/, /<script\b[^>]*\sdata-annotate(?=[\s=>])/i];
// words may follow an address at once, and in Chinese no space tells them apart. After a slash they may as well be the name
// of a file, unless they begin with a mark, as no name does
const FRONT = /^(?:[\x80-\xff][^./]*|\/(?:index\.html(?:[\x80-\xff][^./]*)?|(?:\xe3\x80|\xef\xbc|\xe2\x80)[^./]*)?)?[.,;:!]*$/;
const ofReport = (text, at, end, port) => {
    const [before, after] = [text.slice(Math.max(0, at - 200), at), text.slice(end, end + 200)].map((s) => s.replace(/\\\//g, '/'));
    if (/(?:^|\W)demos\W{1,8}$/i.test(before)) return false;
    const beside = /#\/play\/([^\s"'`()<>]*)$/.exec(before)?.[1];
    if (beside !== undefined) return !beside && !after.startsWith('/'); // side by side with another, or with its panel: only a build is opened so
    if (/(?:^|\W)(?:reports?\W{1,8}|r\/)$/i.test(before) || /^["'`]\s*:/.test(after)) return true;
    const own = /^\.localhost:(\d+)([^\s"'`()<>\\?#]*)(\(?)/.exec(after);
    if (own) return own[1] === String(port) && !own[3] && FRONT.test(own[2]);
    return /[^ \t\r\n"'`/\\.:}][/\\]+$/.test(before) && !/https?:\/\/[^\s"'`()<>]*$/i.test(before);
};
// a note from before notes said which pictures they are on has at least the name of what it was written on, at the end of its place
const PLACE = /"addr":\s*"(?:[^"\\]|\\.)*?([^"/\\]+)"/g;
const bare = (name) => name.split(' \u00c2\u00b7 ').at(-1).replace(/\.\w+$/, ''); // read byte by byte, 「 · 」 looks like this: what is before it is where the picture was found
const equal = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const isThing = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// What stands where in a file, one line of text at a time. The way there goes by what the things on a list are called, not by
// how many come before them: when one is taken off, the next one did not come in its place.
const spotsOf = (text) => {
    const all = [];
    const go = (v, way, key) => {
        if (typeof v === 'string') all.push([way, `${JSON.stringify(key)}:${JSON.stringify(v)}`]);
        else if (Array.isArray(v)) v.forEach((x, i) => go(x, `${way}/${x?.id ?? x?.name ?? i}`, key));
        else if (isThing(v)) for (const [k, x] of Object.entries(v)) go(x, `${way}/${k}`, k);
    };
    try { go(JSON.parse(text), '', ''); } catch {} // a text in one piece
    return all;
};

// ---- who takes from this library ----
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
// what stands on a thing for the project that took it in
const idOf = (p) => crypto.createHash('sha256').update(p.repo ? `${p.repo}|${p.at}` : p.roots[0]).digest('hex').slice(0, 8);
// Every project that takes from this library is written down in it: what is still needed is looked for in all of them.
// Returns what is to stand on whatever it takes in; nothing when it could not sign in, and then nothing stands there.
export function signIn(data) {
    const me = path.resolve(data.root);
    const mine = () => users(data.library).projects.find((p) => p.roots.includes(me));
    try {
        if (!fs.existsSync(data.library)) return;
        const had = mine();
        if (had) return idOf(had);
        const { repo, at } = address(me);
        locked(data.library, () => {
            const all = users(data.library);
            let p = repo && all.projects.find((x) => x.repo === repo && x.at === at);
            if (!p) all.projects.push((p = { name: data.config.title, ...(repo && { repo, at }), roots: [] }));
            p.roots.push(me);
            all.gone = all.gone.filter((r) => !equal(r, me));
            writeJson(usersFile(data.library), all);
        });
        return idOf(mine());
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
// files with no line in the index: taken in, and stopped before that was written down; or the index was lost
const strays = (library, known = new Set(Object.keys(readIndex(library).assets).flatMap((id) => [id, `${id.slice(0, 16)}.webp`]))) =>
    ['originals', 'previews'].flatMap((d) => (fs.existsSync(path.join(library, d)) ? fs.readdirSync(path.join(library, d)).filter((s) => /^[0-9a-f]{2}$/.test(s)).flatMap((s) => fs.readdirSync(path.join(library, d, s)).filter((f) => /^[0-9a-f]{16}\.\w+$/.test(f) && !known.has(f)).map((f) => `${d}/${s}/${f}`)) : []));
// What stands in the library without the word of a project that signed in: a workbench from before there was a record took
// it, or somebody put it there by hand. Whoever that was may need more of what is here, and nobody sees what.
const SAID = 'said'; // the reader's word that nobody else takes from here, instead of a project
export function unsigned(library) {
    const known = new Set([SAID, ...users(library).projects.map(idOf)]);
    const { assets, paths, marks = {} } = readIndex(library);
    const from = {};
    const all = new Set([...Object.values(assets).filter((a) => !known.has(a.by)).map((a) => a.from || ''), ...Object.entries(paths).filter(([, p]) => !known.has(p?.by)).map(([file]) => file)]);
    for (const f of all) from[path.posix.dirname(f)] = (from[path.posix.dirname(f)] || 0) + 1;
    return { n: all.size, from: Object.entries(from).sort((a, b) => b[1] - a[1]), loose: [...buildsOf(library).map((d) => `demos/${d}`), ...strays(library)].filter((key) => !known.has(marks[key]?.by)) };
}
export const strangers = ({ n, from }, who) => `素材库里有 ${n} 样没写是哪个项目收的（旧版的工作台收的就是这样），来自：${from.slice(0, 5).map(([dir, k]) => `${dir === '.' ? '没写来处的' : dir}（${k}）`).join('、')}${from.length > 5 ? ` 等 ${from.length} 处` : ''}。除了${who.map((w) => `「${w}」`).join('、')}，还有没有别的项目在用这个素材库？有的话，它要哪些这里看不到，它的东西也可能在清单上`;
export const byHand = ({ held, holds }, who = '用户') => `另外有 ${held.length} 样（${total(held)}）没列出来：只有放在素材库里的这几处文件还提到它们，算有人在用：${holds.slice(0, 5).map((h) => `${h.at}（${h.n} 样）`).join('、')}${holds.length > 5 ? ` 等 ${holds.length} 处` : ''}。这几处还用不用由${who}定：不用了就挪到素材库外面（不是删掉），从那时起再过 7 天，那些素材会列出来`;
// Said by a person: nobody else takes from this library. That covers what is there now; what comes in later without a name is asked about again.
export const sayAlone = (data) =>
    locked(data.library, () => {
        const { library } = data;
        const { n, loose: rest } = unsigned(library);
        const known = new Set(users(library).projects.map(idOf));
        const index = readIndex(library);
        for (const x of [...Object.values(index.assets), ...Object.values(index.paths)].filter(isThing)) if (!known.has(x.by)) x.by = SAID;
        for (const key of rest) (index.marks ||= {})[key] = { by: SAID };
        writeIndex(library, index);
        return n + rest.length;
    });
// a build that was taken in: whose it is
export const signBuild = (data, id) =>
    locked(data.library, () => {
        const index = readIndex(data.library);
        (index.marks ||= {})[`demos/${id}`] = { by: signIn(data) };
        writeIndex(data.library, index);
    });
// Projects that never signed in are found by where things came from: the folders above those that hold a workbench which takes from this library.
function neighbours(library) {
    const { assets, paths } = readIndex(library);
    const been = new Set();
    const roots = new Set();
    for (const f of new Set([...Object.keys(paths), ...Object.values(assets).map((a) => a.from)].filter(Boolean).map((x) => path.dirname(path.resolve(x)))))
        for (let dir = f; !been.has(dir); dir = path.dirname(dir)) {
            been.add(dir);
            for (const at of ['ai/workbench', 'AI/workbench']) if (there(path.join(dir, at))) roots.add(fs.realpathSync.native(path.join(dir, at)));
        }
    return [...roots].flatMap((root) => {
        const said = readJson(path.join(root, 'workbench.json')); // cannot be read: it may be one of them
        return said?.library && samePlace(path.resolve(root, said.project || '../..', said.library), library) ? [{ root, name: said.title || path.basename(path.resolve(root, '../..')) }] : [];
    });
}

// ---- what is named anywhere ----
// The files the workbench keeps in a project's folder. One that is cut off, or has a merge's marks in it, names things nobody sees any more.
const OWN = /^(?:(?:workbench|notes|crew|local)\.json|(?:cards|prompts)\/[^/]+\.json|auto\/.+\.json)$/;
const wrongIn = (rel, text) => {
    if (!OWN.test(rel)) return '';
    try {
        const v = JSON.parse(text);
        return /^(cards\/|workbench\.|notes\.)/.test(rel) && !isThing(v) ? '里面不是该有的内容' : '';
    } catch (err) {
        return err.message;
    }
};
const BROKEN = '坏了，读不全，不知道它还要哪些素材。先把它修好（git 里有好的那一版就取回来），再来';
// where a project's workbench is opened: the one folder its repository remembers, or any that signed in, when it never was
const openedIn = (roots) => [...new Set(roots.filter(there).map((root) => { try { return homeOf(root) || root; } catch { return root; } }))];
// In the data of every project that takes from this library, in each of its worktrees and at the end of each of its branches
// (but for those that no longer count, see branches.mjs: what only they name is in `old`); in the reader's notes and the
// copies of them; in reports; in what the page plays back; in documents that are kept themselves. What cannot be read may be
// the very one that needs it: then this throws, and there is no list.
const KINDS = ['named', 'builds', 'written']; // a number; the folder of a build; what a note is on, by its name. Each with where it was found
export function inUse(data, { now = Date.now() } = {}) {
    const { library } = data;
    const names = (from = {}) => Object.fromEntries(KINDS.map((kind) => [kind, new Map(from[kind])]));
    const [all, old] = [names(), names()];
    const build = anyBuild(library);
    const { bins } = binsIn(library);
    const looked = [];
    let made = 0; // when the last commit anywhere was made
    // the reports of this project that go by the name of a build and no longer need its page. `ours`: written in this project,
    // so that such a name in it can mean its report; in a text of nobody knows whom only as long as nobody else is here
    const isPage = (dir) => { try { const page = fs.readFileSync(path.join(dir, 'index.html'), 'latin1'); return OLD_PAGE.every((it) => it.test(page)); } catch { return false; } };
    const onlyPage = (d) => [...buildsOf(library).filter((x) => x === d).map((x) => path.join(library, 'demos', x)), ...bins.filter((b) => b.key === `demos/${d}`).map((b) => path.join(b.dir, 'files', b.places[0]))].every(isPage);
    const both = new Set(reportsOf(data).filter((r) => build.forms.has(r.id) && !r.editions.some((e) => e.old) && onlyPage(r.id)).map((r) => r.id));
    let single = false;
    // a report from before, in the notes or in a copy of them, has its page there still
    const unmoved = (raw) => { try { return /"old"\s*:\s*true/.test(raw) ? Object.entries(JSON.parse(raw).reports).filter(([, r]) => r.editions.some((e) => e.old)).map(([id]) => id) : []; } catch { return [...both]; } };
    const hear = (raw, where, { named, builds, written } = all, ours = single) => {
        const other = ours && !/(^|[ /])workbench\.json$/.test(where) ? new Set(both) : new Set(); // those whose name can mean the report here; in the settings it is the build's
        if (other.size) for (const id of unmoved(raw)) other.delete(id);
        for (const text of readings(raw)) {
            for (const n of text.match(NUMBER) || []) if (!named.has(n.toLowerCase())) named.set(n.toLowerCase(), where);
            for (const m of text.matchAll(build.find)) for (const d of build.forms.get(m[1].toLowerCase()) || []) if (!builds.has(d) && !(other.has(d) && ofReport(text, m.index + 1, m.index + m[0].length, data.config.port || 5180))) builds.set(d, where);
            for (const [, w] of text.matchAll(PLACE)) written.set(bare(w), where);
        }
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
    // `take` has the text of each file and its path from there. `whole`: the files the workbench keeps there have to be whole
    const walk = (dir, take, { only = () => true, whole = false, rel = '' } = {}, been = new Set()) => {
        const real = fs.realpathSync.native(dir);
        if (been.has(real) || (real === own && been.size)) return;
        been.add(real);
        for (const name of fs.readdirSync(dir)) {
            if (PASSED.test(name)) continue;
            const full = path.join(dir, name);
            const stat = fs.statSync(full, { throwIfNoEntry: false });
            if (stat?.isDirectory()) walk(full, take, { only, whole, rel: `${rel}${name}/` }, been);
            else if (stat?.isFile() && only(rel + name)) {
                const text = read(full);
                const wrong = whole && fs.existsSync(full) && wrongIn(rel + name, text);
                if (wrong) throw new Error(`${full} ${BROKEN}（${wrong}）`);
                take(text, rel + name);
            }
        }
    };
    const from = (where, ours) => (text, file) => hear(text, `${where} 的 ${path.posix.basename(file)}`, all, single || (typeof ours === 'function' ? ours(file) : ours));

    // the projects: those that signed in, those that left copies of notes or reports here before there was a record, and
    // those that only took things in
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
    const before = [...(fs.existsSync(copies) ? fs.readdirSync(copies).map((d) => path.join(copies, d, 'whose.json')).filter((f) => fs.existsSync(f)).map((f) => readJson(f)) : []), ...[data.home, ...readJson(path.join(library, 'reports', 'used-by.json'), [])].filter(Boolean).map((root) => ({ root })), ...neighbours(library)];
    for (const { root, name } of before) {
        if (projects.some((p) => p.roots.some((r) => equal(r, root) || samePlace(r, root))) || over(root)) continue;
        there(root) ? add(root, name || path.basename(path.resolve(root, '../..'))) : lost.push([name, root]);
    }
    if (lost.length) throw new Error(`这几个地方也用这个素材库，现在读不到，不知道它们还要哪些：\n${[...new Map(lost.map(([name, root]) => [root, `  ${root}${name ? `（${name}）` : ''}`])).values()].join('\n')}\n先把它们找回来，或者问用户。用户确定哪个不要了，跑 wb clean --gone <路径> 再来`);

    const { assets } = readIndex(library);
    const known = new Set(Object.keys(assets).map((id) => id.slice(0, 16)));
    single = folders.size + repos.size === 1;
    const me = address(path.resolve(data.root));
    for (const [root, name] of folders) walk(root, from(name, root === me.root), { whole: true }), looked.push(`${name}：1 个文件夹`);
    const kept = []; // branches nobody goes to any more, that still count because of something of their own
    for (const { repo, at, name, root, roots = [root] } of repos.values()) {
        const ours = repo === me.repo && at === me.at;
        const opened = openedIn(ours ? [data.root, ...roots] : roots);
        const its = standing(repo, at, { opened, also: ours ? [data.root, data.home, data.here].filter(Boolean) : [] }, now);
        made = Math.max(made, its.made);
        let n = 0;
        const away = [];
        const moved = movedTo(repo, its.without, library);
        for (const t of its.trees) {
            const dirs = [at, ...[...moved].filter(([, ids]) => ids.includes(t.head)).map(([dir]) => dir)].map((dir) => path.join(t.dir, dir)).filter((dir) => fs.existsSync(dir));
            for (const dir of dirs) walk(dir, from(`${name}（${path.basename(t.dir)}）`, ours), { whole: true });
            if (dirs.length) n++;
            // taken away, its branch is still read below; locked, it may only be away for now
            else if (!opens(t.dir)) {
                if (t.held) throw new Error(`${t.dir}：${name} 的这个工作区锁着，现在读不到`);
                away.push(t.dir);
            }
        }
        const seen = new Set();
        eachFile(repo, at, [...its.ids, ...stashes(repo, its.refs, its.trees)], (text, file, hash) => {
            const wrong = wrongIn(at ? file.slice(at.length + 1) : file, text);
            if (wrong) throw new Error(`${name} 的 ${file}（在${branchesWith(repo, its.refs, hash, file)}上）${BROKEN}（${wrong}）`);
            hear(text, `${name} 某条分支上的 ${file}`, all, single || ours);
        }, seen);
        for (const [dir, ids] of moved) eachFile(repo, dir, ids, (text, file) => hear(text, `${name} 某条分支上的 ${file}`, all, single || ours), seen);

        // What only old branches name, place by place. The main branch settled it when it had that in the same place of the
        // same file, as the branch left or since, and then put something there that was new to that file. What it never took
        // over, or took off again with nothing new in its place, still counts: that may be to come.
        const said = new Map(); // the number of a content → what it names, and what each place in it names
        const learn = (files) =>
            readAll(repo, new Map(files.filter((f) => f.hash && !said.has(f.hash)).map((f) => [f.hash, f.file])), (text, file, hash) => {
                const hears = (part) => { const found = names(); hear(part, file, found, single || ours); return found; };
                said.set(hash, { ...hears(text), spots: spotsOf(text).map(([way, part]) => [way, hears(part)]).filter(([, found]) => KINDS.some((kind) => found[kind].size)) });
            });
        const has = (f, kind, x) => !!said.get(f.hash)?.[kind].has(x);
        const spots = (f, kind, x) => said.get(f.hash).spots.filter(([, found]) => found[kind].has(x)).map(([way]) => way);
        const theirs = filesAt(repo, at, its.left).filter((f) => !seen.has(f.hash));
        learn(theirs);
        const apart = theirs.flatMap((f) => KINDS.flatMap((kind) => [...said.get(f.hash)[kind].keys()].filter((x) => !all[kind].has(x)).map((x) => ({ ...f, kind, x }))));
        const past = apart.length && !isCut(repo) ? pasts(repo, at, its.trunks, new Set(apart.map((f) => f.file))) : [];
        learn(past.flatMap(({ was }) => [...was].flatMap(([file, list]) => list.map(({ hash }) => ({ hash, file })))));
        const [since, back] = [once((t, id) => sinceLeft(repo, t, id)), once((id) => takesBack(repo, id))];
        const settled = (f) =>
            past.length > 0 &&
            past.every(({ t, was }) => {
                const { kind, x } = f;
                const list = was.get(f.file) || [];
                const last = list.findIndex((v) => has(v, kind, x));
                const gone = list[last - 1]; // the step that let go of it
                // it was never there, or was gone again before the branch left; the whole file went; it says that it takes back
                if (last < 1 || !since(t, f.r.id).has(gone.id) || !gone.hash || back(gone.id)) return false;
                const isNew = (y) => !list.slice(last).some((v) => has(v, kind, y));
                const [wanted, stood] = [spots(f, kind, x), spots(list[last], kind, x)];
                return wanted.length > 0 && wanted.every((way) => stood.includes(way)) && stood.every((way) => said.get(gone.hash).spots.some(([at, found]) => at === way && [...found[kind].keys()].some(isNew)));
            });
        const open = apart.filter((f) => !settled(f));
        for (const [list, into] of [[open, all], [apart, old]]) for (const { file, kind, x } of list) if (!all[kind].has(x) && !into[kind].has(x)) into[kind].set(x, `旧分支上的 ${file}`);
        for (const r of its.left) r.open = new Set(open.filter((f) => f.r === r && (f.kind === 'builds' || known.has(f.x))).map((f) => `${f.kind} ${f.x}`)).size;
        const some = (list) => ((all) => `${all.slice(0, 5).join('、')}${all.length > 5 ? ` 等 ${all.length} 条` : ''}`)([...new Set(list.map((r) => r.name))]);
        const not = [its.shots.n && `工具自己存的快照 ${its.shots.n} 份，在 ${its.shots.at.join('、')} 下`, its.left.length && `改动都并进去了、满 7 天没人动的旧分支 ${some(its.left)}`].filter(Boolean);
        looked.push(`${name}：${n} 个工作区${away.length ? `（另有 ${away.length} 个在这台电脑上打不开，里面没提交的看不到：${away.slice(0, 3).join('、')}）` : ''}，${its.refs.length} 条分支${not.length ? `（不算：${not.join('；')}）` : ''}${its.unsure ? '，没认出哪条是主分支，旧分支也都算' : ''}`);
        kept.push(...new Set([...its.kept.map((r) => `${r.name}（${r.why}）`), ...its.left.filter((r) => r.open).map((r) => `${r.name}（它提到的 ${r.open} 样，主分支没拿，或者只是拿掉、没换上新的）`)]));
    }

    // what the workbench keeps in the library besides: the copies of the notes, the reports' pages, snapshots
    for (const [name, where] of [['backups', '批注的备份'], ['reports', '报告'], ['snapshots', '总览快照和静态页']])
        if (fs.existsSync(path.join(library, name))) walk(path.join(library, name), from(where, (file) => (name === 'backups' ? file.startsWith(`${path.basename(backupDir(data))}/`) : name === 'reports' && both.has(file.split('/')[0]))), { only: (f) => TEXT.test(f) && !(name === 'reports' && /^(unused|used-by)\.json$/.test(f)) });
    const played = shownDays(library).flatMap((e) => e.img || []);
    if (played.length) hear(played.join(' '), '「现在」页的回放');
    // a document that is needed needs what it names, and so on; one in the recycle place is needed when something names it
    const documents = [...Object.entries(assets).filter(([id]) => TEXT.test(id)).map(([id, a]) => [id, a, originalPath(library, id)]), ...bins.filter((b) => isAsset(b.key) && TEXT.test(b.key)).map((b) => [b.key, b.entry, path.join(b.dir, 'files', b.places[0])])];
    const opened = new Set();
    const follow = (into = all) => {
        for (let more = true; more; ) {
            more = false;
            for (const [id, a, file] of documents) if (!opened.has(file) && (into.named.has(id.slice(0, 16)) || (into === all && onPurpose(a)))) opened.add(file), (more = true), hear(read(file), `素材库里的「${a.name}」`, into);
        }
    };
    follow();
    // Last, what somebody put down there by hand. It counts like anything else, and a copy of a project's folder names all
    // that project ever used: so it is known of each what it names (`byHand`), and what is named without them (`sure`).
    const [sure, byHand, been] = [names(all), new Map(), new Set([own])];
    const put = (text, file) => {
        const parts = file.split('/');
        const at = parts.slice(0, parts.length > 2 ? 2 : 1).join('/'); // folders of folders are told apart: one for each copy somebody made
        if (!byHand.has(at)) byHand.set(at, names());
        hear(text, `素材库里的 ${file}`, byHand.get(at));
    };
    for (const name of fs.readdirSync(library).filter((n) => !OURS.test(n) && !PASSED.test(n))) {
        const file = path.join(library, name);
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (stat?.isDirectory()) walk(file, put, { only: (f) => isText(path.join(library, f)), rel: `${name}/` }, been);
        else if (stat?.isFile() && isText(file)) put(read(file), name);
    }
    for (const its of byHand.values()) {
        for (const kind of KINDS) for (const [x, where] of its[kind]) if (!all[kind].has(x)) all[kind].set(x, where);
    }
    follow();
    follow(old);
    return { ...all, sure, old, byHand, looked, kept, made, who: [...new Set([...folders.values(), ...[...repos.values()].map((r) => r.name)])].sort((a, b) => (b === data.config.title) - (a === data.config.title)) };
}
// what the workbench itself keeps right in the library; and what nobody names anything in, wherever it is
const OURS = /^(originals|previews|demos|shells|cleanup|recycle|history|backups|reports|snapshots|(index|idle|used-by)\.json|history\.jsonl)$/;
const PASSED = /^(\.git|node_modules|\.lock.*|.*\.tmp)$/;
// People call a list whatever they like. Pictures, clips, sound, fonts and packed files are not looked into; of anything
// else its beginning says whether it is text.
const SEALED = /\.(png|jpe?g|webp|gif|avif|bmp|ico|tiff?|psd|mp4|webm|mov|mkv|mp3|wav|ogg|m4a|ttf|otf|woff2?|zip|7z|rar|gz|pdf|docx|xlsx|pptx|exe|dll|wasm|glb)$/i;
const isText = (file) => {
    if (SEALED.test(file)) return false;
    const [fd, some] = [fs.openSync(file, 'r'), Buffer.alloc(4096)];
    try {
        const head = some.subarray(0, fs.readSync(fd, some, 0, some.length, 0)).toString('latin1');
        return /^(\xff\xfe|\xfe\xff)/.test(head) || !head.includes('\0');
    } finally {
        fs.closeSync(fd);
    }
};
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
    return !stat ? 0 : stat.isDirectory() ? folderMB(file) * MB : stat.size;
};
// where somebody names it; '' when nobody does
const whereNamed = ({ key, name }, { named, builds, written }) =>
    key.startsWith('demos/') ? builds.get(key.slice(6)) || '' : key.startsWith('snapshots/') ? '' : named.get(path.posix.basename(key).slice(0, 16)) || (isAsset(key) && written.has(bare(bytes(name || ''))) ? '一条以前的批注写在它上面' : '');
function loose(library, use) {
    const { assets } = readIndex(library);
    const has = (d) => fs.existsSync(path.join(library, d));
    const free = (x) => !whereNamed(x, use);
    const out = Object.entries(assets).filter(([id, a]) => free({ key: id, name: a.name })).map(([id, a]) => ({ key: id, kind: a.film || FILM.test(id) ? '短片' : TEXT.test(id) ? '文档' : a.original ? '原图' : '预览图', name: a.name, from: a.from, made: a.made, ...(onPurpose(a) && { stay: true }) }));
    for (const d of buildsOf(library)) if (placesOf(`demos/${d}`).length && free({ key: `demos/${d}` })) out.push({ key: `demos/${d}`, kind: '试玩版', name: d, made: fs.statSync(path.join(library, 'demos', d)).mtime.toISOString() });
    for (const key of strays(library)) if (free({ key })) out.push({ key, kind: '没登记的文件', name: path.posix.basename(key) });
    // a month old: nobody brings notes back from it any more
    if (has('snapshots')) for (const f of fs.readdirSync(path.join(library, 'snapshots'))) if (/^总览-\d{8}-\d{4}\.html$/.test(f)) out.push({ key: `snapshots/${f}`, kind: '总览快照', name: f, since: fs.statSync(path.join(library, 'snapshots', f)).mtimeMs, wait: 30 * 864e5 });
    return out.map((x) => ({ ...x, ...(use.old && whereNamed(x, use.old) && { old: whereNamed(x, use.old) }), bytes: placesOf(x.key).reduce((n, rel) => n + sizeOf(path.join(library, rel)), 0) }));
}
// The last time anything was written down here, whoever did it. `seen` only goes up: whoever looks while the clock is behind
// does not wipe out that it is.
const lastSeen = (library) => {
    const { seen, at, since: from } = readIdle(library);
    const files = ['index.json', 'history.jsonl'].map((f) => fs.statSync(path.join(library, f), { throwIfNoEntry: false })?.mtimeMs);
    // a workbench from before `seen` writes its record without it: then the days things were unused since still tell
    return [seen, at, ...Object.values(from), ...Object.values(readJson(path.join(library, 'reports', 'unused.json'), {})), ...binsIn(library).bins.map((b) => b.at), ...files].reduce((t, x) => (Number.isFinite(x) && x > t ? x : t), 0);
};
// The time to count from: this computer's, but not before what was written down last. `today`: the reader said that the
// clock is right, so what is written down for later was a mistake.
const latest = (library, now, today) => (today ? now : Math.max(now, lastSeen(library)));
// since when, as far as anybody looked; what is needed again is struck off, and starts over
const since = (library, use, now, today) =>
    locked(library, () => {
        const idle = readIdle(library);
        const start = latest(library, now, today);
        const all = loose(library, use).map((x) => ({ wait: WEEK, ...x, since: x.since ?? Math.min(idle.since[x.key] ?? start, start) }));
        const first = Math.min(idle.first ?? start, start);
        writeIdle(library, { at: now, seen: start, first, since: Object.fromEntries(all.filter((x) => x.kind !== '总览快照').map((x) => [x.key, x.since])) });
        return { all, first };
    });
// one step, with everybody else kept out: this project's own commands, and everybody who takes from the library
const step = (data, work) => data.one(() => locked(data.library, work));
const reportFiles = (data, now, today) => unused(data, { now: latest(data.library, now, today) }).map(({ key, bytes: n, since: s }) => ({ key: `reports/${key}`, kind: '报告的图和短片', name: `${key.split('/')[0]} · ${key.split('/')[1]}`, bytes: n, since: s, wait: WEEK }));
// Before anything is listed or moved: no folder leads out of the library, the index holds nothing strange, and whatever was
// stopped half-way is in one place again
const tidy = (data) => (noLinks(data.library), soundIndex(data.library), settle(data.library));
// why something was not moved, for somebody who does not read error codes
const because = (err) => (/^(EPERM|EBUSY|EACCES|ENOTEMPTY)$/.test(err.code) ? '有程序正开着它' : err.code || err.message);
// `back`: with `stays`, what could not go because its place is taken; `stuck`: could not be moved, and `why`
const home = (library, bins) => {
    const came = bins.length ? bringBack(library, bins) : new Map();
    const all = bins.map((b) => ({ ...b, ...came.get(b.code) }));
    return { back: all.filter((b) => b.left).map(({ left, ...b }) => ({ ...b, stays: left })), stuck: all.filter((b) => !b.left).map((b) => ({ ...b, why: because(b.err) })) };
};
// what lies in the recycle place and is named again goes back by itself
const takeUp = (data, use) => {
    const { library } = data;
    const [files, index] = [usedFiles(data), readIndex(library)];
    const asked = (b) => (b.key.startsWith('reports/') ? files.has(b.key.slice(8)) && '一份报告' : whereNamed(b, use));
    return home(library, binsIn(library).bins.filter((b) => !inPlace(library, b, index)).map((b) => ({ ...b, where: asked(b) })).filter((b) => b.where));
};
// Once a day while the project is read anyway, so that a list can say how long. What it cannot read is said when somebody cleans up.
export function noteIdle(data, now = Date.now()) {
    if (Math.abs(now - (readIdle(data.library).at || 0)) < 20 * 36e5) return [];
    try {
        step(data, () => tidy(data));
        const use = inUse(data, { now });
        const { back } = step(data, () => takeUp(data, use));
        since(data.library, use, now);
        return back;
    } catch {
        return [];
    }
}

// ---- the list ----
const listFile = (library, n, ext = 'json') => path.join(library, 'cleanup', `${n}.${ext}`);
export function listUnused(data, { now = Date.now(), today } = {}) {
    const { library } = data;
    if (today) rightDay(today, now);
    const slow = lastSeen(library);
    const wrong = step(data, () => tidy(data));
    const use = inUse(data, { now });
    const { back, stuck } = step(data, () => takeUp(data, use));
    wrong.push(...stuck.map((b) => `${b.code}：${b.name}，又有人在用（${b.where}），没放回去：${b.why}`));
    const { all, first } = since(library, use, now, today);
    // What nothing asks for but files somebody put into the library by hand. Whether those are still good for anything, only a person knows
    const held = use.byHand.size ? loose(library, use.sure).filter((x) => !x.stay && whereNamed(x, use)) : [];
    const holds = [...use.byHand].map(([at, its]) => ({ at, n: held.filter((x) => whereNamed(x, its)).length })).filter((h) => h.n).sort((a, b) => b.n - a.n);
    const names = new Map(Object.entries(readJson(path.join(data.home || data.root, 'notes.json'), {}).reports || {}).map(([id, r]) => [id, r.name || id]));
    const items = [...all, ...reportFiles(data, now, today).map((x) => ({ ...x, name: x.name.replace(/^[^ ]+/, (id) => names.get(id) || id) }))].sort((a, b) => b.bytes - a.bytes);
    for (const x of items) x.left = x.from ? fs.existsSync(x.from) : undefined; // is what it was taken from still there
    const go = groups(items.filter((x) => !x.stay && now - x.since >= x.wait)).flatMap(([, list]) => list); // numbered as the page has them, for somebody to say which may go
    const out = { at: now, first, late: !today && behind(now, Math.max(slow, use.made)), looked: use.looked, kept: use.kept, back, wrong, odd: unsigned(library), held, holds, who: use.who, go: go.map((x, i) => ({ n: i + 1, ...x })), soon: items.filter((x) => !x.stay && now - x.since < x.wait), stay: items.filter((x) => x.stay), ...inRecycle(library, now) };
    if (!items.length && !out.bins.length && !held.length) return out;
    // the same number is the same things under the same numbers, unused since the same day
    out.number = crypto.createHash('sha256').update((out.go.length ? out.go : [...items, ...out.bins]).map((x) => `${x.n} ${x.key} ${x.since} ${x.bytes}`).join('\n')).digest('hex').slice(0, 6);
    fs.mkdirSync(path.join(library, 'cleanup'), { recursive: true });
    writeJson(listFile(library, out.number), { number: out.number, numbered: true, at: now, project: data.config.title, looked: out.looked, items: out.go.map(({ left, wait, ...x }) => x) });
    writeText((out.page = listFile(library, out.number, 'html')), pageOf(data, out));
    return out;
}
// what lies in the recycle place, and how long it still has to before it may be deleted
export function inRecycle(library, now = Date.now()) {
    const { bins, odd } = binsIn(library);
    const index = readIndex(library);
    return { bins: bins.map((b) => ({ ...b, days: Math.max(0, Math.ceil((b.at + REST - now) / 864e5)), twice: inPlace(library, b, index), left: b.from ? fs.existsSync(b.from) : undefined })), unread: odd };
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

// ---- what the reader said may go ----
const ALONE = '用户说没有，跑 wb clean --alone 再来';
const noStrangers = (library, { who }) => { const odd = unsigned(library); if (odd.n) throw new Error(`${strangers(odd, who)}。\n什么也没动。先问用户，${ALONE}`); return odd; };
// How long a thing has lain there is worked out by this computer's clock, and nothing here can tell for certain that it is
// wrong. So the day is asked of the reader before anything is deleted, and before anything is moved by a clock that is seen
// to be behind: something here, or a commit of anybody's, is from a later day.
export const dayHere = (now = Date.now()) => new Date(now).toLocaleDateString('sv');
const behind = (now, seen) => seen - now > 864e5 && `这台电脑说今天是 ${dayHere(now)}，可是最近一次记录（素材库里的，或者 git 里的提交）写在 ${dayHere(seen)}：时钟多半慢了`;
function rightDay(said, now) {
    const day = Date.parse(said);
    if (!/^\d{4}-\d\d-\d\d$/.test(said) || Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== said) throw new Error('--today 后面写用户说的今天的日期，年-月-日，像 2026-01-31。什么也没动');
    const off = Math.round(Math.abs(Date.parse(dayHere(now)) - day) / 864e5);
    if (off > 1) throw new Error(`用户说今天是 ${said}，这台电脑以为是 ${dayHere(now)}，差 ${off} 天。放了多久是照电脑的时钟算的，现在算不准：先把电脑的时钟调对，再来。什么也没动`); // one day: it may be past midnight where only one of the two is
}
// Into the recycle place with what the reader named off that list, by its numbers there. Everything is looked at anew, with
// everybody else kept out: what has been taken up since stays, and so does whatever else is on the list.
export function moveOut(data, number, which, { now = Date.now(), today } = {}) {
    const { library } = data;
    if (today) rightDay(today, now);
    const list = /^[0-9a-f]{6}$/.test(number) && readJson(listFile(library, number), null);
    if (!list) throw new Error(`没有「${number}」这份清单。先跑 wb clean 列一份，给用户看过，再拿那个清单号来。什么也没动`);
    if (!list.numbered) throw new Error(`清单 ${number} 是旧版的工作台列的。再跑一次 wb clean，用新的清单号和编号。什么也没动`);
    const strange = which.filter((n) => !list.items.some((x) => String(x.n) === n));
    if (strange.length) throw new Error(`清单 ${number} 上没有：${strange.join('、')}。什么也没动`);
    const onTime = (seen) => { const late = !today && behind(now, seen); if (late) throw new Error(`${late}。照它记下放进回收处的日子，以后会提早删。先把时钟调对；时钟没有错，就问用户今天几号，加上 --today <年-月-日> 再来。什么也没动`); };
    onTime(Math.max(lastSeen(library), list.at || 0));
    return step(data, () => {
        tidy(data);
        const use = inUse(data, { now });
        onTime(use.made);
        const odd = noStrangers(library, use);
        const still = new Map([...since(library, use, now, today).all, ...reportFiles(data, now, today)].map((x) => [x.key, x]));
        const lying = new Map(binsIn(library).bins.map((b) => [b.key, b.code]));
        const kept = (x) => {
            const is = still.get(x.key);
            if (!is && lying.has(x.key)) return `已经在回收处了，编号 ${lying.get(x.key)}`;
            if (!is) return placesOf(x.key).some((rel) => fs.existsSync(path.join(library, rel))) ? `列完以后又有人用上了：${whereNamed(x, use) || '一份报告'}` : '已经不在原处了';
            if (is.stay) return '后来特意留下了';
            if (is.since !== x.since || now - is.since < is.wait) return '列完以后有人用过，或者又收过一次';
            return odd.loose.includes(x.key) ? `${x.kind === '试玩版' ? '不是用 wb demo 收进来的' : '素材库的索引里没有它'}，看不出是谁的。先问用户还有没有别的项目在用这个素材库，${ALONE}` : '';
        };
        const asked = list.items.filter((x) => which.includes(String(x.n))).map((x) => ({ ...x, why: kept(x) }));
        const got = putAway(library, asked.filter((x) => !x.why).map(({ n, why, ...x }) => ({ ...x, old: still.get(x.key).old, project: data.config.title, code: `${number}-${n}` })), now);
        const stuck = new Map(got.left.map(({ code, err }) => [code, `没挪动：${because(err)}`]));
        since(library, use, now, today);
        return { gone: got.gone, left: asked.map((x) => ({ ...x, why: x.why || stuck.get(`${number}-${x.n}`) })).filter((x) => x.why) };
    });
}
const named = (library, codes) => {
    const { bins } = binsIn(library);
    const strange = codes.filter((c) => !bins.some((b) => b.code === c));
    if (strange.length) throw new Error(`回收处没有：${strange.join('、')}。有哪些看 wb clean --back。什么也没动`);
    return bins.filter((b) => codes.includes(b.code));
};
// Back to where they were. It asks for nothing else to be readable: this is the way out when something was a mistake.
export function comeBack(data, codes) {
    return step(data, () => {
        const { library } = data;
        tidy(data);
        const all = binsIn(library).bins;
        const { back, stuck } = home(library, named(library, codes.flatMap((c) => { const list = all.filter((b) => b.code.startsWith(`${c}-`)).map((b) => b.code); return list.length ? list : [c]; })));
        return { back, left: stuck.map((b) => ({ ...b, why: `没放回：${b.why}` })) };
    });
}
// what is about to be deleted, as it lies there: to be shown to the reader, with the day it was put there
export const toDelete = (library, codes, now = Date.now()) => (named(library, codes), inRecycle(library, now).bins.filter((b) => codes.includes(b.code)));
// Deleted for good, one by one as named, and only what has lain there long enough and nobody asks for. `today`: the day, as
// the reader says it
export function deleteOut(data, codes, { now = Date.now(), today } = {}) {
    rightDay(today, now);
    return step(data, () => {
        const { library } = data;
        tidy(data);
        named(library, codes);
        const use = inUse(data, { now });
        const { back, stuck } = takeUp(data, use); // whoever names one of them again has it back, and keeps it
        noStrangers(library, use);
        const asked = (list, why) => list.filter((b) => codes.includes(b.code)).map((b) => ({ ...b, why: why(b) }));
        const [gone, left] = [[], [...asked(back, (b) => `又有人在用了，放回原处了：${b.where}`), ...asked(stuck, (b) => `又有人在用了（${b.where}），要放回原处，没放成：${b.why}`)]];
        for (const bin of binsIn(library).bins.filter((b) => codes.includes(b.code) && !left.some((x) => x.code === b.code))) {
            const days = Math.ceil((bin.at + REST - now) / 864e5);
            if (days > 0) left.push({ ...bin, why: `还要再放 ${days} 天才能删` });
            else try {
                deleteBin(library, bin, now);
                gone.push(bin);
            } catch (err) {
                left.push({ ...bin, why: `没删：${because(err)}` });
            }
        }
        return { gone, left };
    });
}

// ---- how much room there is ----
const gb = (n) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n >= MB ? `${(n / MB).toFixed(n < 100 * MB ? 1 : 0)} MB` : `${Math.ceil(n / 1024)} KB`);
// said early, while there still is some: `say` is empty as long as there is enough
export function room(data) {
    const used = libraryMB(data.library) * MB;
    const apart = folderMB(recyclePath(data.library)) * MB;
    const limit = (data.config.limitMB || 0) * MB;
    let free;
    try {
        const s = fs.statfsSync(data.library);
        free = s.bavail * s.bsize;
    } catch {}
    const say = [limit && used >= limit * 0.85 && `素材库用了 ${gb(used)}，上限是 ${gb(limit)}，到了上限新的就收不进来`, free !== undefined && free < (data.config.freeGB ?? 5) * 2 ** 30 && `放素材库的硬盘只剩 ${gb(free)}${apart >= MB ? `，回收处里还占着 ${gb(apart)}` : ''}`].filter(Boolean).join('；');
    return { used, apart, limit, free, say };
}

// ---- the list as a page: opened from the disk, beside the pictures it shows ----
const safe = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const day = (ms) => new Date(ms).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
export const howLong = (x, { at, first }) => (x.kind === '总览快照' ? `${day(x.since)}存的` : x.since === first ? `从第一次查（${day(first)}）起就没人用，更早的没有记录` : `从${day(x.since)}起没人用，${Math.floor((at - x.since) / 864e5)} 天`);
export const howSoon = (b, who = '用户') => (b.twice ? '后来又收进来过，这一份是多出来的' : `${new Date(b.at).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })}放进来的`) + (b.days ? `，再过 ${b.days} 天才能删` : `，放满 30 天了，${who}点头才删，删了找不回来`);
// the folder it was taken from, as much of it as tells what it is
export const whence = (x) => (x.from ? `来自 ${x.from.split('/').slice(-3, -1).join('/')}` : '');
export const LAST = '原来的文件已经没有了，这是最后一份';
export const stillIn = (x) => (x.old ? `${x.code ? '放进来那天，' : ''}只有${x.old} 还提到它` : ''); // `code`: in the recycle place, where nobody looks again what is still named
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
        const files = placesOf(x.key).map((rel) => (x.dir ? path.join(x.dir, 'files', rel) : path.join(library, rel)));
        if (x.kind === '短片') return `<video src="${url(files[0])}" preload="metadata" muted controls></video>`;
        const f = files.reverse().find((y) => /\.(png|jpe?g|webp|gif)$/i.test(y) && fs.existsSync(y));
        return f ? `<img src="${url(f)}" loading="lazy" alt="">` : `<span>${safe(x.kind)}</span>`;
    };
    const card = (x) => `<li>${seen(x)}<b>${x.code ? `${x.code} ` : x.n ? `${x.n}. ` : ''}${safe(x.name)}</b><small>${gb(x.bytes)}，${safe(x.code ? howSoon(x, '你') : howLong(x, out))}</small>${x.from ? `<small>${safe(whence(x))}</small>` : ''}${x.old ? `<small>${safe(stillIn(x))}</small>` : ''}${x.left === false ? `<small class="only">${LAST}</small>` : ''}</li>`;
    const part = (title, about, list) => (list.length ? `<section><h2>${title}：${list.length} 样，${total(list)}</h2><p>${about}</p>${groups(list).map(([kind, l]) => `<h3>${safe(kind)} ${l.length} 样，${total(l)}</h3><ul>${l.map(card).join('')}</ul>`).join('')}</section>` : '');
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>没人用的素材 ${out.number}</title><style>
:root{color-scheme:light dark}body{font:15px/1.6 system-ui,sans-serif;max-width:1200px;margin:0 auto;padding:24px}h1{font-size:24px}h2{font-size:19px;margin:32px 0 4px}h3{font-size:15px;margin:20px 0 8px}
ul{list-style:none;margin:0;padding:0;display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(170px,1fr))}li{display:flex;flex-direction:column;gap:2px;border:1px solid #8884;border-radius:8px;padding:8px;overflow-wrap:anywhere}
img,video{width:100%;height:130px;object-fit:contain;background:#8882;border-radius:4px}li>span{display:grid;place-items:center;height:130px;background:#8882;border-radius:4px}small{opacity:.8}.only,.ask{color:#b45309;opacity:1}b{font-weight:600}</style></head><body>
<h1>没人用的素材</h1><p>${safe(data.config.title)}，${new Date(out.at).toLocaleString('zh-CN')} 列的，清单号 ${out.number}。在卡片、版本、报告、批注里都没找到它们。</p>
<p><b>列在这里的都还没动。</b>哪几个可以清，把编号一个一个告诉 agent（比如 1、4、7）。清了先放进回收处，30 天里随时能放回来；满 30 天，你再点一次头才真的删，真删了就找不回来。</p>
${out.late ? `<p class="ask"><b>先说一件事：</b>${safe(out.late)}，下面写的日子和天数不一定对。</p>` : ''}
${out.odd.n ? `<p class="ask"><b>先说一件事：</b>${safe(strangers(out.odd, out.who))}。告诉 agent 一声，说清楚以前一样也不清。</p>` : ''}
${out.holds.length ? `<p>${safe(byHand(out, '你'))}。</p>` : ''}
${part('没人用满 7 天的', '总览快照是满 30 天的。', out.go)}${part('没人用，还不到日子的', '刚换下来的，过几天再看。', out.soon)}${part('留底的', '特意留下的，或者是以前收的、看不出是不是特意留的原件。', out.stay)}${part('回收处', '清过、还没真删的。要哪个，把它前面的回收编号告诉 agent，就放回原处。', out.bins)}
</body></html>
`;
}
