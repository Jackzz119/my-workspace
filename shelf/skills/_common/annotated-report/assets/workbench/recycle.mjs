// recycle.mjs — where a thing nobody uses is put before anybody may delete it. Each has a folder of its own in
// <library>/recycle, named after the list and the number it had there: what.json says what it was, files/ holds its files
// under the paths they had. Put back, everything is as it was. Whether a thing is still needed is not for this file to say:
// use.mjs finds that out. Every call here is made with the library locked.
import fs from 'node:fs';
import path from 'node:path';
import { patient, readIdle, readIndex, readJson, recyclePath, remove, settled, writeIdle, writeIndex, writeJson } from './lib.mjs';

export const REST = 30 * 864e5; // so long it stays there before it may be deleted
const ASSET = /^[0-9a-f]{16}\.\w{2,5}$/;
const CODE = /^[0-9a-f]{6}-\d{1,6}$/;
const isThing = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const isAsset = (key) => ASSET.test(key);

// Where the files of a thing lie in the library, by its key. Nothing for a key that is not one of these: a path that leads
// anywhere else is never put together.
const KINDS = [
    [ASSET, (key) => [`originals/${key.slice(0, 2)}/${key}`, `previews/${key.slice(0, 2)}/${key.slice(0, 16)}.webp`]],
    [/^demos\/(?!\.{1,2}$)[^/\\:]+$/, (key) => [key]],
    [/^(?:originals|previews)\/[0-9a-f]{2}\/[0-9a-f]{16}\.\w+$/, (key) => [key]],
    [/^snapshots\/总览-\d{8}-\d{4}\.html$/, (key) => [key, key.replace(/总览-(.+)\.html$/, '$1.json')]],
    [/^reports\/[a-z0-9-]{1,60}\/[0-9a-f]{16}\.\w{2,5}(?:\.\d+\.tmp)?$/, (key) => [key.replace(/\/([^/]+)$/, '/files/$1')]]
];
export const placesOf = (key) => KINDS.find(([is]) => is.test(key))?.[1](key) || [];

// ---- links ----
const equal = (a, b) => (process.platform === 'linux' ? a === b : a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase());
const lies = (at) => fs.lstatSync(at, { throwIfNoEntry: false });
// where a link leads, or that it leads nowhere
const target = (at) => { try { return fs.realpathSync.native(at); } catch { return '指到的地方不在了'; } };
// the first link in there, itself included; '' when there is none
export const linkIn = (at) => {
    const stat = lies(at);
    if (!stat) return '';
    if (stat.isSymbolicLink()) return at;
    if (stat.isDirectory()) for (const name of fs.readdirSync(at)) { const link = linkIn(path.join(at, name)); if (link) return link; }
    return '';
};
// A folder of the library that is a link leads out of it, and what is in there is somebody else's. The library itself may
// lie behind one. All of them are found, and then nothing is listed, moved or deleted.
export function noLinks(library) {
    const root = fs.realpathSync.native(library);
    const odd = [];
    const inside = (rel) => {
        const dir = path.join(library, rel);
        const stat = lies(dir);
        if (!stat) return [];
        if (stat.isSymbolicLink() || !equal(target(dir), path.join(root, rel))) return odd.push(`  ${dir} → ${target(dir)}`), [];
        return stat.isDirectory() ? fs.readdirSync(dir).map((name) => `${rel}/${name}`) : [];
    };
    for (const d of ['originals', 'previews']) inside(d).filter((x) => /\/[0-9a-f]{2}$/.test(x)).forEach(inside);
    inside('demos').forEach(inside);
    for (const d of inside('reports')) inside(d).filter((x) => x.endsWith('/files')).forEach(inside);
    for (const d of inside('recycle')) inside(d).filter((x) => x.endsWith('/files')).forEach(inside);
    ['snapshots', 'cleanup'].forEach(inside);
    if (odd.length) throw new Error(`素材库里有文件夹是个链接，指到了别处，那边的东西不归素材库管：\n${odd.join('\n')}\n什么也没动。把它换回真的文件夹再来；想把整个素材库放到别处，就改 workbench.json 的 library`);
}
// the names in the index are put into paths: one that is not a number and an ending was not written by the workbench
export function soundIndex(library) {
    const { assets } = readIndex(library);
    const odd = Object.keys(assets).filter((id) => !isAsset(id) || !isThing(assets[id]));
    if (odd.length) throw new Error(`素材库的索引 ${path.join(library, 'index.json')} 里有 ${odd.length} 个不像素材编号的：${odd.slice(0, 3).join('、')}。多半是被改坏了，什么也没动。先看明白再来`);
}

