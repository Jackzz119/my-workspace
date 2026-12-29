// crew.mjs — who had a hand in something, and with which model. Reads the records an agent tool keeps of its sessions:
// where they are and what the fields are called is the project's setting (`crew.read`), nothing here knows any one tool.
// Everyone who has had a hand in something is kept in the project's crew.json, because those records get cleared away.
import { waysOf } from './ways.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NONE, readJson, writeJson } from './lib.mjs';

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CHUNK = 2 ** 22;

const crewFile = (data) => path.join(data.root, 'crew.json');
export const readCrew = (data) => readJson(crewFile(data), {});
export const settings = (config) => ({ ways: waysOf(config), efforts: config.crew?.efforts || EFFORTS, models: config.crew?.models || {} });

const home = (p) => p.replace(/^~(?=[\\/])/, os.homedir());
const at = (o, field) => field.split('.').reduce((v, k) => v?.[k], o);
const parse = (line) => {
    try {
        return JSON.parse(line);
    } catch {
        return null; // cut off, or being written this moment
    }
};
// a session is known by the start of its number, the same whether it is typed by hand or found here
export const short = (id) => id.slice(0, 8);

// Every record there is: [{ file, id, under, at, source }]. `under` is the session a helper was started from: its record
// lies somewhere in a folder with the starter's number for a name.
export function records(config) {
    const out = [];
    for (const source of config.crew?.read || []) {
        const root = home(source.path);
        const wanted = new RegExp(source.folders || '');
        const number = new RegExp(source.id || '(.+)');
        const walk = (dir, above, depth) => {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, e.name);
                if (e.isDirectory()) depth && walk(full, [...above, e.name], depth - 1);
                else if (e.name.endsWith('.jsonl')) out.push({ file: full, id: path.basename(full, '.jsonl').match(number)?.[1] || path.basename(full, '.jsonl'), above, at: fs.statSync(full, { throwIfNoEntry: false })?.mtimeMs || 0, source });
            }
        };
        if (!fs.existsSync(root)) continue;
        for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory() && wanted.test(e.name)) walk(path.join(root, e.name), [], source.depth ?? 4);
    }
    const ids = new Set(out.map((r) => r.id));
    for (const r of out) r.under = r.above.find((d) => ids.has(d)) || '';
    return out;
}

// The last lines of a record that say something, newest first. Pictures lie in these files too, so a whole one can be a
// gigabyte: it is read from the end, a piece at a time, and only as far as `see` asks for (true: enough).
function backwards(file, see, limit = 2 ** 28) {
    const fd = fs.openSync(file, 'r');
    try {
        let end = fs.fstatSync(fd).size;
        const stop = Math.max(0, end - limit);
        let rest = Buffer.alloc(0);
        while (end > stop) {
            const from = Math.max(stop, end - CHUNK);
            const piece = Buffer.alloc(end - from);
            fs.readSync(fd, piece, 0, piece.length, from);
            const all = Buffer.concat([piece, rest]);
            const cut = from ? all.indexOf(10) + 1 : 0;
            if (cut || !from) for (const line of all.subarray(cut).toString('utf8').split('\n').reverse()) if (line && see(line)) return;
            rest = cut ? all.subarray(0, cut) : from ? all : Buffer.alloc(0);
            end = from;
        }
    } finally {
        fs.closeSync(fd);
    }
}

// What a record says about its session now: { key, who, boss, title, model, effort, at }
export function facts(config, record, all = records(config)) {
    const { source } = record;
    const names = Object.entries(config.crew?.names || {}).sort(([a], [b]) => b.length - a.length);
    const named = (r) => names.find(([part]) => r.file.replace(/\\/g, '/').includes(part) && (!r.under || part.includes(r.id)))?.[1];
    const out = { key: short(record.id), title: '' };
    const titles = [].concat(source.title || []);
    backwards(record.file, (line) => {
        if (!out.model && line.includes(source.line)) {
            const d = parse(line);
            const model = d && at(d, source.model);
            if (model && !/^</.test(model)) Object.assign(out, { model, effort: at(d, source.effort) || '', at: at(d, source.at || 'timestamp') });
        } else if (!out.title && line.length < 4000 && titles.some((t) => line.includes(`"${t}"`))) {
            const d = parse(line);
            out.title = String(titles.map((t) => d && at(d, t)).find(Boolean) || '');
        }
        return out.model && (out.title || !titles.length || record.under);
    });
    // what a helper was asked to do may stand in a small file beside its record: about: [ending, field]
    const beside = source.about && record.file.replace(/\.jsonl$/, source.about[0]);
    const told = beside && fs.existsSync(beside) && parse(fs.readFileSync(beside, 'utf8'));
    out.title = (told && at(told, source.about[1])) || out.title.replace(/^\s*\[[^\]]*\]\s*/, ''); // a title may start with [model·effort], which is told apart here
    out.who = named(record) || out.title || out.key;
    const boss = record.under && all.find((r) => r.id === record.under);
    if (boss) out.boss = named(boss) || facts(config, boss, all).title || short(boss.id);
    return out;
}

