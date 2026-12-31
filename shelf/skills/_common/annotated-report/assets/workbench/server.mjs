// server.mjs — the workbench's local server: the page, the project's data, the library's pictures, frozen playable
// builds, and the reader's notes. Listens on 127.0.0.1 only; no dependencies; files are streamed.
//   node server.mjs --data <the project's workbench folder>          (or: node wb.mjs serve …)
// The page is http://localhost:<port>/. A playable build is http://<id>.localhost:<port>/: a site of its own, so its
// saves cannot touch another build's, and its scripts cannot reach the workbench.
// Used on this machine only: a request that says it was passed on by something in between is refused.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { nameOf, subject } from './text.js';
import { markOf } from './states.mjs';
import { look, presetOf } from './presets.mjs';
import { HERE, TYPES, allNotes, backup, changeNotes, everyNote, full as isFull, keep, openData, openFound, originalPath, previewPath, readIndex, readJson, readApprovals, readLocks, readNotes, remove, saveNote, setApproval, setLock, soon, unreadable, writeJson } from './lib.mjs';
import { shellId } from './shells.mjs';
import { plainTemplates, scriptsOf, topOf, withLayer } from '../inline.mjs';
import { NOTE, noteId, tooLong } from './line.js';
import { BLOB, blobPath, current, oldDir, reportsOf } from './editions.mjs';
import { signIn } from './use.mjs';
import { readDecisions, shut } from './overview.mjs';
import { answered, hash, holding, loose, underway } from './merge.mjs';
import { pieces, readCrew, settings } from './crew.mjs';

const SHELL = new Map([['/app.js', 'app.js'], ['/player.js', 'player.js'], ['/model.js', 'model.js'], ['/out.js', 'out.js'], ['/text.js', 'text.js'], ['/style.css', 'style.css'], ['/overview.js', 'overview.js'], ['/overview.css', 'overview.css'], ['/parts.js', 'parts.js'], ['/report.js', 'report.js'], ['/trail.js', 'trail.js'], ['/line.js', 'line.js'], ['/ways.js', 'ways.js'], ['/annotate.js', '../annotate.js']]);
const ASSET = /^[0-9a-f]{16}\.\w{2,5}$/;
const PLAIN = { 'content-type': 'text/plain; charset=utf-8' };
const SCRIPT = /\.m?js$/i;
const UPLOAD = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };

// A report is a page somebody made; it runs in a sandbox: it can draw and be written on
// (bridge.js), and can neither read this server nor send anything out.
const piece = (name, set) => Object.entries(set).reduce((code, [k, v]) => code.replaceAll(k, () => v), fs.readFileSync(path.join(HERE, name), 'utf8')).replace(/<\/script/gi, '<\\/script');
// `here`: { id, name, blob, n }, which page of which edition this is
const bridged = (page, here) => {
    // the notes layer it was made with may be from before the one that can keep words here: today's goes in its place
    const { html, left } = withLayer(page);
    // before anything of the page: a script above its <head> would run first, and a <head> in a comment is none
    const cut = topOf(html);
    // a shadow root written into the page is closed to bridge.js, which has to see every frame: it stays a plain template
    const rest = plainTemplates(html.slice(cut));
    const once = crypto.randomBytes(16).toString('base64');
    const all = `${html.slice(0, cut)}<script>${piece('bridge.js', { __HERE__: JSON.stringify({ ...here, left }), __MAX__: NOTE, __ONCE__: once })}</script>${rest}`;
    return { html: all, scripts: mayRun(all, once) };
};
// Which scripts may run: the ones in the page as it is sent, each by its content. Every other way in is shut. One of them
// matters: a page exchanged for a `javascript:` address is a new one with no bridge.js in front of it, and there all that
// was taken away is back. `once`: what bridge.js puts on a script that the page's own scripts make. A browser takes that
// mark for an address outside as well, which would carry the notes there: so there is a second rule, a header of its own,
// that knows no mark and no address. What runs has to pass both.
const mayRun = (html, once) => {
    const sum = (x) => crypto.createHash('sha256').update(html.slice(x.from, x.to).replace(/\r\n?/g, '\n').replace(/\0/g, '\ufffd')).digest('base64');
    return `script-src 'unsafe-inline'; script-src-elem 'nonce-${once}' ${[...new Set(scriptsOf(html).map(sum))].map((x) => `'sha256-${x}'`).join(' ')}; script-src-attr 'unsafe-inline'`;
};
// What the rules above leave open: a browser asks for a name (`words.example.com`) before it is told no, and fetches a page
// ahead of time. This one is asked before either, by the browsers that know it (Chrome since 152).
// Firefox does not, and looks up the name of every link on the page: `x-dns-prefetch-control` stops that
const REACH = '(response-origin "https://fonts.googleapis.com/*" "https://fonts.gstatic.com/*")';
const NO_ADDRESS = "script-src 'unsafe-inline'";
// a drawing opened as a page of its own runs scripts as well, with nothing in front of them: there none may
const cage = (host, id, scripts = "script-src 'none'") =>
    `sandbox allow-scripts allow-modals allow-downloads; default-src 'none'; ${scripts}; style-src 'unsafe-inline' https://fonts.googleapis.com; ` +
    `font-src data: https://fonts.gstatic.com; img-src data: blob: ${host}/r/${id}/ ${host}/_blob/; media-src data: blob: ${host}/r/${id}/; connect-src 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`;