// ---- what lies there ----
// A folder whose note cannot be read, or says something that cannot be, is only named: nothing is done with it. `begun`:
// folders something was to be put into, and it was stopped before that was written down.
export function binsIn(library) {
    const all = recyclePath(library);
    const [bins, odd, begun] = [[], [], []];
    for (const code of fs.existsSync(all) ? fs.readdirSync(all).filter((x) => !x.startsWith('.')) : []) {
        const dir = path.join(all, code);
        if (CODE.test(code) && lies(dir).isDirectory() && fs.readdirSync(dir).every((f) => /^what\.json\.\d+\.tmp$/.test(f))) {
            begun.push({ code });
            continue;
        }
        let what = null;
        try { what = readJson(path.join(dir, 'what.json')); } catch {}
        const places = isThing(what) && typeof what.key === 'string' ? placesOf(what.key) : [];
        if (!CODE.test(code) || !places.length || !Number.isFinite(what.at) || (isAsset(what.key) && !isThing(what.entry))) odd.push(code);
        else bins.push({ ...what, kind: String(what.kind || '没写是什么'), name: String(what.name || what.key), bytes: +what.bytes || 0, code, dir, places });
    }
    return { bins: bins.sort((a, b) => a.at - b.at || a.code.localeCompare(b.code, 'en', { numeric: true })), odd, begun };
}
const within = (bin, rel) => path.join(bin.dir, 'files', rel);
// taken in again since, or never quite taken away: the library has it, whatever is in the folder
export const inPlace = (library, bin, index = readIndex(library)) => (isAsset(bin.key) ? !!index.assets[bin.key] : fs.existsSync(path.join(library, bin.places[0])));