// The session this command is run from: the tool names it in the environment. A helper is run under its starter's name, so
// between those two it is whoever last wrote a line that holds the words of this very command.
export function self(config, words) {
    const plain = words.filter((w) => w.length > 1 && !/["\\\n]/.test(w));
    for (const source of config.crew?.read || []) {
        const id = source.self && process.env[source.self];
        if (!id) continue;
        const all = records({ crew: { ...config.crew, read: [source] } });
        const mine = all.find((r) => r.id === id);
        const helpers = all.filter((r) => r.under === id && Date.now() - r.at < 60e3);
        const asked = (r) => {
            let when = 0;
            let n = 0;
            backwards(r.file, (line) => {
                if (!line.includes(source.line)) return false;
                if (plain.every((w) => line.includes(w))) when = Date.parse(at(parse(line) || {}, source.at || 'timestamp')) || 1;
                return when || ++n > 3;
            }, 2 ** 24);
            return when;
        };
        const [last] = helpers.length ? [mine, ...helpers].filter(Boolean).map((r) => ({ r, when: asked(r) })).sort((a, b) => b.when - a.when) : [];
        const found = last?.when ? last.r : mine;
        if (found) return facts(config, found, all);
    }
    return null;
}
// a session by its id or the start of it
export function find(config, id) {
    if (!/^[\w-]{6,}$/.test(id)) return null;
    const all = records(config);
    const found = all.filter((r) => r.id.startsWith(id));
    if (found.length > 1) throw new Error(`${id} 对得上 ${found.length} 个会话，写长一点`);
    return found.length ? facts(config, found[0], all) : null;
}

// Puts someone into crew.json and says under which name: the same session with another model or effort is another entry.
export function enlist(data, someone) {
    const crew = readCrew(data);
    const { who, boss, title, model = '', effort = '' } = someone;
    const same = (e) => e && (e.model || '') === model && (e.effort || '') === effort;
    const base = someone.key || [who, model, effort].filter(Boolean).join('·');
    const key = [base, `${base}:${effort}`, `${base}:${effort}:${model}`].find((k) => !crew[k] || same(crew[k]));
    if (!crew[key]) {
        crew[key] = Object.fromEntries(Object.entries({ who, boss, title: title === who ? '' : title, model, effort }).filter(([, v]) => v));
        writeJson(crewFile(data), Object.fromEntries(Object.entries(crew).sort(([a], [b]) => (a < b ? -1 : 1))));
    }
    return key;
}
// "who|model|effort" as typed on the command line; a session's id, or a name already in crew.json, is enough by itself
export function typed(data, text) {
    const [who, model, effort] = text.split('|').map((s) => s.trim());
    if (!who || who === NONE) return NONE;
    if (model) return enlist(data, { who, model, effort });
    const crew = readCrew(data);
    if (crew[who]) return who;
    const same = Object.keys(crew).filter((k) => crew[k].who === who);
    if (same.length === 1) return same[0];
    if (same.length) throw new Error(`「${who}」用过几种模型或档位，写编号：${same.map((k) => `${k}（${crew[k].model} ${crew[k].effort || ''}）`).join('、')}`);
    const found = find(data.config, who);
    if (found) return enlist(data, found);
    return enlist(data, { who });
}
export const say = (data, key) => {
    const e = readCrew(data)[key];
    const { models } = settings(data.config);
    return e ? `${e.who}${e.boss ? `（${e.boss} 派的）` : ''} · ${models[e.model] || e.model || `模型${NONE}`}${e.effort ? ` · ${e.effort}` : ''}` : NONE;
};

// Everything on a card that somebody made, whichever slot it is in: [{ kind, where, link, item, … }], oldest first
export function pieces(card) {
    const out = [];
    const add = (kind, item, where, link, more) => out.push({ kind, item, where, link: ['card', card.id, ...link], ...more });
    (card.versions || []).forEach((v, i) => add('versions', v, v.name, ['versions', i + 1]));
    (card.model?.versions || []).forEach((v, i) => add('model', v, `模型/${v.name}`, ['model', `@${i + 1}`]));
    for (const [id, list] of Object.entries(card.layers?.sets || {})) {
        const set = card.variants?.items?.find((v) => v.id === id)?.name || (id === 'all' ? '' : id);
        for (const l of list) l.versions.forEach((v, i) => add('layers', v, [set, l.name, `第 ${i + 1} 版`].filter(Boolean).join('/'), ['layers', id, `${l.name}@${i + 1}`], { set, layer: l.name }));
    }
    for (const m of card.motions || []) add('motions', m, `动作/${m.name}`, ['motions', m.name]);
    for (const e of card.effects || []) add('effects', e, `特效/${e.name}`, ['effects', e.name]);
    for (const p of card.pitches || []) for (const o of p.options) add('pitches', o, `比稿/${p.name}/${o.name}`, ['pitches', p.name]);
    return out;
}

// ---- what is running now ----
// Sessions that wrote something in the last minutes, and which piece of handed-out work each is on. `job` is how that work's
// number stands in what the worker was told (a pattern with one group). Only what was added since the last look is read.
export function running(data, seen) {
    const { config } = data;
    const all = records(config);
    const now = Date.now();
    const live = (config.crew?.minutes ?? 15) * 60e3;
    const jobs = {}; // number → { n, record }: whoever has it most often is the one it was given to
    const next = {};
    for (const r of all) {
        if (now - r.at > 864e5) continue;
        const pattern = r.source.job && new RegExp(r.source.job, 'g');
        if (!pattern || r.under) continue;
        const key = `${r.source.path}/${r.id}`;
        const old = seen[key] || { size: 0, jobs: {} };
        const lead = Buffer.from(r.source.job.match(/^[^\\([*+?.]+/)?.[0] || '');
        const size = fs.statSync(r.file).size;
        const entry = (next[key] = { size, jobs: { ...old.jobs } });
        if (lead.length < 4) continue; // without fixed words to look for, every line would have to be taken apart
        const fd = fs.openSync(r.file, 'r');
        const piece = Buffer.alloc(CHUNK);
        for (let from = Math.max(0, old.size - 200); from < size; from += CHUNK - 200) {
            const got = piece.subarray(0, fs.readSync(fd, piece, 0, CHUNK, from));
            for (let i = got.indexOf(lead); i >= 0; i = got.indexOf(lead, i + 1)) for (const m of got.subarray(i, i + 160).toString('latin1').matchAll(pattern)) if (!m.index) entry.jobs[m[1]] = (entry.jobs[m[1]] || 0) + 1;
        }
        fs.closeSync(fd);
        for (const [job, n] of Object.entries(entry.jobs)) if (!(jobs[job]?.n >= n)) jobs[job] = { n, record: r };
    }
    const known = new Map();
    const about = (r) => known.get(r) || (known.set(r, facts(config, r, all)), known.get(r));
    return {
        seen: next,
        ofJob: (job) => jobs[job] && about(jobs[job].record),
        session: (id) => {
            const found = all.filter((r) => r.id.startsWith(id));
            return found.length === 1 ? about(found[0]) : undefined;
        },
        // the newest session of whoever `crew.names` calls by this name
        named: (name) => {
            const parts = Object.entries(config.crew?.names || {}).filter(([, n]) => n === name).map(([part]) => part);
            const mine = all.filter((r) => !r.under && parts.some((p) => r.file.replace(/\\/g, '/').includes(p))).sort((a, b) => b.at - a.at)[0];
            return mine && about(mine);
        },
        live: all.filter((r) => now - r.at < live).sort((a, b) => b.at - a.at).map((r) => ({ ...about(r), at: r.at }))
    };
}
