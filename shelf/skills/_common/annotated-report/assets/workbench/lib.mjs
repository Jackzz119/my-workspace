// lib.mjs — shared by the workbench server and its command: the project's data folder and the asset library.
// The data folder (small JSON files, in the project's git) says what there is; the library (outside git) holds the
// pictures, clips and documents it points at, by content, so they outlive the files they were taken from.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { subject } from './text.js';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const NONE = '没有记录';
const PICTURE = /\.(png|jpe?g|webp|gif)$/i;
const TEXT = /\.(md|txt|json|jsonl|csv|py|mjs)$/i;
// a document holding one of these is refused: the library is shown on a page
const SECRET = /[\w.+-]+@[\w-]+\.[a-z]{2,}|\b(sk-[\w-]{16,}|r8_\w{16,}|gh[pousr]_\w{20,}|AKIA\w{12,}|AIza[\w-]{30,})/i;

export const readJson = (file, fallback) => {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
        if (fallback === undefined || (err instanceof SyntaxError && fs.existsSync(file))) throw new Error(`${file}：${err.message}`);
        return fallback;
    }
};
// written beside the old file and swapped in, so a reader never sees half of it; unchanged content is not rewritten
export const writeJson = (file, value) => {
    const text = JSON.stringify(value, null, 1) + '\n';
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, text);
    fs.renameSync(temp, file);
    return true;
};
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// one writer at a time for the files several commands may change at once
export const locked = (dir, work) => {
    const lock = path.join(dir, '.lock');
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; ; i++) {
        try {
            fs.mkdirSync(lock);
            break;
        } catch (err) {
            if (err.code !== 'EEXIST' && err.code !== 'EPERM') throw err;
            const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
            if (age > 120e3) fs.rmSync(lock, { recursive: true, force: true });
            else if (i > 600) throw new Error(`等不到写入的锁：${lock}`);
            sleep(100);
        }
    }
    try {
        return work();
    } finally {
        fs.rmSync(lock, { recursive: true, force: true });
    }
};

export function openData(dir) {
    const root = path.resolve(dir);
    const config = readJson(path.join(root, 'workbench.json'));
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
    return { root, config, project, at, library, cards, cardFile, findCard, auto: (f) => path.join(root, 'auto', f) };
}

// ---- library ----
const indexFile = (library) => path.join(library, 'index.json');
export const readIndex = (library) => readJson(indexFile(library), { assets: {}, paths: {} });
export const originalPath = (library, id) => path.join(library, 'originals', id.slice(0, 2), id);
export const previewPath = (library, id) => path.join(library, 'previews', id.slice(0, 2), `${id.replace(/\.\w+$/, '')}.webp`);

export function libraryMB(library) {
    let bytes = 0;
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p);
            else bytes += fs.statSync(p, { throwIfNoEntry: false })?.size ?? 0;
        }
    };
    if (fs.existsSync(library)) walk(library);
    return bytes / 2 ** 20;
}

// Takes files into the library: [{ file, original, name }]. Returns their ids in the same order (null: not there or
// refused, with the reason in `problems`). original: false keeps only a preview, for pictures nobody may need at full
// size. A file seen before, unchanged, is not read again.
export function keep(library, wants, { limitMB = Infinity } = {}) {
    const problems = [];
    const ids = locked(library, () => {
        const index = readIndex(library);
        const previews = [];
        let room = null;
        const out = wants.map(({ file, original = true, name }) => {
            const stat = fs.statSync(file, { throwIfNoEntry: false });
            if (!stat || !stat.isFile()) return problems.push(`找不到：${file}`), null;
            const key = file.replace(/\\/g, '/');
            const stamp = `${stat.size}-${Math.round(stat.mtimeMs)}`;
            const seen = index.paths[key];
            let id = seen && seen.stamp === stamp ? seen.id : null;
            if (id && index.assets[id] && (!original || index.assets[id].original)) return id;
            const isPicture = PICTURE.test(file);
            if (!isPicture && !TEXT.test(file)) return problems.push(`不收这种文件：${file}`), null;
            const bytes = fs.readFileSync(file);
            if (!isPicture && SECRET.test(bytes.toString('utf8'))) return problems.push(`里面像有邮箱或密钥，没收：${file}`), null;
            id = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16) + path.extname(file).toLowerCase();
            const entry = (index.assets[id] ||= { name: name || path.basename(file), from: key, bytes: stat.size, made: new Date(stat.mtimeMs).toISOString() });
            if ((original || !isPicture) && !entry.original) {
                room ??= limitMB - libraryMB(library);
                room -= stat.size / 2 ** 20;
                if (room < 0) {
                    problems.push(`素材库到了 ${limitMB} MB 的上限，只留预览：${file}`);
                } else {
                    const to = originalPath(library, id);
                    fs.mkdirSync(path.dirname(to), { recursive: true });
                    fs.writeFileSync(to, bytes);
                    entry.original = true;
                }
            }
            if (isPicture && !entry.w) previews.push({ id, src: file, dst: previewPath(library, id) });
            index.paths[key] = { id, stamp };
            return id;
        });
        if (previews.length) {
            const run = spawnSync(process.env.PYTHON || 'python', ['-X', 'utf8', path.join(HERE, 'previews.py')], {
                input: JSON.stringify(previews), encoding: 'utf8', windowsHide: true, maxBuffer: 2 ** 26
            });
            if (run.status !== 0) problems.push(`没做成预览（要 Python 和 Pillow）：${(run.stderr || String(run.error || '')).trim().slice(-300)}`);
            else for (const [id, size] of Object.entries(JSON.parse(run.stdout))) {
                if (size.error) problems.push(`${index.assets[id].from}：${size.error}`);
                else Object.assign(index.assets[id], size);
            }
        }
        writeJson(indexFile(library), index);
        return out;
    });
    return { ids, problems };
}

// ---- notes ----
export const notesFile = (data) => path.join(data.root, 'notes.json');
export const readNotes = (data) => readJson(notesFile(data), { notes: [] }).notes;
export const changeNotes = (data, change) =>
    locked(path.join(data.root, 'auto'), () => {
        const all = { ...readJson(notesFile(data), {}) };
        all.notes ||= [];
        const result = change(all.notes, all);
        writeJson(notesFile(data), all);
        return result;
    });
// What the reader is happy with and wants left alone, one per thing. Notes written as 「留着」 before there were locks count too.
const kept = (n) => n.tag === '留着' && n.state !== 'done';
export const readLocks = (data) => {
    const all = readJson(notesFile(data), {});
    const out = new Map();
    for (const n of (all.notes || []).filter(kept)) out.set(subject(n.addr), { addr: subject(n.addr), seen: n.addr, view: n.view, at: n.at });
    for (const l of all.locks || []) out.set(l.addr, l);
    return [...out.values()];
};
// The cards the reader said are right as they are. Each holds for the version it was given to.
export const readApprovals = (data) => readJson(notesFile(data), {}).approved || [];
export const setApproval = (data, card, mark, on) =>
    changeNotes(data, (_, all) => {
        all.approved = (all.approved || []).filter((a) => a.card !== card);
        if (on) all.approved.push({ card, mark, at: new Date().toISOString() });
    });
export const setLock = (data, lock, on) =>
    changeNotes(data, (notes, all) => {
        all.locks = (all.locks || []).filter((l) => l.addr !== lock.addr);
        if (on) all.locks.push(lock);
        else for (const n of notes) if (kept(n) && subject(n.addr) === lock.addr) Object.assign(n, { state: 'done', reply: '你解锁了', handled: new Date().toISOString() });
    });
