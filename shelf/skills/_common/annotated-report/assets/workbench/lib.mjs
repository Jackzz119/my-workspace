// lib.mjs — shared by the workbench server and its command: the project's data folder and the asset library.
// The data folder (small JSON files, in the project's git) says what there is; the library (outside git) holds the
// pictures, clips and documents it points at, by content, so they outlive the files they were taken from.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { subject } from './text.js';
import { inkOf } from './pasted.js';
import { badReports, joinReports, markLost } from './editions.mjs';
import { loose } from './merge.mjs';
import { settingsIn } from './shape.mjs';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const NONE = '没有记录';
export const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.jsonl': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.py': 'text/plain; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
    '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.webm': 'video/webm'
};
// browser files as one plain script, for a page that stands alone: no import, no export
export const asScript = (...files) => files.map((f) => fs.readFileSync(path.join(HERE, f), 'utf8').replace(/^import .*$/gm, '').replace(/^export (?=const|function|async)/gm, '')).join('\n');
// what such a page needs of pasted.js; whatever else is in there keeps its names to itself
export const listWriter = () => `const writeList=(()=>{${asScript('pasted.js')}\nreturn writeList})();\n`;
export const PICTURE = /\.(png|jpe?g|webp|gif)$/i;
export const FILM = /\.(webm|mp4)$/i;
const TEXT = /\.(md|txt|json|jsonl|csv|py|mjs)$/i;
// a document holding one of these is refused: the library is shown on a page
const SECRET = /[\w.+-]{1,64}@[\w-]{1,63}\.[a-z]{2,}|\b(sk-[\w-]{16,}|r8_\w{16,}|gh[pousr]_\w{20,}|AKIA\w{12,}|AIza[\w-]{30,})/i;

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Windows says no for a moment when somebody else has the file open, or keeps a file that was just deleted in its folder
// while somebody looks at it: ask again for up to a second
export const patient = (work) => {
    for (let i = 0; ; i++)
        try {
            return work();
        } catch (err) {
            if (process.platform !== 'win32' || !/^(EPERM|EACCES|EBUSY|ENOTEMPTY)$/.test(err.code) || i > 40) throw err;
            sleep(25);
        }
};
// Takes away a file, a link (never what it leads to) or a folder with everything in it. Never with rmSync: in Node 24 on
// Windows that ends the whole process, without a word, when what it should delete is in use and its path is not plain ASCII.
export const remove = (at) => {
    try {
        const folder = fs.lstatSync(at).isDirectory();
        if (folder) for (const name of fs.readdirSync(at)) remove(path.join(at, name));
        patient(() => (folder ? fs.rmdirSync(at) : fs.unlinkSync(at)));
    } catch (err) {
        if (err.code !== 'ENOENT') throw err; // gone already, or somebody else was quicker
    }
};
export const readJson = (file, fallback) => {
    try {
        return JSON.parse(patient(() => fs.readFileSync(file, 'utf8')));
    } catch (err) {
        if (fallback === undefined || (err instanceof SyntaxError && fs.existsSync(file))) throw new Error(`${file}：${err.message}`);
        return fallback;
    }
};
// written beside the old file and swapped in, so a reader never sees half of it; unchanged content is not rewritten
const asText = (value) => JSON.stringify(value, null, 1) + '\n';
// on the disk before it takes the old one's name: a power cut leaves the old file or the new one, never an empty one
export const settled = (file) => {
    const fd = fs.openSync(file, 'r+');
    try {
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
};
export const writeText = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, text);
    settled(temp);
    patient(() => fs.renameSync(temp, file));
};
// what went wrong, for somebody who does not read error codes
export const full = (err) => /^(ENOSPC|EDQUOT)$/.test(err?.code);
export const writeJson = (file, value) => {
    const text = asText(value);
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
    writeText(file, text);
    return true;
};
// One writer at a time for the files several commands, and the open workbench, may change at once. A lock is a folder that
// says whose it is: the process, and a word of its own that no other lock ever has. How long it has been held says nothing;
// it is taken over only when its process is gone. (One that says nothing is an older version's: after two minutes.)
const held = new Map(); // lock → its word
const gone = ({ pid, at }) => {
    if (pid === process.pid) return true; // ours are in `held`, and never get here: an earlier process had this number
    if (at < Date.now() - os.uptime() * 1000 - 60e3) return true; // from before this machine was last started
    try {
        process.kill(pid, 0);
        return false;
    } catch (err) {
        return err.code === 'ESRCH';
    }
};
const owner = (lock) => {
    try {
        return JSON.parse(fs.readFileSync(path.join(lock, 'owner'), 'utf8'));
    } catch {
        const at = fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs;
        return at ? { word: `none-${Math.round(at)}`, at } : null;
    }
};
const dead = (who) => (who.pid ? gone(who) : Date.now() - who.at > 120e3);
const word = () => crypto.randomBytes(8).toString('hex');
// What stands beside a lock for a moment. The process is in its name: one that is ended there may not have signed it yet.
const beside = (lock, what) => `${lock}-${what}-${process.pid}-${word()}`;
const maker = (dir) => {
    const pid = +/-(?:new|old|sign)-(\d+)-\w+$/.exec(dir)?.[1];
    const who = owner(dir);
    return who && pid ? { ...who, pid } : who;
};
const sign = (own) => JSON.stringify({ pid: process.pid, word: own, at: Date.now() });
// Takes a lock or a sign away in one step, under a name nobody looks for, and only then deletes it. Deleted where it stands,
// it would be an empty folder for a moment: another's sign could be put in its place, or it would say nothing if we died there.
const takeOff = (dir) => {
    const old = beside(dir, 'old');
    try {
        patient(() => fs.renameSync(dir, old));
    } catch (err) {
        if (err.code === 'ENOENT') return;
        throw err;
    }
    remove(old);
};
// Clears the lock of a process that is gone. Only one may: whoever first puts up a sign with the dead lock's word on it, in
// one step, already signed. Then it looks again whether that lock still is the one there. Nobody but the holder of the sign
// takes that lock away, so between looking and clearing nothing can come in its place. One that dies with its sign up is
// followed by whoever puts up a sign with that one's word.
const clear = (lock, was, on = was.word) => {
    const turn = `${lock}-clear-${on}`;
    const own = word();
    const mine = beside(lock, 'sign');
    fs.mkdirSync(mine);
    fs.writeFileSync(path.join(mine, 'owner'), sign(own));
    try {
        fs.renameSync(mine, turn); // a folder with something in it is never written over
    } catch {
        remove(mine);
        const other = owner(turn);
        if (other?.pid && gone(other)) clear(lock, was, other.word) && takeOff(turn);
        return false;
    }
    try {
        if (owner(lock)?.word === was.word) takeOff(lock);
        return true;
    } finally {
        takeOff(turn);
    }
};
// One try: true when it is ours now. It is made beside its place, already signed, and put there in one step: one that dies
// half-way, or finds no room to sign, leaves nothing in the way of the others.
const grab = (lock) => {
    const own = word();
    const mine = beside(lock, 'new');
    try {
        if (!fs.existsSync(lock)) {
            fs.mkdirSync(mine);
            fs.writeFileSync(path.join(mine, 'owner'), sign(own));
            fs.renameSync(mine, lock); // a folder with something in it is never written over
            held.set(lock, own);
            litter(lock);
            return true;
        }
    } catch (err) {
        remove(mine);
        if (!/^(EEXIST|ENOTEMPTY|EPERM|EACCES|ENOENT)$/.test(err.code)) throw err;
    }
    const who = owner(lock);
    if (who && dead(who)) clear(lock, who);
    return false;
};
// What those that died half-way left beside it. Only the sign on a lock that is still there stays: whoever clears that lock
// follows it, and takes both away.
const litter = (lock, ended) => {
    const name = path.basename(lock);
    for (const f of fs.readdirSync(path.dirname(lock)).filter((x) => x.startsWith(`${name}-`))) {
        const left = path.join(path.dirname(lock), f);
        const who = maker(left);
        if (!who || !(who.pid === ended || dead(who)) || f === `${name}-clear-${owner(lock)?.word}`) continue;
        try {
            remove(left);
        } catch {} // in nobody's way; the next one tries again
    }
};
const drop = (lock) => {
    if (owner(lock)?.word === held.get(lock)) takeOff(lock);
    held.delete(lock);
};
process.on('exit', () => [...held.keys()].forEach(drop));
// The one case nothing here can tell: its process is gone and another program has got the number since. A person can.
const byHand = (lock) => {
    const pid = owner(lock)?.pid;
    const look = process.platform === 'win32' ? `tasklist /fi "PID eq ${pid}"` : `ps -p ${pid} -o command=`;
    return pid ? `\n再跑还是这样，就看一眼它是谁：${look}\n是 wb.mjs，就等它写完。不是，说明锁是以前留下的，删掉这个文件夹再来：${lock}` : `\n锁在这里：${lock}`;
};
const late = (lock) => Object.assign(new Error(`等了很久，别的命令（进程 ${owner(lock)?.pid || '不知道'}）还没写完，这次什么也没写。${byHand(lock)}`), { busy: true });
export const locked = (dir, work) => {
    const lock = path.join(dir, '.lock');
    if (held.has(lock)) return work(); // held already, further up
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; !grab(lock); i++) {
        if (i > 600) throw late(lock);
        sleep(i < 20 ? 25 : 100);
    }
    try {
        return work();
    } finally {
        drop(lock);
    }
};
// The same for the open workbench, which has others to answer while it waits
export const soon = async (dir, work) => {
    const lock = path.join(dir, '.lock');
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; !grab(lock); i++) {
        if (i > 150) throw late(lock);
        await new Promise((ok) => setTimeout(ok, i < 20 ? 25 : 100));
    }
    try {
        return work();
    } finally {
        drop(lock);
    }
};
// What a process that was ended in the middle of a write has left in a folder: half a file beside the whole one, and its
// lock. Windows ends every process like that when it is told to stop; it cannot finish first, as it does elsewhere.
export const sweep = (dir, pid) => {
    if (!fs.existsSync(dir)) return;
    const lock = path.join(dir, '.lock');
    if (owner(lock)?.pid === pid) locked(dir, () => {}); // taking it clears the dead one's
    litter(lock, pid);
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(`.${pid}.tmp`))) remove(path.join(dir, f));
};

