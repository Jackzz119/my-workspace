// server.mjs — the workbench's local server: the page, the project's data, the library's pictures, frozen playable
// builds, and the reader's notes. Listens on 127.0.0.1 only; no dependencies; files are streamed.
//   node server.mjs --data <the project's workbench folder>          (or: node wb.mjs serve …)
// The page is http://localhost:<port>/. A playable build is http://<id>.localhost:<port>/: a site of its own, so its
// saves cannot touch another build's, and its scripts cannot reach the workbench.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { subject } from './text.js';
import { markOf, stateOf } from './states.mjs';
import { HERE, changeNotes, keep, openData, originalPath, previewPath, readIndex, readJson, readApprovals, readLocks, readNotes, setApproval, setLock, writeJson } from './lib.mjs';
import { pieces, readCrew, settings } from './crew.mjs';

const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.jsonl': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.py': 'text/plain; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
    '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.webm': 'video/webm'
};
const SHELL = new Map([['/', 'index.html'], ['/app.js', 'app.js'], ['/player.js', 'player.js'], ['/model.js', 'model.js'], ['/text.js', 'text.js'], ['/style.css', 'style.css'], ['/annotate.js', '../annotate.js']]);
const ASSET = /^[0-9a-f]{16}\.\w{2,5}$/;
const UPLOAD = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };

export function serve(dataDir) {
    const data = openData(dataDir);
    const port = data.config.port || 5180;
    const own = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
    const csp =
        `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; ` +
        `frame-src http://localhost:* http://127.0.0.1:* http://*.localhost:${port}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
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
    const file = (req, res, name, more = {}) => {
        const stat = fs.statSync(name, { throwIfNoEntry: false });
        if (!stat || !stat.isFile()) return send(res, 404, '没有这个文件', 'text/plain; charset=utf-8');
        const tag = `"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
        const head = { 'content-type': TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache', etag: tag, 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes', ...more };
        if (req.headers['if-none-match'] === tag) return res.writeHead(304, head).end();
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
        const from = range ? +range[1] : 0;
        const to = range && range[2] ? Math.min(+range[2], stat.size - 1) : stat.size - 1;
        if (range && from > to) return res.writeHead(416, { 'content-range': `bytes */${stat.size}` }).end();
        if (range) head['content-range'] = `bytes ${from}-${to}/${stat.size}`;
        res.writeHead(range ? 206 : 200, { ...head, 'content-length': Math.max(0, to - from + 1) });
        if (req.method === 'HEAD' || !stat.size) return res.end();
        const stream = fs.createReadStream(name, { start: from, end: to });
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
        for (const dir of ['', 'cards', 'auto', 'prompts']) {
            const full = path.join(data.root, dir);
            if (fs.existsSync(full)) for (const f of fs.readdirSync(full)) if (f.endsWith('.json')) times.push(`${f}:${fs.statSync(path.join(full, f), { throwIfNoEntry: false })?.mtimeMs}`);
        }
        let h = 0;
        for (const c of times.join()) h = (h * 31 + c.charCodeAt(0)) | 0;
        return (h >>> 0).toString(36);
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
    const boot = () => {
        const fresh = openData(data.root);
        const auto = readJson(data.auto('standing.json'), {});
        const approved = readApprovals(data);
        const cards = fresh.cards().map((c) => ({ id: c.id, name: c.name, ...standing(c, auto, approved), group: c.group, repo: c.repo || fresh.config.repos?.[0]?.name || '', brief: c.brief, cover: c.cover, made: c.made?.kind, notes: c.notes || [], versions: (c.versions || []).length, latest: (c.versions || []).at(-1)?.when, hands: c.hands || pieces(c).filter((x) => x.kind === 'versions').at(-1)?.item.hands }));
        const out = { title: fresh.config.title, about: fresh.config.about, cards, demos: fresh.config.demos || [], now: readJson(data.auto('now.json'), {}), rounds: readJson(data.auto('rounds.json'), []), tracks: readJson(data.auto('tracks.json'), []), notify: { who: fresh.config.notify?.who, minutes: wait / 60e3, failed: unsent }, notes: readNotes(data), locks: readLocks(data), crew: readCrew(data), ...settings(fresh.config) };
        return { rev: revision(), port, ...out, assets: sizes(out) };
    };
    const standing = (card, auto, approved) => {
        const { inGame = null, known = [] } = auto[card.id] || {};
        const given = approved.find((a) => a.card === card.id);
        const holds = !!given && given.mark === markOf(card);
        return { state: stateOf(card, known, inGame, holds), known, approved: given && { at: given.at, holds } };
    };
    const card = (id) => {
        const file = data.cardFile(id);
        if (!/^[\w-]+$/.test(id) || !fs.existsSync(file)) return null;
        const value = readJson(file);
        const used = prompts([...promptKeys(value)]);
        const code = readJson(data.auto('code.json'), {})[id] || {};
        return { card: value, prompts: used, code, assets: sizes([value, used]) };
    };
    const alive = (url) =>
        new Promise((ok) => {
            const { hostname, port: p } = new URL(url);
            const socket = net.connect({ host: hostname === 'localhost' ? '127.0.0.1' : hostname, port: p || 80, timeout: 600 });
            const end = (v) => (socket.destroy(), ok(v));
            socket.on('connect', () => end(true)).on('error', () => end(false)).on('timeout', () => end(false));
        });

    // ---- reading the project again, only while someone has the page open ----
    let refreshed = Date.now() - 60e3;
    let running = null;
    const refresh = () =>
        (running ||= new Promise((ok) => {
            refreshed = Date.now();
            const child = spawn(process.execPath, [path.join(HERE, 'wb.mjs'), 'refresh', '--data', data.root], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
            let err = '';
            child.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
            child.on('error', (e) => ((running = null), ok({ ok: false, error: e.message })));
            child.on('close', (code) => ((running = null), ok({ ok: code === 0, error: err.trim() })));
        }));

    // ---- telling whoever handles the notes, once the reader has stopped writing for a while ----
    // The command is the project's (notify.command); it is told how many, never what they say. What was told is kept, so
    // a note written just before the server stops is told after it starts again.
    const wait = (data.config.notify?.minutes ?? 3) * 60e3;
    const toldFile = data.auto('told.json');
    let unsent = '';
    let timer;
    const untold = () => {
        const last = readJson(toldFile, { at: '' }).at;
        return readNotes(data).filter((n) => n.state === 'open' && n.saved > last);
    };
    const tell = () => {
        const list = untold();
        const command = openData(data.root).config.notify?.command;
        if (!list.length || !command) return;
        const upTo = list.map((n) => n.saved).sort().at(-1);
        const child = spawn(command.replaceAll('{n}', String(list.length)), { shell: true, cwd: data.at('.'), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], timeout: 60e3 });
        let err = '';
        child.stderr.on('data', (d) => (err = (err + d).slice(-500)));
        child.on('error', (e) => (err = e.message));
        child.on('close', (code) => {
            unsent = code === 0 ? '' : new Date().toISOString();
            if (code === 0) writeJson(toldFile, { at: upTo });
            else console.error(`通知没发出去：${err.trim()}`);
            if (code !== 0) soon(5 * 60e3);
        });
    };
    const soon = (ms = wait) => (clearTimeout(timer), (timer = setTimeout(tell, ms)));
    if (untold().length) soon();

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
    const writeNote = async (req, res, id) => {
        if (!/^[\w-]{4,40}$/.test(id)) return send(res, 400, { error: '编号不对' });
        if (req.method === 'DELETE') {
            changeNotes(data, (notes) => {
                const i = notes.findIndex((n) => n.id === id && n.state !== 'done');
                if (i >= 0) notes.splice(i, 1);
            });
            return send(res, 200, { ok: true });
        }
        const from = JSON.parse((await body(req, 64e3)).toString('utf8'));
        const next = {};
        for (const [k, n] of Object.entries({ at: 40, addr: 200, view: 300, tag: 60, note: 8000, kind: 1, loc: 200, quote: 1200, path: 600 })) if (text(from[k], n) !== undefined) next[k] = text(from[k], n);
        for (const k of ['pos', 'off']) if (Number.isFinite(from[k])) next[k] = from[k];
        if (/^(now|next)$/.test(from.plan)) next.plan = from.plan;
        next.saved = new Date().toISOString();
        if (Array.isArray(from.imgs)) next.imgs = from.imgs.filter((v) => ASSET.test(v)).slice(0, 6);
        changeNotes(data, (notes) => {
            const old = notes.find((n) => n.id === id);
            if (old) Object.assign(old, next);
            else notes.push({ id, state: 'open', ...next });
        });
        soon();
        send(res, 200, { ok: true });
    };
    const writeLock = async (req, res) => {
        const from = JSON.parse((await body(req, 8e3)).toString('utf8'));
        const addr = subject(text(from.addr, 200));
        if (!addr) return send(res, 400, { error: '没说锁哪里' });
        setLock(data, { addr, seen: text(from.addr, 200), view: text(from.view, 300), at: new Date().toISOString() }, from.on === true);
        send(res, 200, readLocks(data));
    };
    const approve = async (req, res) => {
        const from = JSON.parse((await body(req, 8e3)).toString('utf8'));
        const card = openData(data.root).cards().find((c) => c.id === from.card);
        if (!card) return send(res, 400, { error: '没有这张卡' });
        setApproval(data, card.id, markOf(card), from.on === true);
        send(res, 200, boot());
    };
    const upload = async (req, res) => {
        const ext = UPLOAD[req.headers['content-type']];
        if (!ext) return send(res, 415, { error: '只收图片' });
        const bytes = await body(req, 12e6);
        const temp = path.join(data.library, `upload-${process.pid}-${Date.now()}${ext}`);
        fs.mkdirSync(data.library, { recursive: true });
        fs.writeFileSync(temp, bytes);
        try {
            const { ids, problems } = keep(data.library, [{ file: temp, name: '批注附图' }]);
            if (!ids[0]) return send(res, 400, { error: problems.join('；') });
            send(res, 200, { id: ids[0] });
        } finally {
            fs.rmSync(temp, { force: true });
        }
    };

    const route = async (req, res) => {
        const host = String(req.headers.host || '').toLowerCase();
        const url = new URL(req.url, 'http://x');
        const where = decodeURIComponent(url.pathname);
        const read = req.method === 'GET' || req.method === 'HEAD';
        const demo = /^([a-z0-9-]+)\.localhost:(\d+)$/.exec(host);
        if (demo && +demo[2] === port) {
            if (!read) return send(res, 405, '只能看', 'text/plain; charset=utf-8');
            const full = inside(path.join(data.library, 'demos', demo[1]), where.endsWith('/') ? where + 'index.html' : where);
            // a build with a debug panel opens with it folded: the setting names the button to press
            const fold = full && /\.html$/.test(full) && url.searchParams.has('debug') && (openData(data.root).config.demos || []).find((d) => d.id === demo[1])?.fold;
            if (fold && req.method === 'GET') return send(res, 200, fs.readFileSync(full, 'utf8') + `<script>{const t=setInterval(()=>{const b=document.querySelector(${JSON.stringify(fold).replace(/</g, '\\u003c')});if(b){clearInterval(t);b.click()}},100);setTimeout(()=>clearInterval(t),2e4)}</script>`, TYPES['.html']);
            return full ? file(req, res, full) : send(res, 404, '没有', 'text/plain; charset=utf-8');
        }
        // any other name pointed at this address is somebody else's page
        if (!own.has(host)) return send(res, 421, '不认识这个地址', 'text/plain; charset=utf-8');
        if (!read) {
            if (!mine(req)) return send(res, 403, { error: '只收工作台自己的页面写来的' });
            if (where.startsWith('/api/notes/') && /^(PUT|DELETE)$/.test(req.method)) return writeNote(req, res, where.slice(11));
            if (where === '/api/locks' && req.method === 'PUT') return writeLock(req, res);
            if (where === '/api/approve' && req.method === 'PUT') return approve(req, res);
            if (where === '/api/image' && req.method === 'POST') return upload(req, res);
            if (where === '/api/refresh' && req.method === 'POST') return send(res, 200, await refresh());
            return send(res, 404, { error: '没有这个接口' });
        }
        if (SHELL.has(where)) return file(req, res, path.join(HERE, SHELL.get(where)), where === '/' ? { 'content-security-policy': csp, 'referrer-policy': 'no-referrer' } : {});
        if (where === '/api/rev') {
            if (Date.now() - refreshed > (data.config.everySeconds || 120) * 1000) refresh();
            return send(res, 200, { rev: revision(), refreshing: !!running });
        }
        if (where === '/api/boot') return send(res, 200, boot());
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
            const live = (openData(data.root).config.demos || []).filter((d) => d.url);
            return send(res, 200, Object.fromEntries(await Promise.all(live.map(async (d) => [d.id, await alive(d.url)]))));
        }
        if (where.startsWith('/api/card/')) {
            const found = card(where.slice(10));
            return found ? send(res, 200, found) : send(res, 404, { error: '没有这张卡' });
        }
        const asset = /^\/(a|p|_blob)\/([^/]+)$/.exec(where);
        if (asset && ASSET.test(asset[2])) {
            const [full, small] = [originalPath(data.library, asset[2]), previewPath(data.library, asset[2])];
            const order = asset[1] === 'p' ? [small, full] : [full, small];
            return file(req, res, order.find((f) => fs.existsSync(f)) || order[0], { 'cache-control': 'private, max-age=31536000, immutable' });
        }
        send(res, 404, '没有这一页', 'text/plain; charset=utf-8');
    };

    const server = http.createServer((req, res) => {
        route(req, res).catch((err) => {
            console.error(err);
            if (!res.headersSent) send(res, err instanceof SyntaxError || err instanceof URIError ? 400 : 500, { error: err.message });
            else res.destroy();
        });
    });
    server.on('error', (err) => {
        console.error(err.code === 'EADDRINUSE' ? `端口 ${port} 已经有人在用：工作台多半已经开着，直接打开 http://localhost:${port}/` : err.message);
        process.exit(1);
    });
    server.listen(port, '127.0.0.1', () => console.log(`工作台开着：http://localhost:${port}/`));
    return server;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(path.join(HERE, 'server.mjs'))) {
    const i = process.argv.indexOf('--data');
    serve(i > 0 ? process.argv[i + 1] : 'ai/workbench');
}