export function serve(dataDir) {
    const data = openData(dataDir);
    const port = data.config.port || 5180;
    // Which version of the workbench this is. Where nobody held the project to one, whether the skill has a newer one by now.
    const shell = shellId(path.join(HERE, '..'));
    const skill = data.config.shell ? null : process.env.WB_SKILL;
    let seen = { at: 0 };
    const newer = () => {
        if (!skill || !fs.existsSync(skill)) return undefined;
        if (Date.now() - seen.at > 60e3) seen = { at: Date.now(), is: shellId(skill) !== shell || undefined };
        return seen.is;
    };
    const own = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
    // What may stand in a frame: the playable builds of this machine; on a report's own page, that one report and nothing else
    const csp = (frames) => `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self'; connect-src 'self'; frame-src ${frames}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
    const builds = `http://localhost:* http://127.0.0.1:* http://*.localhost:${port}`;
    const frame = (res, req, frames) => file(req, res, path.join(HERE, 'index.html'), { 'content-security-policy': csp(frames), 'referrer-policy': 'no-referrer' });
    let index = { at: 0, value: null };
    const assets = () => {
        const at = fs.statSync(path.join(data.library, 'index.json'), { throwIfNoEntry: false })?.mtimeMs ?? 0;
        if (at !== index.at) index = { at, value: readIndex(data.library).assets };
        return index.value || {};
    };

    const send = (res, code, body, type = 'application/json; charset=utf-8', more = {}) => {
        res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...more });
        res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    // fd: the file itself, opened by who asks for it, where its name may lead somewhere else by now. It is closed here
    const file = (req, res, name, more = {}, fd = null) => {
        let open = fd !== null;
        res.on('close', () => open && fs.close(fd, () => {}));
        const stat = open ? fs.fstatSync(fd) : fs.statSync(name, { throwIfNoEntry: false });
        if (!stat || !stat.isFile()) return send(res, 404, '没有这个文件', 'text/plain; charset=utf-8');
        const tag = `"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
        const head = { 'content-type': TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache', etag: tag, 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes', ...more };
        if (req.headers['if-none-match'] === tag) return res.writeHead(304, head).end();
        const range = /^bytes=(?:(\d+)-(\d*)|-(\d+))$/.exec(req.headers.range || ''); // from here to there, or the last so many
        const from = !range ? 0 : range[3] ? Math.max(0, stat.size - range[3]) : +range[1];
        const to = range?.[2] ? Math.min(+range[2], stat.size - 1) : stat.size - 1;
        if (range && (from > to || range[3] === '0')) return res.writeHead(416, { 'content-range': `bytes */${stat.size}` }).end();
        if (range) head['content-range'] = `bytes ${from}-${to}/${stat.size}`;
        res.writeHead(range ? 206 : 200, { ...head, 'content-length': Math.max(0, to - from + 1) });
        if (req.method === 'HEAD' || !stat.size) return res.end();
        const stream = fs.createReadStream(name, { fd, start: from, end: to });
        open = false; // the stream closes what it was given, after its last read
        stream.on('error', () => res.destroy());
        res.on('close', () => stream.destroy());
        stream.pipe(res);
    };
    // a path under `base`, or null when it climbs out
    const inside = (base, rest) => {
        const full = path.resolve(base, '.' + path.posix.normalize('/' + rest));
        return full === base || full.startsWith(base + path.sep) ? full : null;
    };

    // ---- what the page asks for ----
    const revision = () => {
        const times = [];
        for (const dir of ['', 'cards', 'auto', 'auto/parts', 'prompts']) {
            const full = path.join(data.root, dir);
            if (fs.existsSync(full)) for (const f of fs.readdirSync(full)) if (f.endsWith('.json')) times.push(`${f}:${fs.statSync(path.join(full, f), { throwIfNoEntry: false })?.mtimeMs}`);
        }
        let h = 0;
        for (const c of times.join()) h = (h * 31 + c.charCodeAt(0)) | 0;
        return (h >>> 0).toString(36);
    };
    // what can be played: what the settings list, and before it whatever a line's register names that is not in there.
    // For one that is in both, the register has the newer words and address, and says whether it can be played yet.
    const demos = (config = openData(data.root).config) => {
        const own = config.demos || [];
        const told = (readJson(data.auto('now.json'), {}).lines || []).flatMap((l) => l.plays || []);
        const place = (d) => d.url && d.url.replace('//localhost', '//127.0.0.1').replace(/[/]*([?#].*)?$/, '');
        const same = (p, d) => p.name === d.name || (p.url && place(p) === place(d));
        const bare = (url) => url.replace(/[?#].*$/, '');
        const latest = (d) => {
            const p = (d.url || d.making) && told.find((x) => same(x, d));
            if (!p) return d;
            const { url, making, ...rest } = d;
            const panel = typeof p.panel === 'string' || p.panel === false ? p.panel : d.panel;
            return { ...rest, ...(p.url ? { url: url && place(p) === place(d) ? url : bare(p.url) } : { making: p.making }), about: p.about || d.about, cover: p.cover || d.cover, ...(panel !== undefined && { panel }) };
        };
        return [...told.filter((p) => !own.some((d) => same(p, d))).map((p) => ({ ...p, told: true, ...(p.url && { url: bare(p.url) }) })), ...own.map(latest)];
    };
    const idsIn = (value, out = new Set()) => {
        if (typeof value === 'string') ASSET.test(value) && out.add(value);
        else if (value && typeof value === 'object') for (const v of Object.values(value)) idsIn(v, out);
        return out;
    };
    const sizes = (value) => {
        const all = assets();
        return Object.fromEntries([...idsIn(value)].map((id) => [id, all[id] ? { w: all[id].w, h: all[id].h, frames: all[id].frames, original: !!all[id].original, name: all[id].name, made: all[id].made } : { missing: true }]));
    };
    const prompts = (keys) => {
        const books = {};
        return Object.fromEntries(keys.map((key) => {
            const [book, id] = key.split(/\/(.+)/);
            books[book] ??= readJson(path.join(data.root, 'prompts', `${book}.json`), {});
            return [key, books[book][id] || null];
        }));
    };
    const promptKeys = (value, out = new Set()) => {
        if (Array.isArray(value)) value.forEach((v) => promptKeys(v, out));
        else if (value && typeof value === 'object')
            for (const [k, v] of Object.entries(value)) k === 'prompt' || k === 'prompts' ? [].concat(v).forEach((p) => typeof p === 'string' && out.add(p)) : promptKeys(v, out);
        return out;
    };
    // what a card has not caught up with: rows of a register that say something else since, files its model was made from.
    // Worked out when asked for, so a card that has been put right is right at once.
    const lagging = () => {
        const { lines = [], old = [] } = readJson(data.auto('now.json'), {});
        const rows = new Map(lines.flatMap((l) => l.done || []).map((d) => [d.at, d]));
        return (c) => {
            const late = Object.entries(c.rows || {}).filter(([at, mark]) => rows.has(at) && rows.get(at).mark !== mark).map(([at]) => ({ name: rows.get(at).name, issue: rows.get(at).issue, final: rows.get(at).final }));
            const files = old.filter((o) => o.card === c.id).map((o) => o.file);
            return { ...(late.length && { late }), ...(files.length && { old: files }) };
        };
    };
    // the pages of a report from before there were editions: their names only
    const pagesIn = (dir) => (fs.existsSync(dir) ? Object.fromEntries(fs.readdirSync(dir, { recursive: true }).filter((f) => /\.html?$/i.test(f)).map((f) => [f.split(path.sep).join('/'), ''])) : {});
    const boot = () => {
        everyNote(data); // unreadable: said so, before anything looks as if there were none
        const fresh = openData(data.root);
        const behind = lagging();
        const auto = readJson(data.auto('standing.json'), {});
        const approved = readApprovals(data);
        const P = presetOf(fresh.config);
        const overview = fresh.config.overview ? answered(readJson(data.auto('overview.json'), null), readDecisions(data), fresh.config.overview.decide === true) || undefined : undefined;
        // closed while it runs: what was chosen until now does not wait there for the day they are opened again
        if (overview?.closed && readDecisions(data).some(loose)) data.soon(() => changeNotes(data, (_, all) => void (openData(data.root).config.overview?.decide === true || shut(all.decisions)))).catch(() => {});
        const cards = fresh.cards().map((c) => ({ id: c.id, name: c.name || c.id, ...standing(P, c, auto, approved, overview?.things || []), group: c.group, repo: c.repo || fresh.config.repos?.[0]?.name || '', brief: c.brief, cover: c.cover, made: c.made?.kind, ...behind(c), notes: c.notes || [], versions: (c.versions || []).length, latest: (c.versions || []).at(-1)?.when, hands: c.hands || pieces(c).filter((x) => x.kind === 'versions').at(-1)?.item.hands }));
        const out = { overview, look: look(P), title: fresh.config.title, about: fresh.config.about, cards, demos: demos(fresh.config), panel: fresh.config.panel, reports: reportsOf(data).map((r) => ({ ...r, editions: r.editions.map(({ page, files, ...e }) => ({ ...e, pages: e.old ? pagesIn(oldDir(data, r.id)) : page && { 'index.html': page, ...Object.fromEntries(Object.entries(files || {}).filter(([, b]) => /\.html?$/.test(b))) } })) })), now: readJson(data.auto('now.json'), {}), rounds: readJson(data.auto('rounds.json'), []), tracks: readJson(data.auto('tracks.json'), []), parts: fresh.config.parts?.map(({ id, file, at, when, whole }) => ({ id, file, at, when, whole: at === 'card' && whole || undefined, data: at === 'card' ? undefined : readJson(data.auto(`parts/${id}.json`), null) })), say: !!fresh.config.notify, // it was set up to be told once: say on the page that nobody is any more
             notes: readNotes(data), locks: readLocks(data), crew: readCrew(data), ...settings(fresh.config) };
        return { rev: revision(), port, ...out, assets: sizes(out) };
    };
    const standing = (P, card, auto, approved, things) => {
        const { inGame = null, known = [] } = auto[card.id] || {};
        const given = approved.find((a) => a.card === card.id);
        const holds = !!given && given.mark === markOf(card);
        const id = P.stateOf(card, { issues: known, there: inGame, approved: holds, things });
        return { state: P.states.find((s) => s.id === id)?.name || id, known, approved: given && { at: given.at, holds } };
    };
    const card = (id) => {
        const file = data.cardFile(id);
        if (!/^[\w-]+$/.test(id) || !fs.existsSync(file)) return null;
        const value = readJson(file);
        const used = prompts([...promptKeys(value)]);
        const code = readJson(data.auto('code.json'), {})[id] || {};
        return { card: value, prompts: used, code, ...lagging()(value), assets: sizes([value, used]) };
    };
    const alive = (url) =>
        new Promise((ok) => {
            if (!URL.canParse(url)) return ok(false); // typed by hand: a wrong one is not up, and the others are still looked at
            const { protocol, hostname, port: p } = new URL(url);
            const socket = net.connect({ host: hostname === 'localhost' ? '127.0.0.1' : hostname.replace(/^\[|\]$/g, ''), port: p || (protocol === 'https:' ? 443 : 80), timeout: 600 });
            const end = (v) => (socket.destroy(), ok(v));
            socket.on('connect', () => end(true)).on('error', () => end(false)).on('timeout', () => end(false));
        });

    // ---- reading the project again, only while someone has the page open ----
    let refreshed = 0; // not since this opened: whoever looks first sets off a reading
    let glanced = 0; // who is at what and what they have so far: looked at more often than the rest, and in a second or two
    let running = null;
    let reading; // the number of the process that is at it: it goes on when this one is stopped, and `wb stop` waits for it
    const failed = {}; // why the last look of each kind came to nothing, if it did: the page goes on showing what was read before
    const start = (quick) =>
        new Promise((ok) => {
            glanced = Date.now();
            if (!quick) refreshed = glanced;
            const child = spawn(process.execPath, [path.join(HERE, 'wb.mjs'), 'refresh', ...(quick ? ['--quick'] : []), '--data', data.root], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
            reading = child.pid;
            let err = '';
            child.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
            const end = (error) => {
                running = null;
                reading = undefined;
                failed[quick ? 'quick' : 'whole'] = error;
                if (!quick && !error) failed.quick = ''; // a whole one begins with all that a quick one reads
                ok({ ok: !error, error });
            };
            child.on('error', (e) => end(e.message));
            child.on('close', (code) => end(code === 0 ? '' : err.trim() || `退出码 ${code}`));
        });
    const refresh = async (quick) => {
        while (!quick && running?.quick) await running; // a short look that is on its way is not what was asked for
        return (running ||= Object.assign(start(quick), { quick }));
    };
    // is there anything a short look would read: a command that says who is at what, or registers
    const short = () => {
        try {
            const { work, lines } = openData(data.root).config;
            return !!(work?.command || lines?.registers?.length);
        } catch {
            return false; // being written this moment
        }
    };
    // the short look first: whoever opens the page after hours sees who is doing what within seconds, and the long one follows
    const due = () => {
        const late = (at, seconds) => Date.now() - at > seconds * 1000;
        const whole = late(refreshed, data.config.everySeconds || 120);
        if (late(glanced, data.config.quickSeconds || 30) && short()) refresh(true);
        if (whole) refresh();
    };

    // Nobody is told of a note or a choice: they wait here until the reader says, where the two of them talk, that it is ready.

    const body = (req, max) =>
        new Promise((ok, bad) => {
            const parts = [];
            let size = 0;
            req.on('data', (d) => ((size += d.length) > max ? (bad(new Error('太大了')), req.destroy()) : parts.push(d)));
            req.on('end', () => ok(Buffer.concat(parts)));
            req.on('error', bad);
        });
    // Writes come from the page itself, never from another site open in the same browser: the browser's own Origin and
    // Sec-Fetch-Site must say so, and the extra header cannot be sent across sites without asking first.
    const mine = (req) => {
        const site = req.headers['sec-fetch-site'];
        return req.headers.origin === `http://${req.headers.host}` && (!site || site === 'same-origin') && req.headers['x-workbench'] === '1';
    };
    const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : undefined);
    // `via`: the report this came through. A page somebody made wrote it, or the reader did in that page: nobody can tell which.
    // So it may only touch that report's own notes, and what it changes or takes away is kept.
    const writeNote = async (req, res, id, via) => {
        if (!noteId(id)) return send(res, 400, { error: '编号不对' });
        const report = via && reportOf(via);
        if (via && !report) return send(res, 404, { error: '没有这份报告' });
        const strange = (n) => via && n && n.report !== via;
        const no = () => send(res, 409, { error: '不是这份报告的批注' });
        // What the page says the note was when its reader began (`base`: every wording it may have had for them). It is written
        // over, or taken away, only while it still is one of those; and one that was taken away does not come back by itself.
        const astray = (old, base, note) => {
            if (!old || old.note === note) return old?.state === 'deleted' && base ? { gone: 'deleted' } : null;
            if (old.state === 'deleted') return { gone: 'deleted' };
            return base && !base.includes(old.note) ? { gone: 'changed' } : null;
        };
        const late = (at) => send(res, 409, { ...at, error: at.gone === 'deleted' ? '这条在别的页面删掉了' : '这条在别的页面改过了' });
        const said = (v) => (Array.isArray(v) ? v.filter((x, i) => typeof x === 'string' && (!i || i > v.length - 10)) : undefined); // always the first: what was there when the reader began
        if (req.method === 'DELETE') {
            const base = said(JSON.parse((await body(req, 1e6)).toString('utf8') || 'null')?.base);
            const other = await data.soon(() => changeNotes(data, (notes) => {
                const old = notes.find((n) => n.id === id);
                if (strange(old)) return true;
                if (base && old?.state === 'open' && !base.includes(old.note)) return { gone: 'changed', now: old.note };
                if (old?.state === 'open') Object.assign(old, { state: 'deleted', deleted: new Date().toISOString() }); // kept, or a copy put back later would bring it back
            }));
            return other?.gone ? late(other) : other ? no() : send(res, 200, { ok: true });
        }
        const from = JSON.parse((await body(req, 1e6)).toString('utf8'));
        if (tooLong(from.note)) return send(res, 413, { error: tooLong(from.note) }); // never cut: the end of it would be gone without a word
        const next = {};
        for (const [k, n] of Object.entries({ at: 40, addr: 200, view: 300, tag: 60, note: 8000, kind: 1, loc: 200, quote: 1200, path: 600, thing: 80, report: 40, build: 40, page: 120, pname: 120 })) if (text(from[k], n) !== undefined) next[k] = text(from[k], n);
        for (const k of ['pos', 'off']) if (Number.isFinite(from[k])) next[k] = from[k];
        if (/^(now|next)$/.test(from.plan)) next.plan = from.plan;
        if (from.was && typeof from.was === 'object') next.was = { lane: text(from.was.lane, 20), text: text(from.was.text, 1000), at: text(from.was.at, 40) };
        if (via) Object.assign(next, { via: '报告', report: via, ...(report.editions.some((e) => e.n === from.on) ? { on: from.on } : {}), addr: next.addr?.startsWith(`报告/${via}/`) ? next.addr : allNotes(data).find((n) => n.id === id)?.addr || `报告/${via}/整份` }), delete next.thing;
        next.saved = new Date().toISOString();
        if (Array.isArray(from.imgs)) next.imgs = from.imgs.filter((v) => ASSET.test(v)).slice(0, 6);
        // the pictures it was written on: kept as long as it is, whatever has come to stand in that place since
        if (Array.isArray(from.pics)) next.pics = from.pics.filter((v) => typeof v === 'string' && ASSET.test(v)).slice(0, 12);
        const base = said(from.base);
        const got = await data.soon(() => changeNotes(data, (notes) => {
            const old = notes.find((n) => n.id === id);
            if (strange(old)) return { strange: true };
            const at = astray(old, base, next.note);
            if (at) return { ...at, now: old.note };
            const was = old?.state;
            saveNote(notes, id, next);
            return { was: was === 'done' && notes.find((n) => n.id === id).state === 'open' ? 'done' : undefined }; // open again
        }));
        if (got.strange) return no();
        if (got.gone) return late(got);
        send(res, 200, { ok: true, was: got.was });
    };
    const writeLock = async (req, res) => {
        const from = JSON.parse((await body(req, 8e3)).toString('utf8'));
        const addr = subject(text(from.addr, 200));
        if (!addr) return send(res, 400, { error: '没说锁哪里' });
        await data.soon(() => setLock(data, { addr, seen: text(from.addr, 200), view: text(from.view, 300), at: new Date().toISOString() }, from.on === true));
        send(res, 200, readLocks(data));
    };
    const approve = async (req, res) => {
        const from = JSON.parse((await body(req, 8e3)).toString('utf8'));
        const card = openData(data.root).cards().find((c) => c.id === from.card);
        if (!card) return send(res, 400, { error: '没有这张卡' });
        await data.soon(() => setApproval(data, card.id, markOf(card), from.on === true));
        send(res, 200, boot());
    };
    // A choice, with what was on screen when it was made. It holds for that wording only, and until somebody starts on it.
    // Looked up, checked and written under one lock, the one `wb begin` and a fresh reading of the sources take as well.
    const decide = async (req, res) => {
        const from = JSON.parse((await body(req, 8e3)).toString('utf8'));
        // switch:decide — a choice may be taken back at any time, whatever has become of the thing or of the buttons
        if (from.choice && openData(data.root).config.overview?.decide !== true) return send(res, 403, { error: '这里的按钮还没打开，现在只能看' });
        const got = await data.soon(() => changeNotes(data, (_, all) => {
            const view = readJson(data.auto('overview.json'), { things: [] });
            const now = view.things.find((t) => t.id === from.thing);
            if (!from.choice) {
                const busy = underway(all.decisions, from.thing, view.links);
                if (busy) return { error: `${busy.taken.who} 已经开始处理，还没有结果，现在不能改。要改就写一句。` };
                const mine = (all.decisions || []).filter((d) => d.thing === from.thing && !d.void && !d.withdrawn);
                if (mine.at(-1)?.taken && !mine.at(-1).result.failed) return { error: `${mine.at(-1).taken.who} 已经处理完了。要改就写一句。` };
                for (const d of mine.filter(loose)) d.withdrawn = new Date().toISOString();
                return { made: null };
            }
            if (!now?.ask) return { error: '这件事已经不用定了' };
            if (now.ask.old) return { error: `${now.ask.old.source}现在读不到，读到了才能点` };
            const option = now.ask.options.find((o) => o.id === from.choice);
            if (!option || from.mark !== now.ask.mark) return { error: '内容刚变过，请看过新的再点' };
            const at = Date.now();
            const list = (all.decisions ||= []);
            const busy = underway(list, now.id, view.links);
            if (busy) return { error: `${busy.taken.who} 已经开始处理，还没有结果，现在不能改。要改就写一句。` };
            const old = holding(list, now);
            if (old?.taken && !old.result.failed) return { error: `${old.taken.who} 已经处理完了。要改就写一句。` };
            const made = { thing: now.id, mark: now.ask.mark, choice: option.id, label: option.label, at: new Date(at).toISOString(), saw: { title: nameOf(now, view.refs), line: now.line, question: now.ask.question, show: now.ask.show, then: now.ask.then, next: option.next } };
            all.decisions = list.filter((d) => d !== old || d.taken).concat(made); // what was started on stays on record
            return { made };
        }));
        if (got.error) return send(res, 409, { error: got.error });
        send(res, 200, got.made ? { choice: got.made.choice, label: got.made.label, at: got.made.at } : null);
    };
    // what one report's page may put into the library altogether, whether a note keeps it or not
    const ROOM = (data.config.reportImagesMB || 30) * 2 ** 20;
    const upload = async (req, res, via) => {
        const ext = UPLOAD[req.headers['content-type']];
        if (!ext) return send(res, 415, { error: '只收图片' });
        const bytes = await body(req, 12e6);
        if (via) {
            const full = await data.soon(() => {
                const used = readJson(data.auto('report-images.json'), {});
                if ((used[via] || 0) + bytes.length > ROOM) return true;
                writeJson(data.auto('report-images.json'), { ...used, [via]: (used[via] || 0) + bytes.length });
            });
            if (full) return send(res, 413, { error: `这份报告的附图满 ${ROOM / 2 ** 20} MB 了` });
        }
        const temp = path.join(data.library, `upload-${process.pid}-${Date.now()}${ext}`);
        fs.mkdirSync(data.library, { recursive: true });
        fs.writeFileSync(temp, bytes);
        try {
            const { ids, problems } = await soon(data.library, () => keep(data.library, [{ file: temp, name: '批注附图', stay: true }], { by: () => signIn(data) }));
            if (!ids[0]) return send(res, 400, { error: problems.join('；') });
            send(res, 200, { id: ids[0] });
        } finally {
            remove(temp);
        }
    };

    const reportOf = (id) => reportsOf(data).find((r) => r.id === id);
    const route = async (req, res) => {
        const host = String(req.headers.host || '').toLowerCase();
        const url = new URL(req.url, 'http://x');
        let where = '';
        try { where = decodeURIComponent(url.pathname); } catch {} // half of a letter is the address of nothing
        if (!where || where.includes('\0')) return send(res, 404, '没有这一页', 'text/plain; charset=utf-8');
        const read = req.method === 'GET' || req.method === 'HEAD';
        const demo = /^([a-z0-9-]+)\.localhost:(\d+)$/.exec(host);
        // nothing that was passed on, whoever passed it: this is for the machine it runs on
        const passed = Object.keys(req.headers).some((k) => /^(x-forwarded-|x-real-ip$|forwarded$|via$|tailscale-)/.test(k));
        if (passed) return send(res, 403, '这个工作台只在它所在的那台电脑上用', 'text/plain; charset=utf-8');
        if (demo && +demo[2] === port) {
            if (!read) return send(res, 405, '只能看', 'text/plain; charset=utf-8');
            const full = inside(path.join(data.library, 'demos', demo[1]), where.endsWith('/') ? where + 'index.html' : where);
            // The old address of a report leads on to it, also once its old page is taken off the settings or out of the
            // library. What else lay beside that page is shown as long as it is there.
            const demos = openData(data.root).config.demos || [];
            const listed = demos.find((d) => d.id === demo[1]);
            const played = listed || demos.some((d) => [d.from, d.panelFrom].includes(demo[1]));
            const front = /^\/(index\.html)?$/.test(where) || (/(\/|\.html)$/.test(where) && !(full && fs.existsSync(full)));
            const report = front && (listed?.kind === 'report' ? listed : !played && reportOf(demo[1]));
            if (report) return send(res, 200, `<!doctype html><meta charset="utf-8"><title>${report.id}</title><body style="font:16px/1.7 system-ui;padding:24px"><script>${piece('moved.js', { __PORT__: port, __ID__: report.id })}</script>`, TYPES['.html']);
            // a build with a debug panel opens with it folded, unless the panel is what was asked for: the setting names the button to press
            const fold = full && /\.html$/.test(full) && url.searchParams.has('debug') && !url.searchParams.has('unfold') && listed?.fold;
            if (fold && req.method === 'GET') return send(res, 200, fs.readFileSync(full, 'utf8') + `<script>{const t=setInterval(()=>{const b=document.querySelector(${JSON.stringify(fold).replace(/</g, '\\u003c')});if(b){clearInterval(t);b.click()}},100);setTimeout(()=>clearInterval(t),2e4)}</script>`, TYPES['.html']);
            return full ? file(req, res, full) : send(res, 404, '没有', 'text/plain; charset=utf-8');
        }
        // any other name pointed at this address is somebody else's page
        if (!own.has(host)) return send(res, 421, '不认识这个地址', 'text/plain; charset=utf-8');
        if (!read) {
            if (!mine(req)) return send(res, 403, { error: '只收工作台自己的页面写来的' });
            const via = url.searchParams.get('report') || undefined;
            if (where.startsWith('/api/notes/') && /^(PUT|DELETE)$/.test(req.method)) return writeNote(req, res, where.slice(11), via);
            if (where === '/api/locks' && req.method === 'PUT') return writeLock(req, res);
            if (where === '/api/approve' && req.method === 'PUT') return approve(req, res);
            if (where === '/api/decide' && req.method === 'PUT') return decide(req, res);
            if (where === '/api/image' && req.method === 'POST') return upload(req, res, via);
            if (where === '/api/refresh' && req.method === 'POST') return send(res, 200, await refresh());
            return send(res, 404, { error: '没有这个接口' });
        }
        const page = /^\/r\/([a-z0-9-]+)(\/.*)?$/.exec(where);
        if (page) {
            const report = reportOf(page[1]);
            if (!report && page[1] === 'overview') return res.writeHead(302, { location: '/#/overview' }).end();
            if (!report) return send(res, 404, '没有这份报告', 'text/plain; charset=utf-8');
            if (!page[2]) return res.writeHead(302, { location: `/r/${report.id}/` }).end();
            const rest = /^\/(?:f\/([^/]+)|@(\d+)(\/.*)?)$/.exec(page[2]);
            const more = { 'content-security-policy': cage(host, report.id), 'connection-allowlist': REACH, 'x-dns-prefetch-control': 'off', 'referrer-policy': 'no-referrer' };
            const none = (said = '没有') => send(res, 404, said, 'text/plain; charset=utf-8');
            // a picture or a clip, by its content: any edition's, this report's only
            const words = () => send(res, 200, withLayer(fs.readFileSync(blobPath(data, report.id, rest[1]), 'utf8')).html, PLAIN['content-type']); // a page's source, to work out what is new in it
            if (rest?.[1] && url.searchParams.has('raw') && BLOB.test(rest[1]) && /\.html?$/.test(rest[1])) return fs.existsSync(blobPath(data, report.id, rest[1])) ? words() : none();
            if (rest?.[1]) return BLOB.test(rest[1]) && !/\.html?$/.test(rest[1]) ? file(req, res, blobPath(data, report.id, rest[1]), { ...more, 'cache-control': 'private, max-age=31536000, immutable' }) : none();
            const edition = rest ? report.editions.find((e) => e.n === +rest[2]) : current(report);
            if (!edition) return none();
            if (rest && !rest[3]) return res.writeHead(302, { location: `/r/${report.id}/@${edition.n}/` }).end();
            const name = (rest ? rest[3] : page[2]).slice(1).replace(/(^|\/)$/, '$1index.html');
            const full = edition.old ? inside(oldDir(data, report.id), name) : ((b) => b && blobPath(data, report.id, b))(name === 'index.html' ? edition.page : Object.hasOwn(edition.files || {}, name) && edition.files[name]);
            if (full && /\.html?$/.test(full) && fs.existsSync(full)) {
                const here = { id: report.id, name, blob: edition.old ? '' : path.basename(full), n: edition.n };
                const { html, scripts } = bridged(fs.readFileSync(full, 'utf8'), here);
                return send(res, 200, html, TYPES['.html'], { ...more, 'content-security-policy': [cage(host, report.id, scripts), NO_ADDRESS] });
            }
            if (name === 'index.html' && !(full && fs.existsSync(full))) return none('这一期的网页不在素材库里了。批注都还在');
            return full ? file(req, res, full, SCRIPT.test(full) ? { ...more, ...PLAIN } : more) : none();
        }
        const alone = /^\/report\/([a-z0-9-]+)$/.exec(where);
        if (alone) return reportOf(alone[1]) ? frame(res, req, `http://${host}/r/${alone[1]}/ http://${alone[1]}.localhost:${port}`) : send(res, 404, '没有这份报告', 'text/plain; charset=utf-8');
        if (where === '/') return frame(res, req, builds);
        // a component: only a file the settings name, and only one that really lies in the project's parts folder
        const part = /^\/parts\/([\w-]+\.mjs)$/.exec(where);
        if (part) {
            const [base, full] = [path.join(data.root, 'parts'), path.join(data.root, 'parts', part[1])];
            const named = (openData(data.root).config.parts || []).some((p) => p.file === part[1]);
            const real = named && fs.existsSync(full) && fs.realpathSync(full);
            return real && real === path.join(fs.realpathSync(base), part[1]) ? file(req, res, real) : send(res, 404, '没有这个组件', 'text/plain; charset=utf-8');
        }
        // how a model is read: the one kind of script the library holds that runs, and only when a card names it as that
        const kit = /^\/kit\/([^/]+)$/.exec(where);
        if (kit) return ASSET.test(kit[1]) && openData(data.root).cards().some((c) => (c.model?.versions || []).some((v) => v.kit === kit[1])) ? file(req, res, originalPath(data.library, kit[1])) : send(res, 404, '没有', 'text/plain; charset=utf-8');
        if (SHELL.has(where)) return file(req, res, path.join(HERE, SHELL.get(where)));
        if (where === '/api/rev') {
            due();
            return send(res, 200, { rev: revision(), refreshing: !!running, failed: failed.whole || failed.quick, shell, newer: newer(), unread: !!unreadable(data) });
        }
        // which project's workbench this is: how the command tells an open one from anything else on the port
        if (where === '/api/who') return send(res, 200, { workbench: 1, data: hash(fs.realpathSync(data.root)), pid: process.pid, reading, shell });
        if (where === '/api/boot') return due(), send(res, 200, { ...boot(), refreshing: !!running, failed: failed.whole || failed.quick, shell, newer: newer() });
        if (where === '/api/notes') return send(res, 200, readNotes(data));
        if (where === '/api/makers') {
            const cards = openData(data.root).cards();
            return send(res, 200, cards.flatMap((c) => pieces(c).map(({ item, ...x }) => ({ ...x, card: c.id, name: item.name, hands: item.hands, drew: item.drew, checks: item.checks }))));
        }
        if (where === '/api/history') {
            const log = path.join(data.library, 'history.jsonl');
            const events = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).slice(-3000).map((l) => JSON.parse(l)) : [];
            return send(res, 200, { events: events.sort((a, b) => (a.at < b.at ? -1 : 1)), assets: sizes(events) });
        }
        if (where === '/api/alive') {
            const live = demos().filter((d) => d.url);
            return send(res, 200, Object.fromEntries(await Promise.all(live.map(async (d) => [d.id, await alive(d.url)]))));
        }
        if (where.startsWith('/api/card/')) {
            const found = card(where.slice(10));
            return found ? send(res, 200, found) : send(res, 404, { error: '没有这张卡' });
        }
        // a clip somebody is working on, straight from where it lies: only the ones the last look found
        if (where.startsWith('/live/')) {
            const films = readJson(data.auto('films.json'), {});
            const at = Object.hasOwn(films, where.slice(6)) && films[where.slice(6)];
            // the look follows no links; one put in its place since then is not followed either
            let fd = null;
            try { fd = at ? openFound(at) : null; } catch {}
            return fd === null ? send(res, 404, '这段已经换成新的了', 'text/plain; charset=utf-8') : file(req, res, at, {}, fd);
        }
        const asset = /^\/(a|p|_blob)\/([^/]+)$/.exec(where);
        if (asset && ASSET.test(asset[2])) {
            const [full, small] = [originalPath(data.library, asset[2]), previewPath(data.library, asset[2])];
            const order = asset[1] === 'p' ? [small, full] : [full, small];
            return file(req, res, order.find((f) => fs.existsSync(f)) || order[0], { 'cache-control': 'private, max-age=31536000, immutable', ...(SCRIPT.test(asset[2]) ? PLAIN : {}) });
        }
        send(res, 404, '没有这一页', 'text/plain; charset=utf-8');
    };

    const server = http.createServer((req, res) => {
        route(req, res).catch((err) => {
            console.error(err.unread ? err.message : err);
            if (!res.headersSent) err.unread ? send(res, 423, { error: err.unread, unread: true }) : isFull(err) ? send(res, 507, { error: '硬盘满了，先腾出地方' }) : send(res, err.busy ? 503 : err instanceof SyntaxError || err instanceof URIError ? 400 : 500, { error: err.busy ? err.message.split('\n')[0] : err.message }); // how to clear a lock is for the one at the terminal
            else res.destroy();
        });
    });
    server.on('error', (err) => {
        console.error(err.code === 'EADDRINUSE' ? `端口 ${port} 已经有人在用：多半是页面已经开着，直接打开 http://localhost:${port}/` : err.message);
        process.exit(1);
    });
    // Copies of the notes: one at the start, then whenever they have changed since the last. The commands keep their own.
    let said = '';
    const copy = async () => {
        try {
            await data.soon(() => backup(data));
            said = '';
        } catch (err) {
            if (said !== err.message) console.error(`${new Date().toISOString()} 批注没备份成：${(said = err.message)}`); // once, not every time
        }
    };
    server.on('listening', copy);
    // told to stop: what is being written is finished first, and no lock stays behind
    for (const sign of ['SIGTERM', 'SIGINT']) process.on(sign, () => process.exit(0));
    setInterval(copy, +process.env.WB_BACKUP_MS || 600e3).unref();
    server.listen(port, '127.0.0.1', () => {
        writeJson(data.auto('serve.json'), { pid: process.pid, port, at: new Date().toISOString() }); // for `wb stop`, so that nobody has to guess
        console.log(`页面开着：http://localhost:${port}/`);
    });
    return server;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(path.join(HERE, 'server.mjs'))) {
    const i = process.argv.indexOf('--data');
    serve(i > 0 ? process.argv[i + 1] : 'ai/workbench');
}