// ---- one place for what the reader wrote ----
// A project's worktrees each have a copy of the cards, which is right: a card belongs to its branch. The reader's notes and
// choices, and what was read for the overview, are in no branch, so they are in one folder: the one the workbench was
// opened in. It is remembered in the repository's own settings, which all its worktrees share, or typed into local.json.
const git = (root, ...a) => {
    try {
        return execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
        return '';
    }
};
const tracked = (root) => !!git(root, 'ls-files', '--', 'workbench.json'); // only a folder that is in the repository can be in several worktrees
const homeKey = (root) => `workbench.${git(root, 'rev-parse', '--show-prefix').replace(/\/$/, '')}.home`;
export const samePlace = (a, b) => {
    const real = (p) => {
        const r = fs.realpathSync.native(p);
        return process.platform === 'win32' ? r.toLowerCase() : r;
    };
    return fs.existsSync(a) && fs.existsSync(b) && real(a) === real(b);
};
export function homeOf(root) {
    const said = readJson(path.join(root, 'local.json'), {}).home;
    const home = said ? path.resolve(root, said) : tracked(root) ? git(root, 'config', '--get', homeKey(root)) : '';
    if (!home || samePlace(home, root)) return null;
    if (!fs.existsSync(path.join(home, 'workbench.json'))) throw new Error(`用户的批注记在 ${home}，那个文件夹现在没有了。什么也没做。\n在要接着用的工作区里跑 wb home --here，再用 wb restore 从备份找回批注`);
    return home;
}
export const setHome = (root) => tracked(root) && (git(root, 'config', '--local', homeKey(root), path.resolve(root)), true);
// notes in another worktree that this one does not know of
export const elsewhere = (root) => {
    if (!tracked(root)) return [];
    const rest = git(root, 'rev-parse', '--show-prefix');
    return git(root, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => path.join(l.slice(9), rest)).filter((d) => !samePlace(d, root) && fs.existsSync(path.join(d, 'notes.json')));
};