// ---- there and back ----
const move = (from, to) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    patient(() => fs.renameSync(from, to));
};
// a copy that was cut off is not to be taken for one that is there
const copy = (from, to) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, `${to}.tmp`);
    settled(`${to}.tmp`);
    patient(() => fs.renameSync(`${to}.tmp`, to));
};
const alike = (a, b) => {
    const [x, y] = [lies(a), lies(b)];
    if (!x.isFile() || !y.isFile() || x.size !== y.size) return false;
    const fds = [a, b].map((f) => fs.openSync(f, 'r'));
    try {
        const parts = fds.map(() => Buffer.alloc(2 ** 20));
        for (let at = 0; at < x.size; at += parts[0].length) {
            const [n, m] = fds.map((fd, i) => fs.readSync(fd, parts[i], 0, parts[i].length, at));
            if (n !== m || !parts[0].subarray(0, n).equals(parts[1].subarray(0, m))) return false;
        }
        return true;
    } finally {
        fds.forEach((fd) => fs.closeSync(fd));
    }
};
// The first file goes last on the way back, and first on the way there: where it is, is where a thing without a line in the
// index belongs when somebody stopped in between. Returns what stays in the folder because its place is taken by now.
const goHome = (library, bin) => {
    for (const rel of [...bin.places].reverse()) {
        const [from, to] = [within(bin, rel), path.join(library, rel)];
        if (!lies(from)) continue;
        if (!lies(to)) move(from, to);
        else if (alike(from, to)) remove(from);
    }
    return bin.places.filter((rel) => lies(within(bin, rel)));
};
// `used`: the files that somebody in the index still shows. One picture under two endings has one preview; the other one may
// also be on its way (`later`), and has not got its own yet
const shownBy = (index) => new Set(Object.keys(index.assets).filter(isAsset).map((id) => placesOf(id)[1]));
const goAway = (library, bin, used, later) => {
    for (const rel of bin.places) {
        const [from, to] = [path.join(library, rel), within(bin, rel)];
        if (!lies(from) || lies(to)) continue;
        const shared = used.has(rel) || later.some((b) => b.places.includes(rel) && !lies(within(b, rel)));
        (shared ? copy : move)(from, to);
    }
};
// Stopped half-way, a thing may be in both places. What has a line in the index belongs where the index is; anything else
// is where its first file is. The rest follows, and one that was being deleted is gone on with. Returns what went wrong.
export function settle(library) {
    const { bins, begun } = binsIn(library);
    const problems = [];
    const wrong = (bin, err) => err && problems.push(`${bin.code}：${err.message}`); // as it was; the next one tries again
    const one = (bin, work) => { try { work(); } catch (err) { wrong(bin, err); } };
    for (const b of begun) one(b, () => wipe(library, b));
    if (!bins.length) return problems;
    const index = readIndex(library);
    const [going, back, away] = [[], [], []];
    for (const b of bins) (b.going ? going : inPlace(library, b, index) ? back : away).push(b);
    for (const b of going) one(b, () => finish(library, b));
    if (back.length) { const came = bringBack(library, back); for (const b of back) wrong(b, came.get(b.code).err); }
    const used = shownBy(index);
    away.forEach((b, i) => one(b, () => goAway(library, b, used, away.slice(i + 1))));
    return problems;
}
// Into the recycle place, all that is named at once: it is written down of each what it was, then the index is written once
// without them, and only then does anything move. So `settle` can tell of each which way it was going, wherever this was
// stopped; and nobody waits for the library as long as it would take to write the index for one after the other.
export function putAway(library, things, now) {
    const index = readIndex(library);
    const [bins, gone, left] = [[], [], []];
    for (const { code, ...x } of things)
        try {
            const dir = path.join(recyclePath(library), code);
            const places = placesOf(x.key);
            if (!places.length || !CODE.test(code)) throw new Error('不认识这样东西');
            if (['what.json', 'files'].some((f) => lies(path.join(dir, f)))) throw new Error(`回收处已经有 ${code} 了`);
            const link = places.map((rel) => linkIn(path.join(library, rel))).find(Boolean);
            if (link) throw new Error(`${link} 是个链接，指到 ${target(link)}`);
            const what = { ...x, at: now };
            if (isAsset(x.key)) Object.assign(what, { entry: index.assets[x.key], paths: {} });
            if (index.marks?.[x.key]) what.mark = index.marks[x.key]; // whose it is, for what has no line of its own in there
            bins.push({ ...what, code, dir, places });
        } catch (err) {
            left.push({ code, err });
        }
    if (!bins.length) return { gone, left };
    const by = new Map(bins.map((b) => [b.key, b]));
    for (const [file, p] of Object.entries(index.paths)) if (by.get(p?.id)?.paths) by.get(p.id).paths[file] = p, delete index.paths[file];
    for (const { key } of bins) delete index.assets[key], delete index.marks?.[key];
    try {
        for (const { code, dir, places, ...what } of bins) writeJson(path.join(dir, 'what.json'), what);
        writeIndex(library, index);
    } catch (err) {
        restore(library, bins); // nothing has moved: this only takes the notes away again
        throw err;
    }
    const used = shownBy(index);
    bins.forEach((bin, i) => {
        try {
            goAway(library, bin, used, bins.slice(i + 1));
            gone.push(bin);
        } catch (err) {
            restore(library, [bin]); // it never left: how long nobody has used it goes on counting
            for (const rel of bin.places) used.add(rel);
            left.push({ code: bin.code, err });
        }
    });
    return { gone, left };
}
// Back where they were, with what the index said of them. The files first, then the index, once for all of them, and their
// notes last: so nothing is in the index whose files are not there, and one that was stopped is still written down here.
// Returns of each by its code: `left`, the files that stay in the folder because their place is taken by now; none when it
// could not be moved, and lies here as before. `err`: what went wrong.
function restore(library, bins) {
    const came = new Map(bins.map((b) => [b.code, {}]));
    const each = (work) => { for (const bin of bins) try { work(bin, came.get(bin.code)); } catch (err) { came.get(bin.code).err = err; } };
    each((bin, c) => (c.left = goHome(library, bin)));
    const index = readIndex(library);
    const was = JSON.stringify(index);
    for (const bin of bins) {
        const { left } = came.get(bin.code);
        if (!left) continue;
        if (isAsset(bin.key)) {
            const now = index.assets[bin.key]; // taken in again meanwhile, perhaps by somebody else, and perhaps without its original
            index.assets[bin.key] = now ? { ...bin.entry, ...now, by: now.by } : bin.entry;
            for (const [file, p] of Object.entries(bin.paths || {})) index.paths[file] ??= p;
        } else if (bin.mark && !left.length) (index.marks ||= {})[bin.key] = bin.mark; // else the one standing there is another
    }
    if (JSON.stringify(index) !== was) writeIndex(library, index);
    each((bin, { left }) => left?.length === 0 && wipe(library, bin));
    return came;
}
// From here on it counts anew how long nobody uses them: no list they once stood on holds for them any more. The files of a
// report are counted in a list of their own (editions.mjs).
export function bringBack(library, bins) {
    const came = restore(library, bins);
    const anew = (list, keys, write) => {
        const counted = keys.filter((k) => k in list);
        for (const k of counted) delete list[k];
        if (counted.length) write();
    };
    const [idle, file] = [readIdle(library), path.join(library, 'reports', 'unused.json')];
    const files = readJson(file, {});
    anew(idle.since, bins.map((b) => b.key), () => writeIdle(library, idle));
    anew(files, bins.filter((b) => b.key.startsWith('reports/')).map((b) => b.key.slice(8)), () => writeJson(file, files));
    return came;
}