export function openData(dir) {
    const root = path.resolve(dir);
    const wrong = [];
    const config = settingsIn(readJson(path.join(root, 'workbench.json')), wrong);
    if (!config?.library) throw new Error(`${path.join(root, 'workbench.json')}：没写 library，不知道素材库放在哪个文件夹`);
    const project = path.resolve(root, config.project || '../..');
    const at = (p) => path.resolve(project, p);
    const library = at(config.library);
    const cardFile = (id) => path.join(root, 'cards', `${id}.json`);
    const cards = () =>
        fs.existsSync(path.join(root, 'cards'))
            ? fs.readdirSync(path.join(root, 'cards')).filter((f) => f.endsWith('.json')).sort().map((f) => readJson(path.join(root, 'cards', f)))
            : [];
    const findCard = (name) => {
        const card = cards().find((c) => c.id === name || c.name === name);
        if (!card) throw new Error(`没有「${name}」这张卡。现有：${cards().map((c) => c.name).join('、') || '一张也没有'}`);
        return card;
    };
    // wrong: what in the settings could not be used, for the page and `check` to say
    return { root, config, wrong: wrong.map((w) => `workbench.json：${w}`), project, at, library, cards, cardFile, findCard, auto: (f) => path.join(root, 'auto', f), one: (work) => locked(path.join(root, 'auto'), work), soon: (work) => soon(path.join(root, 'auto'), work) };
}

// ---- library ----
const indexFile = (library) => path.join(library, 'index.json');
export const writeIndex = (library, index) => writeJson(indexFile(library), index);
export const readIndex = (library) => readJson(indexFile(library), { assets: {}, paths: {} });
export const originalPath = (library, id) => path.join(library, 'originals', id.slice(0, 2), id);
export const previewPath = (library, id) => path.join(library, 'previews', id.slice(0, 2), `${id.replace(/\.\w+$/, '')}.webp`);

// A clip is not made smaller, so the library holds it whole. Always a copy, never a second name for the same file on disk:
// clips are recorded over and over into one file, and what a card holds of it would change with every recording.
const stampOf = (stat) => `${stat.size}-${Math.round(stat.mtimeMs)}`;
const clipId = (key, stat) => crypto.createHash('sha256').update(`${key}|${stampOf(stat)}`).digest('hex').slice(0, 16) + path.extname(key).toLowerCase();
const copyIn = (library, file, to, was) => {
    const half = path.join(library, 'originals', 'half.tmp'); // the library is locked, so there is one at a time; what a stopped one left is written over
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try {
        fs.copyFileSync(file, half, fs.constants.COPYFILE_FICLONE);
        const now = fs.statSync(file);
        if (now.size !== was.size || now.mtimeMs !== was.mtimeMs || fs.statSync(half).size !== was.size) throw new Error('它还在录，录完再收');
        patient(() => fs.renameSync(half, to));
    } finally {
        remove(half);
    }
};
// What an older version took in is still such a second name. It becomes a copy here, a few seconds' worth at each look. One
// that was recorded over before this is not what was taken in any more: that is written down, for `check` to say.
export function ownClips(library) {
    const problems = [];
    const waits = ([, a]) => a.film && !a.own;
    if (!Object.entries(readIndex(library).assets).some(waits)) return problems;
    locked(library, () => {
        const index = readIndex(library);
        const end = Date.now() + 5e3;
        for (const [id, a] of Object.entries(index.assets).filter(waits)) {
            const at = originalPath(library, id);
            const stat = fs.statSync(at, { throwIfNoEntry: false });
            if (!stat) continue;
            const shared = stat.nlink > 1;
            try {
                if (shared) copyIn(library, at, at, stat);
            } catch (err) {
                problems.push(`素材库里的短片「${a.name}」和原文件还是同一份，没拷成（${err.code || err.message}）：原文件重录，留着的也会跟着变`);
                break;
            }
            if (stat.size !== a.bytes || (shared && clipId(a.from, stat) !== id)) a.changed = new Date(stat.mtimeMs).toISOString();
            a.own = true;
            if (Date.now() > end) break;
        }
        writeJson(indexFile(library), index);
    });
    return problems;
}

export function folderMB(at) {
    let bytes = 0;
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p);
            else bytes += fs.statSync(p, { throwIfNoEntry: false })?.size ?? 0;
        }
    };
    if (fs.existsSync(at)) walk(at);
    return bytes / 2 ** 20;
}
// What was put into the recycle place (recycle.mjs) is on the disk still, and no longer counts against what the library may hold
export const recyclePath = (library) => path.join(library, 'recycle');
export const libraryMB = (library) => folderMB(library) - folderMB(recyclePath(library));

// what nothing pointed at when it was last looked at, and since when (use.mjs). One that cannot be read says nothing yet
const idleFile = (library) => path.join(library, 'idle.json');
export const readIdle = (library) => {
    try {
        return { since: {}, ...readJson(idleFile(library), {}) };
    } catch {
        return { since: {} };
    }
};
export const writeIdle = (library, idle) => writeJson(idleFile(library), idle);

// A file that was found in somebody's folder, opened. `file` is its real place: when it was found there was no link on the way.
// One may have been put there since, to something nobody meant to show. So what was opened is compared with what stands at
// that place, and everything is read from what was opened, wherever the name leads by then.
export function openFound(file) {
    const fd = fs.openSync(file, 'r');
    const plain = (p) => (process.platform === 'linux' ? p : p.normalize('NFC').toLowerCase());
    const real = () => fs.realpathSync.native(file);
    const straight = () => plain(real()) === plain(path.resolve(file));
    try {
        const got = fs.fstatSync(fd, { bigint: true });
        const same = (s) => s.isFile() && s.ino === got.ino && s.dev === got.dev; // of a link it says that it is a link
        if (straight() && same(fs.lstatSync(file, { bigint: true })) && straight()) return fd;
        throw new Error(`它是个链接，或者在链接进去的文件夹里。要收，就写它真正的位置：${real()}`);
    } catch (err) {
        fs.closeSync(fd);
        throw err;
    }
}
const readFound = (file) => {
    const fd = openFound(file);
    try {
        return fs.readFileSync(fd);
    } finally {
        fs.closeSync(fd);
    }
};
// By its first bytes, whatever it is called: png, jpg, gif, webp
const isDrawn = (b) => /^(\x89PNG|\xff\xd8\xff|GIF8|RIFF[^]{4}WEBP)/.test(b.subarray(0, 12).toString('latin1'));