// ---- for good ----
// The one place in the workbench where something of the library is deleted, and only ever a folder in the recycle place,
// by its code. A link in there would lead out of it. Its note goes last: one that was stopped is gone on with.
function wipe(library, bin) {
    const dir = path.join(recyclePath(library), bin.code);
    if (!CODE.test(bin.code) || !equal(target(dir), path.join(fs.realpathSync.native(library), 'recycle', bin.code))) throw new Error(`${dir} 不在回收处，没有动`);
    const link = linkIn(dir);
    if (link) throw new Error(`${link} 是个链接，指到 ${target(link)}。没有动，先看明白再来`);
    for (const name of fs.readdirSync(dir)) if (name !== 'what.json') remove(path.join(dir, name));
    remove(dir);
}
// written down once, so that somebody who looks for it one day is told; then gone
const finish = (library, bin) => {
    const log = path.join(library, 'cleanup', 'deleted.jsonl');
    const { going, code, key, kind, name, bytes, from } = bin;
    const line = JSON.stringify({ at: new Date(going).toISOString(), code, key, kind, name, bytes, from }) + '\n';
    const had = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
    fs.mkdirSync(path.dirname(log), { recursive: true });
    if (!had.includes(line)) fs.appendFileSync(log, (/[^\n]$/.test(had) ? '\n' : '') + line); // after one that was cut off
    wipe(library, bin);
};
export function deleteBin(library, bin, now) {
    const { code, dir, places, ...what } = bin;
    const link = linkIn(dir);
    if (link) throw new Error(`里面有个链接 ${link}，指到 ${target(link)}`);
    writeJson(path.join(dir, 'what.json'), { ...what, going: now });
    finish(library, { ...bin, going: now });
}