// Takes files into the library: [{ file, original, name, long, stay, found }], long being the longer side of the preview. Returns their ids in the same order (null: not there or
// refused, with the reason in `problems`). original: false keeps only a preview, for pictures nobody may need at full
// size. stay: put away on purpose, and never offered for deletion. A file seen before, unchanged, is not read again.
// found: nobody named it to be taken in, it lay in a folder or a register speaks of it. Then it is taken through no link.
// by: says which project takes it, as that signed in (use.mjs). Without a word on it, it came from somebody nobody knows of.
export function keep(library, wants, { limitMB = Infinity, by: whose = () => undefined } = {}) {
    const problems = [];
    let hold = ''; // a folder for as long as this takes
    const takeAll = () => {
        const by = whose();
        const index = readIndex(library);
        const previews = [];
        let room = null;
        const out = wants.map(({ file, original = true, name, long, stay, found }) => {
            const stat = fs.statSync(file, { throwIfNoEntry: false });
            if (!stat || !stat.isFile()) return problems.push(`找不到：${file}`), null;
            const key = file.replace(/\\/g, '/');
            const stamp = stampOf(stat);
            const seen = index.paths[key];
            let id = seen && seen.stamp === stamp ? seen.id : null;
            if (id && index.assets[id] && (!original || index.assets[id].original)) return stay && (index.assets[id].stay = true), id;
            if (FILM.test(file)) {
                id = clipId(key, stat);
                const to = originalPath(library, id);
                const there = fs.statSync(to, { throwIfNoEntry: false });
                if (there?.size !== stat.size || there.nlink > 1) {
                    room ??= limitMB - libraryMB(library);
                    if (room < stat.size / 2 ** 20) return problems.push(`素材库到了 ${limitMB} MB 的上限，短片没收：${file}。要收就把 workbench.json 的 limitMB 调大`), null;
                    try {
                        copyIn(library, file, to, stat);
                    } catch (err) {
                        return problems.push(`短片没收进来：${file}，${err.code || err.message}`), null;
                    }
                    room -= stat.size / 2 ** 20;
                }
                index.assets[id] = { name: name || path.basename(file), from: key, bytes: stat.size, made: new Date(stat.mtimeMs).toISOString(), original: true, film: true, own: true, stay: stay || index.assets[id]?.stay || false, by: index.assets[id] ? index.assets[id].by : by };
                index.paths[key] = { id, stamp, by };
                return id;
            }
            const isPicture = PICTURE.test(file);
            if (!isPicture && !TEXT.test(file)) return problems.push(`不收这种文件：${file}`), null;
            if (!isPicture && !original) return problems.push(`这里只收图，没收：${file}`), null; // there is no preview of a document: only a whole one could be kept
            let bytes;
            try {
                bytes = found ? readFound(file) : fs.readFileSync(file);
            } catch (err) {
                return problems.push(`没收：${file}，${err.code || err.message}`), null;
            }
            // under a name like that it would leave an entry that nobody can open
            if (isPicture && !isDrawn(bytes)) return problems.push(`名字像图，里面不是 png、jpg、webp、gif，没收：${file}`), null;
            if (!isPicture && SECRET.test(bytes.toString('utf8'))) return problems.push(`里面像有邮箱或密钥，没收：${file}`), null;
            id = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16) + path.extname(file).toLowerCase();
            const needs = original && !index.assets[id]?.original ? stat.size / 2 ** 20 : 0;
            const full = needs > 0 && (room ??= limitMB - libraryMB(library)) < needs;
            // a picture that no longer fits leaves its preview; a document has none, and a line that names it would name nothing
            if (full && !isPicture) return problems.push(`素材库到了 ${limitMB} MB 的上限，文档没收：${file}。要收就把 workbench.json 的 limitMB 调大`), null;
            const entry = (index.assets[id] ||= { name: name || path.basename(file), from: key, bytes: stat.size, made: new Date(stat.mtimeMs).toISOString(), by });
            if (full) problems.push(`素材库到了 ${limitMB} MB 的上限，只留预览：${file}`);
            else if (needs) {
                const to = originalPath(library, id);
                fs.mkdirSync(path.dirname(to), { recursive: true });
                fs.writeFileSync(to, bytes);
                room -= needs;
                entry.original = true;
                entry.stay ??= false; // one without a word on it is from before there was one, and may have been put away on purpose
            }
            if (stay) entry.stay = true;
            if (isPicture && !entry.w) {
                // made from what was read just now, not from what the name may lead to by then
                const src = entry.original ? originalPath(library, id) : found ? path.join((hold ||= fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-'))), id) : file;
                if (found && !entry.original) fs.writeFileSync(src, bytes);
                previews.push({ id, src, dst: previewPath(library, id), long });
            }
            index.paths[key] = { id, stamp, by };
            return id;
        });
        if (previews.length) {
            // whichever name Python goes by here: a Mac has no `python`, Windows no `python3`
            let run;
            for (const name of [process.env.PYTHON, 'python3', 'python'].filter(Boolean)) {
                run = spawnSync(name, ['-X', 'utf8', path.join(HERE, 'previews.py')], { input: JSON.stringify(previews), encoding: 'utf8', windowsHide: true, maxBuffer: 2 ** 26 });
                if (run.status === 0) break;
            }
            if (run.status !== 0) problems.push(`没做成预览（要 Python 和 Pillow）：${(run.stderr || String(run.error || '')).trim().slice(-300)}`);
            else for (const [id, size] of Object.entries(JSON.parse(run.stdout))) {
                if (size.error) problems.push(`${index.assets[id].from}：${size.error}`);
                else Object.assign(index.assets[id], size);
            }
        }
        writeJson(indexFile(library), index);
        // wanted again: the time nothing pointed at it starts over, and no list it stands on holds for it any more
        const idle = readIdle(library);
        const again = out.filter((id) => idle.since[id]);
        for (const id of again) delete idle.since[id];
        if (again.length) writeIdle(library, idle);
        return out;
    };
    try {
        return { ids: locked(library, takeAll), problems };
    } finally {
        if (hold) remove(hold);
    }
}

// ---- notes ----
export const notesFile = (data) => path.join(data.home || data.root, 'notes.json');
// What the file says, or an error that says so: one that cannot be read, or that is empty, is not the same as no notes
export const parseNotes = (text) => {
    const all = JSON.parse(text);
    const thing = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const lists = ['notes', 'locks', 'decisions', 'approved', 'dropped', 'away'];
    if (!thing(all) || lists.some((k) => all[k] !== undefined && !Array.isArray(all[k])) || !(all.notes || []).every(thing)) throw new Error('里面不是批注');
    return all;
};
const UNREAD = '批注的文件坏了，现在读不出来，也存不了';
export const notesText = (data) => (fs.existsSync(notesFile(data)) ? patient(() => fs.readFileSync(notesFile(data), 'utf8')) : null);
export const everyNote = (data, text = notesText(data)) => {
    if (text === null) return {};
    try {
        return parseNotes(text);
    } catch (err) {
        // `unread`: the page says it in its own words
        throw Object.assign(new Error(`${UNREAD}，这次什么也没写：${notesFile(data)}（${err.message}）。用 wb restore 看有哪几份备份`), { unread: UNREAD });
    }
};
export const unreadable = (data) => {
    try {
        return everyNote(data), '';
    } catch (err) {
        return err.unread || err.message;
    }
};
// Taken away from inside a report: kept in the file, shown nowhere but in `wb notes --all`
export const allNotes = (data) => everyNote(data).notes || [];
export const readNotes = (data) => allNotes(data).filter((n) => n.state !== 'deleted');
// What a note says, in short: two that say the same have the same one. Worked out when asked for and kept nowhere. Not in
// it: who is on it, what was answered, when it was saved.
export const noteMark = (n) => crypto.createHash('sha256').update(JSON.stringify([n.note || '', n.tag || '', n.imgs || [], n.quote || '', n.kind || '', n.path || '', n.addr || ''])).digest('hex').slice(0, 8);
const openNotes = (data) => {
    const before = notesText(data);
    return { file: notesFile(data), before, all: { ...everyNote(data, before) } };
};
export const changeNotes = (data, change) =>
    locked(path.join(data.home || data.root, 'auto'), () => {
        const { file, before, all } = openNotes(data);
        all.notes ||= [];
        const result = change(all.notes, all);
        if (backing.on && before && asText(all) !== before) backup(data, before);
        writeJson(file, all);
        return result;
    });
// The reader's words, put down. Changed after somebody had said it was dealt with, a note is open again: what was dealt with
// was the old wording. That, and the answer to it, stay in its history. The same words sent again change nothing.
// `unseen`: whoever changes it did not have the old wording in front of them, so that is kept as well.
export function saveNote(notes, id, next, unseen) {
    const old = notes.find((n) => n.id === id);
    if (!old) return notes.push({ id, state: 'open', ...next });
    const now = { ...old, ...next, on: old.on };
    if (now.on === undefined) delete now.on;
    if (noteMark(now) !== noteMark(old)) {
        const { note, tag, imgs, addr, at, saved = at, state, reply, handled, doneIn } = old;
        if (unseen || old.via || state === 'done') now.history = [...(old.history || []), { note, tag, imgs, addr, saved, ...(state === 'done' ? { reply, handled, doneIn } : {}) }].slice(-20);
        if (state === 'done') ['reply', 'handled', 'doneIn', 'who'].forEach((k) => delete now[k]);
        now.state = 'open';
    } else if (old.state === 'deleted') now.state = 'open'; // taken back
    if (now.state === 'open') delete now.deleted;
    for (const k of Object.keys(old)) delete old[k];
    Object.assign(old, now);
}
// A note written where the workbench is not, and pasted. `ours` says whether the one that has its number here is of the same
// page; any other is not touched. Of a note already here only the words and the tag are new: what it said before is in its
// history. Words it had before do not come back over newer ones.
export function bringNote(notes, id, made, ours) {
    // changed after it was dealt with, one used to be put down a second time, as <id>-2
    const all = [id, `${id}-2`].map((x) => notes.find((n) => n.id === x)).filter(Boolean);
    const old = all.at(-1);
    if (!old) return saveNote(notes, id, made), { is: 'new' };
    const other = all.find((n) => !ours(n));
    if (other) return { is: 'other', old: other };
    const says = (n) => JSON.stringify([inkOf(n.note), 'tag' in made && (n.tag || '')]);
    const was = { note: old.note, tag: old.tag };
    if (all.some((n) => [n, ...(n.history || [])].some((x) => says(x) === says(made)))) return { is: 'same', was, older: says(old) !== says(made) };
    saveNote(notes, old.id, { note: made.note, ...('tag' in made && { tag: made.tag }), saved: made.saved }, true);
    return { is: 'changed', was };
}
// ---- copies of them ----
// They are in no git, so copies are kept with the library: before a command changes them, every now and then while the
// workbench is open, and when asked for. Kept: the newest 30, and the last one of each of the 30 days before today.
export const backing = { on: false };
const KEEP = 30;
// Projects may share a library: each has a folder of its own there, named after where its notes are, which it also says
const backupsIn = (data) => path.join(data.library, 'backups');
const shortOf = (root) => {
    const real = fs.existsSync(root) ? fs.realpathSync.native(root) : path.resolve(root);
    return crypto.createHash('sha256').update(process.platform === 'win32' ? real.toLowerCase() : real).digest('hex').slice(0, 12);
};
export const backupDir = (data) => path.join(backupsIn(data), shortOf(data.home || data.root));
const COPY = /^notes-\d{8}-\d{9}\.json$/;
const ownDir = (data) => {
    const dir = backupDir(data);
    writeJson(path.join(dir, 'whose.json'), { root: path.resolve(data.home || data.root), name: data.config.title });
    return dir;
};
const foldersIn = (data) => (fs.existsSync(backupsIn(data)) ? fs.readdirSync(backupsIn(data), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);
// everybody's: what cleaning up has to go by
export const allBackups = (data) => {
    const files = [backupsIn(data), ...foldersIn(data).map((d) => path.join(backupsIn(data), d))].flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).map((f) => path.join(d, f)) : []));
    return { copies: files.filter((f) => /^notes-.*\.json$/.test(path.basename(f))), unreadable: files.filter((f) => /^unreadable-/.test(path.basename(f))) };
};
const whose = (file) => { try { return readJson(file, {}) || {}; } catch { return {}; } }; // one that cannot be read says nothing
// Copies made for another folder that is gone, or whose notes are kept here now. Listed apart, with their folder in front,
// and taken only by that name. A project that still keeps its own notes keeps its copies to itself.
export const orphans = (data) =>
    foldersIn(data).flatMap((d) => {
        const { root, name: of } = whose(path.join(backupsIn(data), d, 'whose.json'));
        if (!root || path.join(backupsIn(data), d) === backupDir(data)) return [];
        if (fs.existsSync(path.join(root, 'workbench.json'))) try {
            const home = homeOf(root);
            if (!home || !samePlace(home, data.home || data.root)) return [];
        } catch { return []; }
        return fs.readdirSync(path.join(backupsIn(data), d)).filter((f) => COPY.test(f)).sort().reverse().map((f) => ({ name: `${d}/${f}`, root, of }));
    });
export const backupFile = (data, name) => (COPY.test(name) ? path.join(backupDir(data), name) : path.join(backupsIn(data), name));
export const backups = (data) => (fs.existsSync(backupDir(data)) ? fs.readdirSync(backupDir(data)).filter((f) => COPY.test(f)).sort().reverse() : []);
// One that cannot be read is no copy of anything: it throws, and nothing is put away or pushed out
export function backup(data, text = notesText(data)) {
    if (text === null) return null;
    everyNote(data, text);
    const dir = ownDir(data);
    const old = backups(data);
    if (old[0] && fs.readFileSync(path.join(dir, old[0]), 'utf8') === text) return { file: old[0], fresh: false };
    const two = (n, w = 2) => String(n).padStart(w, '0');
    // later than the newest one, whatever the clock says
    let name;
    for (let t = Date.now(); !name || name <= (old[0] || ''); t++) {
        const d = new Date(t);
        name = `notes-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}${two(d.getMilliseconds(), 3)}.json`;
    }
    writeText(path.join(dir, name), text);
    const days = new Set();
    for (const [i, f] of backups(data).entries()) {
        const day = f.slice(6, 14);
        if (i >= KEEP && (days.has(day) || days.size >= KEEP))
            try {
                remove(path.join(dir, f));
            } catch {} // somebody has that old one open: the new one is kept all the same, and the next one tries again
        days.add(day);
    }
    return { file: name, fresh: true };
}
// Puts back what is missing. A copy only adds: whatever is there now stays as it is, or what has been dealt with since would
// be dealt with a second time. What the reader took away is written down as taken away, and does not come back.
const same = { notes: (x) => x.id, decisions: (x) => `${x.thing} ${x.at}`, locks: (x) => x.addr, approved: (x) => x.card, dropped: (x) => `${x.thing} ${x.at}` };
export function putTogether(now, copy) {
    const out = { ...copy, ...now };
    const added = {};
    const away = new Set((now.away || []).map((a) => `${a.what} ${a.id}`));
    for (const [k, key] of Object.entries(same)) {
        if (!now[k] && !copy[k]) continue;
        const has = new Set((now[k] || []).map(key));
        const more = (copy[k] || []).filter((x) => !has.has(key(x)) && !away.has(`${k} ${key(x)}`));
        added[k] = more.length;
        out[k] = [...(now[k] || []), ...more];
    }
    if (added.decisions) out.decisions.sort((a, b) => (a.void && !b.void ? -1 : b.void && !a.void ? 1 : String(a.at).localeCompare(String(b.at)))); // the last one holds
    if (now.reports || copy.reports) out.reports = joinReports(now.reports, copy.reports, added);
    return { out, added };
}
export const restore = (data, name) =>
    locked(path.join(data.home || data.root, 'auto'), () => {
        let copy;
        try {
            copy = parseNotes(fs.readFileSync(backupFile(data, name), 'utf8'));
        } catch {
            throw new Error(`${name} 这一份读不出来，什么也没换。换一份再来`);
        }
        const file = notesFile(data);
        const text = notesText(data);
        const last = fs.statSync(file, { throwIfNoEntry: false })?.mtime.toISOString();
        let now = null;
        try {
            now = text === null ? null : parseNotes(text);
        } catch {}
        // what was agreed to back then may have been done, or taken back, since: it is asked again
        for (const d of copy.decisions || []) if (loose(d)) d.void = { at: new Date().toISOString(), why: '这是从备份补回来的' };
        const { out, added } = now ? putTogether(now, copy) : { out: copy, added: { notes: (copy.notes || []).length } };
        const wrong = badReports(out.reports);
        if (wrong) throw new Error(`合起来以后报告对不上，什么也没换：${wrong}`);
        const lost = markLost(data, out.reports);
        // what could not be read is kept beside the copies, under a name that is not one of theirs
        let aside = null;
        if (now) backup(data, text);
        else if (text) {
            for (let i = 1; !aside || fs.existsSync(aside); i++) aside = path.join(ownDir(data), `unreadable-${path.basename(name, '.json')}${i > 1 ? `-${i}` : ''}.txt`);
            writeText(aside, text);
        }
        writeJson(file, out);
        return { added, lost, aside, notes: (out.notes || []).filter((n) => n.state !== 'deleted').length, blind: !now, last };
    });
// What the reader is happy with and wants left alone, one per thing. Notes written as 「留着」 before there were locks count too.
// One that came through a report's page does not: a script in that page can write it as well as the reader can.
const kept = (n) => n.tag === '留着' && n.state === 'open' && !n.via;
export const readLocks = (data) => {
    const all = everyNote(data);
    const out = new Map();
    for (const n of (all.notes || []).filter(kept)) out.set(subject(n.addr), { addr: subject(n.addr), seen: n.addr, view: n.view, at: n.at });
    for (const l of all.locks || []) out.set(l.addr, l);
    return [...out.values()];
};
// The cards the reader said are right as they are. Each holds for the version it was given to.
export const readApprovals = (data) => everyNote(data).approved || [];
// taken back by the reader: no copy brings it back
const away = (all, what, id, on) => {
    const rest = (all.away || []).filter((a) => a.what !== what || a.id !== id);
    if (!on) rest.push({ what, id, at: new Date().toISOString() });
    if (rest.length) all.away = rest;
    else delete all.away;
};
export const setApproval = (data, card, mark, on) =>
    changeNotes(data, (_, all) => {
        all.approved = (all.approved || []).filter((a) => a.card !== card);
        away(all, 'approved', card, on);
        if (on) all.approved.push({ card, mark, at: new Date().toISOString() });
    });
export const setLock = (data, lock, on) =>
    changeNotes(data, (notes, all) => {
        all.locks = (all.locks || []).filter((l) => l.addr !== lock.addr);
        away(all, 'locks', lock.addr, on);
        if (on) all.locks.push(lock);
        else for (const n of notes) if (kept(n) && subject(n.addr) === lock.addr) Object.assign(n, { state: 'done', reply: '你解锁了', handled: new Date().toISOString() });
    });
