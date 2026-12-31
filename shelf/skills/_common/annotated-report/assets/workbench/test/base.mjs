// base.mjs — checks what the workbench keeps and when it may be written, without a browser. No dependencies:
//   node test/base.mjs              all of it (needs Node 20 and git; a minute or two)
//   node test/base.mjs 备份 开关     only the groups whose names hold one of these words
//   node test/base.mjs --one        one group after the other, in this process
// Each group is a process of its own, with a folder and a port of its own, several at a time: half as many as the computer
// has threads, at most 8, and no more than fit into half of the memory that is not in use; or WB_JOBS=<so many>.
// WB_ASSETS=<another assets folder> checks that copy instead. Everything is made in a temporary folder and removed; only
// processes that were started here are stopped, by number.
import { createHash } from 'node:crypto';
import { fork, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ASSETS = path.resolve(process.env.WB_ASSETS || path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const WIN = process.platform === 'win32';
const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), '工作台 检查-'))); // a space and Chinese in the path, as people have them
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const write = (f, v) => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v, null, 1)));
// not rmSync: on Windows, Node 24 ends without a word when that finds something in use under a path like the one above
const remove = (at) => { const stat = fs.lstatSync(at, { throwIfNoEntry: false }); if (stat?.isDirectory()) { for (const f of fs.readdirSync(at)) remove(path.join(at, f)); fs.rmdirSync(at); } else if (stat) fs.unlinkSync(at); };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
// a folder somebody has open can be neither moved nor deleted on Windows; elsewhere one whose own folder may not be changed
const hold = async (dir) => { if (!WIN) return fs.chmodSync(path.dirname(dir), 0o555), () => fs.chmodSync(path.dirname(dir), 0o755); const c = spawn(process.execPath, ['-e', 'console.log(1);setTimeout(() => {}, 60000)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }); await new Promise((ok) => c.stdout.once('data', ok)); return () => new Promise((ok) => (c.once('exit', ok), c.kill())); };
const until = async (work, ms = 10e3) => { for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await work()) return true; return false; };
const port = +process.env.WB_PORT || (await new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => ok(p)); }); }));
const env = { ...process.env, NODE_NO_WARNINGS: '1' };
for (const k of ['WB_HELD', 'WB_SKILL', 'WB_PORT', 'WB_GROUP', 'CLAUDECODE']) delete env[k];
const results = [];
const is = (name, pass, more = '') => { results.push({ name, pass: !!pass }); console.log(`${pass ? '✓' : '✗'} ${name}${pass || !more ? '' : `\n    ${String(more).trim().slice(0, 600).replace(/\n/g, '\n    ')}`}`); };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let count = 0;
// a project of its own: a repository, a workbench, two sources that say what two files hold
function project({ git = false, assets = ASSETS } = {}) {
    const root = path.join(top, `项目${++count}`);
    fs.mkdirSync(root, { recursive: true });
    const at = path.join(root, 'ai', 'workbench');
    const wb = (...a) => { const r = spawnSync(process.execPath, [path.join(p.assets, 'workbench', 'wb.mjs'), ...a], { cwd: p.cwd, env: p.env, encoding: 'utf8', input: '', timeout: 90e3 }); return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` || `一个字也没打印，退出码 ${r.status ?? r.signal}` }; };
    const p = { root, at, wb, assets, cwd: root, env: { ...env }, config: path.join(at, 'workbench.json'), notes: path.join(at, 'notes.json'), library: path.join(root, 'library') };
    const made = wb('init', at, '--title', '检查', '--library', 'library');
    if (!made.ok) throw new Error(made.out);
    const src = `import fs from 'node:fs';const f=process.argv[2];const v=JSON.parse(fs.readFileSync(f,'utf8'));if(v.slow){fs.writeFileSync(f+'.began','');for(const end=Date.now()+v.slow;Date.now()<end&&fs.existsSync(f);)await new Promise((ok)=>setTimeout(ok,50))}if(v.fail)process.exit(3);console.log(JSON.stringify(v))`; // a slow one goes when its file does
    write(path.join(root, 'src.mjs'), src);
    for (const s of ['a', 'b']) write(path.join(root, `${s}.json`), { items: [] });
    p.set = (change) => { const c = read(p.config); change(c); write(p.config, c); };
    p.set((c) => { c.port = port; c.rounds = [{ id: 'r1', name: '第一期', file: 'meeting.md', tables: [] }]; c.overview = { decide: true, sources: ['a', 'b'].map((id) => ({ id, name: `来源${id}`, command: `node src.mjs ${id}.json` })) }; });
    write(path.join(root, 'meeting.md'), '# 会议\n\n### A-1 改颜色\n\n原话\n');
    write(path.join(root, '图 1.png'), PNG);
    write(path.join(root, 'report.md'), '| 编号 | 结果 |\n|---|---|\n| A-1 | 过 |\n');
    write(path.join(root, 'build', 'index.html'), '<!doctype html><title>构建</title>');
    if (git) for (const a of [['init', '-q'], ['add', '-f', 'ai/workbench/workbench.json', 'src.mjs', 'a.json', 'b.json'], ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'x']]) spawnSync('git', a, { cwd: root });
    return p;
}
const ask = { question: '可以吗', show: [{ title: '原文', text: '一' }], options: [{ id: 'yes', label: '可以', next: '去发' }], then: '发出去' };
const item = (id, more = {}) => ({ id, title: `事 ${id}`, lane: 'you', ask, ...more });
const say = (p, source, items, more = {}) => write(path.join(p.root, `${source}.json`), { items, ...more });
const view = (p) => read(path.join(p.at, 'auto', 'overview.json'));
const thing = (p, id) => view(p).things.find((t) => t.id === id);
const decided = (p, id) => { const all = fs.existsSync(p.notes) ? read(p.notes) : { notes: [] }; const mark = thing(p, id).ask.mark; (all.decisions ||= []).push({ thing: id, mark, choice: 'yes', label: '可以', at: new Date().toISOString(), saw: { title: `事 ${id}`, question: '可以吗', show: ask.show } }); write(p.notes, all); return mark; };
// the number of the list `wb clean` made; and all that lies in a folder, name by name and byte by byte
const listOf = (r) => /cleanup[\\/]([0-9a-f]{6})\.html/.exec(r.out)?.[1];
// the day, as the reader says it: without it nothing is deleted
const DAY = ['--today', new Date().toLocaleDateString('sv')];
// a computer whose clock is so many days wrong; null: right again
const clock = (p, days) => { if (days === null) return delete p.env.NODE_OPTIONS; const f = path.join(p.root, `时钟${days}.mjs`); write(f, `const D = Date, off = ${days} * 864e5; globalThis.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + off); } static now() { return D.now() + off; } };`); p.env.NODE_OPTIONS = `--import=${pathToFileURL(f).href}`; };
const treeOf = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort().map((f) => `${f} ${createHash('sha256').update(fs.readFileSync(f)).digest('hex')}`).join('\n');
// what lies in a project's library: put there as it would lie, with its line in the index, and nobody using it for nine days
const stock = (p) => {
    const lib = (...x) => path.join(p.library, ...x); const index = () => read(lib('index.json')); const idle = () => read(lib('idle.json')).since;
    const spots = (k) => [lib('originals', k.slice(0, 2), k), lib('previews', k.slice(0, 2), `${k.slice(0, 16)}.webp`)];
    // from here on what is added was taken in by this project, as the workbench writes it down
    let by; const sign = () => { p.wb('keep', '图 1.png', '--preview'); by = Object.values(index().assets).find((a) => a.by)?.by; };
    const add = (name, more = {}, ext = 'png', body = name, from = path.join(p.root, '素材')) => { const k = `${createHash('sha256').update(name).digest('hex').slice(0, 16)}.${ext}`; const all = fs.existsSync(lib('index.json')) ? index() : { assets: {}, paths: {} }; const file = path.join(from, `${name}.${ext}`).replace(/\\/g, '/'); all.assets[k] = { name: `${name}.${ext}`, from: file, bytes: 2048, made: '2026-01-02T03:04:05.000Z', original: false, by, ...more }; all.paths[file] = { id: k, stamp: '1', by }; write(lib('index.json'), all); write(spots(k)[all.assets[k].original ? 0 : 1], body.padEnd(2048)); return k; };
    const there = (k) => spots(k).some((f) => fs.existsSync(f)) && !!index().assets[k];
    const age = () => { p.wb('clean'); const i = read(lib('idle.json')); for (const k of Object.keys(i.since)) i.since[k] = Date.now() - 9 * 864e5; write(lib('idle.json'), i); };
    const onList = (r) => (listOf(r) ? read(lib(`cleanup/${listOf(r)}.json`)).items : []);
    const card = (at, id, more) => write(path.join(at, 'cards', `${id}.json`), { id, name: id, group: '符号', ...more });
    // all it holds, whatever order the index has it in; without the lists, the recycle place, and how long nobody used what
    const inOrder = (v) => (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, inOrder(v[k])])) : v);
    const goods = () => treeOf(p.library).split('\n').filter((x) => !/[\\/](cleanup|recycle)[\\/]|[\\/](index|idle|unused|used-by)\.json /.test(x)).join('\n') + JSON.stringify(inOrder(index()));
    const at = (r, key) => String(onList(r).find((x) => x.key === key)?.n ?? '没有');
    // as if it had been put into the recycle place so many days earlier
    const older = (code, days) => { const f = lib('recycle', code, 'what.json'); if (fs.existsSync(f)) write(f, { ...read(f), at: read(f).at - days * 864e5 }); };
    const lying = () => (fs.existsSync(lib('recycle')) ? fs.readdirSync(lib('recycle')).sort() : []);
    return { lib, index, idle, spots, sign, add, there, age, onList, card, goods, at, older, lying };
};
// its repository: cards that stood on the trunk until something new took the place of their picture (`once`: `keep` is told
// where), or on a branch of their own (`apart`)
const history = (p, card) => {
    const git = (args, more = {}) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: p.root, encoding: 'utf8', ...more }); if (r.status) throw new Error(`git ${args.join(' ')}：${r.stderr}`); return r.stdout.trim(); };
    const trunk = git(['rev-parse', '--abbrev-ref', 'HEAD']); const n = count; const side = (name) => path.join(top, `${name}${n}`); const file = (id) => `ai/workbench/cards/${id}.json`;
    const put = (id, key, { cwd = p.root, say = id, ...more } = {}) => { card(path.join(cwd, 'ai/workbench'), id, { cover: key, ...more }); git(['add', '-f', file(id)], { cwd }); git(['commit', '-qm', say], { cwd }); return key; };
    let fresh = 0; const swap = (id, cwd) => put(id, `${String(++fresh).padStart(16, '0')}.png`, { cwd });
    const drop = (id, cwd = p.root) => { git(['rm', '-qf', file(id)], { cwd }); git(['commit', '-qm', `-${id}`], { cwd }); };
    const once = (id, key, keep = () => {}) => { put(id, key); keep(git(['rev-parse', 'HEAD'])); swap(id); };
    const apart = (id, key) => { git(['checkout', '-q', '-b', id]); put(id, key); git(['checkout', '-q', trunk]); };
    return { git, trunk, side, file, put, drop, swap, once, apart };
};
// what the code itself says is in use, as if ten days had passed: 算 counts, 旧 only an old branch names it, 无 nobody does
const asking = async () => {
    const it = (f) => import(pathToFileURL(path.join(ASSETS, 'workbench', f)).href); const [{ inUse, signIn }, { openData, setHome }] = [await it('use.mjs'), await it('lib.mjs')];
    const look = (root, more = {}) => inUse(Object.assign(openData(root), more), { now: Date.now() + 10 * 864e5 }); const how = (u, x, kind = 'named') => ((x = kind === 'named' ? x.slice(0, 16) : x), u[kind].has(x) ? '算' : u.old[kind].has(x) ? '旧' : '无');
    return { look, how, signIn, openData, setHome };
};
const note = (id, more = {}) => ({ id, state: 'open', kind: 'e', addr: '猫/版本/一', note: `意见 ${id}`, at: new Date().toISOString(), ...more });

// pages drawn into plain objects by page.mjs, from what is given to it
const drawn = (job) => { const at = path.join(top, 'draw.json'); write(at, job); const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'page.mjs'), path.join(ASSETS, 'workbench'), at], { encoding: 'utf8', env, maxBuffer: 2 ** 26 }); try { return JSON.parse(r.stdout); } catch { return { pages: [{ wrong: r.stderr, text: '', anchors: [], labels: [], hrefs: [], things: {} }], errors: [r.stderr] }; } };

// the port, seen from outside; a connection of its own each time: a command run here holds this process up for long enough that one kept from before has been closed meanwhile
const call = (where, { method = 'GET', headers = {}, body } = {}) => new Promise((ok) => {
    const r = http.request({ host: '127.0.0.1', port, path: where, method, agent: false, headers: { host: `localhost:${port}`, ...headers } }, (res) => { const parts = []; res.on('data', (d) => parts.push(d)); res.on('end', () => ok({ code: res.statusCode, head: res.headers, rules: res.rawHeaders.filter((_, i, all) => i % 2 && /^content-security-policy$/i.test(all[i - 1])), body: Buffer.concat(parts) })); });
    r.on('error', (e) => ok({ code: 0, error: e.code }));
    r.end(body);
});
const put = (where, value, method = 'PUT') => { const body = value ? Buffer.from(JSON.stringify(value)) : undefined; return call(where, { method, headers: { origin: `http://localhost:${port}`, 'x-workbench': '1', 'content-type': 'application/json', ...(body ? { 'content-length': body.length } : {}) }, body }); };
const closed = async () => (await call('/')).code === 0;
const mine = new Set(); // the pages opened here, by the number of their process
// this project's copies: a folder of its own in the library's backups (an older version: that folder itself)
const copiesDir = (p) => { const all = path.join(p.library, 'backups'); for (const d of fs.existsSync(all) ? fs.readdirSync(all) : []) { const w = path.join(all, d, 'whose.json'); if (fs.existsSync(w) && fs.realpathSync(read(w).root) === fs.realpathSync(p.at)) return path.join(all, d); } return all; };
const copies = (p) => (fs.existsSync(copiesDir(p)) ? fs.readdirSync(copiesDir(p)).filter((f) => /^notes-.*\.json$/.test(f)).sort() : []);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// a report's page, with a picture and a clip beside it
const page = (p, text, { clip = '0123456789', more = '' } = {}) => { const d = path.join(p.root, 'page'); write(path.join(d, 'index.html'), `<!doctype html><html><head><title>t</title></head><body><h1>${text}</h1><img src="media/图 1.png"><video src="media/a.mp4"></video>${more}</body></html>`); write(path.join(d, 'media/a.mp4'), clip); fs.writeFileSync(path.join(d, 'media/图 1.png'), PNG); return 'page'; };
const marked = (p, id) => new RegExp(`${id}@([0-9a-f]+)`).exec(p.wb('notes', '--all').out)?.[0] || `${id}@none`;
const servePid = (p) => { try { return read(path.join(p.at, 'auto/serve.json')).pid; } catch { return 0; } };
const opened = async (p) => { let r = await later(p, 'start'); if (r.out.includes('没有「start」')) r = await later(p, 'open'); /* an older copy */ const pid = servePid(p); if (pid) mine.add(pid); if (!r.ok) { const log = path.join(p.at, 'auto/serve.log'); console.log(`${r.out}\n${fs.existsSync(log) ? fs.readFileSync(log, 'utf8').slice(-600) : '没有 serve.log'}`); } return { ...r, pid }; };
const shut = async (p) => { const r = await later(p, 'stop'); await until(closed); return r; };
// without holding up this process, which other things are being sent from
function later(p, ...a) { return new Promise((ok) => { const c = spawn(process.execPath, [path.join(p.assets, 'workbench/wb.mjs'), ...a], { cwd: p.cwd, env: p.env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => (out += d)); c.on('exit', (code) => ok({ ok: code === 0, out })); }); }

// what a report's page may say to the page around it: said here by a script, and what comes of it written down
const AROUND = `
const el = () => ({ style: {}, dataset: {}, isConnected: true, kids: [], setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; }, addEventListener() {}, append() {}, replaceChildren() {}, remove() {}, contentWindow: { postMessage(m, _, [p]) { port = p; } } });
let port, hear, frame; const store = new Map(); let full = false;
const box = (more = {}) => ({ getItem: (k) => store.get(k) ?? null, setItem(k, v) { if (full) throw new Error('full'); store.set(k, v); }, ...more });
Object.assign(globalThis, { document: { createElement: (t) => { const e = el(); if (t === 'iframe') { frame = e; Object.defineProperty(e, 'src', { get: () => e.at, set: (v) => (e.at = v) }); } return e; }, body: el() }, localStorage: box(), sessionStorage: box(), addEventListener: (t, f) => t === 'message' && (hear = f), open: (u) => (opened.push(u), {}) }); const opened = [];
const went = []; globalThis.location = { search: '', get href() { return 'http://localhost:1/report/rep'; }, set href(v) { went.push(v); } };
const asked = [], links = []; globalThis.DOMParser = class { parseFromString() { const at = 'https://out.test/' + links.length; return { querySelectorAll: () => [{ getAttribute: () => at }] }; } }; let live = false; Object.defineProperty(globalThis.navigator, 'userActivation', { get: () => ({ isActive: live }) }); globalThis.fetch = async (u) => (/\\/r\\/rep\\/@/.test(u) ? links.push(u) : asked.push(u), { ok: true, text: async () => 'x' });
const [A, B, C] = ['a', 'b', 'd'].map((c) => c.repeat(16) + '.html'); const PIC = 'c'.repeat(16) + '.png';
const rep = { id: 'rep', name: 'r', editions: [{ n: 1, pages: { 'index.html': B, 'more.html': A } }] };
const boot = { reports: [rep], notes: [], rounds: [{ id: 'r1', name: '一' }], cards: [{ id: 'cat' }], demos: [] }; const sent = [];
const { reports } = await import(process.argv[2]);
const R = reports({ boot: () => boot, api: async (u, o) => (sent.push([u, o]), u.startsWith('/api/image') ? { id: PIC } : true), link: (...p) => '#/' + p.join('/'), stamp: String, listeners: new Set(), afterWrite: async () => {} });
const tick = () => new Promise((ok) => setTimeout(ok, 25)); let heard = [];
const hello = async (more) => { asked.length = 0; heard = []; rep.editions[0].pages['index.html'] = B; R.one('rep'); hear({ source: frame.contentWindow, data: { what: 'workbench-here', id: 'rep', name: 'index.html', n: 1, blob: A, ...more } }); port.onmessage = (e) => heard.push(e.data); await tick(); };
const say = async (m) => (port.postMessage(m), await tick());
const out = {}; const EVIL = '../../../api/boot?';
const part = async (work) => { try { await work(); } catch (e) { out.error = String(e.stack); } };
await part(async () => { await hello({ blob: EVIL }); out.hello = [...asked]; });
await part(async () => { await hello({}); out.fine = [...asked]; await say({ what: 'swapped', state: 'done', blob: EVIL }); rep.editions[0].pages['index.html'] = C; R.look(); await tick(); out.swapped = [...asked]; });
await part(async () => { out.names = []; for (const name of ['../../api/boot', '__proto__', 'constructor']) { await hello({ name, blob: A }); await say({ what: 'place', place: { name, y: 1, open: [] } }); store.set('workbench-trail', '[]'); R.one('rep', { n: 1, place: { name, y: 1, open: [] } }); out.names.push(frame.src); } });
await part(async () => { await hello({}); store.clear(); const d = (text) => ({ text, at: 1, t: { kind: 'n', loc: '', page: '' } }); for (const key of ['__proto__', 'constructor', 'x']) await say({ what: 'draft', key, draft: d('坏') }); await say({ what: 'draft', key: 'n||||', draft: d('好') }); out.keys = Object.keys(JSON.parse(store.get('workbench-drafts:rep') || '{}')).length;
  heard = []; await say({ what: 'draft', key: 'n|a|||', draft: d('一') }); await say({ what: 'draft', key: 'n|b|||', draft: d('长'.repeat(3e6)) }); for (let i = 0; i < 80 && heard.length < 2; i++) await tick(); /* a busy computer takes longer over it */ out.kept = heard.filter((m) => m.what === 'kept').map((m) => m.ok); out.stored = (store.get('workbench-drafts:rep') || '').length;
  heard = []; full = true; await say({ what: 'draft', key: 'n|a|||', draft: d('二') }); full = false; out.full = heard.find((m) => m.what === 'kept')?.ok; });
await part(async () => { await hello({}); went.length = 0; const place = { y: 0, open: [] }; for (const to of ['#/card/cat/versions', '#/card/__proto__', '#/rounds/r1/A-1']) await say({ what: 'go', to, place }); out.went = [...went]; went.length = 0; for (const to of ['https://example.com', '//example.com', 'javascript:1', '#/api/x', null, 7, ['#/now']]) await say({ what: 'go', to, place }); out.stayed = went.length === 0; });
await part(async () => { await hello({}); sent.length = 0; await say({ what: 'image', n: 1, blob: new Blob(['x'], { type: 'text/html' }) }); await say({ what: 'image', n: 2, blob: new Blob(['x'], { type: 'image/png' }) }); out.images = sent.length;
  sent.length = 0; await say({ what: 'set', n: 3, id: 'note0001', value: { kind: 'e', loc: '一', note: 'n', on: 99, imgs: [PIC, '../../x.png', 'e'.repeat(16) + '.png'] } }); out.note = JSON.parse(sent[0][1].body); });
await part(async () => { await hello({}); sent.length = 0; heard = []; for (const id of ['__proto__', 'constructor', 'toString', ['note0001']]) { await say({ what: 'set', n: 5, id, value: { note: 'n' } }); await say({ what: 'delete', n: 5, id }); } out.ids = sent.length;
  sent.length = 0; heard = []; await say({ what: 'set', n: 6, id: 'long0001', value: { note: '字'.repeat(8123) } }); out.long = [sent.length, heard.find((m) => m.n === 6)?.error]; await say({ what: 'set', n: 7, id: 'long0002', value: { note: '字'.repeat(8000) } }); out.most = JSON.parse(sent.at(-1)[1].body).note.length; });
await part(async () => { await hello({}); const old = { 'n||||': { text: '旧标题下', at: 1 }, 'n||||~2': { text: '新标题下', at: 2 } }; const texts = () => Object.values(JSON.parse(store.get('workbench-drafts:rep') || '{}')).map((d) => d.text).sort().join();
  store.clear(); store.set('workbench-drafts:rep', JSON.stringify({ 'n||||': { text: '这里的', at: 3 } })); const n = R.bring('rep', old); out.both = [n, texts()]; R.bring('rep', old); out.twice = texts();
  store.clear(); R.bring('rep', {}); R.bring('rep', old); out.after = texts();
  store.clear(); full = true; const left = R.bring('rep', old); full = false; const none = texts(); out.room = [left, none, R.bring('rep', old), texts()];
  store.clear(); const many = Object.fromEntries(Array.from({ length: 230 }, (_, i) => ['n|' + i + '|||', { text: '第' + i, at: i }])); out.many = R.bring('rep', many); const kept = JSON.parse(store.get('workbench-drafts:rep')); store.set('workbench-drafts:rep', '{}'); const more = R.bring('rep', many); out.rest = [Object.keys(kept).length, more, Object.keys(JSON.parse(store.get('workbench-drafts:rep'))).length]; });
await part(async () => { const PIC2 = 'f'.repeat(16) + '.png', STRANGE = '9'.repeat(16) + '.png'; store.clear(); boot.notes = [{ id: 'note0007', report: 'rep', note: '一', imgs: [PIC2], state: 'open', on: 1 }]; await hello({});
  await say({ what: 'draft', n: 1, key: 'edit|note0007', draft: { text: '改到一半', at: 1, id: 'note0007', imgs: [PIC2, STRANGE] } }); boot.notes = []; sent.length = 0; heard = [];
  await say({ what: 'set', n: 2, id: 'note0008', value: { kind: 'e', loc: '一', note: '另存的', imgs: [PIC2, STRANGE] } }); out.carried = [JSON.parse(sent[0][1].body).imgs, heard.find((m) => m.n === 2)?.value?.less, JSON.parse(store.get('workbench-drafts:rep'))['edit|note0007'].imgs]; });
await part(async () => { await hello({}); store.set('workbench-trail', '[]'); await say({ what: 'go', to: '#/now', place: { name: '../x', y: 5, at: { i: 'a', top: {} }, open: [1, 'x', -2], more: 'z' } }); const { name, y, at, open, ...rest } = JSON.parse(store.get('workbench-trail')).at(-1).place; out.place = { name, y, at, open, ...rest }; });
await part(async () => { links.length = 0; const ask = async (url) => { opened.length = 0; live = true; await say({ what: 'out', url }); await tick(); live = false; await new Promise((ok) => setTimeout(ok, 1100)); return [...opened]; };
  await hello({}); out.links = [await ask('https://out.test/1'), await ask('https://out.test/1?w=1'), [...links]]; rep.editions[0].pages['index.html'] = C; R.look(); await tick(); await say({ what: 'swapped', state: 'done', blob: C }); out.turned = [await ask('https://out.test/1'), await ask('https://out.test/2')]; });
process.stdout.write(JSON.stringify(out)); process.exit(0);
`;

const groups = {
    // the page's own files are never run in here: at least each of them has to be read without a mistake
    async '两份样式不重名'() {
        // both are on every page: a name the overview sets by itself must not be one the cards use, in their styles or their script
        const file = (f) => fs.readFileSync(path.join(process.env.WB_STYLES || path.join(ASSETS, 'workbench'), f), 'utf8');
        const rules = (f) => [...file(f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(',')).map((x) => x.trim());
        const mine = new Set(rules('overview.css').map((x) => /^\.([\w-]+)$/.exec(x)?.[1]).filter((x) => x && x !== 'overview'));
        const cards = new Set([...rules('style.css').flatMap((x) => [...x.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1])), ...[...file('app.js').matchAll(/class: ['"`]([^'"`]*)/g)].flatMap((m) => m[1].split(/\s+/))]);
        const both = [...mine].filter((x) => cards.has(x));
        is('总览里单独写的样式名，卡片那边都没有用', mine.size > 20 && cards.size > 50 && !both.length, both.join());
    },
    async '页面的脚本读得通'() {
        const bad = [];
        for (const dir of ['workbench', '.']) for (const f of fs.readdirSync(path.join(ASSETS, dir)).filter((x) => /\.m?js$/.test(x))) {
            const text = fs.readFileSync(path.join(ASSETS, dir, f), 'utf8');
            const r = spawnSync(process.execPath, [`--input-type=${/^\s*(import|export)\b/m.test(text) ? 'module' : 'commonjs'}`, '--check', '-'], { input: text, encoding: 'utf8', env });
            is(`${f} 没有写错的地方`, r.status === 0, r.stderr);
            if (/\brmSync\(/.test(text)) bad.push(f);
        }
        is('删东西都用自己的 remove，没有一处用 Node 的 rmSync', !bad.length, bad.join('、'));
    },
    // Under a path with Chinese in it, as every one of these folders has: there Node's own way ends the whole process
    async '删掉一样东西'() {
        const dir = path.join(top, '删东西'); const at = (x) => path.join(dir, x); const lib = JSON.stringify(pathToFileURL(path.join(ASSETS, 'workbench/lib.mjs')).href);
        const tries = (names, first = '') => { const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs';import{remove}from ${lib};${first};for(const f of ${JSON.stringify(names.map(at))})try{remove(f);console.log('好了')}catch(e){console.log(e.code)}`], { encoding: 'utf8', env }); return `${r.stdout.trim().split('\n').join()}|${r.status}${r.stderr.slice(0, 300)}`; };
        write(at('外面/要留的'), 'x'); write(at('夹子/里面/再里面/文件'), 'x'); for (const f of ['夹子/里面/链接', '单独的链接']) fs.symlinkSync(at('外面'), at(f), 'junction'); fs.symlinkSync(at('没有'), at('断的链接'), 'junction');
        const all = tries(['夹子', '单独的链接', '断的链接', '从来没有的']); is('文件夹连里面的一起删；链接只删链接，指到的东西还在；本来就没有的不算错', all === '好了,好了,好了,好了|0' && fs.readdirSync(dir).join() === '外面' && fs.existsSync(at('外面/要留的')), all);
        write(at('开着的/里面/文件'), 'x'); const free = await hold(at('开着的/里面')); const held = tries(['开着的']); await free(); is('有程序正开着它：说得出删不了，不会一个字也不说就退出', /^(EBUSY|EPERM|EACCES)\|0$/.test(held) && fs.existsSync(at('开着的/里面')), held);
        const late = tries(['开着的'], WIN ? "const r=fs.rmdirSync;let n=0;fs.rmdirSync=(d)=>{if(n++<3)throw Object.assign(new Error('x'),{code:'ENOTEMPTY'});return r(d)}" : ''); is('里面的刚删掉、Windows 还说文件夹不是空的：等一下再删', late === '好了|0' && !fs.existsSync(at('开着的')), late);
    },
    async '没开时也能写'() {
        const p = project();
        say(p, 'a', [item('x'), item('y'), item('z')]);
        const steps = [
            ['card 开卡', ['card', '猫', '--id', 'cat', '--group', '符号', '--brief', '一只猫'], () => read(path.join(p.at, 'cards/cat.json')).name === '猫'],
            ['card 改状态', ['card', '猫', '--state', '在画'], () => read(path.join(p.at, 'cards/cat.json')).state === '在画'],
            ['add 加一版', ['add', '猫', 'version', '--name', '一', '--change', '改了', '--why', '因为', '--by', '无', '--img', '图 1.png'], () => read(path.join(p.at, 'cards/cat.json')).versions.length === 1],
            ['hand 补谁做的', ['hand', '猫', '--hand', '画|甲|某模型|高'], () => read(path.join(p.at, 'cards/cat.json')).versions[0].hands?.length === 1],
            ['known 写已知问题', ['known', '猫', '--text', '尾巴太短', '--when', 'plan'], () => read(path.join(p.at, 'cards/cat.json')).known.length === 1],
            ['verdict 收验收报告', ['verdict', 'r1', 'report.md', '--name', '验收一', '--checked', '乙|某模型|高'], () => read(p.config).rounds[0].verdicts.length === 1],
            ['demo 收一份能玩的', ['demo', 'one', 'build', '--name', '第一版'], () => read(p.config).demos.some((d) => d.id === 'one') && fs.existsSync(path.join(p.library, 'demos/one/index.html'))],
            ['keep 收素材', ['keep', '图 1.png'], () => Object.keys(read(path.join(p.library, 'index.json')).assets).length > 0],
            ['refresh 重新读', ['refresh'], () => view(p).things.length === 3],
            ['notes 读批注', ['notes'], () => true, () => write(p.notes, { notes: [note('aaaa1111'), note('bbbb2222')] })],
            ['doing 标在改', ['doing', 'aaaa1111', '--who', '甲'], () => read(p.notes).notes[0].who === '甲'],
            ['done 标处理过', ['done', 'aaaa1111', '--reply', '改好了'], () => read(p.notes).notes[0].state === 'done' && read(p.notes).notes[1].state === 'open'],
            ['begin 登记开始', () => ['begin', 'x', '--mark', p.mark, '--who', '甲'], () => read(p.notes).decisions[0].taken.who === '甲', () => (p.mark = decided(p, 'x'))],
            ['end 登记结果', ['end', 'x', '--result', '发了'], () => read(p.notes).decisions[0].result.text === '发了'],
            ['accept 按这次读到的算', ['accept', 'a'], () => view(p).things.length >= 3],
            ['drop 说明不用管了', ['drop', 'y', '--why', '不做了'], () => read(p.notes).dropped.length === 1, () => (say(p, 'a', [item('x'), item('z')]), p.wb('refresh'))],
            ['overview --file 出快照', ['overview', '--file'], () => fs.readdirSync(path.join(p.library, 'snapshots')).some((f) => f.endsWith('.html'))],
            ['take 收回批注', ['take', 'pasted.txt'], () => read(p.notes).notes.some((n) => n.note === '快照里写的'), () => write(path.join(p.root, 'pasted.txt'), `批注｜检查（总览快照 ${fs.readdirSync(path.join(p.library, 'snapshots')).find((f) => f.endsWith('.json')).slice(0, 13)}）\n\n1. [总览/z · 事 z]（编号 abcd1234）\n快照里写的\n`)],
            ['backup 备份', ['backup'], () => copies(p).length > 0],
            ['restore 补回', () => ['restore', copies(p)[0]], () => read(p.notes).notes.length > 0],
            ['report 更新报告', ['report', 'rep', 'page', '--on', '1', '--name', '对比'], () => read(p.notes).reports.rep.editions.length === 1, () => page(p, '第一版')],
            ['report --file 出静态页', ['report', 'rep', '--file'], () => fs.existsSync(path.join(p.library, 'snapshots/报告-rep.html'))],
            ['take 收回静态页上写的', ['take', 'away.txt'], () => read(p.notes).notes.some((n) => n.report === 'rep' && n.note === '静态页上写的'), () => write(path.join(p.root, 'away.txt'), '批注｜对比（工作台的报告 rep 第 1 期 20260101-000000）\n\n1. [留言]（编号 abcd5678）\n静态页上写的\n')],
            ['report-next 翻期', ['report-next', 'rep', 'page', '--from', '1'], () => read(p.notes).reports.rep.editions.length === 2, () => { const v = read(p.notes); v.notes.push(note('repo0001', { report: 'rep', on: 1, state: 'done', doneIn: 1 })); write(p.notes, v); page(p, '第二版'); }],
            ['clean 列出没人用的', ['clean'], () => true],
            ['check 检查', ['check'], (r) => r.out.includes('处不对')],
            ['pin 固定', ['pin'], () => /^[0-9a-f]{12}$/.test(read(p.config).shell)],
            ['open 只看不开', ['open'], () => true]
        ];
        for (const [name, args, good, first] of steps) {
            let r = { out: '' }, pass = false;
            try { first?.(); r = p.wb(...(typeof args === 'function' ? args() : args)); pass = (r.ok || args[0] === 'check') && good(r); } catch (e) { r.out += e.message; }
            const still = await closed();
            is(`没开时：${name}，能用，也没把服务开起来`, pass && still, still ? r.out : '端口上有东西了');
        }
    },
    async '开着关着换着写'() {
        const p = project();
        p.wb('card', '猫', '--id', 'cat', '--brief', '一只猫');
        write(p.notes, { notes: Array.from({ length: 12 }, (_, i) => note(`note${1000 + i}`)) });
        // twelve commands on one card, twelve on the notes, and the page's own writes, while it is opened and closed three times
        const cli = path.join(p.assets, 'workbench', 'wb.mjs');
        const run = (a) => new Promise((ok) => { const c = spawn(process.execPath, [cli, ...a], { cwd: p.root, env: p.env, stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; c.stderr.on('data', (d) => (err += d)); c.on('close', (code) => ok(code === 0 ? '' : err || String(code))); });
        const jobs = [];
        const sent = [];
        let over = false;
        const page = (async () => { for (let i = 0; !over; i++) { const id = `page${1000 + i}`; if ((await put(`/api/notes/${id}`, note(id))).code === 200) sent.push(id); await wait(25); } })();
        const door = (async () => { for (let i = 0; i < 3; i++) { await opened(p); await wait(500); await shut(p); } })();
        for (let i = 0; i < 12; i += 4) await Promise.all([0, 1, 2, 3].flatMap((k) => [run(['known', '猫', '--text', `问题 ${i + k}`, '--when', 'plan']), run(['done', `note${1000 + i + k}`, '--reply', '好'])].map((x) => jobs.push(x))).concat(jobs));
        const errors = (await Promise.all(jobs)).filter(Boolean);
        await door; over = true; await page;
        const [card, all] = [read(path.join(p.at, 'cards/cat.json')), read(p.notes)];
        is('服务来回开关时写：12 条命令加在一张卡上，一条不丢', card.known?.length === 12, `剩 ${card.known?.length}；${errors[0] || ''}`);
        is('服务来回开关时写：标处理过的 12 条都在', all.notes.filter((n) => n.state === 'done').length === 12, errors[0]);
        is(`页面同时写的 ${sent.length} 条，说存好了的都在`, sent.length > 0 && sent.every((id) => all.notes.some((n) => n.id === id)));
        is('没有留下写了一半的文件和锁', !fs.readdirSync(p.at, { recursive: true }).some((f) => /\.tmp$|\.lock/.test(f)), fs.readdirSync(p.at, { recursive: true }).filter((f) => /\.tmp$|\.lock/.test(f)).join());
        // a lock whose owner is gone
        const dead = spawnSync(process.execPath, ['-e', '0']).pid;
        write(path.join(p.at, 'auto/.lock/owner'), { pid: dead, word: 'x', at: Date.now() }); write(path.join(p.at, 'auto/.lock/pid'), String(dead));
        const t = Date.now(); const r = p.wb('done', 'note1000', '--reply', '再一次');
        is('上一个命令中途没了，留下的锁马上清掉', r.ok && Date.now() - t < 8e3, r.out);
        p.wb('done', '没有这条', '--reply', 'x');
        is('命令自己报错退出，不留锁', !fs.existsSync(path.join(p.at, 'auto/.lock')));
        fs.writeFileSync(p.notes, '{"notes":[');
        const bad = p.wb('done', 'note1000', '--reply', 'x');
        is('批注文件坏了：不覆盖它，说怎么找回', !bad.ok && fs.readFileSync(p.notes, 'utf8') === '{"notes":[' && bad.out.includes('restore'), bad.out);
    },
    async '开和停'() {
        const p = project();
        p.wb('card', '猫', '--id', 'cat', '--brief', '一只猫');
        say(p, 'a', [item('x')], { at: '2026-12-01T00:00:00.000Z' }); p.wb('refresh');
        const early = thing(p, 'x').title;
        say(p, 'a', [item('x', { title: '新的标题' })]);
        is('没开时 open 说页面没开、登记照旧，不去开', ['页面没开', '登记照旧'].every((x) => p.wb('open').out.includes(x)) && (await closed()));
        const helper = path.join(top, 'helper.mjs');
        write(helper, `import{spawnSync}from'node:child_process';const r=spawnSync(process.execPath,${JSON.stringify([path.join(p.assets, 'workbench/wb.mjs'), 'start'])},{cwd:${JSON.stringify(p.root)},encoding:'utf8'});console.log(r.stdout+r.stderr)`);
        const h = spawnSync(process.execPath, [helper], { encoding: 'utf8', env, timeout: 60e3 });
        const who = await call('/api/who'); const pid = who.code === 200 && JSON.parse(who.body).pid; if (pid) mine.add(pid);
        is('start 开起来；开它的那个进程退了，它还在', pid && alive(pid), h.stdout + h.stderr);
        const b = JSON.parse((await call('/api/boot')).body);
        is('打开时先重新读一次，并说正在读', b.refreshing === true && early !== '新的标题');
        is('读完换上新的，每个来源写着几点读到', await until(async () => { const v = JSON.parse((await call('/api/boot')).body).overview; return v?.things.find((t) => t.id === 'x').title === '新的标题' && v.sources.every((s) => s.at); }));
        is('已经开着，再 start 只说在哪，不多开一个', p.wb('start').ok && JSON.parse((await call('/api/who')).body).pid === pid);
        const q = project();
        is('端口上是别的项目：不开、不停', !q.wb('start').ok && !q.wb('stop').ok && alive(pid));
        for (const k of ['x-forwarded-for', 'x-forwarded-proto', 'forwarded', 'via', 'tailscale-user-login']) is(`经别处转来的（${k}）：拒绝`, (await call('/api/boot', { headers: { [k]: 'a' } })).code === 403);
        is('用别的名字指到这里：拒绝', (await call('/', { headers: { host: `evil.example:${port}` } })).code === 421);
        is('别的网站来写：拒绝', (await call('/api/notes/aaaa1111', { method: 'PUT', headers: { origin: 'http://evil.example', 'x-workbench': '1' }, body: '{}' })).code === 403);
        const outside = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address;
        is('只听这台电脑自己，别的设备连不上', !outside || (await new Promise((ok) => { const s = net.connect({ host: outside, port, timeout: 1500 }); s.on('connect', () => (s.destroy(), ok(false))).on('error', () => ok(true)).on('timeout', () => (s.destroy(), ok(true))); })));
        write(path.join(p.library, 'demos/clip/index.html'), 'x'); write(path.join(p.library, 'demos/clip/a.mp4'), '0123456789');
        const part = (range) => call('/a.mp4', { headers: { host: `clip.localhost:${port}`, range } });
        const [r1, r2, r3, r4] = [await part('bytes=2-4'), await part('bytes=7-'), await part('bytes=-3'), await part('bytes=20-')];
        is('短片能分段取：中间一段、到末尾、最后几个、超出', `${r1.body}` === '234' && r1.head['content-range'] === 'bytes 2-4/10' && `${r2.body}` === '789' && r3.code === 206 && `${r3.body}` === '789' && r4.code === 416, `${r1.body} ${r2.body} ${r3.code} ${r3.body} ${r4.code}`);
        // half of what it was writing, as when it is ended in the middle of it; and the same of a process that is still there
        const half = (who) => [`notes.json.${who}.tmp`, `auto/serve.json.${who}.tmp`, `auto/.lock-old-${who}/owner`, `auto/.lock-new-${who}/owner`].map((f) => path.join(p.at, f));
        const unsigned = (who) => [`auto/.lock-new-${who}-ab12`, `auto/.lock-old-${who}-cd34`].map((f) => path.join(p.at, f));
        for (const who of [pid, process.pid]) (half(who).forEach((f) => write(f, { pid: who, word: 'x', at: Date.now() })), unsigned(who).forEach((f) => fs.mkdirSync(f))); write(path.join(p.at, 'auto/.lock/owner'), { pid, word: 'x', at: Date.now() });
        is('stop 停掉的就是它', p.wb('stop').ok && (await until(() => !alive(pid))));
        is('它写到一半的文件和锁也清掉，还没写上名字的也认得出，别人的不动', ![...half(pid), ...unsigned(pid)].some((f) => fs.existsSync(f)) && !fs.existsSync(path.join(p.at, 'auto/.lock')) && [...half(process.pid), ...unsigned(process.pid)].every((f) => fs.existsSync(f)), fs.readdirSync(path.join(p.at, 'auto')).join());
        const other = http.createServer((_, res) => res.end('hello')).listen(port, '127.0.0.1'); await wait(100);
        const cli = path.join(p.assets, 'workbench/wb.mjs');
        const late = (a) => new Promise((ok) => { const c = spawn(process.execPath, [cli, a], { cwd: p.root, env }); let out = ''; c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d)); c.on('close', (code) => ok({ ok: code === 0, out })); });
        const [s1, s2] = [await late('stop'), await late('start')];
        is('端口上认不出是什么：说清楚，不停也不开', !s1.ok && !s2.ok && s1.out.includes('认不出') && !s1.out.includes('页面没开'), s1.out + s2.out);
        await new Promise((ok) => (other.close(ok), other.closeAllConnections()));
        // the page says which process reads the project for it; that one has ended, and its number is another program's by now
        const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e3)'], { stdio: 'ignore' });
        write(path.join(p.root, 'like.mjs'), `import http from'node:http';import fs from'node:fs';const said=JSON.stringify({workbench:1,data:${JSON.stringify(JSON.parse(who.body).data)},pid:process.pid,reading:${bystander.pid}});http.createServer((_,res)=>res.end(said)).listen(${port},'127.0.0.1',()=>fs.writeFileSync(${JSON.stringify(path.join(p.at, 'auto/serve.json'))},JSON.stringify({pid:process.pid})))`);
        const like = spawn(process.execPath, [path.join(p.root, 'like.mjs')], { stdio: 'ignore' }); await until(() => servePid(p) === like.pid);
        p.env.WB_STOP_MS = '1500'; const s3 = p.wb('stop'); delete p.env.WB_STOP_MS;
        is('重新读的那个进程早就完了、编号给了别的程序：不等它，更不停它', s3.ok && s3.out.includes('页面停了') && !s3.out.includes('等它把') && alive(bystander.pid), s3.out);
        bystander.kill(); if (alive(like.pid)) like.kill();
    },
    async '页面停着照样登记'() {
        const p = project(); const file = path.join(p.root, 'line/登记.md'); const boot = async () => JSON.parse((await call('/api/boot')).body);
        const book = (cat, dog, next) => `# 一号线的登记表\n\n下一步：${next}\n\n## 做完的东西\n\n| 东西 | 由哪些做法组合 | 终稿吗 | 已知问题 |\n|---|---|---|---|\n| 猫 | 图 | ${cat} | 没有 |\n| 狗 | 图 | ${dog} | 没有 |\n`;
        write(file, book('还在改', '还在改', '画猫')); p.set((c) => (c.lines = { registers: ['line/登记.md'] }));
        await opened(p); is('开着时：登记表的内容在页面上', await until(async () => (await boot()).now?.lines?.[0]?.next === '画猫'));
        const s = await shut(p); is('stop 说停的是页面，登记照旧', s.ok && ['页面停了', '登记照旧'].every((x) => s.out.includes(x)) && (await closed()), s.out);
        // a look at the project that the page had sent for is still under way: whatever is written once it says 「停了」 is not written over
        const looking = async (slow, most) => {
            const began = path.join(p.root, 'a.json.began'); remove(began);
            say(p, 'a', [], { slow }); await opened(p); await boot(); await until(() => fs.existsSync(began)); // whoever looks first has it read everything again
            const { reading } = JSON.parse((await call('/api/who')).body); if (most) p.env.WB_STOP_MS = String(most);
            const t = Date.now(); const r = await shut(p); const took = Date.now() - t; delete p.env.WB_STOP_MS;
            return { ok: r.ok, took, reading, over: !reading || !alive(reading) };
        };
        const auto = () => fs.readdirSync(path.join(p.at, 'auto')).map((f) => `${f} ${fs.statSync(path.join(p.at, 'auto', f)).mtimeMs}`).join();
        const through = await looking(1500); const then = auto(); await wait(2500); is('停的时候还在重新读：等它做完才说停了，之后什么也不再写', through.ok && through.over && auto() === then, JSON.stringify(through));
        const cut = await looking(9e3, 300); say(p, 'a', []); is('等太久还没做完的，把它也停掉', cut.ok && !!cut.reading && cut.over && cut.took < 6e3, JSON.stringify(cut));
        // everything an agent does while nobody has the page open
        write(p.notes, { notes: [note('stop0001', { addr: '狗/版本/一', note: '耳朵再大一点' })], locks: [{ addr: '狗/版本/一', at: new Date().toISOString() }] });
        const seen = p.wb('notes'); is('页面停着：notes 读得到批注和锁住的地方', seen.ok && ['耳朵再大一点', '狗'].every((x) => seen.out.includes(x)), seen.out);
        p.cwd = fs.mkdtempSync(path.join(top, '别处-')); const lost = p.wb('notes'); const found = p.wb('notes', '--data', p.at); p.cwd = p.root; is('在别的工作区里：没写 --data 时说去哪里看，写了就读得到', !lost.ok && ['ai/PROJECT.md', '--data'].every((x) => lost.out.includes(x)) && found.ok && found.out.includes('耳朵再大一点'), lost.out + found.out);
        write(file, book('是', '还在改', '画狗')); const rows = p.wb('rows'); is('页面停着：命令读得到刚写的登记表', rows.ok && /还没有卡：一号线的登记表\/猫[\s\S]*终稿吗：是/.test(rows.out), rows.out);
        const card = p.wb('card', '猫', '--id', 'cat', '--brief', '一只猫', '--state', '在画', '--row', '一号线的登记表/猫'); is('页面停着：照登记表开得了卡', card.ok, card.out);
        is('这些命令都没有把页面开起来', await closed());
        await opened(p); let b, line; await until(async () => { b = await boot(); line = b.now?.lines?.[0]; return line?.next === '画狗'; }, 20e3); // it reads everything again first
        is('再打开：停着时写的登记、卡片、批注都在', line?.next === '画狗' && line.done.some((d) => d.name === '猫' && d.final === '是') && b.cards.some((c) => c.id === 'cat' && c.state === '在画') && line.done[0].cards[0]?.id === 'cat' && b.notes.some((n) => n.id === 'stop0001'), JSON.stringify([line, b.cards, b.notes]));
        await shut(p);
    },
    async '固定版本'() {
        // a skill that will change underneath
        const skill = path.join(top, '技能'); fs.cpSync(ASSETS, skill, { recursive: true });
        const p = project({ assets: skill });
        const first = read(p.config).shell;
        is('新项目一开始就固定在当时那一版', /^[0-9a-f]{12}$/.test(first));
        const css = path.join(skill, 'workbench/style.css'); const was = fs.readFileSync(css, 'utf8');
        await opened(p);
        fs.writeFileSync(css, `${was}\n/* 新版 */`);
        const got = async () => `${(await call('/style.css')).body}`.includes('新版');
        is('技能更新了，开着的不变', !(await got()));
        await shut(p); await opened(p);
        is('技能更新了，重开也不变', !(await got()) && JSON.parse((await call('/api/who')).body).shell === first);
        const up = p.wb('upgrade'); const second = read(p.config).shell;
        is('明说 upgrade 才换，并说要重启、怎么退回', up.ok && second !== first && up.out.includes('stop') && up.out.includes(`--to ${first}`), up.out);
        is('换了没重启，页面还是旧的', !(await got()));
        await shut(p); await opened(p); is('重启以后是新的', await got());
        await shut(p); const back = p.wb('upgrade', '--to', first); await opened(p);
        is('退得回去', back.ok && !(await got()), back.out); await shut(p);
        fs.appendFileSync(path.join(p.library, 'shells', first, 'workbench/style.css'), 'x');
        const bad = p.wb('refresh'); is('留着的那一版被人改过：不跑，说清楚', !bad.ok && bad.out.includes('改过'), bad.out);
        remove(path.join(p.library, 'shells', first));
        const none = p.wb('refresh'); is('留着的那一版不在：不偷偷换新的', !none.ok && none.out.includes('没有这一版'), none.out);
        const o = project({ assets: skill }); o.set((c) => delete c.shell); // from before there was such a thing
        await opened(o); fs.appendFileSync(css, '\n/* 再新 */');
        is('没固定的旧项目：开着时技能改了，也不会改到它', !`${(await call('/style.css')).body}`.includes('再新')); await shut(o);
        const pinned = o.wb('pin', '--from', skill); is('pin 能指明固定哪一份', pinned.ok && read(o.config).shell, pinned.out);
        const again = (() => { fs.appendFileSync(css, '\n/* 三 */'); return o.wb('pin'); })(); is('已经固定的，pin 不会悄悄换', !again.ok, again.out);
        const { shellId } = await import(pathToFileURL(path.join(ASSETS, 'workbench/shells.mjs')));
        const crlf = path.join(top, '换行'); fs.cpSync(skill, crlf, { recursive: true });
        for (const f of fs.readdirSync(path.join(crlf, 'workbench'))) { const x = path.join(crlf, 'workbench', f); if (fs.statSync(x).isFile()) fs.writeFileSync(x, fs.readFileSync(x, 'latin1').replace(/\r?\n/g, '\r\n'), 'latin1'); }
        is('换行不同（Windows 上取出来的）算同一版', shellId(crlf) === shellId(skill));
    },
    async '备份'() {
        const p = project(); p.env.WB_BACKUP_MS = '300';
        const files = () => copies(p);
        say(p, 'a', [item('x')]); p.wb('refresh');
        write(p.notes, { notes: [note('aaaa1111'), note('bbbb2222')], locks: [{ addr: '猫' }] });
        p.wb('done', 'aaaa1111', '--reply', '好');
        is('命令写批注之前先留一份，留的是写之前的', files().length === 1 && read(path.join(copiesDir(p), files()[0])).notes[0].state === 'open');
        await opened(p); const n0 = files().length; await wait(900); const n1 = files().length;
        await put('/api/notes/cccc3333', note('cccc3333'));
        is('开着时有变化就自动留一份，没变化不留', n0 === n1 && (await until(() => files().length === n1 + 1)), `${n0} ${n1} ${files().length}`);
        const three = files().at(-1); await shut(p);
        fs.writeFileSync(p.notes, '坏了');
        const r = p.wb('restore', three); const all = r.ok ? read(p.notes) : {};
        is('文件坏了，从备份真的换回来：批注、锁都在', r.ok && all.notes.length === 3 && all.locks.length === 1 && all.notes[0].state === 'done', r.out);
        const mark = decided(p, 'x'); p.wb('backup'); const before = files().at(-1);
        const b = p.wb('begin', 'x', '--mark', mark, '--who', '甲'); p.wb('restore', before);
        const second = p.wb('begin', 'x', '--mark', mark, '--who', '乙');
        is('用「开始」之前的备份恢复：开始过的仍然记着，不能再做一遍', b.ok && !second.ok && second.out.includes('已经开始了'), b.out + second.out);
        const dir = copiesDir(p);
        for (let i = 0; i < 40; i++) { const v = read(p.notes); v.notes.push(note(`many${1000 + i}`)); write(p.notes, v); if (i % 10 === 9) p.wb('backup'); else { const d = `2026${String(i % 3 + 1).padStart(2, '0')}${String(i % 27 + 1).padStart(2, '0')}`; write(path.join(dir, `notes-${d}-0${i % 9}0000000.json`), { notes: [note(`old${i}`)] }); } }
        for (let i = 0; i < 40; i++) write(path.join(dir, `notes-20260401-${String(100000000 + i)}.json`), { i });
        { const v = read(p.notes); v.notes.push(note('last0000')); write(p.notes, v); } p.wb('backup');
        is('份数有上限，不会一直涨', files().length <= 60 && files().length >= 30, files().length);
        is('今天的都没被删掉', files().includes(three));
        const open = path.join(p.root, 'open.mjs'); write(open, `import fs from 'node:fs';for(const k of ['unlinkSync','rmSync']){const r=fs[k];fs[k]=(f,...a)=>{if(/notes-2025/.test(f))throw Object.assign(new Error('EBUSY: x'),{code:'EBUSY'});return r(f,...a)}}`); for (const n of [0, 1]) write(path.join(dir, `notes-20250101-00000000${n}.json`), { notes: [] }); { const v = read(p.notes); v.notes.push(note('last0001')); write(p.notes, v); } // two of one day: the older one goes
        p.env.NODE_OPTIONS = `--import=${pathToFileURL(open).href}`; const held = p.wb('done', 'last0000', '--reply', '好'); delete p.env.NODE_OPTIONS; is('该清掉的旧备份正被别的程序开着：批注照样写得进去', held.ok && read(p.notes).notes.some((n) => n.id === 'last0000' && n.state === 'done') && files().includes('notes-20250101-000000000.json'), held.out);
        // the notes go bad while it is open, and the time for a copy comes round
        const bad = project(); bad.env.WB_BACKUP_MS = '250'; write(bad.notes, { notes: [note('good0001')] }); await opened(bad); await until(() => copies(bad).length === 1); const goodOne = copies(bad)[0];
        fs.writeFileSync(bad.notes, '{坏'); await wait(1000); const list1 = bad.wb('restore');
        is('批注文件坏了，又到了自动备份的时候：坏的不存成备份', copies(bad).length === 1, copies(bad).join());
        is('批注文件坏了：wb restore 列得出好的那份', list1.ok && list1.out.includes(goodOne), list1.out);
        const rev = JSON.parse((await call('/api/rev')).body); const bt = await call('/api/boot'); const wr = await put('/api/notes/more0001', note('more0001')); const lk = await put('/api/locks', { addr: '猫', on: true });
        is('批注文件坏了，开着的工作台：说得出是批注读不出来，不当成没有批注', rev.unread === true && bt.code === 423 && !`${bt.body}`.includes(bad.root) && `${bt.body}`.includes('批注'), JSON.stringify(rev) + bt.code + bt.body);
        is('批注文件坏了：写不进去，也不拿空的盖上去', wr.code === 423 && lk.code === 423 && fs.readFileSync(bad.notes, 'utf8') === '{坏', `${wr.code} ${lk.code} ${fs.readFileSync(bad.notes, 'utf8')}`);
        fs.writeFileSync(bad.notes, ''); const em = await put('/api/notes/more0001', note('more0001')); is('批注文件成了空的：也算坏了，不当成没有批注', em.code === 423 && fs.readFileSync(bad.notes, 'utf8') === '', `${em.code} ${fs.readFileSync(bad.notes, 'utf8')}`); fs.writeFileSync(bad.notes, '{坏');
        const odd = []; for (const t of ['{"notes":[null]}', '{"notes":[],"locks":{}}', '[]']) { fs.writeFileSync(bad.notes, t); odd.push((await call('/api/boot')).code); } is('读得出、里面却不是批注的：也算坏了', odd.join() === '423,423,423', odd.join());
        fs.writeFileSync(bad.notes, ''); const z = bad.wb('restore', goodOne); is('从空文件恢复：没有东西可留，就不说留在哪', z.ok && z.out.includes('整份换成了') && !z.out.includes('null'), z.out); fs.writeFileSync(bad.notes, '{坏');
        write(path.join(copiesDir(bad), 'notes-20260102-000000000.json'), '{坏'); write(path.join(bad.library, 'backups/坏的/whose.json'), '{坏'); write(path.join(bad.library, 'backups/坏的/notes-20260103-000000000.json'), { notes: [] });
        const list2 = bad.wb('restore'); is('有一份备份读不出来：写明是哪一份，别的照样列', list2.ok && list2.out.includes(goodOne) && /notes-20260102-000000000\.json.*读不出来/.test(list2.out), list2.out);
        const no = bad.wb('restore', 'notes-20260102-000000000.json'); const yes = bad.wb('restore', goodOne); is('挑了读不出来的那份：说清楚，不换；挑好的那份：恢复成功', !no.ok && no.out.includes('读不出来') && yes.ok && read(bad.notes).notes[0].id === 'good0001', no.out + yes.out);
        is('恢复以后，开着的工作台自己就好了', !JSON.parse((await call('/api/rev')).body).unread && (await call('/api/boot')).code === 200 && (await put('/api/notes/more0001', note('more0001'))).code === 200); await shut(bad);
        // two projects with the same library
        const [a, b2] = [project(), project()]; for (const q of [a, b2]) q.set((c) => (c.library = path.join(top, '共用的库')));
        for (const q of [a, b2]) q.library = path.join(top, '共用的库');
        write(a.notes, { notes: [note('ofaa0001')] }); write(b2.notes, { notes: [note('ofbb0001')] }); a.wb('backup'); await wait(5); b2.wb('backup');
        const listed = b2.wb('restore').out.split('\n').filter((l) => /^notes-/.test(l)); is('两个项目共用素材库：只列自己的备份', listed.length === 1, listed.join());
        write(b2.notes, { notes: [] }); for (const l of listed) b2.wb('restore', l.split(' ')[0]); is('两个项目共用素材库：恢复不会带进别的项目的批注', read(b2.notes).notes.map((n) => n.id).join() === 'ofbb0001', read(b2.notes).notes.map((n) => n.id).join());
        const theirs = copies(a)[0]; is('写出别的项目那份的名字，也恢复不了', !!theirs && !b2.wb('restore', theirs).ok);
    },
    async '哪个来源读不到，事情都不乱跑'() {
        const { merge } = await import(pathToFileURL(path.join(ASSETS, 'workbench/merge.mjs')).href);
        const IDS = [['main', '主要的记录'], ['cards', '单子资料'], ['code', '代码和环境', { adds: true }], ['boss', '单子系统'], ['p1', '甲的记录', { passing: true }], ['p2', '乙的记录', { passing: true }], ['p3', '丙的记录', { passing: true }]];
        const NAME = { you: '等你定', bad: '出问题', doing: '在做', hold: '在等', path: '单子走到哪', queue: '还没开始', done: '最近做完' };
        const lane = (says, down = []) => merge(IDS.map(([id, name, more]) => ({ id, name, ...more, ok: !down.includes(id), known: true, at: '2026-01-02T03:04:05Z', items: says[id] ? [{ id: 'x', title: '事', lane: says[id], ...(says[id] === 'you' ? { ask } : {}), ...(more?.passing ? { crew: [{ who: name }] } : {}) }] : [] })), { rules: { fields: { lane: ['boss'] } } }).things[0];
        const ids = IDS.map(([id]) => id); const downs = [...ids.map((x) => [x]), ...ids.flatMap((x, i) => ids.slice(i + 1).map((y) => [x, y]))];
        const odd = []; const told = new Map(); let tried = 0;
        for (const main of [0, ...Object.keys(NAME)]) for (const cards of [0, 'path']) for (const code of [0, 'path']) for (const boss of [0, 'queue', 'done', 'hold']) for (const p1 of [0, 'doing']) for (const p2 of [0, 'doing']) {
            const says = { main, cards, code, boss, p1, p2 }; if (!main && !cards && !boss && !p1 && !p2) continue;
            const was = lane(says);
            for (const down of downs) {
                const now = lane(says, down); tried++; if (now.lane === was.lane) { if (down.some((d) => says[d] === now.lane) && !ids.some((d) => !down.includes(d) && says[d] === now.lane) && !now.old?.length) odd.push(`没写几点读到的：${JSON.stringify(says)} ${down}`); continue; }
                // the only good reason: somebody who was read this time says so, and not by 「how far it came」
                const why = ids.find((d) => !down.includes(d) && says[d] === now.lane && now.lane !== 'path');
                // agreed on before: with neither of them read, 「做完」 outweighs 「在做」 from the last time (or it would come back from it)
                if (!why && now.lane === 'done' && says.main === 'done' && down.includes('main') && now.old?.length) { told.set('在做 → 最近做完：两边都读不到，按上次说的「做完」，写明是旧的', 1); continue; }
                if (!why) odd.push(`${NAME[was.lane]}→${NAME[now.lane]} ${JSON.stringify(says)} 读不到 ${down}`); else told.set(`${NAME[was.lane]} → ${NAME[now.lane]}：${IDS.find(([d]) => d === why)[1]}这次说的`, 1);
            }
        }
        is(`七个来源各自、两两读不到，${tried} 种情形：换了栏的都有这次读到的话作准，没换的写明是几点读到的`, tried > 5000 && !odd.length, `${odd.length} 种没理由\n${odd.slice(0, 6).join('\n')}`);
        if (process.env.V) console.log([...told.keys()].map((x) => `    ${x}`).join('\n'));
        const one = (name, says, down, want) => { const t = lane(says, down); is(name, t.lane === want, `在「${NAME[t.lane]}」`); return t; };
        const t = one('单子系统读不到，代码说在 UAT：上次说做完的还在「最近做完」', { code: 'path', boss: 'done' }, ['boss'], 'done'); is('并写明是几点读到的', t.old?.some((o) => o.source === '单子系统' && o.at), JSON.stringify(t.old));
        one('单子资料说走到哪，也不推翻「做完」', { cards: 'path', code: 'path', boss: 'done' }, ['boss'], 'done');
        one('这次读到「等你定」：照这次的', { main: 'you', code: 'path', boss: 'done' }, ['boss'], 'you');
        one('这次读到「在等」：照这次的', { main: 'hold', code: 'path', boss: 'done' }, ['boss'], 'hold');
        one('这次读到有人在做：照这次的', { code: 'path', boss: 'done', p1: 'doing' }, ['boss'], 'doing');
        one('在做的那个人也读不到：不从「做完」翻回来', { code: 'path', boss: 'done', p1: 'doing' }, ['boss', 'p1'], 'done');
        one('单子系统恢复了，说又打开了：退回来', { code: 'path', boss: 'queue' }, [], 'queue');
        one('主要的记录读不到，代码说在 UAT：「等你定」还在', { main: 'you', code: 'path' }, ['main'], 'you');
        one('主要的记录读不到，代码说在 UAT：「出问题」还在', { main: 'bad', code: 'path' }, ['main'], 'bad');
        one('主要的记录读不到，代码说在 UAT：「在等」还在', { main: 'hold', code: 'path' }, ['main'], 'hold');
    },
    async '写过的字不丢'() {
        const p = project(); page(p, '一'); p.wb('report', 'rep', 'page', '--on', '1');
        await opened(p); await until(async () => !JSON.parse((await call('/api/boot')).body).refreshing);
        const at = (id) => read(p.notes).notes.find((n) => n.id === id); const says = (r) => { try { return JSON.parse(r.body); } catch { return {}; } };
        for (const [name, q, more] of [['工作台', '', {}], ['报告', '?report=rep', { addr: '报告/rep/1.1', on: 1 }]]) {
            const id = q ? 'keep0002' : 'keep0001'; const where = `/api/notes/${id}${q}`; const n = note(id, { ...more, note: '一' });
            const first = await put(where, { ...n, base: [] }); const twice = await put(where, { ...n, base: ['一'] });
            is(`${name}：同一条存两次，只有一条`, first.code === 200 && twice.code === 200 && read(p.notes).notes.filter((x) => x.id === id).length === 1);
            p.wb('done', marked(p, id), '--reply', '改好了');
            const again = await put(where, { ...n, note: '二', base: ['一'] });
            is(`${name}：处理过的改了字，存上、重新列出来，并说一声`, says(again).was === 'done' && at(id).state === 'open' && at(id).note === '二' && at(id).history?.at(-1).reply === '改好了', `${again.body}`);
            const late = await put(where, { ...n, note: '三', base: ['一'] });
            is(`${name}：别处已经改过，旧的不盖上去`, late.code === 409 && says(late).gone === 'changed' && says(late).now === '二' && at(id).note === '二', `${late.code} ${late.body}`);
            const no = await put(where, { base: ['一'] }, 'DELETE');
            is(`${name}：别处已经改过，晚到的删除也不删`, no.code === 409 && at(id).state === 'open', `${no.code}`);
            const lost = await put(where, { ...n, note: '四', base: ['一', '二', '三'] });
            is(`${name}：可能存上过的几种写法里有一种对得上，就能接着存`, lost.code === 200 && !says(lost).was && at(id).note === '四');
            const many = await put(where, { ...n, note: '五', base: ['四', ...Array.from({ length: 12 }, (_, i) => `第 ${i} 稿`)] });
            is(`${name}：停着时改了十几次，工作台里那一稿一直记着，照样收`, many.code === 200 && at(id).note === '五', `${many.body}`);
            await put(where, { ...n, note: '四', base: ['五'] });
            await put(where, { base: ['四'] }, 'DELETE');
            for (const [how, value] of [['改了字', { ...n, note: '五', base: ['四'] }], ['一样的字', { ...n, note: '四', base: ['四'] }], ['旧报告页来改字', { ...n, note: '五' }], ['只换位置', { pos: 5 }]]) {
                const r = await put(where, value); is(`${name}：删掉以后再存（${how}），不悄悄回来`, r.code === 409 && says(r).gone === 'deleted' && at(id).state === 'deleted', `${r.code} ${at(id).state}`);
            }
        }
        await shut(p);
        // A file is written beside the old one and then put in its place, never over it: half of one is no file. So another name of the old file still has the old words
        p.wb('card', '猫', '--id', 'cat', '--brief', '一只猫'); p.wb('keep', '图 1.png'); write(path.join(p.root, '图 2.png'), Buffer.concat([PNG, Buffer.from('2')])); write(p.notes, { ...read(p.notes), notes: [note('last0001')] });
        for (const [name, file, change] of [['批注', p.notes, () => p.wb('done', marked(p, 'last0001'), '--reply', '好')], ['卡片', path.join(p.at, 'cards/cat.json'), () => p.wb('card', 'cat', '--brief', '另一句')], ['素材库的索引', path.join(p.library, 'index.json'), () => p.wb('keep', '图 2.png')]]) {
            const was = fs.readFileSync(file, 'utf8'); const second = path.join(p.root, `${name}的第二个名字`); fs.linkSync(file, second); const r = change();
            is(`${name}：写好了才换上去，不在原来那个文件上改`, r.ok && fs.readFileSync(file, 'utf8') !== was && fs.readFileSync(second, 'utf8') === was, r.out);
        }
        // the drafts a report's page asks to be kept
        const { withDraft } = await import(pathToFileURL(path.join(ASSETS, 'workbench/line.js')).href);
        const spot = { kind: 'e', loc: '1.1', path: '#x', quote: '原话' };
        const edit = withDraft({}, 'edit|keep0002', { text: '改到一半', at: 1, id: 'keep0002', base: ['一'], gone: 'deleted', now: '一', t: spot, more: 'x' })?.['edit|keep0002'];
        is('报告里改到一半的字，外面这一页收得下', edit?.text === '改到一半' && edit.id === 'keep0002' && edit.base?.[0] === '一' && edit.gone === 'deleted' && edit.t.quote === '原话' && !('more' in edit), JSON.stringify(edit));
        const wide = withDraft({}, 'wait|keep0003', { text: '末稿', at: 1, bases: ['工作台里的', ...Array.from({ length: 30 }, (_, i) => `第 ${i} 稿`)], own: ['k1', 7, 'k2'], n: { ...spot, id: 'keep0003', imgs: ['p1'] } })?.['wait|keep0003'];
        is('代存的草稿：工作台里那一稿和自己写过的记号都在', wide?.bases?.[0] === '工作台里的' && wide.bases.length === 10 && wide.own?.join() === 'k1,k2' && wide.n.imgs?.join() === 'p1', JSON.stringify(wide));
        const shown = withDraft({}, 'n||||', { text: '', at: 1, imgs: ['p1', 5], t: spot })?.['n||||']; is('只有图、没有字的草稿也收', shown?.imgs?.join() === 'p1' && withDraft({}, 'n||||', { text: '', at: 1, t: spot }) === null, JSON.stringify(shown));
        const held = withDraft({}, 'wait|keep0002', { text: '停着时写的', at: 1, bases: ['停着时写的'], n: { ...spot, id: 'keep0002', at: 'x', pos: 3, wait: 1, note: '别的', evil: 'x' } })?.['wait|keep0002'];
        is('报告里没存进的批注，外面这一页收得下整条', held?.n?.note === '停着时写的' && held.n.id === 'keep0002' && held.n.pos === 3 && !('evil' in held.n), JSON.stringify(held));
        is('编号对不上、编号不像话的不收', !withDraft({}, 'wait|aaaa0001', { text: 'x', n: { id: 'keep0002' } }) && !withDraft({}, 'edit|x', { text: 'x', id: '../../x' }) && !withDraft({}, 'edit|x', { text: 'x', id: '__proto__' }));
        const old = withDraft({}, 'e|1.1|#x|原话|', { text: '以前的', at: 1 })?.['e|1.1|#x|原话|'];
        is('以前那种只有钥匙的草稿，照样收，位置从钥匙里认', old?.text === '以前的' && !old.t, JSON.stringify(old));
        const { answered } = await import(pathToFileURL(path.join(ASSETS, 'workbench/merge.mjs')).href);
        const now = answered({ things: [], rules: { renamed: { x: 'y' }, moves: { z: 'y' } } }, [], true);
        is('事情换了编号或并成一件：页面知道旧编号现在是哪一件', now.moved?.x === 'y' && now.moved.z === 'y' && !now.rules, JSON.stringify(now));
    },
    async '处理完又改字'() {
        const p = project(); page(p, '一'); const able = p.wb('report', 'rep', 'page', '--on', '1').ok; // an older copy has no reports
        await opened(p); await until(async () => !JSON.parse((await call('/api/boot')).body).refreshing);
        const kinds = [['卡片', 'card0001', { addr: '猫/版本/一' }, ''], ['总览', 'over0001', { addr: '总览/x · 事', thing: 'x' }, ''], ['报告', 'repo0001', { addr: '报告/rep/1.1', on: 1 }, '?report=rep']].slice(0, able ? 3 : 2);
        for (const [name, id, more, q] of kinds) {
            const n = note(id, more); await put(`/api/notes/${id}${q}`, n);
            const d = p.wb('done', marked(p, id), '--reply', '改好了'); if (!d.ok) p.wb('done', id, '--reply', '改好了');
            await put(`/api/notes/${id}${q}`, n); const still = read(p.notes).notes.find((x) => x.id === id);
            await put(`/api/notes/${id}${q}`, { ...n, note: '不对，再改' }); const now = read(p.notes).notes.find((x) => x.id === id);
            is(`${name}：处理完又改字，重新列出来；旧的字和回复留着`, now.state === 'open' && p.wb('notes').out.includes(id) && now.history?.at(-1).reply === '改好了' && !now.reply, JSON.stringify(now));
            is(`${name}：一样的字再存一次，不算改`, still.state === 'done');
            const was = marked(p, id); await put(`/api/notes/${id}${q}`, { ...n, note: '又改' }); const r = p.wb('done', was, '--reply', 'x');
            is(`${name}：agent 读过以后用户又改了字，标不成`, !r.ok && read(p.notes).notes.find((x) => x.id === id).state === 'open');
        }
        const both = p.wb('done', marked(p, 'card0001'), 'over0001@00000000', '--reply', 'x');
        is('几条一起标，有一条对不上就全都不标', !both.ok && read(p.notes).notes.every((n) => n.state === 'open'));
        await put('/api/notes/card0001', null, 'DELETE');
        is('页面上删掉的：不再列出来，记着删过', read(p.notes).notes.find((n) => n.id === 'card0001')?.state === 'deleted' && !p.wb('notes').out.includes('card0001') && !`${(await call('/api/notes')).body}`.includes('card0001'));
        p.wb('done', '没有这条', '--reply', 'x'); const t = Date.now(); const w = await Promise.race([put('/api/notes/next0001', note('next0001')), wait(5e3).then(() => ({ code: 0 }))]);
        is('写错编号以后，马上能再写，服务也没停住', w.code === 200 && Date.now() - t < 2e3, `${w.code} ${Date.now() - t}`);
        await shut(p);
    },
    async '只补充的来源'() {
        const p = project();
        p.set((c) => { c.overview.sources[1].adds = true; c.overview.rules = { fields: { at: 'furthest', lane: ['b'] } }; });
        say(p, 'a', [{ id: 'k-1', title: '一', lane: 'path', track: 't', at: 1 }, { id: 'k-2', title: '二', lane: 'path', track: 't', at: 4 }, { id: 'k-3', title: '三', lane: 'path', track: 't' }]);
        say(p, 'b', [{ id: 'k-1', at: 3 }, { id: 'k-2', at: 3, lane: 'done' }, { id: 'k-9', at: 4 }]);
        p.wb('refresh'); const at = (id) => thing(p, id);
        is('只有它知道的不单独成一件', view(p).things.length === 3 && !at('k-9'));
        is('走到第几步取最靠后的，谁说的都算', at('k-1').at === 3 && at('k-2').at === 4 && at('k-3').at === undefined);
        is('放在哪一块听指定的来源，它没说的听别人的', at('k-2').lane === 'done' && at('k-1').lane === 'path');
        write(path.join(p.root, 'slow.mjs'), `import fs from 'node:fs';setTimeout(()=>process.exit(),20000);setInterval(()=>fs.existsSync('slow.mjs')||process.exit(),50)`);
        p.set((c) => { c.overview.sources[1] = { id: 'b', name: '来源b', command: 'node slow.mjs', seconds: 1, adds: true }; });
        const t = Date.now(); const out = p.wb('refresh').out;
        is('来源自己定的时限到了就停，留着旧的，只试一次', Date.now() - t < 6e3 && out.includes('1 秒还没读完') && at('k-1').at === 3 && view(p).sources[1].ok === false, out);
    },
    async '按钮没打开'() {
        const p = project();
        say(p, 'a', [item('x'), { ...item('y'), ask: { question: '怎么做', show: [] } }]); p.wb('refresh');
        const closed0 = view(p).closed; const mark = decided(p, 'x');
        is('没有选项的事照收，页面请他写', JSON.stringify(thing(p, 'y').ask.options) === '[]' && closed0 === undefined);
        p.set((c) => { delete c.overview.decide; });
        const no = p.wb('begin', 'x', '--mark', mark, '--who', '甲');
        is('没打开时 begin 不让开始，什么也没记', !no.ok && no.out.includes('还没打开') && !read(p.notes).decisions[0].taken, no.out);
        await opened(p); const boot = async () => JSON.parse((await call('/api/boot')).body); const was = fs.readFileSync(p.notes, 'utf8');
        const tap = () => put('/api/decide', { thing: 'x', choice: 'yes', mark });
        const got = await tap();
        is('没打开时点了不收，页面写明只能看', got.code === 403 && (await boot()).overview.closed === true && fs.readFileSync(p.notes, 'utf8') === was, got.body);
        for (const v of ['true', 1]) { p.set((c) => { c.overview.decide = v; }); is(`写成 ${JSON.stringify(v)} 不算打开`, (await tap()).code === 403); }
        p.set((c) => { c.overview.decide = true; });
        const yes = await tap(); is('配置打开以后不用重启就能点', yes.code === 200 && (await boot()).overview.closed === undefined, yes.body);
        p.set((c) => { c.overview.decide = false; }); is('再关上又只能看', (await tap()).code === 403);
    },
    async '旧的决定不再算数'() {
        const p = project(); const notes = () => read(p.notes).decisions || []; const boot = async () => JSON.parse((await call('/api/boot')).body).overview;
        const begin = (id, mark) => p.wb('begin', id, '--mark', mark, '--who', '甲'); const put0 = (id, mark, choice = 'yes') => put('/api/decide', { thing: id, choice, mark });
        const gate = (on) => p.set((c) => { c.overview.decide = on; });
        say(p, 'a', [item('d1'), item('d2'), item('d3'), item('d4')]); p.wb('refresh'); await opened(p); await until(async () => !JSON.parse((await call('/api/boot')).body).refreshing);
        const marks = Object.fromEntries(['d1', 'd2', 'd3', 'd4'].map((id) => [id, thing(p, id).ask.mark]));
        for (const id of ['d1', 'd2', 'd3']) await put0(id, marks[id]);
        begin('d3', marks.d3);
        gate(false);
        const back = await put0('d2', marks.d2, null);
        is('按钮关着时也能撤回', back.code === 200 && !!notes().find((d) => d.thing === 'd2').withdrawn, back.body);
        p.wb('refresh'); gate(true); p.wb('refresh');
        const no = begin('d1', marks.d1);
        is('关过再打开：以前点的不算数，begin 写明要重新点', !no.ok && /按钮关过/.test(no.out) && /重新/.test(no.out), no.out);
        is('已经开始的不受影响，还是「开始了，没有结果」', !notes().find((d) => d.thing === 'd3').void && /已经开始了/.test(begin('d3', marks.d3).out));
        const d1 = (await boot()).things.find((t) => t.id === 'd1');
        is('页面上看得到以前点过什么、为什么不算了', !d1.answer && d1.ask.stale === '可以' && /按钮关过/.test(d1.ask.why || ''), JSON.stringify(d1.ask));
        is('重新点了就能开始', (await put0('d1', marks.d1)).code === 200 && begin('d1', marks.d1).ok);
        // gone from the source and asked again in the same words
        await put0('d4', marks.d4); say(p, 'a', [item('d1'), item('d2'), item('d3'), { id: 'd4', title: '事 d4', lane: 'queue' }]); p.wb('refresh');
        say(p, 'a', [item('d1'), item('d2'), item('d3'), item('d4')]); p.wb('refresh');
        const again = begin('d4', marks.d4); is('中间不问了，后来用同样的话又问：旧的「可以」不算', !again.ok && /不问/.test(again.out), again.out);
        await put0('d4', marks.d4); say(p, 'a', [item('d1')], { fail: true }); p.wb('refresh'); say(p, 'a', [item('d1'), item('d2'), item('d3'), item('d4')]); p.wb('refresh');
        is('只是来源一时读不到：点过的还算', begin('d4', marks.d4).ok);
        // asked once more: the wording is the same, the asking is not
        const asked = (at) => ({ ...item('d2'), ask: { ...ask, asked: at } });
        say(p, 'a', [item('d1'), asked('2026-12-01T00:00:00Z'), item('d3'), item('d4')]); p.wb('refresh'); const first = thing(p, 'd2').ask.mark; await put0('d2', first);
        say(p, 'a', [item('d1'), asked('2026-12-02T00:00:00Z'), item('d3'), item('d4')]); p.wb('refresh');
        is('同样的话隔一天又问一次，是新的一次', thing(p, 'd2').ask.mark !== first && !begin('d2', thing(p, 'd2').ask.mark).ok);
        // a choice that comes back out of a copy
        await put0('d2', thing(p, 'd2').ask.mark); const saved = p.wb('backup').out; const copy = copies(p).at(-1); const mark = thing(p, 'd2').ask.mark;
        const all = read(p.notes); all.decisions = all.decisions.filter((d) => d.thing !== 'd2'); write(p.notes, all);
        const put1 = p.wb('restore', copy); const late = begin('d2', mark);
        is('从备份补回来的、还没开始的决定不算数', put1.ok && notes().some((d) => d.thing === 'd2') && !late.ok && /备份/.test(late.out), saved + put1.out + late.out);
        fs.writeFileSync(p.notes, '{"notes": ['); p.wb('restore', copy); p.wb('refresh'); const blind = begin('d2', mark);
        is('批注文件坏了、整份换成备份：也一样', !blind.ok && /备份/.test(blind.out), blind.out);
        await shut(p);
    },
    async '退回不认识开关的版本'() {
        const p = project(); const old = path.join(top, '旧底座'); fs.cpSync(ASSETS, old, { recursive: true });
        for (const f of ['server.mjs', 'commands.mjs']) { const file = path.join(old, 'workbench', f); fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('switch:decide', '')); }
        const { keepShell } = await import(pathToFileURL(path.join(ASSETS, 'workbench/shells.mjs')).href); fs.appendFileSync(path.join(old, 'workbench/server.mjs'), '\n// old\n');
        const id = keepShell(p.library, old); const now = read(p.config).shell;
        const no = p.wb('upgrade', '--to', id);
        is('配置里有总览时，不让退到不认识按钮开关的版本，写明先拿掉 overview', !no.ok && /overview/.test(no.out) && read(p.config).shell === now, no.out);
        p.set((c) => { delete c.shell; }); const pin = p.wb('pin', '--from', old);
        is('固定到那种版本也不让', !pin.ok && /overview/.test(pin.out) && !read(p.config).shell, pin.out);
        p.set((c) => { if (now) c.shell = now; delete c.overview; }); const yes = p.wb('upgrade', '--to', id);
        is('拿掉 overview 以后退得回去', yes.ok && read(p.config).shell === id, yes.out);
    },
    async '链接和并进去的事'() {
        const p = project(); const bad = 'javascript:alert(1)';
        say(p, 'a', [{ ...item('k1'), ask: { ...ask, show: [{ title: '原文', text: '一', link: { text: 'x', href: bad } }] }, links: [{ text: '坏', href: bad }, { text: '好', href: 'https://ok.example/' }] }, { id: 'k2', title: '二', lane: 'doing', link: { text: '坏', href: 'data:text/html,x' } }], { facts: [{ id: 'f', name: 'f', line: 'x', links: [{ text: '坏', href: bad }] }] });
        p.wb('refresh'); const made = p.wb('overview', '--file'); const files = fs.readdirSync(path.join(p.library, 'snapshots')).map((f) => fs.readFileSync(path.join(p.library, 'snapshots', f), 'utf8'));
        is('不是网址的链接不进总览，也不进快照', made.ok && files.length === 2 && ![fs.readFileSync(path.join(p.at, 'auto/overview.json'), 'utf8'), ...files.map((f) => f.replace(/<script>\/\*[\s\S]*/, ''))].some((f) => f.includes(bad) || f.includes('data:text/html,x')) && thing(p, 'k1').links.length === 1, made.out);
        // what has to be settled, put together with a ticket that somebody else calls done
        const long = new Date(Date.now() - 30 * 864e5).toISOString();
        p.set((c) => { c.overview.rules = { same: { 'a:q1': 'proj-7' }, fields: { lane: ['b'] } }; }); say(p, 'a', [item('q1')]); say(p, 'b', [{ id: 'proj-7', title: '单子', lane: 'done', when: long }]); p.wb('refresh');
        is('并进一张早就做完的单子，还没答的仍然在「等你定」', thing(p, 'proj-7')?.lane === 'you' && !!thing(p, 'proj-7').ask, JSON.stringify(view(p).things));
        say(p, 'a', [{ ...item('h1'), ask: { ...ask, options: [], hidden: true } }]); p.wb('refresh');
        is('原文里有不能显示的内容：没有选项，记号留给页面', thing(p, 'h1').ask.hidden === true && !thing(p, 'h1').ask.options.length);
    },
    async '三套叫法'() {
        const p = project(); const it = await import(pathToFileURL(path.join(p.assets, 'workbench/presets.mjs')).href).catch(() => null);
        if (!it) return is('有三套叫法', false);
        const [game, design, soft] = [{}, { preset: 'design' }, { preset: 'software' }].map(it.presetOf);
        const facts = (more) => ({ issues: [], there: null, approved: false, things: [], ...more });
        const won = (w) => ({ pitches: [{ options: [{ name: '甲', won: w }] }] });
        // the game's own words, letter for letter: what every project without a preset has shown all along
        is('没写的当游戏：页名、九种状态、七种手写的一字不变', it.presetOf({ preset: 'game' }).id === game.id && it.look(game).pages.map((x) => game.names[x]).join() === '总览,现在,资产,迭代,报告,试玩,谁做的' && game.states.map((x) => x.name).join() === '在比稿,在画,在改,定稿了，还没进游戏,终稿，在游戏里,你认可了,选中了,没选中,下一期重做' && game.byHand.join() === '在比稿,选中了,没选中,在画,在改,定稿了，还没进游戏,下一期重做');
        is('游戏：状态照旧推出来', [[{}, { approved: true, there: true }, '你认可了'], [{}, { there: true, issues: [{ when: 'now' }] }, '在改'], [{}, { there: true }, '终稿，在游戏里'], [won(false), {}, '在比稿'], [{ state: '定稿了，还没进游戏' }, {}, '定稿了，还没进游戏'], [won(true), { there: false }, '定稿了，还没进游戏'], [won(true), {}, '在画']].every(([c, f, want]) => game.stateOf(c, facts(f)) === want));
        // what only somebody can tell of a card stands, whatever the record says of it; and the reader's word goes before all
        const fixing = { issues: [{ when: 'now' }] }; const wrong = (P, list) => list.filter(([c, f, want]) => P.stateOf(c, facts(f)) !== want).map(([c, f, want]) => `${JSON.stringify([c, f])} 该是 ${want}，是 ${P.stateOf(c, facts(f))}`).join('\n');
        const odd = [wrong(game, [[{ state: '没选中' }, {}, '没选中'], [{ state: '没选中', ...won(false) }, { there: true, ...fixing }, '没选中'], [{ state: '下一期重做' }, { there: true, ...fixing }, '下一期重做'], [{ state: '下一期重做' }, { approved: true }, '你认可了'], [{ state: '选中了' }, {}, '选中了'], [{ state: '选中了' }, { there: true }, '终稿，在游戏里'], [{ state: '选中了' }, fixing, '在改'], [{ state: '在比稿' }, {}, '在比稿'], [{ state: '在比稿', ...won(false) }, {}, '在比稿'], [{ state: '在比稿', ...won(true) }, {}, '选中了']]),
            wrong(design, [[{ state: 'passed' }, { there: true, ...fixing }, 'passed'], [{ state: 'again' }, { there: true }, 'again'], [{ state: 'again' }, { approved: true }, 'settled'], [{ state: 'chosen' }, {}, 'chosen'], [{ state: 'chosen', ...won(false) }, {}, 'choosing'], [{ state: 'chosen' }, { there: true }, 'built'], [{ state: 'chosen' }, fixing, 'drawing']])].filter(Boolean).join('\n');
        is('选中了、没选中、下一期重做：手写的，写了就是它；比稿定了、卡上还写着在比稿的，算选中了', !odd, odd);
        is('没选中和下一期重做，批注默认记到下一期；软件没有这几种', [[game, '没选中'], [game, '下一期重做'], [design, 'passed'], [design, 'again']].every(([P, id]) => new RegExp(P.final).test(id) && P.stays({ state: id })) && !new RegExp(game.final).test('选中了') && !game.stays({ state: '选中了' }) && !game.stays({}) && !soft.states.some((x) => /没选中|重做/.test(x.name)) && !soft.stays({ state: 'bad' }));
        const at = (things, card = { id: 'k-1' }) => soft.states.find((x) => x.id === soft.stateOf(card, facts({ things, there: true })))?.name;
        const k = (more) => ({ id: 'k-1', lane: 'path', ...more }), about = (lane, more) => ({ id: 'q', lane, about: ['k-1'], ...more });
        is('软件：走到哪看总览，有事等你定的写等你定，出问题的排最前', at([k({ at: 3 })]) === '在 dev' && at([k({ at: 4 })]) === '在 UAT' && at([k({ at: 5 })]) === '已交给 QA' && at([k({ at: 4 }), about('you')]) === '等你定' && at([k({ at: 4 }), about('you', { answer: {} })]) === '在 UAT' && at([k({ at: 4, bad: true })]) === '出问题');
        is('软件：有人在做才写「在做」，别的照总览的说法；总览里没有的不标', at([k(), about('doing')]) === '在做' && at([k({ lane: 'doing' })]) === '在做' && at([k({ stuck: '在等：UAT' })]) === '在等' && at([k(), about('hold')]) === '在等' && at([k()]) === '走到哪不知道' && at([k({ at: 0 })]) === '在开发' && at([k({ at: 1 })]) === '在验收' && at([k({ at: 2 })]) === '合并了' && at([k({ lane: 'queue' })]) === '排队' && at([k({ lane: 'done' })]) === '最近做完' && at([]) === undefined);
        is('软件和设计：页面上的词里没有「游戏」，也没有「终稿」', [design, soft].every((P) => !/游戏|终稿/.test(JSON.stringify(it.look(P)).replace(P.final, ''))));
        is('设计：没选的等你选，选了的定稿', design.stateOf(won(false), facts()) === 'choosing' && design.stateOf(won(true), facts()) === 'settled' && design.stateOf({ state: 'built' }, facts()) === 'built');
        const own = it.presetOf({ preset: 'software', pages: ['cards', 'reports', '没有这页'], states: [{ id: 'dev', name: '在测试环境' }, { id: 'x', name: '乱写' }] });
        is('配置能改页面和名字；写错的说出来，不影响别的', own.pages.join() === 'assets,report' && own.states.find((x) => x.id === 'dev').name === '在测试环境' && own.wrong.length === 2 && it.presetOf({ preset: '没有' }).names.assets === '资产');
        p.set((c) => { c.preset = 'software'; });
        const no = p.wb('card', '单一', '--id', 'k-1', '--brief', '一句', '--state', '在画'); const ok = p.wb('card', '单一', '--id', 'k-1', '--brief', '一句', '--state', '出问题');
        is('命令只收这套叫法里能手写的状态', !no.ok && no.out.includes('出问题') && ok.ok && read(path.join(p.at, 'cards/k-1.json')).state === 'bad', no.out + ok.out);
        const lacks = () => /k-1|单一/.test(p.wb('check').out.split('\n').filter((l) => l.includes('怎么做的')).join());
        const quiet = !lacks(); p.set((c) => { delete c.preset; }); const loud = lacks(); p.set((c) => { c.preset = 'software'; });
        is('软件的单子可以不写怎么做的；游戏的照旧要写', quiet && loud, `${quiet} ${loud}`);
        say(p, 'a', [{ id: 'k-1', title: '单一', lane: 'path', track: 't', at: 4 }]); p.wb('refresh');
        await opened(p); const boot = JSON.parse((await call('/api/boot')).body);
        is('开着时：页面拿到这一套的词', boot.look.names.assets === '单子' && boot.cards[0].state === '出问题' && boot.look.approve === false);
    },
    // A card that is over with says so until somebody writes otherwise: whoever works on it again is told
    async '选中了和没选中'() {
        const p = project(); const state = () => read(path.join(p.at, 'cards/cat.json')).state;
        for (const [n, id] of [['猫甲', 'cat'], ['猫乙', 'dog'], ['猫丙', 'fox']]) p.wb('card', n, '--id', id, '--group', '符号', '--brief', '一句');
        const [one, two] = [p.wb('card', '猫甲', '--state', '没选中'), p.wb('card', '猫乙', '--state', '选中了')]; is('命令收得下：选中了、没选中', one.ok && two.ok && state() === '没选中', one.out + two.out);
        const add = (card, ...more) => p.wb('add', card, ...more, '--name', '又一版', '--img', '图 1.png'); const told = add('猫甲', 'version', '--change', '改了', '--why', '试试', '--by', '我'); const quiet = add('猫乙', 'version', '--change', '改了', '--why', '试试', '--by', '我'); const motion = add('猫甲', 'motion', '--what', '看', '--how', '做');
        is('没选中的又收了一版：照收，提醒状态还写着没选中、怎么改，提的都是还在做的那几种；选中了的不提醒，收动图也不提醒', told.ok && told.out.includes('写着「没选中」') && told.out.includes('wb card 猫甲 --state <在比稿|选中了|在画|在改|定稿了，还没进游戏>') && quiet.ok && !quiet.out.includes('提醒：「猫乙」') && motion.ok && !motion.out.includes('写着「没选中」'), told.out + quiet.out + motion.out);
        p.wb('card', '猫甲', '--state', '下一期重做'); const known = p.wb('known', '猫甲', '--text', '尾巴短了', '--when', 'now', '--who', '我'); const later = p.wb('known', '猫甲', '--text', '耳朵歪了', '--when', 'next'); is('记成有人正在改的也提醒，记到下一期的不提醒', known.ok && known.out.includes('写着「下一期重做」') && later.ok && !later.out.includes('下一期重做」，页面'), known.out + later.out);
        p.wb('add', '猫乙', 'pitch', '--name', '三稿', '--option', '甲|图 1.png|9 分|好|won', '--option', '乙|图 1.png|7 分|暗', '--decision', '用甲'); p.wb('add', '猫乙', 'pitch', '--name', '还没定的', '--option', '丙|图 1.png|8 分|亮', '--option', '丁|图 1.png|6 分|挤');
        p.wb('card', '猫丙', '--state', '选中了'); await opened(p); await until(async () => !JSON.parse((await call('/api/boot')).body).refreshing); const got = drawn({ from: `http://localhost:${port}`, pages: ['card/dog/pitches', 'card/cat', 'assets'] }); const [pitches, card, all] = got.pages.map((x) => x.text); await shut(p);
        is('比稿那一栏：定了的写着哪稿选中、哪稿没选中；还没定的都不写', (pitches.match(/没选中/g) || []).length === 1 && /甲选中/.test(pitches) && /乙没选中/.test(pitches) && !/[丙丁](没)?选中/.test(pitches), pitches);
        is('卡片上和资产页上都看得到状态', card.includes('下一期重做') && all.includes('下一期重做') && all.includes('选中了'), `${card}\n${all}`);
    },
    // Whose line a workspace is; and being alone on a line makes nobody its lead
    async '归哪条线、谁是主管'() {
        const { seat } = await import(pathToFileURL(path.join(ASSETS, 'workbench/lines.mjs')).href);
        const line = (more) => ({ name: '甲线', places: ['线/甲'], tables: [], figures: [], past: [], ...more }); const who = (name, more) => ({ who: name, doing: `${name} 做的事`, place: '线/甲', state: 'working', title: name, said: { text: '在等：图。下一步：接上' }, ...more });
        const sit = (l, ...people) => { const [r] = seat([line(l)], people); return { ...r, leads: people.filter((x) => x.lead).map((x) => x.who).join() }; };
        const alone = sit({}, who('小一')); is('一条线上只有一个人：不标成主管；写着这几句是谁说的', !alone.leads && alone.teller === '小一', JSON.stringify(alone));
        is('登记表写了主管是谁，才是主管：看名字，也看他那件事的名字', sit({ lead: '小一' }, who('小一'), who('小二')).leads === '小一' && sit({ lead: '小二 做的事' }, who('小一'), who('小二')).leads === '小二 做的事' && !sit({ lead: '没来的' }, who('小一')).leads);
        is('没写主管的：派了别人干活的那个是主管', sit({}, who('小一'), who('小二', { boss: '小一' })).leads === '小一' && !sit({}, who('小一'), who('小二')).leads);
        is('几个人在、谁也不是主管：不替他们说在等什么', sit({}, who('小一'), who('小二')).teller === '' && sit({ lead: '小一' }, who('小一')).teller === '主管');
        is('做的事没有名字也不出错', !sit({ lead: '小三' }, { who: '小一', place: '线/甲', state: 'working' }).leads);
        const two = [line({ name: '甲线', places: ['shop'] }), line({ name: '乙线', places: ['别处', 'shop-home'] })]; const of = (lines, place, shared) => { const p = who('小一', { place }); seat(lines, [p], shared); return p.line; }; const each = [two, [...two].reverse()].map((l) => ['shop', 'shop-2', 'shop-home', 'shop-home-a', '别处', 'other', undefined].map((x) => of(l, x)).join());
        is('两条线的工作区名字都对得上：归写得更长的那条，和谁排在前面没有关系；都对不上的不归', each.every((x) => x === '甲线,甲线,乙线,乙线,乙线,,'), each.join('\n'));
        const common = (...places) => ({ name: '共用', places }); is('几条线共用的那几处也照这个算，一样长的算共用', of(two, 'shop-home-a', common('shop')) === '乙线' && of(two, 'shop-home-a', common('shop-home')) === '共用' && of(two, 'shop-2', common('shop')) === '共用' && of(two, 'bots/a', common('bots/')) === '共用');
    },
    async '由哪些做法组合'() {
        const p = project(); const it = await import(pathToFileURL(path.join(p.assets, 'workbench/ways.js')).href).catch(() => null);
        if (!it) return is('有这一格', false);
        const row = (a, b) => it.rowOf([a, b]);
        const one = row('着色器 · 揭晓的扫光', '一道亮边扫过去。名字叫 `glow-sweep`，在 `craft/globe.ts`');
        is('拆得开：做法、管哪一块、效果、文件；着色器的名字不当文件', one.way === '着色器' && one.part === '揭晓的扫光' && one.does === '一道亮边扫过去。名字叫 `glow-sweep`' && one.files.join() === 'craft/globe.ts', JSON.stringify(one));
        is('几个文件都认得', row('图 · 球', '球 1 件。在 `a/near.webp`、`a/late.webp`').files.length === 2);
        const mid = row('着色器 · 光晕', '在 `craft/fire.ts`，摆在哪由 `craft/space.ts` 定'); is('文件夹在话中间：原话一字不动', mid.does === '在 `craft/fire.ts`，摆在哪由 `craft/space.ts` 定' && !mid.files.length);
        is('不认识的词照样拆开，不丢', row('激光 · 边', '亮。在 `x.ts`').way === '激光');
        is('没有「·」或没有反引号的旧写法：整行照原文', row('车身', '在 `x.ts`') === null && row('图 · 车身', '画的') === null);
        is('视频来源四个词认得，没写的和「没查到」分得开', ['设计样片', '游戏录屏', '来源没查到', '静图'].every((w) => it.fromOf(`${w}。转一圈`).from === w && it.fromOf(`${w}。转一圈`).rest === '转一圈') && it.fromOf('转一圈').from === '' && it.fromOf('转一圈').rest === '转一圈');
        const cards = path.join(p.at, 'cards'); const card = (id, more) => write(path.join(cards, `${id}.json`), { id, name: id, made: { kind: '代码', line: '代码' }, ...more }); const clip = (what) => ({ name: '转', img: 'x', what });
        card('全', { layers: { sets: {} }, made: { kind: '图', line: '图', of: [['图 · 球', '圆。在 `a.webp`']] }, motions: [clip('静图。圆')] });
        card('没写', { motions: [clip('转一圈')] }); card('写错', { made: { kind: '图', line: '图', of: [['激光 · 边', '亮。在 `x.ts`'], ['图 · 球', '名字叫 `ball`']] } }); card('文字', { versions: [{ name: '一', img: 'x', hands: [] }] });
        const said = (out) => (id) => out.split('\n').filter((l) => l.startsWith(`提醒：${id} `) && !l.includes('没写谁做的')).join();
        const off = p.wb('check'); p.set((c) => (c.made = { ways: ['手绘'] })); const on = p.wb('check'); const tell = said(on.out);
        is('没开的项目：check 一个字不提', ['全', '没写', '写错', '文字'].every((id) => !said(off.out)(id)), off.out);
        is('开了以后：该写没写的会提醒，写全的不提', tell('没写').includes('没写由哪些做法组合') && tell('没写').includes('视频没标来源') && !tell('全'), on.out);
        is('不认识的词、没写文件都会提醒，说得出是哪一行', tell('写错').includes('「激光 · 边」') && tell('写错').includes('没写是哪个文件：「图 · 球」') && tell('写错').includes('手绘'), tell('写错'));
        is('只有文字和配图的卡不提', !tell('文字'), tell('文字')); is('只是提醒：不算出错', on.ok === off.ok);
    },
    async '锁'() {
        const p = project(); const lib = pathToFileURL(path.join(p.assets, 'workbench/lib.mjs')).href; const dir = path.join(p.at, 'auto');
        // many processes find the same dead lock, again and again; each notes when it is in and when it is out
        write(path.join(p.root, 'race.mjs'), `import fs from 'node:fs';import path from 'node:path';import{locked}from ${JSON.stringify(lib)};const dir=${JSON.stringify(dir)};const log=${JSON.stringify(path.join(p.root, 'log'))};while(Date.now()<+process.argv[2]);for(let i=0;i<12;i++)locked(dir,()=>{fs.appendFileSync(log,'+'+process.pid+'\\n');const e=Date.now()+2;while(Date.now()<e);fs.appendFileSync(log,'-'+process.pid+'\\n')});if(process.argv[3])locked(dir,()=>process.kill(process.pid,'SIGKILL'))`);
        let bad = 0, why = '';
        for (let round = 0; round < 6; round++) {
            const gone = spawnSync(process.execPath, ['-e', '0']).pid; remove(path.join(p.root, 'log'));
            write(path.join(dir, '.lock/owner'), { pid: gone, word: `dead${round}`, at: Date.now() }); write(path.join(dir, '.lock/pid'), String(gone));
            const start = Date.now() + 400;
            const said = await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((ok) => { const c = spawn(process.execPath, [path.join(p.root, 'race.mjs'), String(start), ...(i % 3 ? [] : ['die'])], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; c.stderr.on('data', (d) => (err += d)); c.on('close', () => ok(err)); })));
            const lines = fs.readFileSync(path.join(p.root, 'log'), 'utf8').trim().split('\n');
            const two = lines.findIndex((x, i) => (i % 2 ? x !== `-${lines[i - 1].slice(1)}` : x[0] !== '+'));
            if (lines.length !== 8 * 12 * 2 || two >= 0) { bad++; why ||= `第 ${round + 1} 轮：${lines.length} 行（该是 ${8 * 12 * 2}），${two < 0 ? '次序对' : `从第 ${two + 1} 行起两个同时在写：${lines.slice(Math.max(0, two - 2), two + 4).join(' ')}`}\n${said.filter(Boolean).join('\n').slice(0, 400)}`; }
        }
        is('8 个进程同时抢死掉的锁，中间还有人拿着锁被杀：同一时间只有一个在写', bad === 0, `${bad} 轮不对；${why}`);
        p.wb('refresh'); // clears what the last of them left
        // held longer than two minutes, by a process that is still there
        write(path.join(p.root, 'hold.mjs'), `import{locked}from ${JSON.stringify(lib)};locked(${JSON.stringify(dir)},()=>{console.log('in');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,4000)})`);
        const h = spawn(process.execPath, [path.join(p.root, 'hold.mjs')], { stdio: ['ignore', 'pipe', 'ignore'] }); const out = new Promise((ok) => h.on('close', ok)); await new Promise((ok) => h.stdout.once('data', ok));
        const old = new Date(Date.now() - 300e3); fs.utimesSync(path.join(dir, '.lock'), old, old);
        let done = false; const c = later(p, 'card', '猫', '--id', 'cat', '--brief', '猫').then((r) => ((done = true), r)); await wait(1500);
        is('有人拿着锁超过两分钟：还在就不抢', !done); await out; is('它放了，等着的接着写', (await c).ok);
        is('不留下抢锁用的东西', !fs.readdirSync(dir).some((f) => f.includes('sign') || f === '.lock'), fs.readdirSync(dir).join());
        // killed at every step of taking the lock: before its name is written, right after, and with the lock in hand
        const slow = [];
        for (const [when, body] of [['名字还没写', "const w=fs.writeFileSync;fs.writeFileSync=(f,...a)=>{if(String(f).endsWith('owner'))process.kill(process.pid,'SIGKILL');return w(f,...a)}"], ['名字刚写好', "const w=fs.writeFileSync;fs.writeFileSync=(f,...a)=>{w(f,...a);if(String(f).endsWith('owner'))process.kill(process.pid,'SIGKILL')}"], ['锁已经拿到', "const r=fs.renameSync;fs.renameSync=(a,b)=>{r(a,b);if(String(b).endsWith('.lock'))process.kill(process.pid,'SIGKILL')}"]]) {
            const patch = path.join(p.root, 'kill.mjs'); write(patch, `import fs from 'node:fs';${body}`);
            const cut = spawnSync(process.execPath, ['--import', pathToFileURL(patch).href, path.join(p.root, 'race.mjs'), '0'], { encoding: 'utf8', env, timeout: 20e3 });
            const from = Date.now(); const next = p.wb('card', '猫', '--brief', `停在${when}`); const took = Date.now() - from; const left = fs.readdirSync(dir).filter((f) => f.startsWith('.lock'));
            if (!(WIN ? cut.status !== 0 : cut.signal === 'SIGKILL') || !next.ok || took > 8000 || left.length) slow.push(`${when}：${cut.signal} ${took}ms ${left} ${next.out.slice(0, 120)}`);
        }
        is('拿锁的每一步被强行停掉：下一个命令马上能写，不留没名字的锁，旁边剩下的也一起清掉', !slow.length, slow.join('；'));
        write(path.join(dir, '.lock/owner'), { pid: process.pid, word: 'x', at: Date.now() - (os.uptime() + 600) * 1000 });
        is('重启以前留下的锁，就算号码又有人用了，也清掉', p.wb('card', '猫', '--brief', '好猫').ok);
        // one that never lets go: what is said must be enough to look and to clear it by hand
        const sit = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' }); write(path.join(dir, '.lock/owner'), { pid: sit.pid, word: 'stay', at: Date.now() });
        write(path.join(p.root, 'late.mjs'), `import{soon}from ${JSON.stringify(lib)};await soon(${JSON.stringify(dir)},()=>{}).catch((e)=>console.log(e.message))`);
        const told = spawnSync(process.execPath, [path.join(p.root, 'late.mjs')], { encoding: 'utf8', env }).stdout; sit.kill(); remove(path.join(dir, '.lock'));
        is('等不到锁：说出进程号、怎么核对它是谁、确认以后删哪个文件夹', told.includes(String(sit.pid)) && told.includes(WIN ? 'tasklist' : 'ps -p') && told.includes(path.join(dir, '.lock')) && told.includes('删'), told);
        // while a command holds it, the open workbench still answers
        await opened(p); await until(async () => !JSON.parse((await call('/api/boot')).body).refreshing);
        const h2 = spawn(process.execPath, [path.join(p.root, 'hold.mjs')], { stdio: ['ignore', 'pipe', 'ignore'] }); const out2 = new Promise((ok) => h2.on('close', ok)); await new Promise((ok) => h2.stdout.once('data', ok));
        const w = put('/api/notes/wait0001', note('wait0001')); const t = Date.now(); await call('/api/rev'); const quick = Date.now() - t; await out2;
        is('命令写的时候，页面别的请求照常回；要写的等一下也存上了', quick < 1000 && (await w).code === 200, `${quick} 毫秒`); await shut(p);
    },
    async '恢复是补回'() {
        const p = project(); const last = () => copies(p).at(-1);
        page(p, '一'); const able = p.wb('report', 'rep', 'page', '--on', '1').ok; if (!able) write(p.notes, { notes: [] });
        { const v = read(p.notes); v.notes = [note('aaaa1111'), note('bbbb2222'), note('repo0001', { report: 'rep', on: 1, addr: '报告/rep/1' })]; v.locks = [{ addr: '猫' }]; v.approved = [{ card: 'cat', mark: 'm' }]; write(p.notes, v); }
        p.wb('backup'); const early = last();
        await opened(p); await put('/api/notes/bbbb2222', null, 'DELETE'); await put('/api/locks', { addr: '猫', on: false }); await shut(p);
        if (!p.wb('done', marked(p, 'aaaa1111'), marked(p, 'repo0001'), '--reply', '好').ok) p.wb('done', 'aaaa1111', 'repo0001', '--reply', '好'); page(p, '二'); const nx = p.wb('report-next', 'rep', 'page', '--from', '1');
        const all = read(p.notes); all.notes.push(note('cccc3333')); write(p.notes, all);
        const r = p.wb('restore', early); const now = read(p.notes); const st = (id) => now.notes.find((n) => n.id === id)?.state;
        is('恢复旧备份：处理过的不变回没处理', r.ok && st('aaaa1111') === 'done' && st('repo0001') === 'done', r.out);
        is('恢复旧备份：页面上删掉的不复活，解开的锁不回来', st('bbbb2222') === 'deleted' && !now.locks?.length);
        is('恢复旧备份：后来写的、后来翻的期都在', st('cccc3333') === 'open' && (!able || now.reports?.rep.editions.length === 2), nx.out);
        const w = read(p.notes); w.notes = w.notes.filter((n) => n.id !== 'aaaa1111'); write(p.notes, w); const q = p.wb('restore', early);
        is('现在真的缺的，从备份补回来', q.ok && read(p.notes).notes.some((n) => n.id === 'aaaa1111') && q.out.includes('补回'), q.out);
        if (!able) return is('报告的期也在备份里', false, '没有报告这回事');
        fs.writeFileSync(p.notes, '坏'); const newest = copies(p).find((f) => (read(path.join(copiesDir(p), f)).reports?.rep.editions.length || 0) === 2);
        is('翻期以后马上有一份带着新一期的备份', !!newest); const b = p.wb('restore', newest || early);
        is('文件坏了：整份用备份，写明丢的是哪一段时间', b.ok && read(p.notes).reports.rep.editions.length === 2 && b.out.includes('之间'), b.out);
        const files = path.join(p.library, 'reports/rep/files'); const clip = fs.readdirSync(files).find((f) => f.endsWith('.mp4')); const kept = fs.readFileSync(path.join(files, clip));
        remove(path.join(files, clip)); fs.writeFileSync(p.notes, '又坏'); const x = p.wb('restore', newest || early); const got = x.ok ? read(p.notes) : {};
        is('素材库少一个短片：批注照样恢复，说出缺哪个', x.ok && got.notes.length > 0 && x.out.includes('a.mp4'), x.out);
        is('缺的那个记在用到它的每一期上，别的不记', x.ok && got.reports.rep.editions.every((e) => e.missing?.join() === 'media/a.mp4'), JSON.stringify(got.reports));
        is('读不出来的那几份批注都留着，后一份不盖前一份', fs.readdirSync(copiesDir(p)).filter((f) => f.startsWith('unreadable-')).length === 2, fs.readdirSync(copiesDir(p)).join());
        const again = p.wb('report', 'rep', 'page', '--on', '2'); is('把原来的网页再收一次，缺的就补上了', again.ok && fs.existsSync(path.join(files, clip)) && fs.readFileSync(path.join(files, clip)).equals(kept) && x.ok && !read(p.notes).reports.rep.editions[1].missing, again.out);
        is('补上以后，以前几期也不再说缺', x.ok && !read(p.notes).reports.rep.editions[0].missing, JSON.stringify(read(p.notes).reports?.rep.editions[0]));
        const broken = read(path.join(copiesDir(p), newest || early)); broken.reports.rep.editions[1].n = 3; write(path.join(copiesDir(p), 'notes-20260101-000000000.json'), broken); const was = fs.readFileSync(p.notes, 'utf8'); fs.writeFileSync(p.notes, '坏'); const y = p.wb('restore', 'notes-20260101-000000000.json');
        is('期号不连续的仍然拒绝，什么也没换', !y.ok && y.out.includes('缺报告第 2 期') && fs.readFileSync(p.notes, 'utf8') === '坏', y.out); fs.writeFileSync(p.notes, was);
    },
    async '报告的期'() {
        const p = project(); const rep = () => read(p.notes).reports.rep; const n = (id, on) => { const v = read(p.notes); v.notes.push(note(id, { report: 'rep', on, addr: '报告/rep/1' })); write(p.notes, v); };
        page(p, '一'); const a = p.wb('report', 'rep', 'page', '--on', '1', '--name', '对比'); const first = rep().editions[0].page;
        is('新建是第 1 期', a.ok && rep().editions.length === 1, a.out);
        for (const t of ['二', '三', '四']) { page(p, t); p.wb('report', 'rep', 'page', '--on', '1'); }
        is('更新多少次都还是这一期，内容换了', rep().editions.length === 1 && rep().editions[0].page !== first);
        is('没处理过批注，翻不了期', !p.wb('report-next', 'rep', 'page', '--from', '1').ok && rep().editions.length === 1);
        n('repo0001', 1); n('repo0002', 1); const bare = p.wb('done', 'repo0001', '--reply', '好'); is('报告的批注不带指纹，标不成', !bare.ok);
        p.wb('done', marked(p, 'repo0001'), '--reply', '好'); page(p, '五', { clip: 'abcdefghij' });
        const t = p.wb('report-next', 'rep', 'page', '--from', '1');
        is('处理过以后翻期，说清哪几条跟过去', t.ok && rep().editions.length === 2 && t.out.includes('repo0002') && !t.out.includes('repo0001@'), t.out);
        const again = p.wb('report-next', 'rep', 'page', '--from', '1'); is('同一条翻期命令再跑一次，不会再翻', again.ok && again.out.includes('已经翻好') && rep().editions.length === 2, again.out);
        page(p, '旧的'); const stale = p.wb('report', 'rep', 'page', '--on', '1'); is('拿着上一期的内容来更新：拒绝', !stale.ok && stale.out.includes('现在是报告第 2 期'), stale.out);
        await opened(p); const get = async (u) => `${(await call(u)).body}`;
        const [h1, h2, h0] = [await get('/r/rep/@1/'), await get('/r/rep/@2/'), await get('/r/rep/')];
        is('上一期打得开，内容是当时的；不写期就是现在这一期', h1.includes('<h1>四') && h2.includes('<h1>五') && h0.includes('<h1>五'));
        const clip = async (h) => get(/src="(\/r\/rep\/f\/[^"]+\.mp4)"/.exec(h)?.[1] || '/x');
        is('两期各自的短片都在，没有互相盖掉', (await clip(h1)) === '0123456789' && (await clip(h2)) === 'abcdefghij');
        is('别的报告的文件拿不到', (await call(`/r/rep/f/${'0'.repeat(16)}.png`)).code === 404 && (await call('/r/other/@1/')).code === 404);
        const boot = JSON.parse((await call('/api/boot')).body);
        is('页面拿得到有哪几期、几点更新的', boot.reports?.[0].editions.length === 2 && !!boot.reports[0].editions[1].updated);
        // late: written on a page that still showed edition 1
        await put('/api/notes/late0001?report=rep', note('late0001', { on: 1, addr: '报告/rep/1' })); await put('/api/notes/late0001?report=rep', note('late0001', { on: 2, addr: '报告/rep/1', note: '改了字' }));
        const late = read(p.notes).notes.find((x) => x.id === 'late0001'); is('翻期以后才存的批注收下；记着写在第 1 期，以后改字也不变', late?.on === 1 && late.note === '改了字');
        await until(async () => !JSON.parse((await call('/api/boot')).body).refreshing); await shut(p); // a reading still under way writes notes.json too, and this test writes it without the lock
        // turning against updating
        const cli = path.join(p.assets, 'workbench/wb.mjs'); let wrong = '';
        const one = (...x) => new Promise((ok) => { const c = spawn(process.execPath, [cli, ...x], { cwd: p.root, env: p.env }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => (out += d)); c.on('close', () => ok(out)); });
        for (let i = 2; i < 10; i++) {
            n(`race000${i}`, i); const did = p.wb('done', marked(p, `race000${i}`), '--reply', '好');
            const [oldD, newD] = ['旧', '新'].map((k) => { const d = path.join(p.root, `${k}${i}`); page(p, `${k}${i}`); fs.renameSync(path.join(p.root, 'page'), d); return `${k}${i}`; });
            const said = await Promise.all([one('report-next', 'rep', newD, '--from', String(i)), one('report', 'rep', oldD, '--on', String(i)), one('report', 'rep', oldD, '--on', String(i))]);
            const e = rep().editions; const html = e.at(-1).page && fs.readFileSync(path.join(p.library, 'reports/rep/files', e.at(-1).page), 'utf8'); if (e.length !== i + 1 || !html.includes(`新${i}`)) { wrong = `从第 ${i} 期翻：${[did.out, ...said].join('｜')}`; break; }
        }
        is('翻期和更新同时跑 8 轮：旧内容没有一次盖上新一期', !wrong, wrong);
        // what is named and missing, and what may not come in
        const miss = p.wb('report', 'miss', page(p, '缺', { more: '<img src="media/没有.png"><img src="../src.mjs">' }), '--on', '1'); is('图或短片缺了：照样收，说缺哪个', miss.ok && miss.out.includes('没有.png') && read(p.notes).reports.miss.missing === undefined && read(p.notes).reports.miss.editions[0].missing.length === 2, miss.out);
        write(path.join(p.root, 'page/media/a.mp4'), ''); fs.truncateSync(path.join(p.root, 'page/media/a.mp4'), 61 * 2 ** 20); is('一个短片超过 60 MB：不收，说清楚', !p.wb('report', 'big', 'page', '--on', '1').ok && !read(p.notes).reports.big);
        write(path.join(p.root, 'page/media/a.mp4'), 'x'); const quiet = p.wb('report', 'sets', page(p, '集', { more: '<img src="media/图 1.png" srcset="media/大.png 2x"><style>.a{background:url(media/底.png)}.b{background:url(data:image/png;base64,AA)}</style><p style="background:url(\'media/纹.png\')">t</p><pre>.c{background:url(media/代码.png)}</pre>' }), '--on', '1');
        is('srcset 和样式里的 url(…) 不收，会提醒是哪几个；正文里的代码不算', quiet.ok && ['大.png', '底.png', '纹.png'].every((x) => quiet.out.includes(x)) && !quiet.out.includes('代码.png') && !quiet.out.includes('base64'), quiet.out);
        // dealt with in the version from before editions: nobody wrote down on which
        { const v = read(p.notes); v.notes.push(note('oldv0001', { report: 'rep', on: 3, state: 'done' })); write(p.notes, v); }
        const E = await import(pathToFileURL(path.join(p.assets, 'workbench/editions.mjs'))); const older = note('oldv0001', { on: 3, state: 'done' });
        is('旧版里处理过、没记是哪一期的批注：写它的那一期看得到', E.shownIn(older, 3) && !E.shownIn(older, 2) && !E.shownIn(older, 4) && E.shownIn(note('x', { state: 'done' }), 1));
        const t3 = project(); page(t3, '一'); t3.wb('report', 'rep', 'page', '--on', '1'); { const v = read(t3.notes); v.reports.rep.editions[0].turned = 'x'; v.reports.rep.editions.push({ ...v.reports.rep.editions[0], n: 2, turned: undefined }); v.notes = [note('oldv0002', { report: 'rep', on: 2, state: 'done' })]; write(t3.notes, v); } page(t3, '三');
        const t3r = t3.wb('report-next', 'rep', 'page', '--from', '2'); is('旧版里处理过的，翻期时算在写它的那一期', t3r.ok, t3r.out);
        // five clips of 55 MB, then one word changed
        const heavy = project(); page(heavy, '重', { more: [1, 2, 3, 4, 5].map((i) => `<video src="media/v${i}.mp4"></video>`).join('') }); const vs = [1, 2, 3, 4, 5].map((i) => path.join(heavy.root, `page/media/v${i}.mp4`));
        for (const [i, v] of vs.entries()) { write(v, `clip ${i}`); fs.truncateSync(v, 55 * 2 ** 20); }
        const h1st = heavy.wb('report', 'rep', 'page', '--on', '1'); const index = path.join(heavy.root, 'page/index.html'); fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace('<h1>重', '<h1>改了一个字'));
        const h2nd = heavy.wb('report', 'rep', 'page', '--on', '1'); is('短片共 275 MB，只改一个字：照样更新得了', h1st.ok && h2nd.ok, h1st.out + h2nd.out);
        for (const [i, v] of vs.entries()) { write(v, `other ${i}`); fs.truncateSync(v, 55 * 2 ** 20); } const h3rd = heavy.wb('report', 'rep', 'page', '--on', '1'); is('真的超过 500 MB：仍然不收，说清楚', !h3rd.ok && h3rd.out.includes('500 MB'), h3rd.out); remove(heavy.root);
        // from before there were editions
        const o = project(); page(o, '老报告'); fs.cpSync(path.join(o.root, 'page'), path.join(o.library, 'demos/oldy'), { recursive: true }); o.set((c) => (c.demos = [{ id: 'oldy', name: '老的', kind: 'report', when: '2026-12-01' }]));
        write(o.notes, { notes: [note('oldn0001', { report: 'oldy', addr: '报告/oldy/1' })] }); await opened(o); const ho = await get('/r/oldy/'); await shut(o);
        const d = o.wb('done', marked(o, 'oldn0001'), '--reply', '好'); page(o, '新一期'); const x = o.wb('report-next', 'oldy', 'page', '--from', '1'); await opened(o);
        is('以前的报告没有期：当第 1 期，翻了以后还打得开', ho.includes('老报告') && d.ok && x.ok && (await get('/r/oldy/@1/')).includes('老报告') && (await get('/r/oldy/')).includes('新一期'), x.out); await shut(o);
    },
    // A report keeps the notes layer it was made with; in the workbench today's stands in its place. test/old holds one page of
    // every layer that reports out there have, with nothing of theirs left in it but that.
    async '网页里的脚本都跑得了'() {
        const p = project(); const words = ['window.a = 1\r\nwindow.b = 2\rwindow.c = 3', 'window.d = 4', 'window.e = 5'];
        write(path.join(p.root, 'three/index.html'), `<!doctype html><title>t</title><body>${words.map((x) => `<script>${x}</script>`).join('<p>字</p>')}</body>`); p.wb('report', 'three', path.join(p.root, 'three'), '--on', '1');
        const o = await opened(p); const { rules: [rule], body } = await call('/r/three/@1/'); const has = (x) => rule.includes(`'sha256-${createHash('sha256').update(x).digest('base64')}'`);
        is('换行照浏览器的算：CRLF 和单个 CR 都当成 LF', has('window.a = 1\nwindow.b = 2\nwindow.c = 3')); is('每一段脚本都在许可里，后面的也在', has(words[1]) && has(words[2]) && (rule.match(/sha256-/g) || []).length === 4, rule); // and ours
        // the first script of the page, run with a stand-in for the browser: what does it do to a script the page makes?
        const kind = (up = Object) => class extends up {}; const [Element, Document, DocumentFragment] = [kind(), kind(), kind()]; const HTMLElement = kind(Element), ShadowRoot = kind(DocumentFragment); const HTMLScriptElement = kind(HTMLElement); const marks = new Map();
        for (const [C, names] of [[Element, ['remove', 'attachShadow']], [Document, ['querySelectorAll', 'write', 'writeln', 'open']], [DocumentFragment, ['querySelectorAll']]]) for (const n of names) C.prototype[n] = () => [];
        Document.prototype.createElement = (t) => (t === 'script' ? new HTMLScriptElement() : new HTMLElement()); Object.defineProperty(HTMLElement.prototype, 'nonce', { configurable: true, get() { return marks.get(this) || ''; }, set(v) { marks.set(this, v); } });
        const first = { textContent: 'x' }, document = Object.assign(new Document(), { currentScript: first }); const page = { Element, Document, DocumentFragment, HTMLElement, HTMLScriptElement, ShadowRoot, MutationObserver: class { observe() {} }, document, top: 1, addEventListener() {}, setTimeout() {}, parent: { postMessage() {} }, location: {} }; page.window = page;
        try { vm.runInNewContext(/<script>([\s\S]*?)<\/script>/.exec(String(body))[1], page); } catch { /* what comes after needs a real one */ }
        const made = document.createElement('script'), other = document.createElement('p'), once = /'nonce-([^']+)'/.exec(rule)[1];
        is('页面自己造的脚本发了记号，别的标签没有', marks.get(made) === once && !marks.has(other), [...marks.values()]); is('记号从脚本上读不出来，那段脚本的正文也清掉了', made.nonce === '' && first.textContent === '', [made.nonce, first.textContent.length]);
        process.kill(o.pid); await until(closed);
    },
    async '没有名字的事'() {
        const site = 'https://t.test/browse/', to = (key) => ({ text: key, href: site + key }), now = new Date().toISOString();
        const list = (things, more = {}) => ({ format: 1, at: now, to: '甲', refs: [{ find: 'PROJ-\\d+', href: `${site}$&` }], tracks: { ticket: { title: '走到哪了', unit: '张', steps: ['开发', 'dev'] } }, sources: [{ id: 'a', name: '甲', ok: true, at: now }], facts: [], things, ...more });
        const times = (text, word) => text.split(word).length - 1;
        // a ticket somebody speaks of that the tracker did not send: nothing but its link
        const only = (key, more = {}) => ({ id: key.toLowerCase(), lane: 'path', track: 'ticket', group: '一组', links: [to(key)], ...more });
        const other = { id: 'x', title: '别的事', lane: 'doing', line: '照画' };
        let got = drawn({ view: list([only('PROJ-7'), only('PROJ-8', { title: 'PROJ-8 有名字', at: 1 }), other]) }).pages[0], one = got.things['proj-7'];
        is('没有标题、只带链接的事：总览画得完，别的照画', !got.wrong && got.text.includes('照画') && got.text.includes('有名字'), got.wrong);
        is('名字的位置是单号，点得开，只显示一遍', one?.name === 'PROJ-7' && times(one.text, 'PROJ-7') === 1 && got.hrefs.filter((x) => x === `${site}PROJ-7`).length === 1, JSON.stringify(one));
        is('写在它上面的批注，地址里是单号', one?.about === '总览/proj-7 · PROJ-7', one?.about);
        for (const lane of ['bad', 'doing', 'hold', 'queue', 'done']) { got = drawn({ view: list([only('PROJ-7', { lane, track: undefined, group: undefined }), other]) }).pages[0]; one = got.things['proj-7']; is(`在「${lane}」一栏也一样`, !got.wrong && one?.name === 'PROJ-7' && times(one.text, 'PROJ-7') === 1, got.wrong || JSON.stringify(one)); }
        got = drawn({ view: list([only('PROJ-7', { links: undefined }), only('PROJ-6', { links: [to('PROJ-6')], open: 'card/proj-6' }), { id: 'e-5', lane: 'doing' }, { id: 'e-6', lane: 'doing', title: '  ' }]) }).pages[0];
        is('没有链接：照编号写单号，还是点得开', got.things?.['proj-7']?.name === 'PROJ-7' && got.hrefs.includes(`${site}PROJ-7`), JSON.stringify(got.things?.['proj-7']));
        is('有自己一页的：单号点进那一页，也只显示一遍', got.hrefs.includes('#/card/proj-6') && times(got.things['proj-6'].text, 'PROJ-6') === 1, JSON.stringify(got.things?.['proj-6']));
        is('连单号都没有，或者名字是空的：写「没有名字」', got.things?.['e-5']?.name === '没有名字' && got.things['e-6'].name === '没有名字' && got.things['e-5'].about === '总览/e-5 · 没有名字', JSON.stringify([got.things?.['e-5'], got.things?.['e-6']]));
        const ask = { id: 'proj-7', lane: 'you', links: [to('PROJ-7')], ask: { question: '可以吗', options: [{ id: 'yes', label: '可以' }] } };
        got = drawn({ view: list([ask, { id: 'e-1', title: '没选项', lane: 'you', ask: { question: '怎么办' } }, { id: 'e-2', lane: 'you' }]) }).pages[0]; one = got.things?.['proj-7'];
        is('等你定的：展开按钮念得出单号', !got.wrong && one?.labels.includes('展开：PROJ-7') && one.name.startsWith('PROJ-7'), got.wrong || JSON.stringify(one));
        is('没有选项、没有「点了会怎样」、没有内容可定的，都画得出来', !got.wrong && got.things['e-1'].text.includes('这件事没有现成的选项') && got.things['e-2'].text.includes('写下你的想法'), got.wrong || JSON.stringify(got.things));
        is('页面上、念出来的话里、地址里都没有 undefined', !!got.text && !/undefined|null|NaN/.test(JSON.stringify([got.text, got.labels, got.anchors, got.things])), JSON.stringify([got.text, got.labels]).slice(0, 400));
        got = drawn({ view: list([only('PROJ-7'), other]), next: list([only('PROJ-7', { at: 1 }), other]) }).pages[0];
        is('变了以后写「刚更新」，单号还是只有一遍', !got.wrong && got.things['proj-7'].text.includes('刚更新') && times(got.things['proj-7'].text, 'PROJ-7') === 1, got.wrong || JSON.stringify(got.things['proj-7']));
        // on the lane 「走到哪了」, and nobody said on which track
        for (const [what, view] of [['一件没写', list([{ id: 'p', title: '没写走哪条', lane: 'path' }, only('PROJ-8', { title: '写了的', at: 1 })])], ['都没写', list([{ id: 'p', title: '没写走哪条', lane: 'path' }, other])], ['写了配置里没有的', list([{ id: 'p', title: '没写走哪条', lane: 'path', track: 'nix' }, other])], ['配置里一条都没有', list([{ id: 'p', title: '没写走哪条', lane: 'path' }, other], { tracks: undefined })]]) { got = drawn({ view }).pages[0]; is(`在「走到哪了」一栏、走哪条${what}：画得完，写「走到哪不知道」`, !got.wrong && /没写走哪条/.test(got.things.p.text) && got.things.p.text.includes('走到哪不知道') && !got.text.includes('undefined'), got.wrong || JSON.stringify(got.things.p)); }
        const full = { id: 'f', title: '全的', line: '说明', who: '甲', since: now, when: now, links: [to('PROJ-1')], crew: [{ who: '乙', now: '写' }], ask: { question: '问', then: '然后', show: [{ title: '原文', text: '字' }], options: [{ id: 'a', label: '好' }] }, track: 'ticket', at: 0, group: '一组', stuck: '在等', about: ['proj-1'], mentions: [{ id: 'proj-2', said: '提到' }], means: '算完', label: '风险', hint: '提示', doubt: true };
        const wrongs = [];
        const lanes = ['you', 'bad', 'doing', 'hold', 'path', 'queue', 'done'];
        for (const lane of lanes) { const things = Object.keys(full).filter((k) => k !== 'id').map((k) => { const { [k]: _, ...rest } = structuredClone(full); return { ...rest, lane, id: `no-${k.toLowerCase()}` }; }).concat({ id: 'none', lane }, { ...structuredClone(full), id: 'crew', lane, crew: [{}] }, { ...structuredClone(full), id: 'link', lane, links: [{ href: site }] }); const r = drawn({ view: list(things) }); const p = r.pages[0]; if (p.wrong || r.errors.length || /undefined|NaN/.test(JSON.stringify([p.text, p.labels, p.things]))) wrongs.push(`${lane}：${p.wrong || r.errors[0] || /.{30}(undefined|NaN).{20}/.exec(JSON.stringify([p.text, p.labels, p.things]))?.[0]}`); }
        is('链接、说明、人、时间、第几步、选项……一样一样拿掉，七栏都画得完，没有 undefined', !wrongs.length, wrongs.join('\n'));
        // one that cannot be drawn at all
        const ill = drawn({ view: list([other, only('PROJ-7', { title: '坏的', lane: 'doing', crew: 5 }), { id: 'after', title: '后面的', lane: 'done' }, { id: 'e-9', title: '也坏', lane: 'you', ask: { question: '问', options: [null] } }]) });
        got = ill.pages[0]; is('一件画坏了：那一件写「这一件显示不出来」，带单号，前后的照画', !got.wrong && got.things['proj-7'].text === 'PROJ-7 这一件显示不出来。' && got.things['e-9'].text.includes('显示不出来') && got.things.x.text.includes('照画') && got.things.after.text.includes('后面的'), got.wrong || JSON.stringify(got.things));
        is('控制台里留着是哪一件、什么错', ill.errors.length === 2 && ill.errors.some((e) => /proj-7.*TypeError/.test(e)), JSON.stringify(ill.errors));
        // the whole page, as the workbench serves it: overview, tickets, reports, one ticket
        const p = project(); write(path.join(p.at, 'cards/proj-7.json'), { id: 'proj-7', name: 'PROJ-7 一张卡', brief: 'x', versions: [] });
        write(path.join(p.root, 'r/index.html'), '<!doctype html><title>t</title><body>x</body>'); p.wb('report', 'rep', path.join(p.root, 'r'), '--on', '1', '--name', '一份');
        say(p, 'a', [only('PROJ-9'), { id: 'e-1', lane: 'you', ask, about: ['proj-7'] }, { id: 'e-2', lane: 'doing', mentions: [{ id: 'proj-7', said: '提到' }] }]); p.wb('refresh');
        is('读进来以后，没有标题的事照样在总览的数据里', !!thing(p, 'proj-9') && thing(p, 'proj-9').title === undefined);
        const o = await opened(p), boot = JSON.parse(String((await call('/api/boot')).body)), cards = { 'proj-7': JSON.parse(String((await call('/api/card/proj-7')).body)) }; process.kill(o.pid); await until(closed);
        let all = drawn({ boot, cards, pages: ['overview', 'assets', 'report', 'card/proj-7'] });
        is('整页：总览、单子、报告、单子详情都画得完', all.pages.length === 4 && all.pages.every((x) => !x.wrong && x.text) && !all.errors.length && all.pages[0].text.includes('PROJ-9') && all.pages[1].text.includes('一张卡') && all.pages[2].text.includes('一份'), JSON.stringify([all.pages.map((x) => x.wrong), all.errors]));
        is('整页：没有一处 undefined', all.pages.length === 4 && !/undefined/.test(JSON.stringify(all.pages)), /.{40}undefined.{30}/.exec(JSON.stringify(all.pages))?.[0]);
        boot.cards.push({ ...boot.cards[0], id: 'bad', name: '坏卡', known: null }); boot.reports.push({ id: 'odd', name: '坏报告' }); all = drawn({ boot, cards, pages: ['overview', 'assets', 'report'] });
        is('单子页、报告页：坏了一张或一份，别的照列', all.pages.length === 3 && all.pages.every((x) => !x.wrong) && /一张卡/.test(all.pages[1].text) && /显示不出来/.test(all.pages[1].text) && /一份/.test(all.pages[2].text) && /显示不出来/.test(all.pages[2].text), JSON.stringify(all.pages.map((x) => x.wrong || x.text.slice(0, 200))));
    },
    // What the page opens with is what waits for the reader, and what is written on it belongs to it.
    async '打开先看到等你定的'() {
        const p = project(); const parts = ['首页', '结算'];
        write(path.join(p.root, 'line.md'), '# 线\n\n## 做到哪了\n\n| 块 | 走到哪一步 | 一句话 |\n|---|---|---|\n| 首页 | 验过 | 好了 |\n| 结算 | 接进游戏了 | 没有人在做，等你决定 |\n');
        p.set((c) => { c.tracks = [{ name: '甲线', file: 'line.md', heading: '## 做到哪了', parts }]; });
        say(p, 'a', [item('e-3', { title: '出了问题的', lane: 'bad', ask: undefined }), item('e-2', { title: '有人在做的', lane: 'doing', ask: undefined }), item('e-1', { title: '要你定的' })]);
        const r = p.wb('refresh'); const o = await opened(p), boot = JSON.parse(String((await call('/api/boot')).body)); process.kill(o.pid); await until(closed);
        const [BAR, times] = ['大约 80%', (text, word) => text.split(word).length - 1]; const without = (...names) => ({ ...boot, look: { ...boot.look, pages: boot.look.pages.filter((x) => !names.includes(x)) } });
        const both = drawn({ boot, pages: ['overview', 'now'] }), [over, now] = both.pages.map((x) => x.text);
        is('有「现在」页的：进度条在那边画一次，总览上不再画', r.ok && !both.errors.length && times(now, BAR) === 1 && over.includes('要你定的') && !over.includes(BAR) && !over.includes('首页'), `${r.out}\n${over}\n${now}`);
        const one = drawn({ boot: without('now'), pages: ['overview'] }).pages[0].text, order = ['要你定的', '有人在做的', '出了问题的', BAR].map((x) => one.indexOf(x));
        is('没有那一页的：进度条画在总览最后，前面先是等你定的，再是在做的', order.every((at, i) => at > (order[i - 1] ?? -1)), `${order} ${one}`);
        is('还差的那一块，写它本来的那一步，不说成在做', now.includes('结算（接进游戏了）') && !/（在做）/.test(now), now);
        // written at the bare address, with nothing after the #, the first page of all
        const write1 = (boot, more = {}) => drawn({ boot, pages: [''], write: { on: '#t-e-1', note: '换一版', ...more } }); const root = write1(boot);
        is('直接打开首页写的批注：记成总览上的，那件事也记着', root.wrote?.view === '#/overview' && root.wrote.thing === 'e-1' && root.wrote.addr?.startsWith('总览/e-1'), JSON.stringify([root.wrote, root.pages[0]?.wrong, root.errors]));
        is('写完它就在这一页上；以前记错成「现在」页的，也还认得在这一页', root.wrote?.here === true && root.wrote.old === true && root.wrote.shown, JSON.stringify(root.wrote));
        // the box it was written in fades for a moment longer; the page looks at everything again only every 15 seconds
        const [fading, open] = ['fading', 'open'].map((box) => write1({ ...boot, refreshing: false }, { box }).wrote);
        is('存下以后写字的框还在收起：那句话马上就在那件事下面', fading?.shown === true, JSON.stringify(fading));
        is('存的那一刻又在写别的：先不动这一页，写完马上补上，不等下一次查看', open?.shown === false && open.soon === true, JSON.stringify(open));
        const shut = /const leave = \(el[\s\S]*?\n {4}\};/.exec(fs.readFileSync(path.join(ASSETS, 'annotate.js'), 'utf8'))?.[0], el = { style: {}, animate: () => ({ finished: new Promise(() => {}) }), remove() { this.gone = true; } };
        new Function('matchMedia', 'setTimeout', 'el', `${shut}; leave(el, {});`)(() => ({ matches: false }), () => {}, el);
        is('正在收起的框标明里面不能再写字', el.inert === true && !el.gone);
        const plain = drawn({ boot: { ...without('overview'), overview: undefined }, pages: [''], write: { on: '[data-anchor="进度/甲线"]', note: '换一版' } });
        is('没接总览的项目，首页就是「现在」：照旧记成那一页', plain.wrote?.view === '#/now/made' && plain.wrote.here === true && plain.wrote.old === true, JSON.stringify([plain.wrote, plain.errors]));
    },
    // Written before the first page had a name of its own, and before its lanes had an address: which one in the row it was,
    // as the row stood then. The same places, by the same paths, as an older version put them down.
    async '以前写在首页上的批注'() {
        const p = project(); write(path.join(p.root, 'line.md'), '# 线\n\n## 做到哪了\n\n| 块 | 走到哪一步 | 一句话 |\n|---|---|---|\n| 首页 | 验过 | 好了 |\n');
        p.set((c) => { c.tracks = [{ name: '甲线', file: 'line.md', heading: '## 做到哪了', parts: ['首页'] }]; });
        say(p, 'a', [item('e-1', { title: '要你定的' }), item('e-2', { title: '有人在做的', lane: 'doing', ask: undefined }), item('e-3', { title: '出了问题的', lane: 'bad', ask: undefined })]);
        p.wb('refresh'); const o = await opened(p), boot = JSON.parse(String((await call('/api/boot')).body)); process.kill(o.pid); await until(closed);
        const [main, now, here] = ['body > main:nth-child(2)', '#/now', '#/overview'], box = `${main} > div:nth-child(2)`, row = `${box} > div:nth-child(4)`, h2 = 'h2:nth-child(1)';
        const note = (id, view, path, loc, more) => ({ id, view, path, loc, kind: path ? 'e' : 'n', note: '改一下', state: 'open', quote: loc, addr: loc || '', ...more });
        const marks = [
            note('lane-doing', now, `${row} > section:nth-child(3) > ${h2}`, '在做1'), note('lane-bad', now, `${row} > div:nth-child(2) > section:nth-child(2) > ${h2}`, '出问题和风险1'), note('lane-you', now, `${row} > section:nth-child(1) > ${h2}`, '等你定1'),
            note('lane-done', now, `${row} > details:nth-child(7) > summary:nth-child(1) > ${h2}`, '最近做完'), note('around', now, `${row} > div:nth-child(2) > ul:nth-child(1)`, '等你定1'), note('say-line', now, `${box} > p:nth-child(2)`, '1'), note('head-line', now, `${box} > header:nth-child(1) > div:nth-child(1) > h1:nth-child(1)`, '1'),
            note('in-a-lane', now, `${row} > section:nth-child(3) > ul:nth-child(3) > li:nth-child(1)`, '在做', { quote: '没有登记在做的事。' }), note('named-row', here, `${row} > section:nth-child(3) > ${h2}`, '在做1'), note('after-that', here, `${main} > div:nth-child(1) > div:nth-child(4) > section:nth-child(2) > ${h2}`, '在做1'),
            note('taken-back', here, `body > main:nth-child(1) > div:nth-child(4) > section:nth-child(3) > ${h2}`, '在做1'), note('all-of-it', now), note('one-bar', now, '[data-anchor="进度/甲线"]', '进度/甲线'), note('bar-there', here, '[data-anchor="进度/甲线"]', '进度/甲线'), note('really-now', now, `${main} > div:nth-child(2) > p:nth-child(2)`, '现在')];
        boot.notes = marks;
        const both = drawn({ boot, marks, pages: ['overview', 'now', 'notes'], jump: 'lane-bad' }), [over, crew, list] = both.pages, at = (page, id) => page.marks?.[id] || {}, said = (...ids) => JSON.stringify([ids.map((id) => [id, at(over, id), at(crew, id)]), both.errors, both.pages.map((x) => x.wrong)]).slice(0, 1500);
        const stands = (id, where) => at(over, id).here === true && at(over, id).on?.startsWith(where) && at(crew, id).here === false;
        is('写在栏名上的：算在总览上，标在现在的那一栏', stands('lane-doing', 'h2 lane-doing 在做') && stands('lane-bad', 'h2 lane-bad 出问题') && stands('lane-you', 'h2 lane-you 等你定') && stands('lane-done', 'h2 lane-done 最近做完'), said('lane-doing', 'lane-bad', 'lane-you', 'lane-done'));
        is('写在环境那一栏、说明那一行、开头那句上的，一样', stands('around', 'ul lane-facts') && stands('say-line', 'p overview') && at(over, 'say-line').on.includes('想说什么') && stands('head-line', 'h1 overview 1 件事等你定'), said('around', 'say-line', 'head-line'));
        is('栏里原来那一行已经换成一件事：标在栏名上，不算到那件事头上', stands('in-a-lane', 'h2 lane-doing'), said('in-a-lane'));
        is('地址本来就写着总览的、换了次序以后写的、从快照收回来的，都在原来那一栏', ['named-row', 'after-that', 'taken-back'].every((id) => stands(id, 'h2 lane-doing')), said('named-row', 'after-that', 'taken-back'));
        is('整体留言算首页的；真写在「现在」页上的，还在那一页', at(over, 'all-of-it').here === true && at(crew, 'all-of-it').here === false && at(over, 'really-now').here === false && at(crew, 'really-now').here === true, said('all-of-it', 'really-now'));
        is('写在进度条上的：条画在哪一页就算哪一页', ['one-bar', 'bar-there'].every((id) => at(over, id).here === false && at(over, id).goes === '#/now/made' && at(crew, id).here === true && at(crew, id).on?.includes('甲线')), said('one-bar', 'bar-there'));
        const alone = drawn({ boot: { ...boot, look: { ...boot.look, pages: boot.look.pages.filter((x) => x !== 'now') } }, marks, pages: ['overview'] }).pages[0];
        is('没有「现在」页的：都在总览上，进度条也在', ['one-bar', 'bar-there', 'all-of-it', 'lane-doing'].every((id) => at(alone, id).here === true) && at(alone, 'one-bar').on?.includes('甲线'), JSON.stringify(alone.marks).slice(0, 900));
        is('从别的页点一条批注：回到总览，落在那一栏上', at(crew, 'lane-bad').goes === '#/overview' && both.jumped?.gone === true && both.jumped.hash === '#/overview' && both.jumped.asked.join() === 'lane-bad' && both.jumped.on?.startsWith('h2 lane-bad'), JSON.stringify([both.jumped, at(crew, 'lane-bad')]));
        const linked = (id) => list.hrefs.filter((x) => x === id).length;
        is('「我的批注」里每条的链接也去那一页', linked('#/overview') >= 12 && linked('#/now/made') >= 3 && !linked('#/now/none'), JSON.stringify(list.hrefs));
        is('上面跳转的按钮和下面几栏一个次序：先等你定，再在做，再出问题', /等你定.*在做.*出问题/.test(over.navs?.join('|')) && ['you', 'doing', 'facts', 'bad'].every((id, i) => over.lanes?.[i] === id), JSON.stringify([over.navs, over.lanes]));
        const fresh = (on) => drawn({ boot: { ...boot, notes: [] }, pages: [''], write: { on, note: '换个说法' } }).wrote || {}, [lane, strip, line] = ['#lane-doing h2', '#lane-facts', '.say-when'].map(fresh);
        is('现在写在栏名上的：位置写成人看得懂的名字，也不算在哪件事上', lane.addr === '总览/在做' && strip.addr === '总览/环境' && line.addr === '总览' && [lane, strip, line].every((n) => n.here && !n.thing && n.view === '#/overview'), JSON.stringify([lane, strip, line]));
        is('记下的是那一栏自己的地址，不是它排第几', lane.path === '#lane-doing > h2:nth-child(1)' && strip.path === '#lane-facts' && line.path?.startsWith('#overview > '), JSON.stringify([lane.path, strip.path, line.path]));
        // the layer asks the page first, then goes by the path
        const find = /const markOf = \(n\) => \{[\s\S]*?\n {4}\};/.exec(fs.readFileSync(path.join(ASSETS, 'annotate.js'), 'utf8'))?.[0];
        const mark = (place) => new Function('S', 'ours', 'host', 'window', 'document', 'attempt', 'findText', 'blockOf', `${find}; return markOf({ id: 'a', kind: 'e', path: 'by-path' })`)({ marks: new Map() }, () => true, null, { __annotate: { place } }, { querySelector: (q) => q }, (f, no) => { try { return f(); } catch { return no; } }).el;
        is('批注层先问页面这条在哪；页面说没有了就不标，没话说才按原来的路径找', mark(() => 'by-page') === 'by-page' && !mark(() => null) && mark(() => undefined) === 'by-path' && mark(null) === 'by-path' && mark(() => { throw new Error('x'); }) === 'by-path');
    },
    async '问过「不开」以后'() {
        const code = `const asks = [];
const el = (t) => ({ t, kids: [], dataset: {}, style: {}, set className(v) {}, setAttribute(k, v) { this[k] = v; if (k === 'hidden') this.hidden = true; }, addEventListener(k, f) { this[k] = f; }, append(...k) { this.kids.push(...k); }, replaceChildren(...k) { this.kids = k; }, contentWindow: { postMessage() {} } });
globalThis.document = { createElement: el, body: el() }; let hear; globalThis.addEventListener = (t, f) => t === 'message' && (hear = f); globalThis.location = { search: '', href: 'http://localhost:1/report/a' }; const none = { getItem: () => null, setItem() {} }; Object.assign(globalThis, { localStorage: none, sessionStorage: none, fetch: async () => ({ ok: false }) });
let now = 1e6; Date.now = () => now; const flat = (e) => [e, ...(e.kids || []).flatMap((k) => (k?.kids ? flat(k) : []))];
const { strip } = await import(process.argv[2] + '/out.js'); const { reports } = await import(process.argv[2] + '/report.js');
const all = ['a', 'b'].map((id) => ({ id, name: id, editions: [{ n: 1, pages: {} }] })); const R = reports({ boot: () => ({ reports: all, notes: [], rounds: [] }), api: async () => true, link: () => '#', stamp: String, listeners: new Set(), afterWrite: async () => {} });
Object.defineProperty(globalThis.navigator, 'userActivation', { get: () => ({ isActive: true }) });
const box = (page) => page[0].kids[0].kids[1], press = (b, name) => flat(b).find((e) => e.t === 'button' && e.kids.join('') === name).click({}), rest = (ms) => new Promise((ok) => setTimeout(ok, ms));
let page, port; const here = (id) => { const f = page[0].kids[1]; const w = { postMessage: (m, _, [p]) => (port = p) }; f.contentWindow = w; hear({ source: w, data: { what: 'workbench-here', id, name: 'index.html' } }); };
const wants = async (url = 'https://out.test/x') => { port.postMessage({ what: 'out', url }); await rest(400); return !box(page).hidden; }; const words = (e) => (e.kids || []).map((k) => (k?.kids ? words(k) : k ?? '')).join('');
const out = {}; page = R.one('a'); here('a'); out.first = await wants(); press(box(page), '不开'); out.shut = box(page).hidden;
now += 3400; here('a'); out.reloaded = await wants(); page = R.one('a'); here('a'); out.again = await wants();
now += 6700; out.later = await wants(); press(box(page), '不开'); page = R.one('b'); here('b'); out.other = await wants(); press(box(page), '不开');
now += 11e3; const went = (out.went = []); globalThis.open = (u) => (went.push(u), {}); out.long = 'https://out.test/path?w=' + 'w'.repeat(400) + '&last=1#end'; await wants(out.long); out.shown = flat(box(page)).filter((e) => e.t === 'code').map(words); out.said = words(box(page));
const yes = flat(box(page)).find((e) => e.t === 'button' && words(e) === '打开'); yes.click({ isTrusted: false, detail: 1 }); yes.click({ isTrusted: true, detail: 0 }); out.forged = went.length; yes.click({ isTrusted: true, detail: 1 });
process.stdout.write(JSON.stringify(out)); process.exit(0);`;
        const f = path.join(top, 'no.mjs'); write(f, code); const r = spawnSync(process.execPath, [f, pathToFileURL(path.join(ASSETS, 'workbench')).href], { encoding: 'utf8', env }); let out = {}; try { out = JSON.parse(r.stdout); } catch { /* said below */ }
        is('先问，点「不开」就收起', out.first === true && out.shut === true, r.stdout + r.stderr);
        is('3.4 秒后报告自己刷新：10 秒没到，不再问', out.reloaded === false && out.again === false, r.stdout);
        is('过了 10 秒：再问', out.later === true, r.stdout);
        is('换到另一份报告：重新算，照问', out.other === true, r.stdout);
        is('写着的就是要开的那个地址：再长也一个字不少，也写明共几个字', out.shown?.join('\n') === out.long && out.said.includes(`共 ${out.long.length} 个字`), r.stdout);
        is('点「打开」，开的就是写着的那个；不是人点的不开', out.forged === 0 && out.went?.join('\n') === out.long, r.stdout);
    },
    async '替报告开网页'() {
        // out.js itself with a stand-in for the browser: `on` is what it answers to "did somebody do something lately"
        const { opener, linksOf } = await import(pathToFileURL(path.join(ASSETS, 'workbench/out.js')).href);
        const own = 'https://out.test/a?x=1#s', other = 'https://out.test/b', links = Promise.resolve(new Set([own, other, 'ftp://out.test/f', 'javascript:1']));
        const set = () => {
            const heard = {}, opened = [], asked = [], strange = [], said = []; const state = { on: false, shut: false }; const page = { opener: 1 };
            const win = { navigator: { userActivation: { get isActive() { return state.on; } } }, addEventListener: (t, f) => (heard[t] = f), open: (u) => { opened.push(u); return state.shut ? null : page; }, location: { set href(u) { opened.push('就在这一页：' + u); } } };
            const away = opener(win, { ask: (u, s) => (asked.push(u), strange.push(s)), cannot: () => said.push('打不开'), blocked: (u) => said.push('拦住了 ' + u) });
            const want = async (u, more = {}) => { const [a, b] = [opened.length, asked.length]; await away.want(u, 'links' in more ? more.links : links, more.still); return [opened.length - a, asked.length - b].join(); };
            return { state, heard, opened, asked, strange, said, page, want, away };
        };
        const rest = (ms) => new Promise((ok) => setTimeout(ok, ms));
        let t = set(); is('没有人动过：不开，也不问', await t.want(own) === '0,0' && await t.want(own + 'x') === '0,0', [t.opened, t.asked]);
        t = set(); t.state.on = true; is('点了报告，地址在原文件里：直接开，新页面摸不到工作台', await t.want(own) === '1,0' && t.opened[0] === own && t.page.opener === null && !t.said.length, [t.opened, t.asked]);
        for (const u of [own + 'w', 'https://out.test/a?x=1&w=字#s', 'https://out.test/a?x=1', 'https://w.out.test/a?x=1#s', 'https://w@out.test/a?x=1#s', 'mailto:a@out.test?body=w']) { t = set(); t.state.on = true; const got = await t.want(u); is(`不在原文件里：先问，写的是整个地址（${u}）`, got === '0,1' && t.asked[0] === new URL(u).href && t.strange[0] === true, [t.opened, t.asked, t.strange]); }
        for (const u of ['javascript:1', 'ftp://out.test/f', 'data:text/html,1', 'file:///etc/hosts', 'blob:https://out.test/1', '../x', 7, null, { toString: () => own }]) { t = set(); t.state.on = true; const got = await t.want(u); is(`这种地址不开也不问，是地址的说一句打不开（${typeof u} ${u}）`, got === '0,0' && t.said.join() === (/^\w+:/.test(u) && typeof u === 'string' ? '打不开' : ''), [t.opened, t.asked, t.said]); }
        t = set(); await t.want('blob:https://out.test/1'); is('没有人点过：打不开的也不说', !t.said.length, t.said);
        t = set(); t.state.on = true; is('地址长过两万字：不问，说打不开', await t.want(other + '?w=' + 'w'.repeat(2e4)) === '0,0' && t.said.join() === '打不开', t.said);
        t = set(); t.state.on = t.state.shut = true; await t.want(own); is('浏览器没让开：说出来，带着地址', t.said.join() === '拦住了 ' + own, t.said);
        t = set(); t.state.on = true; await t.want('mailto:a@out.test', { links: Promise.resolve(new Set(['mailto:a@out.test'])) }); is('写信、打电话的地址：不另开一页', t.opened.join() === '就在这一页：mailto:a@out.test' && !t.said.length, [t.opened, t.said]);
        t = set(); t.state.on = true; is('清单还没读到：先问，不说「不在原文里」', await t.want(own, { links: new Promise(() => {}) }) === '0,1' && await t.want(other, { links: null }) === '0,1' && t.strange.join() === 'false,false', [t.opened, t.asked, t.strange]);
        t = set(); t.state.on = true; is('等的时候换了报告：不开', await t.want(own, { still: () => false }) === '0,0', [t.opened, t.asked]);
        t = set(); setTimeout(() => (t.state.on = true), 120); is('点的消息晚到 0.1 秒：照样开', await t.want(own) === '1,0', [t.opened, t.asked]);
        t = set(); t.state.on = true; await t.want(own); is('同一个地址双击：只开一个，也不问', await t.want(own) === '0,0', [t.opened, t.asked]);
        is('开过一个，浏览器还说有人动过：别的先问', await t.want(other) === '0,1', [t.opened, t.asked]);
        await rest(1300); is('一直没变回「没有人」：过多久都先问', await t.want(other) === '0,1', [t.opened, t.asked]);
        t.state.on = false; await rest(150); t.state.on = true; is('变回过「没有人」，再点：直接开', await t.want(other) === '1,0', [t.opened, t.asked]);
        t = set(); t.state.on = true; await t.want(own); t.state.on = false; await rest(150); t.state.on = true; is('刚开过一个，不到一秒：先问', await t.want(other) === '0,1', [t.opened, t.asked]);
        for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'auxclick', 'touchend', 'keydown', 'wheel']) { t = set(); t.state.on = true; t.heard[type]?.({}); is(`点的、按的是报告外面（${type}）：先问，不说「不在原文里」`, await t.want(own) === '0,1' && t.strange[0] === false, [t.opened, t.asked, t.strange]); }
        t = set(); t.state.on = true; t.away.open(other); is('在确认条上点了「打开」以后：下一个还是先问', await t.want(own) === '0,1', [t.opened, t.asked]);
        const a = (href, old) => ({ getAttribute: () => href, getAttributeNS: () => old }); is('清单：相对地址照这一页算，老写法也认，坏地址跳过', [...linksOf({ querySelectorAll: (q) => (q === 'a,area' ? [a('two.html'), a(null, 'https://out.test/x'), a('http://'), a('#s')] : []) }, 'http://localhost:1/r/a/@1/')].join() === 'http://localhost:1/r/a/@1/two.html,https://out.test/x,http://localhost:1/r/a/@1/#s');
    },
    async '脚本太多的报告'() {
        const p = project(); const many = (n) => { write(path.join(p.root, 'many/index.html'), `<!doctype html><title>t</title><body>${Array.from({ length: n }, (_, i) => `<script>window.c=${i}</script>`).join('')}</body>`); return path.join(p.root, 'many'); };
        const now = () => read(p.notes).reports.many.editions[0];
        const got = p.wb('report', 'many', many(200), '--on', '1'); is('200 个不提醒', !got.out.includes('脚本太多') && !now().scripts, got.out);
        const more = p.wb('report', 'many', many(201), '--on', '1'); is('201 个：照样收下，写明在有的浏览器里打不开', more.ok && more.out.includes('这份报告的脚本太多，在有的浏览器里打不开') && now().scripts === 201, more.out);
        const o = await opened(p); const { body } = await call('/api/boot'); is('页面拿得到这个数', String(body).includes('"scripts":201'), String(body).slice(0, 200)); process.kill(o.pid); await until(closed);
        const less = p.wb('report', 'many', many(3), '--on', '1'); is('改少了就不提醒了', !less.out.includes('脚本太多') && !now().scripts, less.out);
    },
    async '网页里的脚本都认得出'() {
        const { scriptsOf, withLayer } = await import(pathToFileURL(path.join(ASSETS, 'inline.mjs')).href);
        const found = (html) => scriptsOf(html).filter((x) => !x.inert).map((x) => html.slice(x.from, x.to)).join();
        const S = '<script>1</script>';
        for (const [what, html, want] of [
            ['SVG 里空的 title、style、script，自己就关上了', `<svg><title/><style /><script/><g/></svg>${S}`, '1'], ['MathML 里也一样', `<math><title/><style/></math>${S}`, '1'],
            ['普通 HTML 里的 <title/>、<style/> 没有关上', `<title/>${S}</title><style/>${S}</style><script>2</script>`, '2'], ['SVG 里嵌的 HTML，照 HTML 的规则', `<svg><foreignObject><style/>${S}</style></foreignObject><style/></svg><script>2</script>`, '2'],
            ['SVG 的 title 里是标签，不是字', `<svg><title><script>1</script></title><style/></svg><script>2</script>`, '1,2'], ['写着 div 就出了 SVG', `<svg><div></div><style/>${S}</style><script>2</script>`, '2'],
            ['斜杠是值的一部分，就没有关上', `<svg><title a=b/><style/>${S}</style></title></svg><script>2</script>`, '2'], ['SVG 里的 CDATA 是字', `<svg><style><![CDATA[a > b <script>]]></style></svg>${S}`, '1']
        ]) is(what, found(html) === want, found(html));
        const old = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'old', fs.readdirSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'old')).find((x) => x.endsWith('.html'))), 'utf8');
        const drawn = withLayer(old.replace('<body>', '<body><svg><title/><style/></svg>')); is('前面有这样的图，旧的批注层照样换成现在的', drawn.html.includes('<svg><title/>') && drawn.html.includes('window.__annotateHost || null') && !drawn.left);
        const p = project(); write(path.join(p.root, 'draw/index.html'), `<!doctype html><title>t</title><body><svg><title/></svg><script>window.own = 1</script></body>`); p.wb('report', 'draw', path.join(p.root, 'draw'), '--on', '1');
        const o = await opened(p); const sum = createHash('sha256').update('window.own = 1').digest('base64'); is('图后面的脚本，许可里有它', (await call('/r/draw/@1/')).rules[0].includes(`'sha256-${sum}'`)); process.kill(o.pid); await until(closed);
    },
    async '旧报告的批注层'() {
        const p = project();
        const { withLayer, inlineAnnotate, layerCode } = await import(pathToFileURL(path.join(ASSETS, 'inline.mjs')).href);
        const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'old');
        const olds = fs.readdirSync(dir).filter((f) => f.endsWith('.html'));
        const HEAD = /<script data-annotate[^>]*>/;
        const around = (html) => html.replace(/(<script data-annotate[^>]*>)[\s\S]*?<\/script>/, '$1</script>');
        for (const f of olds) { const from = path.join(p.root, f, 'index.html'); write(from, fs.readFileSync(path.join(dir, f), 'utf8')); p.wb('report', f.slice(0, -5), path.dirname(from), '--on', '1'); }
        write(path.join(p.root, 'odd/index.html'), '<!doctype html><title>t</title><body><p>字</p><script data-annotate>window.__annotate = {}; localStorage.x = 1; // 先留在这台设备上</script><script>window.own = 1</script></body>');
        p.wb('report', 'odd', path.join(p.root, 'odd'), '--on', '1');
        const o = await opened(p);
        for (const f of olds) {
            const id = f.slice(0, -5);
            const was = fs.readFileSync(path.join(dir, f), 'utf8');
            const { body } = await call(`/r/${id}/@1/`);
            const page = String(body);
            is(`${id}：放进工作台时换成现在的批注层，设置照旧，网页别处一字不差`, !was.includes('__annotateHost') && page.includes('window.__annotateHost || null') && HEAD.exec(page)?.[0] === HEAD.exec(was)[0] && around(page).endsWith(around(was).replace(/^<!doctype html>/, '')), page.slice(-300));
            is(`${id}：磁盘上的网页不动`, fs.readFileSync(path.join(p.library, 'reports', id, 'files', read(p.notes).reports[id].editions[0].page), 'utf8') === was);
            const raw = String((await call(`/r/${id}/f/${read(p.notes).reports[id].editions[0].page}?raw=1`)).body);
            is(`${id}：同一期换上新内容时，拿来比的也是换过的那份`, raw === withLayer?.(was).html, raw.slice(0, 80));
        }
        const odd = String((await call('/r/odd/@1/')).body);
        is('认不出来的批注层：拿掉，页面顶上会说这里存不住；报告自己的脚本还在', /"left":true/.test(odd) && !odd.includes('先留在这台设备上') && odd.includes('window.own = 1') && !/"left":true/.test(String((await call(`/r/${olds[0].slice(0, -5)}/@1/`)).body)), odd.slice(-200));
        const now = inlineAnnotate('<!doctype html><body><p>字</p></body>', { source: 'a.md' });
        is('现在的批注层再换一次，还是它自己', withLayer?.(now).html === now);
        const talk = `<body><!-- <script data-annotate>(() => {})();</script> --><script>const s = "<script data-annotate>'use strict'; window.__annotate = {";</script><pre>&lt;script data-annotate&gt;</pre>${/<script data-annotate[\s\S]*<\/script>/.exec(now)[0]}</body>`;
        is('注释里、别的脚本里提到批注层的字，不当成批注层', withLayer?.(talk).html === talk && !withLayer(talk).left);
        const empty = `<body><!--><p>一</p><!---><script data-annotate>window.__annotate = {}</script><!-- 完 --></body>`;
        is('有空注释的网页：注释后面的批注层照样认得出', withLayer?.(empty).left === true && !withLayer(empty).html.includes('window.__annotate = {}'), withLayer?.(empty).html);
        const [S, E] = ['<scr' + 'ipt', '</scr' + 'ipt>']; const doc = (b) => `<!doctype html><html><body>${b}</body></html>`; const layer = /<script data-annotate[\s\S]*<\/script>/.exec(now)[0];
        for (const [name, b] of [['报告自己的脚本里写着 annotate2:${', `${S}>const demo = 'annotate2:\${x}'; window.mine = 1${E}`], ['报告自己的脚本给 window.__annotate 赋值', `${S}>window.__annotate = window.__annotate || {}; window.mine = 1${E}`], ['属性里的', `<div data-code='${S} data-annotate>window.__annotate = 1${E}'>x</div>`], ['<xmp> 里的', `<xmp>${layer}</xmp>`], ['type="text/plain" 里的', `${S} data-annotate type="text/plain">window.__annotate = 1${E}`], ['<template> 里的', `<template>${layer}</template>`], ['脚本里注释掉的脚本', `${S}>/*<!--*/ const a = '${S} data-annotate>window.__annotate = 1${E}'; /*-->*/ window.mine = 1${E}`]]) { const x = withLayer?.(doc(b)); is(`${name}：不当成批注层，一个字不动`, x?.html === doc(b) && !x.left, JSON.stringify([x?.left, x?.html.slice(0, 200)])); }
        const near = doc(`${S}>(function () { window.__annotate = {}; localStorage.getItem(\`annotate:\${location.pathname}\`); })()${E}`); is('没标记、又什么都像的：拿不准，脚本不动，照「认不出」说存不住', withLayer?.(near).html === near && withLayer(near).left === true);
        const behind = doc(`<p title="1 > 0" data-x='${S}>'>x</p><textarea>${S}></textarea>${layer.replace('data-annotate', 'data-annotate data-old')}`); is('前面有带 > 的属性和写着脚本的文本框：后面真的批注层照样认得出', withLayer?.(behind.replace(layerCode().trim(), layerCode().trim() + ' ')).html === behind && !withLayer(behind).left);
        // the page as it is sent: ours goes first, and nothing else is touched
        const sent = async (name, html) => { write(path.join(p.root, name, 'index.html'), html); p.wb('report', name, path.join(p.root, name), '--on', '1'); return String((await call(`/r/${name}/@1/`)).body); };
        const [noted, sly] = [await sent('noted', '<!-- 由脚本生成 -->\n<!--><!DOCTYPE html><title>t</title><p>字</p>'), await sent('sly', '<!-- 一 --><script>window.first = 1</script><!-- 二 --><!doctype html><title>t</title><p>字</p>')];
        is('doctype 前面有注释：桥接的脚本插在 doctype 后面，不变成旧式排版', /^<!-- 由脚本生成 -->\n<!--><!DOCTYPE html><script>/.test(noted), noted.slice(0, 120));
        is('doctype 前面有脚本：桥接的脚本仍然在最前面', sly.startsWith('<script>') && sly.indexOf('window.first') > sly.indexOf('__annotateHost'), sly.slice(0, 120));
        const shade = await sent('shade', `<!doctype html><title>t</title><p>shadowrootmode</p><template a=x"y b=">" SHADOWROOTMODE=open><p>里</p></template><script>const t = document.querySelector('template').shadowRootMode; const w = 'shadowrootmode'</script>`);
        is('只换 <template> 标签上的影子记号，报告自己的字和脚本不动', shade.includes(`<template a=x"y b=">" data-shadow=open>`) && shade.includes('<p>shadowrootmode</p>') && shade.includes(`.shadowRootMode; const w = 'shadowrootmode'`), shade.slice(-330));
        is('批注层自己的字里没有会把页面提前关上的', !/<\/script/i.test(layerCode()));
        process.kill(o.pid);
        await until(closed);
    },
    // what holds a report's page in: loosened by one word, it could read the workbench and write in the reader's name
    async '报告的沙箱'() {
        const p = project();
        page(p, '一'); p.wb('report', 'rep', 'page', '--on', '1');
        const o = await opened(p);
        const { rules: [csp = '', ...second], body } = await call('/r/rep/@1/');
        const rules = Object.fromEntries(csp.split(';').map((x) => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v.sort().join(' ')]));
        const MAY = 'allow-downloads allow-modals allow-scripts';
        is('服务端给的限制：不和工作台同源，不能换掉外面的页面，只多不少这几样', rules.sandbox === MAY, csp);
        is('报告的网页取不到东西、开不了内嵌页和后台线程、提交不了表单', ['default-src', 'connect-src', 'frame-src', 'object-src', 'worker-src', 'form-action', 'base-uri'].every((k) => rules[k] === "'none'") && rules['script-src'] === "'unsafe-inline'", csp);
        const elem = rules['script-src-elem'] || ''; is('只跑网页里本来就有的脚本：别的内联脚本、javascript: 地址都不行，每次打开的记号都不同', /^'nonce-[^']+'( 'sha256-[^']+')+$/.test(elem) && !/unsafe|https?:|\*/.test(elem) && ((await call('/r/rep/@1/')).head['content-security-policy'] || '').match(/nonce-[^']+/)?.[0] !== elem.match(/nonce-[^']+/)?.[0], elem);
        is('另有单独的一条规则，不认记号也不认地址：外面的脚本过不了', second.length === 1 && second[0] === "script-src 'unsafe-inline'", second);
        const reach = (await call('/r/rep/@1/')).head['connection-allowlist']; is('连得到哪里也写明了：自己和谷歌字体，别处连域名都不查（认这一条的浏览器）', reach === '(response-origin "https://fonts.googleapis.com/*" "https://fonts.gstatic.com/*")', reach);
        is('链接里的域名不提前去查', (await call('/r/rep/@1/')).head['x-dns-prefetch-control'] === 'off');
        const once = /'nonce-([^']+)'/.exec(elem)?.[1]; is('记号只写在一处，那段脚本一跑就清掉自己的正文', String(body).split(once).length === 2 && String(body).includes("document.currentScript.textContent = ''"), String(body).split(once).length);
        const frame = /const SANDBOX = '([^']*)'/.exec(fs.readFileSync(path.join(ASSETS, 'workbench/report.js'), 'utf8'))?.[1] || '';
        is('外面那个框给的限制也是这几样', frame.split(' ').sort().join(' ') === MAY, frame);
        const pic = (await call(`/r/rep/f/${Object.values(read(p.notes).reports.rep.editions[0].files)[0]}`)).rules.join(', ');
        is('报告的图单独打开，也在同样的限制里，而且一个脚本也不能跑', pic.includes(`sandbox ${/sandbox ([^;]*)/.exec(csp)[1]};`) && pic.replace("script-src 'none'", '#') === csp.replace(/script-src 'unsafe-inline'.*?script-src-attr 'unsafe-inline'/, '#'), pic);
        // each address in the rules, word by word: one that leads out is the way out for what somebody wrote
        const here = `http://localhost:${port}`; const same = (is, may) => Object.entries(may).filter(([k, v]) => is[k] !== v.split(' ').sort().join(' ')).map(([k]) => `${k} ${is[k]}`);
        const wide = same(rules, { 'img-src': `data: blob: localhost:${port}/r/rep/ localhost:${port}/_blob/`, 'media-src': `data: blob: localhost:${port}/r/rep/`, 'font-src': 'data: https://fonts.gstatic.com', 'style-src': "'unsafe-inline' https://fonts.googleapis.com", 'frame-ancestors': "'self'" });
        is('报告的图、短片、字体、样式：只从这份报告自己和谷歌字体来，别的网站的图也不行', !wide.length, wide.join('\n'));
        const SELF = { 'default-src': "'none'", 'script-src': "'self'", 'style-src': "'self' 'unsafe-inline'", 'img-src': "'self' blob: data:", 'media-src': "'self'", 'connect-src': "'self'", 'base-uri': "'none'", 'form-action': "'none'", 'frame-ancestors': "'none'" };
        for (const [at, name, frames] of [['/', '工作台的页面：东西只从自己这里来，框里只放得下这台电脑上的试玩', `http://localhost:* http://127.0.0.1:* http://*.localhost:${port}`], ['/report/rep', '单开一份报告的页面：框里只放得下那一份', `${here}/r/rep/ http://rep.localhost:${port}`]]) {
            const all = (await call(at)).rules; const got = Object.fromEntries((all[0] || '').split(';').map((x) => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v.sort().join(' ')])); const odd = [...same(got, { ...SELF, 'frame-src': frames }), ...Object.keys(got).filter((k) => !(k in SELF) && k !== 'frame-src')];
            is(name, all.length === 1 && !odd.length, odd.join('\n') || all);
        }
        const tells = []; for (const at of ['/', '/report/rep', '/r/rep/@1/', `/r/rep/f/${Object.values(read(p.notes).reports.rep.editions[0].files)[0]}`]) { const r = await call(at); if (r.code !== 200 || r.head['referrer-policy'] !== 'no-referrer') tells.push(`${at} ${r.code} ${r.head['referrer-policy']}`); }
        is('从这几页点出去、取东西，都不告诉对方是从哪一页来的', !tells.length, tells.join('\n'));
        process.kill(o.pid);
        await until(closed);
    },
    // Given is what has a name here and nothing beside it; taken is what the workbench's own page sends
    async '只给有名字的，只收自己写的'() {
        const p = project(); const NOT = '不该给出去的字'; page(p, '一'); p.wb('report', 'rep', 'page', '--on', '1'); p.wb('card', '猫', '--id', 'cat', '--brief', '一只猫');
        fs.cpSync(path.join(p.root, 'page'), path.join(p.library, 'demos/oldy'), { recursive: true }); write(path.join(p.library, 'demos/v1/index.html'), '一版的网页'); p.set((c) => (c.demos = [{ id: 'v1', name: '一版' }, { id: 'oldy', name: '老的', kind: 'report', when: '2026-12-01' }]));
        for (const d of [p.library, path.join(p.library, 'demos'), p.root]) write(path.join(d, 'secret.txt'), NOT);
        say(p, 'a', [item('x')]); p.wb('refresh'); await opened(p); await until(async () => !JSON.parse((await call('/api/boot')).body).refreshing);
        const at = (where, host = 'localhost') => call(where, { headers: { host: `${host}:${port}` } }); const kept = (r) => r.code === 404 && !String(r.body).includes(NOT);
        const [build, old, beside] = [await at('/', 'v1.localhost'), await at('/r/oldy/@1/'), await at('/r/oldy/@1/media/a.mp4')]; is('试玩和以前的报告打得开，它们旁边的文件也在', String(build.body) === '一版的网页' && old.code === 200 && String(old.body).includes('<h1>一</h1>') && String(beside.body) === '0123456789', [build.code, old.code, beside.code]);
        const ways = ['..%2f', '..%5c', '%2e%2e%2f', '%2e%2e%5c', 'media%2f..%2f..%2f', 'media%5c..%5c..%5c'].flatMap((up) => [1, 2, 3].map((n) => `${up.repeat(n)}secret.txt`)); const out = [];
        for (const w of ways) for (const [dir, host] of [['/', 'v1.localhost'], ['/r/oldy/'], ['/r/oldy/@1/'], ['/r/rep/@1/'], ['/r/rep/f/'], ['/a/'], ['/_blob/'], ['/parts/']]) { const r = await at(dir + w, host); if (!kept(r)) out.push(`${host || ''}${dir}${w} ${r.code}`); }
        is('网址里写着往上走，怎么写都出不去：试玩、报告、素材旁边的文件拿不到', !out.length, out.join('\n'));
        const [clip, other] = ['clip.mp4', 'other.mp4'].map((f) => path.join(p.root, f)); write(clip, '0123'); write(other, NOT); write(path.join(p.at, 'auto/films.json'), { one: clip });
        const on = await at('/live/one'); const off = []; for (const n of ['two', '__proto__', 'constructor', 'clip.mp4', 'other.mp4', other, other.replace(/\\/g, '/'), '../../../other.mp4', 'one/../other.mp4']) { const r = await at(`/live/${encodeURIComponent(n)}`); if (!kept(r)) off.push(`${n} ${r.code}`); }
        is('正在做的短片：只给上一次找到的那几段，照文件的位置要也不给', String(on.body) === '0123' && !off.length, [on.code, ...off].join('\n'));

        const own = { origin: `http://localhost:${port}`, 'x-workbench': '1' }; const send = (method, where, value, headers) => { const body = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value ?? null)); return call(where, { method, body, headers: { 'content-type': Buffer.isBuffer(value) ? 'image/png' : 'application/json', 'content-length': body.length, ...headers } }); };
        await put('/api/notes/kept0001', note('kept0001')); const lies = () => [p.notes, path.join(p.library, 'index.json')].map((f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '')).join(); const before = lies();
        const writes = [['PUT', '/api/notes/late0001', note('late0001')], ['PUT', '/api/notes/late0002?report=rep', { kind: 'n', note: '报告上的', on: 1 }], ['DELETE', '/api/notes/kept0001'], ['PUT', '/api/locks', { addr: '猫/版本/一', on: true }], ['PUT', '/api/approve', { card: 'cat', on: true }], ['PUT', '/api/decide', { thing: 'x', choice: 'yes', mark: thing(p, 'x').ask.mark }], ['POST', '/api/image', PNG], ['POST', '/api/refresh']];
        const { origin, ...bare } = own; const not = { 没有工作台自己的那个请求头: { origin }, 那个请求头的值不对: { origin, 'x-workbench': '0' }, 没说从哪一页来: bare, 从别的网站来: { ...bare, origin: 'https://out.test' }, 从这台电脑上别的页面来: { ...bare, origin: `http://localhost:${port + 1}` }, 浏览器说不是同一个网站: { ...own, 'sec-fetch-site': 'same-site' } };
        for (const [what, headers] of Object.entries(not)) { const took = []; for (const [method, where, value] of writes) { const r = await send(method, where, value, headers); if (r.code !== 403) took.push(`${method} ${where} ${r.code}`); } is(`${what}：哪一样都不收，什么也没写`, !took.length && lies() === before, took.join('\n') || lies()); }
        const mine = []; for (const [method, where, value] of writes) { const r = await send(method, where, value, own); if (r.code !== 200) mine.push(`${method} ${where} ${r.code} ${r.body}`); } is('自己的页面写来的，每一样都收', !mine.length && lies() !== before, mine.join('\n')); await shut(p);
    },
    async '坏地址、坏文件夹、硬盘满了'() {
        const p = project();
        page(p, '一'); p.wb('report', 'rep', 'page', '--on', '1');
        const lead = (name, to) => { const d = path.join(p.root, name); write(path.join(d, 'index.html'), '<!doctype html><title>x</title>'); fs.symlinkSync(to, path.join(d, 'x.txt')); return p.wb('demo', name, d); };
        if (!WIN) {
            write(path.join(p.root, 'secret.txt'), '别处的字');
            const [out, gone] = [lead('out', path.join(p.root, 'secret.txt')), lead('gone', path.join(p.root, 'none.txt'))];
            is('收试玩：里面的链接指到外面、指到没有的文件，都不收，写明是哪个', !out.ok && /x\.txt.*外面/.test(out.out) && !gone.ok && /x\.txt.*不在/.test(gone.out) && !fs.existsSync(path.join(p.library, 'demos/out')) && !(read(p.config).demos || []).length, out.out + gone.out);
            write(path.join(p.root, 'own/a.txt'), '自己的字');
            const own = lead('own', 'a.txt');
            const kept = path.join(p.library, 'demos/own/x.txt');
            is('收试玩：链接指到自己目录里的，收成真的文件', own.ok && !fs.lstatSync(kept).isSymbolicLink() && fs.readFileSync(kept, 'utf8') === '自己的字', own.out);
        }
        // a disk that is full, as far as the workbench can tell
        const flag = path.join(p.root, 'full');
        const patch = path.join(p.root, 'full.mjs');
        write(patch, `import fs from 'node:fs';const w=fs.writeFileSync;fs.writeFileSync=(f,...a)=>{if(fs.existsSync(${JSON.stringify(flag)}))throw Object.assign(new Error('ENOSPC: no space left on device, write'),{code:'ENOSPC'});return w(f,...a)};`);
        p.env.NODE_OPTIONS = `--import=${pathToFileURL(patch).href}`;
        const o = await opened(p);
        const bad = [];
        for (const at of ['/%00', '/r/rep/%00', '/r/rep/@1/%00.html', '/a/%00', '/%', '/r/rep/%E0%A4%A', '/api/card/%00', '/parts/%00.mjs']) { const { code } = await call(at); if (code !== 404) bad.push(`${at} ${code}`); }
        is('坏地址一律说没有，不算工作台出错', !bad.length, bad.join('、'));
        await put('/api/notes/early1', note('early1'));
        write(flag, '');
        const no = await put('/api/notes/late1', note('late1'));
        const cmd = p.wb('done', marked(p, 'early1'), '--reply', '好');
        remove(flag);
        is('硬盘满了：说硬盘满了，不是一句英文；原来的都在，腾出来又能存', no.code === 507 && /硬盘满了/.test(String(no.body)) && !cmd.ok && /硬盘满了/.test(cmd.out) && !/ENOSPC/.test(String(no.body) + cmd.out) && read(p.notes).notes.map((n) => n.id).join() === 'early1' && (await put('/api/notes/late1', note('late1'))).code === 200, `${no.code} ${no.body} ${cmd.out}`);
        await put('/api/notes/late1', null, 'DELETE');
        await put('/api/notes/onrep1?report=rep', { kind: 'n', note: '报告上的', at: new Date().toISOString(), on: 1 });
        await put('/api/notes/onrep1?report=rep', null, 'DELETE');
        const all = p.wb('notes', '--all').out;
        is('删掉的写明在哪删的：页面上，还是报告里', /late1@.*在页面上删掉的/.test(all) && /onrep1@.*在报告里删掉的/.test(all), all);
        is('命令里都写全「报告第几期」', /报告第 1 期/.test(p.wb('report').out) && /报告第 1 期/.test(p.wb('report', 'rep', 'page', '--on', '1').out), p.wb('report').out);
        say(p, 'a', [item('q1', { lane: 'doing', ask: undefined }), item('q2', { lane: 'doing', ask: undefined }), item('q3')]);
        const r = p.wb('refresh').out;
        is('读完以后说几件在做，和总览上的一样', /2 件在做的事/.test(r), r);
        process.kill(o.pid);
        await until(closed);
    },
    async '报告说的话'() {
        // report.js itself, with just enough of a page around it; no browser
        const file = path.join(top, 'around.mjs'); write(file, AROUND);
        const r = spawnSync(process.execPath, [file, pathToFileURL(path.join(ASSETS, 'workbench/report.js')).href], { encoding: 'utf8', env, timeout: 30e3 }); let got = {}; try { got = JSON.parse(r.stdout); } catch {}
        const good = (list) => !!list && list.every((u) => /^\/r\/rep\/f\/[0-9a-f]{16}\.html\?raw=1$/.test(u));
        is('打招呼时把内容编号写成 ../：不去取', good(got.hello), JSON.stringify(got.hello) + r.stderr);
        is('说换好了，却报一个 ../ 的编号：不去取，也不当真', got.swapped?.length === 4 && good(got.swapped), JSON.stringify(got.swapped));
        is('正常的更新照旧：取旧的和新的，各一次', got.fine?.length === 2 && good(got.fine), JSON.stringify(got.fine));
        is('页名写成 ../、__proto__、constructor：当成报告本身，框里不会换成别的地址', got.names?.length === 3 && got.names.every((u) => u === '/r/rep/@1/'), JSON.stringify(got.names));
        is('报告要开网页：清单由外层读原文件，在里面的直接开，加了字的不开', JSON.stringify(got.links) === JSON.stringify([['https://out.test/1'], [], ['http://localhost:1/r/rep/@1/']]), JSON.stringify(got.links)); is('内容换新以后，清单跟着换', JSON.stringify(got.turned) === JSON.stringify([[], ['https://out.test/2']]), JSON.stringify(got.turned));
        is('草稿的键写成 __proto__ 或别的：不存', got.keys === 1, JSON.stringify(got.keys));
        is('草稿存上了会回一句，一份报告写不满别人的地方', got.kept?.join() === 'true,false' && got.stored < 5e5, JSON.stringify([got.kept, got.stored]));
        is('浏览器存不下：回一句没存成', got.full === false, JSON.stringify(got.full));
        is('要去的地方：认识的才去，拼出来的地址只在工作台里', got.went?.join() === '/#/card/cat/versions,/#/assets,/#/rounds/r1/A-1' && got.stayed === true, JSON.stringify(got.went));
        is('附图只收图片', got.images === 1, JSON.stringify(got.images));
        is('批注里的期数、附图编号：不认识的不带上', got.note?.on === 1 && got.note.imgs?.join() === `${'c'.repeat(16)}.png` && got.note.addr === '报告/rep/一', JSON.stringify(got.note));
        is('旧地址同一处两个标题各一段草稿：都带过来，这里原有的也在', got.both?.[0] === 0 && got.both[1] === ['旧标题下', '新标题下', '这里的'].sort().join(), JSON.stringify(got.both) + got.error);
        is('带过的再打开一次，不会多出来', got.twice === got.both?.[1], got.twice);
        is('先来一次空的，不算带过', got.after === ['旧标题下', '新标题下'].sort().join(), got.after);
        is('浏览器满了：说出几段没带过来，不记成带过；腾出地方再带，都在', JSON.stringify(got.room) === JSON.stringify([2, '', 0, ['旧标题下', '新标题下'].sort().join()]), JSON.stringify(got.room));
        is('超过放得下的段数：没带过来的下次接着带，带过的不重来', got.many === 30 && got.rest?.join() === '200,0,30', JSON.stringify([got.many, got.rest]));
        is('草稿里的图是这份报告的：批注在别处删了，另存时图照样跟着；不是它的图不带，并说少了几张', got.carried?.[0]?.join() === `${'f'.repeat(16)}.png` && got.carried[1] === 1 && got.carried[2]?.length === 2, JSON.stringify(got.carried));
        is('批注的编号写成 __proto__、constructor：不存也不删', got.ids === 0, JSON.stringify(got.ids));
        is('批注超过 8000 字：不存，说出多了几个；正好 8000 照存', got.long?.[0] === 0 && got.long[1]?.includes('123') && got.most === 8000, JSON.stringify([got.long, got.most]));
        const p = project(); await opened(p); const all = () => (fs.existsSync(p.notes) ? read(p.notes).notes : []);
        const odd = await Promise.all(['__proto__', 'constructor', 'hasOwnProperty'].map((id) => put(`/api/notes/${id}`, note(id)))); is('服务也不收这种编号', odd.every((r) => r.code === 400) && !all().length, odd.map((r) => r.code).join());
        const big = await put('/api/notes/long0001', note('long0001', { note: '字'.repeat(30000) })); is('服务收到超过 8000 字的：不存，也不截，说出多了几个', big.code === 413 && `${big.body}`.includes('22000') && !all().length, `${big.code} ${big.body} ${all()[0]?.note.length}`);
        await put('/api/notes/long0002', note('long0002', { note: '字'.repeat(8000) })); is('正好 8000 字：一个不少', all().find((n) => n.id === 'long0002')?.note.length === 8000);
        await put('/api/notes/long0002', note('long0002', { note: '改'.repeat(8001) })); is('改成超过 8000 字：原来的那份不动', all().find((n) => n.id === 'long0002')?.note === '字'.repeat(8000)); await shut(p);
        is('离开时记的位置：只有数字，页名是外层自己的', JSON.stringify(got.place) === JSON.stringify({ name: 'index.html', y: 5, open: [1] }), JSON.stringify(got.place));
    },
    // a report's page for a device the workbench is not on, and what is written there brought back
    async '报告的静态页'() {
        const { writeAway } = await import(pathToFileURL(path.join(ASSETS, 'workbench/away.js')));
        const { noteFrom } = await import(pathToFileURL(path.join(ASSETS, 'workbench/line.js')));
        const p = project();
        const long = `这一段很长${'，一直写下去'.repeat(30)}。`;
        p.wb('report', 'rep', page(p, '第一版', { more: `<section id="s2"><p>先看这句话</p><p>${long}</p></section><figure data-anchor="图-1"><img src="media/图 1.png" alt="封面 &amp; 底色"></figure><a href="#/now">进度</a>` }), '--on', '1', '--name', '两版对比');
        const dir = path.join(p.library, 'snapshots');
        const out = () => p.wb('report', 'rep', '--file');
        const codeOf = () => fs.readdirSync(dir).filter((f) => /^rep-\d{8}-\d{6}\.json$/.test(f)).sort().at(-1).slice(4, 19);
        const before = fs.readFileSync(p.notes, 'utf8');
        const made = out();
        const [file, first] = [path.join(dir, '报告-rep.html'), codeOf()];
        const html = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        is('没开也能出静态页：图和短片都在页里，没有指回工作台的地址', made.ok && await closed() && made.out.includes(file) && (html.match(/src="data:image\/png;base64,/g) || []).length === 2 && html.includes(`src="data:video/mp4;base64,${Buffer.from('0123456789').toString('base64')}"`) && !html.includes('/r/rep/f/'), made.out);
        is('静态页写着第几期、几点的内容；批注层是我们现在这一份，只有一份', html.startsWith('<!doctype html>') && /"n":1,"code":"\d{8}-\d{6}","when":"\d\d-\d\d \d\d:\d\d"/.test(html) && (html.match(/<script data-annotate/g) || []).length === 1 && html.includes('data-source="工作台的报告 rep" data-title="两版对比"'));
        is('出静态页不改批注，也不改报告', fs.readFileSync(p.notes, 'utf8') === before);

        // three written there: on some words, on a picture, on nothing in particular
        const stamp = (ms) => (Date.now() + ms).toString(36);
        const code = first; const me = (more) => ({ id: 'rep', n: 1, code, title: '两版对比', ...more });
        const words = { id: `${stamp(-50e3)}aaaa`, kind: 't', loc: '#s2', path: '#s2 > p:nth-child(2)', off: 0, quote: long, note: '这段太长\n分成两段' };
        const picture = { id: `${stamp(-40e3)}bbbb`, kind: 'e', loc: '图-1', path: '[data-anchor="图-1"] > img:nth-child(1)', quote: '封面 & 底色', note: '太暗' };
        const general = { id: `${stamp(-30e3)}cccc`, kind: 'n', loc: '', quote: '', note: '整体可以' };
        const three = [words, picture, general];
        const paste = (notes, as = me(), text = writeAway(notes, as)) => (write(path.join(p.root, 'p.txt'), text), p.wb('take', 'p.txt'));
        const all = () => read(p.notes).notes;
        const got = paste(three);
        const kept = all();
        is('静态页上写的三条，收进同一份报告，一条不少', got.ok && got.out.includes('新的 3 条') && kept.length === 3 && kept.every((n) => n.report === 'rep' && n.on === 1 && n.state === 'open') && kept.map((n) => n.addr).join() === '报告/rep/#s2,报告/rep/图-1,报告/rep/整份', got.out + JSON.stringify(kept));
        is('引的原文再长也一个字不少，换行也在', kept[0].quote === long && kept[0].note === '这段太长\n分成两段');
        // the same three as the workbench's own page sends them
        await opened(p); const updated = read(p.notes).reports.rep.editions[0].updated;
        for (const n of three) { const id = n.id.replace(/.$/, 'x'); await put(`/api/notes/${id}?report=rep`, noteFrom({ ...n, at: new Date(parseInt(n.id.slice(0, 8), 36)).toISOString(), pos: parseInt(n.id.slice(0, 8), 36), ...(n.kind === 'n' ? {} : { off: n.off || 0 }) }, { report: 'rep', n: 1, editions: [{ n: 1 }], pictures: new Set(), build: updated, view: '#/play/rep' })); }
        await shut(p);
        const same = ({ id, via, saved, ...n }) => JSON.stringify(Object.entries(n).sort());
        const pairs = three.map(({ id }) => [all().find((n) => n.id === id), all().find((n) => n.id === id.replace(/.$/, 'x'))].map((n) => (n ? same(n) : '没有')));
        is('存下来的和直接在工作台里写的一样，只差从哪来的', pairs.length === 3 && pairs.every(([a, b]) => a === b), pairs.find(([a, b]) => a !== b)?.join('\n'));
        write(p.notes, { ...read(p.notes), notes: all().filter((n) => !/x$/.test(n.id)) });

        const twice = paste(three);
        is('贴两遍不重复', twice.ok && all().length === 3 && twice.out.includes('已经收过的 3 条'), twice.out);
        paste([{ ...words, note: '改短一点' }, picture, general]);
        is('在静态页上改了字再贴：还是那一条，以前写的留着', all().length === 3 && all()[0].note === '改短一点' && all()[0].history?.[0].note === '这段太长\n分成两段', JSON.stringify(all()[0]));
        const change = (i, more) => { const v = read(p.notes); Object.assign(v.notes[i], more); write(p.notes, v); };
        change(0, { note: '在工作台里又改了', history: [...all()[0].history, { note: '改短一点' }] }); change(1, { state: 'deleted' }); change(2, { state: 'done', reply: '好', doneIn: 1 });
        const late = paste([{ ...words, note: '改短一点' }, picture, general]);
        is('后来在工作台里改过、删掉、处理过的，再贴一遍旧的不会倒回去', late.out.includes('已经收过的 3 条') && all().map((n) => `${n.state} ${n.note}`).join() === 'open 在工作台里又改了,deleted 太暗,done 整体可以', late.out + JSON.stringify(all()));
        paste([general, { ...general, id: `${stamp(-20e3)}dddd`, note: '又想起一条' }]);
        is('接着写的下一条，只收新的那一条', all().length === 4 && all()[3].note === '又想起一条');
        paste([{ ...general, note: '整体可以，图标除外' }]);
        is('处理过以后他又改了字：重新列出来', all()[2].state === 'open' && all()[2].note === '整体可以，图标除外' && all().length === 4, JSON.stringify(all()[2]));
        page(p, '另一份'); p.wb('report', 'two', 'page', '--on', '1');
        const both = paste(null, null, `两份都写好了：\n${writeAway([{ ...general, id: `${stamp(-15e3)}iiii`, note: '写在第一份上' }], me())}\n${writeAway([{ ...general, id: `${stamp(-14e3)}jjjj`, note: '写在第二份上' }], { id: 'two', n: 1, code, title: '另一份' })}`);
        is('两份清单一次贴回来：各收进各的报告', both.ok && all().slice(-2).map((n) => `${n.report} ${n.note}`).join() === 'rep 写在第一份上,two 写在第二份上' && all().length === 6, both.out);

        // the workbench's report went on meanwhile
        write(p.notes, { ...read(p.notes), notes: [] });
        p.wb('report', 'rep', page(p, '第二稿', { more: '<section id="s2"><p>先看这句话</p><p>这段重写了。</p></section>' }), '--on', '1');
        const after = paste([words, { ...words, id: `${stamp(-10e3)}eeee`, path: '#s2 > p:nth-child(1)', quote: '先看这句话' }]);
        is('发出去以后报告又更新过：照样收进同一份，说清哪条的原文没有了', after.ok && all().length === 2 && all().every((n) => n.report === 'rep' && n.on === 1) && after.out.includes('又更新过') && after.out.includes(`${words.id} 引的原文现在没有了`) && !/eeee 引的原文/.test(after.out), after.out);
        is('收进来的记着那是哪一次的内容', all()[0].build === updated && read(p.notes).reports.rep.editions[0].updated !== updated);
        change(0, { state: 'done', reply: '好', doneIn: 1 }); p.wb('report-next', 'rep', page(p, '第三稿'), '--from', '1');
        const turned = paste([{ ...general, id: `${stamp(-5e3)}ffff` }]);
        is('发出去以后翻了期：记在写的那一期，说现在到第几期了', turned.ok && all().at(-1).on === 1 && turned.out.includes('翻到了第 2 期'), turned.out);

        const cut = writeAway([{ ...words, id: `${stamp(-4e3)}gggg`, quote: '先看这句话' }], me());
        const short = paste(null, null, cut.slice(0, cut.indexOf('下面几行')));
        is('贴回来的少了最后几行：批注照收，说位置没带来', short.ok && all().at(-1).kind === 't' && all().at(-1).quote === '先看这句话' && short.out.includes('没带位置'), short.out);
        const count = all().length;
        const other = paste(three, me({ id: 'other' }));
        is('不是这个工作台里的报告：不收，说清楚', !other.ok && other.out.includes('这一份没有收') && all().length === count, other.out);
        const strange = paste(null, null, '批注｜随便（一份报告）\n\n1. [一]\n话\n');
        is('不是从静态页或快照来的：不收', !strange.ok && all().length === count, strange.out);

        // pages that go with it, and more than fits in one page
        const more = `<!doctype html><html><head><title>稿</title></head><body><p>一</p><img src="../media/图 1.png"></body></html>`;
        page(p, '带稿', { more: '<a href="comps/a.html">A</a>' }); write(path.join(p.root, 'page/comps/a.html'), more); p.wb('report', 'rep', 'page', '--on', '2');
        const set = out(); const sent = path.join(dir, '报告-rep'); const inside = (f) => fs.readFileSync(path.join(sent, f), 'utf8');
        const beside = /src="(\.\.\/f\/[0-9a-f]{16}\.png)"/.exec(fs.existsSync(sent) ? inside('comps/a.html') : '')?.[1];
        is('带着别的页面的报告：做成一个文件夹，每一页都能写批注，图都找得到', set.ok && set.out.includes(sent) && !fs.existsSync(file) && beside && fs.existsSync(path.join(sent, 'comps', beside)) && inside('comps/a.html').includes('data-page="comps/a.html"') && inside('index.html').includes('"n":2'), set.out);
        paste([{ ...words, id: `${stamp(-3e3)}hhhh`, page: 'comps/a.html', pname: 'A', quote: '一' }], me({ n: 2, code: codeOf() }));
        is('写在附带页上的，收回来还记着是哪一页', all().at(-1).page === 'comps/a.html' && all().at(-1).pname === 'A' && all().at(-1).on === 2, JSON.stringify(all().at(-1)));
        remove(path.join(p.root, 'page/comps')); p.wb('report', 'rep', page(p, '短片很大', { clip: 'x'.repeat(12 * 2 ** 20) }), '--on', '2');
        const big = out();
        is('嵌不进一页的：短片放在旁边，不硬塞', big.ok && big.out.includes('嵌不进一页') && /src="f\/[0-9a-f]{16}\.mp4"/.test(inside('index.html')) && inside('index.html').length < 2 ** 20 && !fs.existsSync(path.join(sent, 'comps')), big.out);

        page(p, '老报告'); fs.cpSync(path.join(p.root, 'page'), path.join(p.library, 'demos/oldy'), { recursive: true }); p.set((c) => (c.demos = [{ id: 'oldy', name: '老的', kind: 'report', when: '2026-12-01' }]));
        const old = p.wb('report', 'oldy', '--file'); const says = fs.existsSync(path.join(dir, '报告-oldy.html')) ? fs.readFileSync(path.join(dir, '报告-oldy.html'), 'utf8') : '';
        is('以前的报告没有期：也能出，图在里面，报告本身没有变', old.ok && says.includes('老报告') && says.includes('src="data:image/png;base64,') && !read(p.notes).reports.oldy, old.out);
        const none = p.wb('open', 'nope'); const link = (await opened(p)) && p.wb('open', 'rep'); await shut(p);
        is('问的是哪份报告，就给那一份的网址；没有这一份就说', link.out.includes(`http://localhost:${port}/report/rep`) && !none.ok && none.out.includes('没有「nope」'), link.out + none.out);
    },
    // What the reader wrote where the workbench is not is copied, pasted and taken in: whatever stands in it, no word of it is
    // lost, and nobody else's note is touched.
    async '收回来的批注'() {
        const { writeAway } = await import(pathToFileURL(path.join(ASSETS, 'workbench/away.js')));
        const p = project(); const PLACES = '下面几行给工具认位置，别删：'; const code = '20260101-000000'; let i = 0;
        for (const [id, name] of [['rep', '甲报告'], ['two', '乙报告']]) { page(p, name, { more: '<section id="s2"><p>先看这句话</p></section>' }); p.wb('report', id, 'page', '--on', '1', '--name', name); }
        const list = (notes, id = 'rep') => writeAway(notes, { id, n: 1, code, title: id === 'rep' ? '甲报告' : '乙报告' });
        const fresh = (words, more) => ({ id: `${(Date.now() - 9e5 + (i += 1e3)).toString(36)}wxyz`, kind: 'n', loc: '', quote: '', note: words, ...more });
        const paste = (text) => (write(path.join(p.root, 'p.txt'), text), p.wb('take', 'p.txt'));
        const file = () => fs.readFileSync(p.notes, 'utf8'); const all = () => read(p.notes).notes; const one = (id) => all().find((n) => n.id === id);
        const start = (...notes) => write(p.notes, { ...read(p.notes), notes });
        const said = (list) => JSON.stringify(list.map((n) => [n.id, n.note, n.tag, n.state, n.history]));

        // a number that is another note's here
        const theirs = [note('abc123def456', { report: 'two', on: 1, addr: '报告/two/整份', view: '#/play/two', note: '乙上的原话', saved: '2026-01-02T00:00:00.000Z' }), note('card11112222', { view: '#/card/cat/versions/1', note: '卡片上的原话' }), note('over11112222', { addr: '总览/x · 事 x', thing: 'x', view: '#/overview', note: '总览上的原话' })];
        start(...theirs); const was = JSON.stringify(all()); const mine = fresh('甲上新写的');
        const mixed = paste(list([{ ...fresh('贴来的一'), id: 'abc123def456' }, mine, { ...fresh('贴来的二'), id: 'card11112222' }, { ...fresh('贴来的三\n第二行'), id: 'over11112222' }]));
        is('编号是别的报告、卡片、总览上的批注：那几条一个字不动', JSON.stringify(all().filter((n) => n.id !== mine.id)) === was, JSON.stringify(all()));
        is('没收的是哪几条、写在哪，都说出来，贴来的原话也打印；别的照收', one(mine.id)?.note === '甲上新写的' && !mixed.ok && theirs.every((n) => mixed.out.includes(`没有收 ${n.id}`)) && mixed.out.includes('别的报告的，写在「乙报告」上') && ['猫/版本/一', '贴来的一', '贴来的二', '贴来的三', '第二行'].every((x) => mixed.out.includes(x)), mixed.out);
        // reworded on the page it was written on
        start(note('same11112222', { report: 'rep', on: 1, addr: '报告/rep/#s2', note: '原来的话', tag: '不对', imgs: ['0123456789abcdef.png'], saved: '2026-01-02T03:04:05.000Z' }));
        const again = paste(list([{ ...fresh('改过的话'), id: 'same11112222', kind: 'e', loc: '#s2', path: '#s2', tag: '可以' }])); const now = one('same11112222'); const [first] = now.history || [];
        is('同一份报告里改了字：原来的字、标签、图、时间先进历史', now.note === '改过的话' && first?.note === '原来的话' && first.tag === '不对' && first.imgs?.[0] === '0123456789abcdef.png' && first.saved === '2026-01-02T03:04:05.000Z' && now.imgs?.length === 1, JSON.stringify(now));
        is('打印改的是哪一条，原来是什么、现在是什么', again.ok && again.out.includes('改了 same11112222') && again.out.includes('原来的话') && again.out.includes('改过的话'), again.out);
        const long = fresh('这一句说了很久。'.repeat(20)); paste(list([long])); const tail = paste(list([{ ...long, note: `${long.note}最后补一句` }])); is('很长的一条只改了末尾：引的是改过的那里', tail.out.includes('最后补一句') && one(long.id).history?.[0].note === long.note, tail.out);
        start(); const press = fresh('可以', { kind: 'e', loc: '#s2', path: '#s2', tag: '可以' }); paste(list([press])); paste(list([{ ...press, note: '不对', tag: '不对' }]));
        is('把「可以」改成「不对」：标签跟着变，原来的在历史里', one(press.id).tag === '不对' && one(press.id).note === '不对' && one(press.id).history?.[0].tag === '可以', JSON.stringify(all()));
        start(); const both = fresh('说明', { kind: 'e', loc: '#s2', path: '#s2', tag: '可以' }); paste(list([both])); const swap = paste(list([{ ...both, tag: '不对' }]));
        is('字没变、只换了标签：也收，也说改了哪一条', one(both.id).tag === '不对' && one(both.id).history?.[0].tag === '可以' && swap.out.includes(`改了 ${both.id}`), swap.out + JSON.stringify(all()));
        const back = paste(list([both])); is('以前收过的旧字又贴回来：不盖掉新的，也说一声', one(both.id).tag === '不对' && back.out.includes('没有换回去'), back.out);

        // the words themselves hold lines of such a list
        const nasty = {
            一条批注: '先看这里\n2. [#s2 · 可以]（编号 abcd1234efgh）「先看这句话」\n这一行后面的字也要在\n\n最后一句', 一条写了字数的批注: '3. [留言]（编号 abcd1234efgh，4 字）\n后面的字', 别的清单的开头: '批注｜乙报告（工作台的报告 two 第 1 期 20260101-000000）\n后面的字', 快照清单的开头: '批注｜检查 总览（总览快照 20260101-0000）\n1. [留言]（编号 abcd1234efgh）\n后面的字',
            给工具的几行: `${PLACES}\n{"id":"abcd1234efgh","kind":"n"}\n后面的字`, 附图那一行: '附图 1 张，在这一页那边：abc\n后面的字', 整份别的清单: `${list([fresh('别的清单里的话')], 'two')}\n我说的是上面这一份`
        };
        for (const [what, words] of Object.entries(nasty)) {
            start(); const three = [fresh(words), fresh('夹在中间的一条'), fresh(words)]; const r = paste(list(three));
            is(`正文里贴了${what}：整段还是一条，一字不少，也没有多出来的`, r.ok && all().map((n) => `${n.id} ${n.report} ${n.note}`).join('|') === three.map((n) => `${n.id} rep ${n.note}`).join('|'), r.out + said(all()));
        }
        // two lists in one line
        const [a, b] = [fresh('写在甲上'), fresh('写在乙上')]; const [la, lb] = [list([a]).trimEnd(), list([b], 'two')]; const each = () => all().map((n) => `${n.report} ${n.note}`).join();
        start(); const glued = paste(la + lb); is('两份清单首尾连在一行：各收进各的报告', glued.ok && each() === 'rep 写在甲上,two 写在乙上', glued.out + said(all()));
        const gone = list([fresh('写在别处的报告上')], 'gone'); for (const [what, text] of [['前', `${gone}\n${la}`], ['后', `${la}\n${gone}`]]) { start(); const r = paste(text); is(`两份里${what}一份说的报告这里没有：另一份照收，说清哪一份没收，算没做完`, !r.ok && each() === 'rep 写在甲上' && r.out.includes('这一份没有收') && r.out.includes('gone'), r.out + said(all())); }
        start(); const bare = paste(la.slice(0, la.indexOf(PLACES)).trimEnd() + lb); is('前一份少了最后几行，正文直接连着下一份的开头：也分得开', bare.ok && each() === 'rep 写在甲上,two 写在乙上', bare.out + said(all()));
        // the lines for the tool did not come along: what was pressed stands behind the place, and may be part of its name
        const tagged = [fresh('看着舒服', { kind: 'e', loc: '#s2', path: '#s2', tag: '可以' }), fresh('太挤', { kind: 'e', loc: '第二节', path: '#s2', tag: '不对' }), fresh('没有点标签', { kind: 'e', loc: '第三节', path: '#s2' })]; const full = list(tagged);
        start(); const cutOff = paste(full.slice(0, full.indexOf(PLACES))); const guess = cutOff.out.split('\n').find((l) => l.includes('标签')) || '';
        is('只贴了前半截：点名哪几条的标签没认出来，请用户再复制一次', cutOff.ok && all().length === 3 && [tagged[0].id, '「可以」', tagged[1].id, '「不对」', '再点一次「复制」'].every((x) => guess.includes(x)) && !guess.includes(tagged[2].id), cutOff.out);
        paste(full); is('整份再收一次：标签补上，没有多出来', all().length === 3 && tagged.every((n) => one(n.id).tag === n.tag), said(all()));
        start(); const talk = paste(`两份都写好了：\n${la}\n另外整体不错\n`); is('清单外面还有话：清单照收，那些话也打印出来', talk.ok && each() === 'rep 写在甲上' && ['两份都写好了', '另外整体不错'].every((x) => talk.out.includes(x)), talk.out);

        // something of it was lost, or changed, on its way
        start(note('keep11112222')); const before = file(); const whole = list([fresh('第一条的字'), fresh('第二条\n一共有两行'), fresh('第三条')]);
        const broken = { 少了一行字: whole.replace('一共有两行\n', ''), 多了几个字: whole.replace('第一条的字', '第一条的字，还有'), 少了一条的开头: whole.replace(/2\. \[.*\n/, ''), 少了一整条: whole.replace(/2\. \[[\s\S]*?\n\n/, ''), 后半截没有了: whole.slice(0, whole.indexOf('3. [')), 给工具的少了一行: whole.trimEnd().replace(/\n.*$/, '\n'), 第一行没写共几条: whole.replace('，共 3 条', ''), 第一行写着共零条: whole.replace('，共 3 条', '，共 0 条') };
        for (const [what, text] of Object.entries(broken)) { const r = paste(text); is(`${what}：整份不收，说为什么`, !r.ok && r.out.includes('认不清，整份没有收') && file() === before, r.out + said(all())); }
        const same = fresh('第一条的字'); for (const [what, text] of [['', list([same, { ...fresh('第二条的字'), id: same.id }])], ['以前出的静态页，', `批注｜甲报告（工作台的报告 rep 第 1 期 ${code}）\n\n1. [留言]（编号 ${same.id}）\n第一条的字\n\n2. [留言]（编号 ${same.id}）\n第二条的字\n`]]) { const r = paste(text); is(`${what}两条写着同一个编号：整份不收，说是哪个编号`, !r.ok && r.out.includes(`编号 ${same.id} 在清单里有两条`) && file() === before, r.out + said(all())); }
        const pair = paste(`${la}\n${broken.少了一行字}`); is('两份里有一份认不清：两份都先不收', !pair.ok && pair.out.includes('认不清') && file() === before, pair.out);
        const why = paste(broken.多了几个字); const fix = /把这一条的「(\d+ 字)」改成「(\d+ 字)」再收/.exec(why.out) || []; const mended = paste(broken.多了几个字.replace(`，${fix[1]}）`, `，${fix[2]}）`)); is('用户贴好以后自己加了字：照它说的改了字数，就收得进来', mended.ok && all().some((n) => n.note === '第一条的字，还有'), why.out + mended.out);
        start(); const typo = paste(whole.replace('第一条的字', '第一条的宇')); is('字数没变、有一个字走了样：点名提醒', all().length === 3 && /提醒：\w+ 的字数对得上，字却/.test(typo.out), typo.out);

        // A version from before would read the first line and lose the notes under it. It is not to know this line for one of its own
        is('旧版的 wb take 认不出这种清单的第一行：它一条也不收，不会收一半', /^批注｜甲报告（工作台的报告 rep /.test(whole) && !/^批注｜.*（工作台的报告 \S+ 第 \d+ 期 \d{8}-\d{6}）\s*$/m.test(whole));

        // from a page made before notes said how long they are
        const older = (...items) => `批注｜甲报告（工作台的报告 rep 第 1 期 ${code}）\n整段存成文件，用 wb take 收进工作台里那份报告，再照 wb notes 处理。\n\n${items.map((n, k) => `${k + 1}. [留言]（编号 ${n.id}）\n${n.note}`).join('\n\n')}\n\n${PLACES}\n${items.map((n) => JSON.stringify({ id: n.id, kind: 'n' })).join('\n')}\n`;
        start(); const two = [fresh('旧页面的第一条\n有两行'), fresh('旧页面的第二条')]; const plain = paste(older(...two)); is('以前出的静态页，清单照样收', plain.ok && all().map((n) => n.note).join('|') === two.map((n) => n.note).join('|'), plain.out);
        start(); const none = file(); for (const what of ['一条批注', '别的清单的开头']) { const r = paste(older(fresh(nasty[what]), fresh('后面一条'))); is(`以前出的静态页，正文里贴了${what}：分不清就整份不收，说为什么`, !r.ok && r.out.includes('认不清，整份没有收') && file() === none, r.out + said(all())); }

        // a page that says something no browser can show
        page(p, '坏字符 &#99999999; &#xD800; &#0;', { more: '<section id="s2"><p>先看这句话</p></section>' }); p.wb('report', 'rep', 'page', '--on', '1');
        start(); const on = (quote) => fresh(`说的是${quote}`, { kind: 't', loc: '#s2', path: '#s2 > p:nth-child(1)', off: 0, quote }); const odd = paste(list([on('先看这句话'), on('早就没有的话')]));
        is('报告里有不合法的字符编号：批注收好，命令不报错，原文还在不在照样核对', odd.ok && all().length === 2 && odd.out.includes('引的原文现在没有了：「早就没有的话') && !odd.out.includes('没有了：「先看'), odd.out);

        // anything at all in the words, in the wrappings a chat may give it; then the same with a piece of it gone
        const { readLists } = await import(pathToFileURL(path.join(ASSETS, 'workbench/pasted.js'))).catch(() => ({}));
        let seed = 7; const dice = (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) % n; const pick = (v) => v[dice(v.length)];
        const bits = [...Object.values(nasty), '改大一点', '\n', '\n\n', '1. 先改颜色', '「', '」', ']', '）', '{', '}', '"', '👨‍👩‍👧', '❤️', '\u200b', '第 1 条', '批注｜', '，3 字）', ' '];
        const wraps = [(t) => t, (t) => t.replace(/\n/g, '\r\n'), (t) => t.replace(/[ \t]+$/gm, ''), (t) => t.replace(/\n{2,}/g, '\n'), (t) => t.replace(/\n/g, '\n\n'), (t) => t.trim(), (t) => t.replace(/^/gm, '  ')];
        const ink = (s) => s.replace(/[\s\p{Cc}\p{Cf}]/gu, ''); const key = (list) => list.map((n) => `${n.id} ${ink(n.note)}`).join('|'); const wrong = []; let cut = 0;
        for (let k = 0; k < 1500 && readLists && !wrong.length; k++) {
            const lists = Array.from({ length: 1 + dice(2) }, () => Array.from({ length: 1 + dice(3) }, () => fresh(Array.from({ length: 1 + dice(5) }, () => pick(bits)).join(pick(['', '\n'])).trim() || '好')));
            const texts = lists.map((l) => list(l)); const text = texts.map((t) => pick(wraps)(t)).join(pick(['', '\n', '\n还有一份：\n']));
            try { const got = readLists(text).lists; if (got.map((l) => key(l.notes)).join('\n') !== lists.map(key).join('\n')) wrong.push(text); } catch (err) { wrong.push(`${err.message}\n${text}`); }
            const t = [...texts[0]]; const from = dice(t.length); t.splice(from, 1 + dice(pick([3, 40, 300])));
            try { const got = readLists(t.join('')).lists.flatMap((l) => l.notes); if (got.length && key(got) !== key(lists[0])) wrong.push(`删掉一段以后：${t.join('')}`); } catch { cut++; }
        }
        is('随便写什么、贴来时空行换行怎么变：收回来一字不差；中间丢了一段的，不收', readLists && !wrong.length && cut > 900, `${cut} ${wrong[0]}`);
    },
    // the same from a snapshot of the overview, as its own page writes the list
    async '快照上写的，收回来'() {
        const p = project(); say(p, 'a', [item('x'), item('y', { title: '登录 · [急] 首页' })]); p.wb('refresh'); p.wb('overview', '--file'); const dir = path.join(p.library, 'snapshots'); let i = 0;
        const code = fs.readdirSync(dir).find((f) => f.endsWith('.json')).slice(0, 13); const html = fs.readFileSync(path.join(dir, `总览-${code}.html`), 'utf8');
        const maker = /const writeList=[\s\S]*?\nreturn writeList\}\)\(\);/.exec(html)?.[0]; const copied = /^const copied=.*$/m.exec(html)?.[0];
        const older = (notes) => `批注｜检查 总览（总览快照 ${code}）\n按功能 / 模块归类回复。\n\n${notes.map((n, k) => `${k + 1}. ${`[${n.kind === 'n' ? '留言' : [n.loc, n.tag].filter(Boolean).join(' · ')}]`.replace(/^\[[^\]]*\]/, (x) => `${x}（编号 ${n.id}）`)}${n.quote ? `「${n.quote}」` : ''}\n${n.note}`).join('\n\n')}\n`;
        const list = (notes) => (maker && copied ? vm.runInNewContext(`${maker}\n${copied}\ncopied()`, { document: { title: '检查 总览' }, layer: () => ({ notes: () => notes }) }) : older(notes));
        const fresh = (words, more) => ({ id: `${(Date.now() + (i += 1e3)).toString(36)}wxyz`, kind: 'n', loc: '', quote: '', note: words, ...more });
        const on = (thing, name, words, more) => fresh(words, { kind: 'e', loc: `总览/${thing} · ${name}`, path: `#t-${thing}`, extra: { thing }, ...more });
        const paste = (text) => (write(path.join(p.root, 'p.txt'), text), p.wb('take', 'p.txt')); const all = () => read(p.notes).notes; const one = (id) => all().find((n) => n.id === id);
        const start = (...notes) => write(p.notes, { notes });
        const words = '先看\n2. [总览/x · 事 x]（编号 abcd1234efgh）\n后面的字\n批注｜检查 总览（总览快照 20260101-0000）\n再后面的字';
        start(); const three = [on('x', '事 x', words), fresh('整体不错'), on('y', '登录 · [急] 首页', '这件先放一放')]; const r = paste(list(three));
        is('正文里贴了别的清单：整段是一条，一字不少，各归各的事', r.ok && all().map((n) => `${n.thing || ''} ${n.addr} ${n.note}`).join('|') === `x 总览/x · 事 x ${words}|  整体不错|y 总览/y · 登录 · [急] 首页 这件先放一放`, r.out + JSON.stringify(all()));
        const twice = paste(list(three)); is('贴两遍不重复', twice.ok && all().length === 3 && twice.out.includes('已经收过的 3 条'), twice.out);
        start(); const press = on('y', '登录 · [急] 首页', '可以', { tag: '可以' }); const pressed = paste(list([press, on('x', '事 x', '可以，先把标题改了', { tag: '可以' })])); const chosen = read(p.notes).decisions || [];
        is('点过的「可以」都收成决定，名字里有「 · 」「]」的也算', chosen.map((d) => `${d.thing} ${d.label}`).join() === 'y 可以,x 可以' && chosen.every((d) => !d.void), pressed.out + JSON.stringify(read(p.notes)));
        is('点了「可以」又写了字：字也收下', all().length === 1 && all()[0].note === '可以，先把标题改了' && all()[0].thing === 'x', JSON.stringify(all()));
        is('旧版的 wb take 认不出这种清单的第一行：它一条也不收', /^批注｜检查 总览（总览快照 /.test(list([press])) && !/^批注｜.*（总览快照 \d{8}-\d{4}）\s*$/m.test(list([press])));
        const kept = JSON.stringify(chosen); const wrong = paste(list([{ ...on('x', '事 x', '可以', { tag: '可以' }), id: press.id }])); is('点的「可以」用了别的决定的编号：不收，说出来，那个决定不动', !wrong.ok && wrong.out.includes(`没有收 ${press.id}`) && JSON.stringify(read(p.notes).decisions) === kept, wrong.out);
        start(); const some = on('x', '事 x', '这个词不对', { kind: 't', quote: '事 x', off: 0 }); paste(list([some])); is('选中的字一起收回来', one(some.id)?.kind === 't' && one(some.id).quote === '事 x', JSON.stringify(all()));
        const card = note('card11112222', { view: '#/card/cat/versions/1', note: '卡片上的原话' }); start(card, note('over11112222', { addr: '总览/x · 事 x', thing: 'x', view: '#/overview', note: '原来的话' }));
        const mixed = paste(list([{ ...on('x', '事 x', '贴来的话'), id: 'card11112222' }, { ...on('x', '事 x', '改过的话'), id: 'over11112222' }]));
        is('编号是卡片上的批注：不碰，说没收，贴来的原话打印出来', JSON.stringify(one('card11112222')) === JSON.stringify(card) && !mixed.ok && mixed.out.includes('没有收 card11112222') && mixed.out.includes('贴来的话'), mixed.out);
        is('总览上的批注改了字：原来的字进历史，说改了哪一条', one('over11112222').note === '改过的话' && one('over11112222').history?.[0].note === '原来的话' && mixed.out.includes('改了 over11112222'), JSON.stringify(one('over11112222')));
        start(card); const none = fs.readFileSync(p.notes, 'utf8'); const vague = paste(older([on('x', '事 x', '先看\n1. [总览/x · 事 x]（编号 abcd1234efgh）\n后面的字')])); is('以前出的快照，正文里贴了别的清单：分不清就整份不收，说为什么', !vague.ok && vague.out.includes('认不清，整份没有收') && fs.readFileSync(p.notes, 'utf8') === none, vague.out);
        start(); const had = [on('x', '事 x', '旧快照上写的'), on('y', '登录 · [急] 首页', '可以', { tag: '可以' })]; const plain = paste(older(had)); is('以前出的快照，清单照样收', plain.ok && all().map((n) => n.note).join() === '旧快照上写的' && read(p.notes).decisions?.[0].thing === 'y', plain.out + JSON.stringify(read(p.notes)));
    },
    async '清理'() {
        const p = project(); const files = () => fs.readdirSync(path.join(p.library, 'reports/rep/files')); const log = path.join(p.library, 'reports/unused.json');
        page(p, '一', { clip: 'first' }); p.wb('report', 'rep', 'page', '--on', '1'); page(p, '二', { clip: 'second' }); p.wb('report', 'rep', 'page', '--on', '1'); page(p, '三', { clip: 'third' }); p.wb('report', 'rep', 'page', '--on', '1');
        remove(path.join(p.library, 'backups'));
        const old = () => write(log, Object.fromEntries(Object.entries(read(log)).map(([k]) => [k, Date.now() - 8 * 864e5])));
        const listed = (r) => { const n = listOf(r); return n ? read(path.join(p.library, `cleanup/${n}.json`)).items : []; };
        const l0 = p.wb('clean'); is('刚没人用的：只说还不到 7 天', l0.ok && !listed(l0).length && l0.out.includes('还不到 7 天的：') && l0.out.includes('没人用满 7 天的：没有'), l0.out); old();
        const l = p.wb('clean'); const n = listOf(l); is('满 7 天的列出来，写明都还没动、要用户逐个点头', l.ok && listed(l).length > 0 && l.out.includes('都还没动') && l.out.includes(`用户逐个说了哪几个可以清，再跑：wb clean ${n} <编号…> --yes`), l.out);
        const before = treeOf(p.library); const tries = [['--yes'], ['--yes', n], [n, '--yes'], ['--yes', n, '--but', '1'], ['--yes', 'ffffff', '1']].map((a) => p.wb('clean', ...a));
        is('只写 --yes、没写哪几个：素材库里一个文件都没动，说要写什么', tries.every((r) => !r.ok && r.out.includes('什么也没动')) && treeOf(p.library) === before, tries.map((r) => r.out).join(''));
        const bad = path.join(p.library, 'backups/notes-20260101-000000000.json'); write(bad, '坏'); const b = p.wb('clean'); is('有一份备份读不出来：不列，说是哪一份', !b.ok && b.out.includes('notes-20260101') && b.out.includes('没法列'), b.out); remove(bad);
        const un = path.join(p.library, 'backups/别人的/unreadable-notes-20260101-000000000.txt'); write(un, '坏'); const u1 = p.wb('clean'); is('有一份读不出来的批注留着：不列，说原因和它在哪', !u1.ok && u1.out.includes(un), u1.out); remove(un);
        const them = path.join(p.library, 'backups/别人的/notes-20260101-000000000.json'); const spare = files().find((f) => f !== read(p.notes).reports.rep.editions[0].page && f.endsWith('.html')); write(them, { reports: { rep: { editions: [{ n: 1, page: spare }] } } });
        const l2 = p.wb('clean'); is('别的项目的备份还要的，不算没人用', l2.ok && listed(l).some((x) => x.key.endsWith(spare)) && !listed(l2).some((x) => x.key.endsWith(spare)), l2.out);
        const page1 = read(p.notes).reports.rep.editions[0]; const need = [page1.page, ...Object.values(page1.files || {})]; const keep = p.wb('clean', n, ...listed(l).map((x) => String(x.n)), '--yes'); is('清掉旧的几份网页和短片：报告现在这一期要的都在，别的项目要的也在', keep.ok && [...need, spare].every((f) => files().includes(f)) && files().length < need.length + listed(l).length, keep.out);
        write(them, { reports: { rep: { editions: [{ n: 1, page: spare }, { n: 2, page: listed(l).map((x) => x.key.split('/').at(-1)).find((f) => f !== spare && f.endsWith('.html')) }] } } }); const l3 = p.wb('clean'); is('别的项目的备份又要回收处里的一份：自己放回原处', l3.ok && l3.out.includes('放回来了') && l3.out.includes('一份报告') && files().includes(read(them).reports.rep.editions[1].page), l3.out); remove(path.join(p.library, 'backups/别人的'));
        const users = path.join(p.library, 'reports/used-by.json'); const was = read(users); write(users, [...was, path.join(top, '不在')]); const away = p.wb('clean'); is('还有别的项目用同一个素材库、现在读不到它：不列', !away.ok && away.out.includes('不在'), away.out); write(users, was);
    },
    async '没人用的素材'() {
        const p = project({ git: true }); const { lib, index: whole, idle, spots, add, there, age, onList, card } = stock(p); const index = () => whole().assets;
        const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: p.root, encoding: 'utf8' }); if (r.status) throw new Error(`git ${a.join(' ')}：${r.stderr}`); };
        const say = (more) => { const v = fs.existsSync(p.notes) ? read(p.notes) : { notes: [] }; v.notes.push(note(`use${String(v.notes.length).padStart(5, '0')}`, more)); write(p.notes, v); };
        const twin = project(); const side = path.join(top, `侧${count}`); git('worktree', 'add', '-q', '-b', 'side', side);
        const doc = add('留着的文档', { original: true, stay: false }, 'md', '');
        // every place a number can stand in, and what puts it there
        const PLACES = {
            卡片封面: (k) => card(p.at, 'cat', { cover: k }), 卡片的旧版本: (k) => card(p.at, 'dog', { versions: [{ name: '一', img: k }] }), 生图记录: (k) => write(path.join(p.at, 'prompts/本子.json'), { x: { img: k, refs: [] } }),
            试玩的封面: (k) => p.set((c) => (c.demos = [{ id: 'demo', name: '试玩', cover: k }])), 刚收的半成品: (k) => write(path.join(p.at, 'auto/now.json'), { drafts: [{ id: 'g', items: [{ id: k }] }] }),
            批注的附图: (k) => say({ imgs: [k] }), 批注写在这张图上: (k) => say({ pics: [k] }), 批注里提到: (k) => say({ note: `像 ${k} 那样` }), 处理过的批注: (k) => say({ pics: [k], state: 'done' }), 删掉的批注: (k) => say({ pics: [k], state: 'deleted' }), 以前的批注只记了名字: () => say({ addr: '最近产物/图库 · 以前的批注只记了名字' }),
            批注的备份: (k) => write(lib('backups/别人的/notes-20260101-000000000.json'), { notes: [note('back0001', { imgs: [k] })] }), 报告的网页: (k) => write(lib('reports/rep/files/0123456789abcdef.html'), `<img src="/a/${k}">`), 总览快照: (k) => write(lib('snapshots/总览-20260101-0000.html'), `<img src="/a/${k}">`),
            这几天的回放: (k) => fs.appendFileSync(lib('history.jsonl'), JSON.stringify({ at: new Date().toISOString(), kind: 'picture', img: k, name: 'x' }) + '\n'), 在用的文档里: (k) => (write(spots(doc)[0], `![](${k})`), card(p.at, 'fox', { records: [{ name: '文档', doc }] })), 别人放在库里的清单: (k) => write(lib('检查/清单.md'), `- ${k}\n`), 直接放在库里的说明: (k) => write(lib('说明.txt'), `留着 ${k}\n`),
            另一个工作区的卡: (k) => card(path.join(side, 'ai/workbench'), 'side', { cover: k }),
            另一条分支的卡: (k) => { git('checkout', '-q', '-b', 'away'); card(p.at, 'gone', { cover: k }); git('add', '-f', 'ai/workbench/cards/gone.json'); git('commit', '-qm', 'y'); git('checkout', '-q', '-'); },
            更早存起来的改动: (k) => { card(p.at, 'before', { cover: k }); git('add', '-f', 'ai/workbench/cards/before.json'); git('stash', 'push', '-q', '--', 'ai/workbench/cards/before.json'); }, 存起来的新文件: (k) => { card(p.at, 'fresh', { cover: k }); git('stash', 'push', '-q', '-u', '--', 'ai/workbench/cards/fresh.json'); if (fs.existsSync(path.join(p.at, 'cards/fresh.json'))) throw new Error('没收起来'); },
            没提交先存起来的改动: (k) => { const f = path.join(p.at, 'cards/later.json'); card(p.at, 'later', { cover: k }); git('add', '-f', 'ai/workbench/cards/later.json'); git('stash', 'push', '-q', '--', 'ai/workbench/cards/later.json'); if (fs.existsSync(f)) throw new Error('没收起来'); },
            同一个素材库的另一个项目: (k) => { twin.set((c) => (c.library = p.library)); card(twin.at, 'theirs', { cover: k }); if (!twin.wb('size').ok) throw new Error('那边跑不了'); }
        };
        const held = Object.fromEntries(Object.keys(PLACES).map((n) => [n, add(n)])); const names = Object.keys(held);
        const free = { 没人用的预览图: add('没人用的预览图'), 没人用的原图: add('没人用的原图', { original: true, stay: false }), 没人用的短片: add('没人用的短片', { original: true, film: true, stay: false }, 'mp4') };
        const kept = [add('特意留下的', { original: true, stay: true }), add('以前收的原图', { original: true })];
        write(lib('demos/old-one/index.html'), '旧的'); write(lib('originals/ab/abcdabcdabcdabcd.png'), '收到一半');
        const first = p.wb('clean'); is('头一次看：还不知道多久没人用，都算还不到 7 天', first.ok && !onList(first).length && first.out.includes('还不到 7 天'), first.out);
        write(lib('idle.json'), '坏'); const broken = p.wb('clean'); is('记着多久没用的那份坏了：从今天重新算，不当成早就没用', broken.ok && !onList(broken).length && Object.values(idle()).every((t) => Date.now() - t < 6e4), broken.out);
        age(); const l = p.wb('clean'); const items = onList(l);
        is('没人用满 7 天的都在清单上，一样不多一样不少', items.map((x) => x.name.replace(/\.\w+$/, '')).sort().join() === [...names, ...Object.keys(free), '留着的文档', 'old-one', 'abcdabcdabcdabcd'].sort().join(), items.map((x) => x.name).join());
        const shown = fs.readFileSync(lib(`cleanup/${listOf(l)}.html`), 'utf8');
        is('写明是什么、多大、多久没人用，带图；列一次什么也不动', ['短片 1', '预览图', '原图 1', '文档 1', '试玩版 1'].every((x) => l.out.includes(x)) && shown.includes('9 天') && shown.includes('2 KB') && shown.includes(`previews/${free.没人用的预览图.slice(0, 2)}/`) && [...names.map((x) => held[x]), ...Object.values(free)].every(there), l.out);
        is('特意留下的、以前收的原件单独列着', l.out.includes('留底') && kept.every((k) => !items.some((x) => x.key === k)) && ['特意留下的', '以前收的原图'].every((x) => shown.split('<h2>留底的')[1]?.includes(x)), l.out);
        is('页面和输出都写着：这些还没动，清了先进回收处，真删了找不回来', ['都还没动', '回收处', '30 天里随时能放回来', '找不回来'].every((x) => shown.includes(x)) && l.out.includes('都还没动') && l.out.includes('回收处'), l.out);
        for (const [name, put] of Object.entries(PLACES)) put(held[name]);
        const l2 = p.wb('clean'); const now = Object.keys(idle());
        is('后来又有人用上的，写在哪都算：一个都不再列', l2.ok && now.length > 0 && names.every((x) => !now.includes(held[x])) && onList(l2).map((x) => x.key).sort().join() === [...Object.values(free), 'demos/old-one', 'originals/ab/abcdabcdabcdabcd.png'].sort().join(), `${names.filter((x) => now.includes(held[x])).join('、')}\n${l2.out}`);
        const apart = path.join(top, `锁着的${count}`); git('worktree', 'add', '-q', '-b', 'apart', apart); git('worktree', 'lock', apart); fs.renameSync(apart, `${apart}-拿走了`); const shutOut = p.wb('clean'); git('worktree', 'unlock', apart); const let2 = p.wb('clean'); is('有个工作区锁着、现在读不到：不列，说是哪一个；解了锁，看它的分支就行', !shutOut.ok && shutOut.out.includes(path.basename(apart)) && shutOut.out.includes('锁着') && !listOf(shutOut) && let2.ok, shutOut.out + let2.out);
        remove(path.join(p.at, 'cards/cat.json')); const l3 = p.wb('clean'); is('不再有人用了：从那天起重新算 7 天', l3.ok && !onList(l3).some((x) => x.key === held.卡片封面) && Date.now() - idle()[held.卡片封面] < 6e4, l3.out);
        const id = /[0-9a-f]{16}\.png/.exec(p.wb('keep', '图 1.png', '--preview').out)[0]; age(); is('wb keep 收的：没有哪张卡用它，也不算没人用', index()[id].stay === true && !idle()[id] === false && !onList(p.wb('clean')).some((x) => x.key === id));
        const off = p.wb('keep', '--drop', id); age(); const l4 = p.wb('clean'); is('keep --drop 说了不用留：以后才列出来', off.ok && onList(l4).some((x) => x.key === id), off.out);
        // a project that cannot be read may be the very one that needs it
        const gone = `${twin.root}-搬走了`; fs.renameSync(twin.root, gone);
        const lost = p.wb('clean'); is('也用这个素材库的另一个项目读不到：不列，说是哪一个', !lost.ok && lost.out.includes(twin.at), lost.out);
        const early = p.wb('clean', '--gone', p.at); const said = p.wb('clean', '--gone', twin.at); const l6 = p.wb('clean'); is('用户说那个项目不要了，才不再等它；还在的不能说成没了', !early.ok && said.ok && l6.ok && Object.keys(idle()).includes(held.同一个素材库的另一个项目), early.out + said.out + l6.out);
        // what the page writes: pasted pictures stay, and a note says which pictures it is on
        await opened(p); const up = await call('/api/image', { method: 'POST', headers: { origin: `http://localhost:${port}`, 'x-workbench': '1', 'content-type': 'image/png', 'content-length': PNG.length + 1 }, body: Buffer.concat([PNG, Buffer.from('x')]) }); const mineToo = JSON.parse(up.body).id;
        await put('/api/notes/pics0001', { at: new Date().toISOString(), addr: '最近产物/x', note: '这张', pics: [held.卡片封面, '../../x', 5] }); await shut(p);
        is('页面上贴的图一直留着；批注记下写在哪几张图上', index()[mineToo]?.stay === true && read(p.notes).notes.find((x) => x.id === 'pics0001')?.pics?.join() === held.卡片封面, up.body);
    },
    async '没人用的试玩版'() {
        const p = project(); const lib = (...x) => path.join(p.library, ...x);
        const used = ['in-list', 'in-from', 'in-panel', 'in-view', 'in-link', 'In-Caps', 'in-path', 'in-win', '有名字 2', '网址里的', '主机名里的', '转义里的', '网页里的', '弹簧二', 'café'];
        for (const d of [...used, 'in', 'in-list-2', '弹簧', '网址']) write(lib('demos', d, 'index.html'), d);
        p.set((c) => (c.demos = [{ id: 'in-list', name: '一' }, { id: 'x1', name: '二', from: 'in-from', panelFrom: 'in-panel' }]));
        write(p.notes, { notes: [note('play0001', { addr: '试玩/没了的', view: '#/play/x1/in-view' })] });
        write(path.join(p.at, 'cards/cat.json'), { id: 'cat', name: '猫', group: '符号', about: `http://in-link.localhost:5180/?seed=3 http://in-caps.localhost:5180/ ${p.library.replace(/\\/g, '/')}/demos/in-path/shot.jpg ${'C:\\库\\demos\\in-win'} demos/有名字 2/a.png http://localhost:5180/#/play/x1/${encodeURIComponent('网址里的')} ${new URL('http://主机名里的.localhost:5180/').href} demos/弹簧二/a.png demos/${'café'.normalize('NFD')}/a.png` });
        write(path.join(p.at, 'cards/dog.json'), JSON.stringify({ id: 'dog', name: 'x', group: '符号', about: 'demos/转义里的/a.png' }).replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)); write(lib('reports/rep/files/0123456789abcdef.html'), `<a href="/demos/${[...'网页里的'].map((c) => `&#x${c.codePointAt(0).toString(16)};`).join('')}/">`);
        p.wb('clean'); const i = read(lib('idle.json')); for (const k of Object.keys(i.since)) i.since[k] -= 9 * 864e5; write(lib('idle.json'), i);
        const l = p.wb('clean'); const n = listOf(l);
        is('设置、批注、链接、路径里提到哪一版，哪一版就算在用，中文名在网址和网页里换了写法的也认得；名字只像一半的不算', l.ok && read(lib(`cleanup/${n}.json`)).items.map((x) => x.key).sort().join() === ['demos/in', 'demos/in-list-2', 'demos/弹簧', 'demos/网址'].sort().join(), l.out);
    },
    async '清进回收处'() {
        const p = project({ git: true }); const { lib, index, idle, spots, sign, add, there, age, onList, card, goods, at, lying } = stock(p); sign();
        const [a, b, c, d, e] = ['甲', '乙', '丙', '丁', '戊'].map((n) => add(`没人用的${n}`)); const both = add('原图带预览', { original: true, stay: false }); write(spots(both)[1], '预览'); const film = add('没人用的短片', { original: true, film: true, stay: false }, 'mp4');
        p.wb('demo', 'old-one', 'build', '--name', '旧版'); p.set((x) => (x.demos = [])); write(lib('originals/ab/abcdabcdabcdabcd.png'), '收到一半');
        for (const x of ['html', 'json']) { write(lib(`snapshots/${x === 'html' ? '总览-' : ''}20260101-0000.${x}`), '{}'); fs.utimesSync(lib(`snapshots/${x === 'html' ? '总览-' : ''}20260101-0000.${x}`), 1, 1); }
        p.wb('report', 'rep', page(p, '第一版'), '--on', '1', '--name', '对比'); write(lib('reports/rep/files/0123456789abcdef.png'), '哪一期都没放它'); p.wb('clean'); const u = read(lib('reports/unused.json')); write(lib('reports/unused.json'), JSON.parse(JSON.stringify(u).replace(/\d{13}/g, (t) => t - 9 * 864e5)));
        age(); const l = p.wb('clean'); const n = listOf(l); const before = goods(); const all = onList(l);
        const some = p.wb('clean', n, at(l, a), at(l, both), '--yes'); const gone = [a, both].flatMap((k) => spots(k));
        is('用户点了头的两样挪进回收处：素材库里没有它们了，别的一样没动', some.ok && [a, both].every((k) => !there(k) && !index().assets[k] && !Object.values(index().paths).some((x) => x.id === k)) && gone.every((f) => !fs.existsSync(f)) && all.filter((x) => ![a, both].includes(x.key)).length === all.length - 2 && [b, c, d, e, film].every(there) && lying().join() === [at(l, a), at(l, both)].map((x) => `${n}-${x}`).sort().join(), some.out);
        const shown = p.wb('clean', '--back'); is('回收处里有什么、各要再放几天，一条命令看得到；清单上也写着', shown.ok && [a, both].every((k) => shown.out.includes(`${n}-${at(l, k)}`)) && shown.out.includes('再过 30 天才能删') && ((r) => r.out.includes('回收处里的') && fs.readFileSync(lib(`cleanup/${listOf(r)}.html`), 'utf8').includes(`${n}-${at(l, a)} 没人用的甲`))(p.wb('clean')), shown.out);
        const one = p.wb('clean', `${n}-${at(l, both)}`, '--back'); is('放回一样：图、预览、索引都和原来一样，另一样还在回收处', one.ok && there(both) && spots(both).every((f) => fs.existsSync(f)) && !there(a) && lying().join() === `${n}-${at(l, a)}`, one.out);
        const two = p.wb('clean', n, '--back'); is('写清单号，那一份里挪走的都放回来：和没清过一模一样', two.ok && goods() === before && !lying().length, two.out);
        // everything that can be on a list goes there, and comes back
        age(); write(lib('reports/unused.json'), JSON.parse(JSON.stringify(read(lib('reports/unused.json'))).replace(/\d{13}/g, (t) => t - 9 * 864e5))); const l2 = p.wb('clean'); const n2 = listOf(l2); p.wb('clean', '--alone'); const was = goods(); const every = p.wb('clean', n2, onList(l2).map((x) => x.n).join('、'), '--yes'); const kinds = new Set(onList(l2).map((x) => x.kind));
        is('清单上每一种都挪得走：预览图、原图、短片、试玩版、没登记的文件、总览快照、报告的图', every.ok && ['预览图', '原图', '短片', '试玩版', '没登记的文件', '总览快照', '报告的图和短片'].every((x) => kinds.has(x)) && lying().length === onList(l2).length && !['demos/old-one', 'originals/ab/abcdabcdabcdabcd.png', 'snapshots/总览-20260101-0000.html', 'snapshots/20260101-0000.json', 'reports/rep/files/0123456789abcdef.png'].some((f) => fs.existsSync(lib(f))), every.out);
        const back = p.wb('clean', n2, '--back'); is('也都放得回来，一样不差', back.ok && goods() === was && !lying().length, back.out);
    },
    async '点了头的才挪'() {
        const p = project({ git: true }); const { lib, index, idle, sign, add, there, age, onList, card, goods, at, lying } = stock(p); sign();
        const [a, b, c, d, e] = ['甲', '乙', '丙', '丁', '戊'].map((n) => add(`没人用的${n}`)); age(); const l = p.wb('clean'); const n = listOf(l); const all = () => treeOf(p.library); const [was, x, y] = [all(), at(l, a), at(l, b)];
        const no = [[n, '--yes'], ['--yes'], [n, '1-3', '--yes'], [n, '全部', '--yes'], [n, 'all', '--yes'], [n, x, '99', '--yes'], ['abcdef', x, '--yes'], [x, '--yes'], [n, x], [n, x, '--yes', '--delete'], [n, '--delete']].map((words) => [words.join(' '), p.wb('clean', ...words)]);
        is('没写编号、写一段、写「全部」、写错清单号或编号、两种一起写：都不收，什么也没动', no.every(([, r]) => !r.ok && r.out.includes('什么也没动')) && all() === was, no.filter(([, r]) => r.ok || !r.out.includes('什么也没动')).map(([w, r]) => `${w}：${r.out}`).join('\n'));
        // since the list was made: one is on a card, one was kept on purpose, one was used and left again
        card(p.at, 'cat', { cover: a }); const i = index(); i.assets[b].stay = true; write(lib('index.json'), i); const s = read(lib('idle.json')); s.since[c] = Date.now() - 1000; write(lib('idle.json'), s);
        const r = p.wb('clean', n, ...[a, b, c, d].map((k) => at(l, k)), '--yes'); is('列完以后又有人用上、特意留下、用过又不用的，都留着，各说一句为什么；只挪还没人用的那一样', r.ok && [a, b, c, e].every(there) && !there(d) && lying().length === 1 && ['又有人用上了', '特意留下', '有人用过'].every((w) => r.out.includes(w)), r.out);
        const again = p.wb('clean', n, at(l, d), '--yes'); is('已经在回收处的，再挪一次只说一声', !again.ok && again.out.includes('已经在回收处') && lying().length === 1, again.out);
        const old = read(lib(`cleanup/${n}.json`)); delete old.numbered; write(lib('cleanup/aaaaaa.json'), { ...old, number: 'aaaaaa' }); const before = p.wb('clean', 'aaaaaa', at(l, e), '--yes'); is('旧版的工作台列的清单不收：上面的编号不是给人看的那一套', !before.ok && before.out.includes('旧版') && there(e), before.out);
        // named again: by a card, and then the next look puts it back
        card(p.at, 'dog', { cover: d }); const check = p.wb('check'); is('卡片上写的图在回收处：wb check 说在哪、怎么放回来', !check.ok && check.out.includes(`wb clean ${n}-${at(l, d)} --back`), check.out);
        const back = p.wb('clean'); is('又有人用上了：下一次看的时候自己放回原处，说一声', back.ok && there(d) && !lying().length && back.out.includes('放回来了') && back.out.includes('没人用的丁'), back.out);
        remove(path.join(p.at, 'cards/dog.json')); age(); const l3 = p.wb('clean'); p.wb('clean', listOf(l3), at(l3, d), '--yes'); card(p.at, 'dog', { cover: d }); const seen = read(lib('idle.json')); write(lib('idle.json'), { ...seen, at: Date.now() - 864e5 }); const lay = lying().length; const fresh = p.wb('refresh'); is('没人跑清理也一样：每天第一次重新读，就把又有人用的放回来', lay === 1 && fresh.ok && there(d) && !lying().length && fresh.out.includes('没人用的丁'), fresh.out);
    },
    async '真的删掉'() {
        const p = project({ git: true }); const { lib, index, sign, add, there, age, onList, card, goods, at, older, lying } = stock(p); sign();
        const [a, b, c, d] = ['甲', '乙', '丙', '丁'].map((n) => add(`没人用的${n}`)); age(); const l = p.wb('clean'); const n = listOf(l); const code = (k) => `${n}-${at(l, k)}`; const moved = p.wb('clean', n, ...[a, b, c, d].map((k) => at(l, k)), '--yes'); const rest = goods(); const all = () => treeOf(lib('recycle')); const was = all();
        const soon = p.wb('clean', code(a), '--delete', ...DAY); is('没放满 30 天的删不掉，说还要几天', moved.ok && was && !soon.ok && soon.out.includes('还要再放 30 天') && all() === was, soon.out);
        for (const k of [a, b, c]) older(code(k), 31); const now = all();
        const no = [['--delete'], [n, '--delete'], ['全部', '--delete'], [`${n}-1-3`, '--delete'], [code(a), 'abcdef-1', '--delete'], [code(a), '--delete', '--yes']].flatMap((w) => [w, [...w, ...DAY]]).map((w) => [w.join(' '), p.wb('clean', ...w)]); is('没写编号、写清单号、写一段、写错一个：一样都不删', no.every(([, r]) => !r.ok && r.out.includes('什么也没动')) && all() === now, no.filter(([, r]) => r.ok || !r.out.includes('什么也没动')).map(([w, r]) => `${w}：${r.out}`).join('\n'));
        p.wb('clean'); p.wb('refresh'); p.wb('check'); is('放满了也不会自己删：列清单、重新读、检查都不动它', lying().length === 4 && all() === now);
        const r = p.wb('clean', code(a), code(d), '--delete', ...DAY); const log = fs.existsSync(lib('cleanup/deleted.jsonl')) ? fs.readFileSync(lib('cleanup/deleted.jsonl'), 'utf8').trim().split('\n').map((x) => JSON.parse(x)) : [];
        is('放满 30 天、又逐个点了头的才删：只删写了编号的那一样，记一笔删了什么', r.ok && !lying().includes(code(a)) && [b, c, d].every((k) => lying().includes(code(k))) && goods() === rest && log.length === 1 && log[0].key === a && log[0].name === '没人用的甲.png' && r.out.includes('找不回来') && r.out.includes('还要再放 30 天'), r.out);
        card(p.at, 'cat', { cover: b }); const used = p.wb('clean', code(b), '--delete', ...DAY); is('要删的那一刻又有人在用：不删，放回原处', !used.ok && there(b) && used.out.includes('放回原处') && !lying().includes(code(b)), used.out);
        fs.symlinkSync(p.root, lib('recycle', code(c), 'files', '外面'), 'junction'); const link = p.wb('clean', code(c), '--delete', ...DAY); is('回收处的文件夹里混进了链接：不删，外面的东西都在', !link.ok && link.out.includes('链接') && lying().includes(code(c)) && fs.existsSync(path.join(p.root, 'src.mjs')) && fs.existsSync(p.config), link.out); fs.unlinkSync(lib('recycle', code(c), 'files', '外面'));
        const words = { 命令说明: p.wb('help').out, 清单的输出: l.out + moved.out, 清单的页面: fs.readFileSync(lib(`cleanup/${n}.html`), 'utf8'), ...Object.fromEntries(['workbench.md', 'workbench-rules.md'].map((f) => [f, fs.readFileSync(path.join(ASSETS, '..', f), 'utf8')])) };
        const silent = Object.entries(words).filter(([, t]) => !t.includes('找不回来') || !t.includes('30 天')).map(([k]) => k); is('真删了找不回来、30 天里放得回来：命令说明、输出、清单页面、两份说明书都写着', !silent.length, silent.join('、'));
    },
    // How long a thing has lain there is worked out by the clock of this computer. What if that is wrong?
    async '时钟错了就不删'() {
        const p = project({ git: true }); const { lib, sign, add, there, age, at, older, lying } = stock(p); sign(); const all = () => treeOf(lib('recycle')); const words = (ms) => new Date(ms).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }); const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv');
        const [a, b, c] = ['甲', '乙', '丙'].map((n) => add(`没人用的${n}`)); age(); const l = p.wb('clean'); const n = listOf(l); const code = (k) => `${n}-${at(l, k)}`;
        // behind: what is put away now would seem to have lain there for two months as soon as the clock is right again
        clock(p, -60); const [early, told] = [p.wb('clean', n, at(l, a), '--yes'), p.wb('clean', n, at(l, a), '--yes', ...DAY)]; clock(p, null);
        is('时钟慢了两个月：不挪，写明它说今天几号、最近一次记录是几号；用户说的日期和它对不上，也不挪', !early.ok && early.out.includes('时钟多半慢了') && early.out.includes(day(-60)) && early.out.includes(day(0)) && early.out.includes('什么也没动') && !told.ok && told.out.includes('差 60 天') && [a, b, c].every(there) && !lying().length, early.out + told.out);
        const i = read(lib('idle.json')); write(lib('idle.json'), { ...i, at: Date.now() + 60 * 864e5 }); const [odd, sure] = [p.wb('clean', n, at(l, c), '--yes'), p.wb('clean', n, at(l, c), '--yes', ...DAY)]; is('时钟没错、是记录写成了以后的日子：先停下来说，用户说的日期对得上就挪', !odd.ok && odd.out.includes('时钟多半慢了') && sure.ok && !there(c), odd.out + sure.out); p.wb('clean', n, '--back');
        p.wb('clean', n, at(l, a), at(l, b), '--yes'); older(code(b), 31); const was = all();
        const ask = p.wb('clean', code(a), code(b), '--delete'); is('没写今天几号：一样也不删，列出哪天放进来的（带年份）、这台电脑以为今天几号，要去问用户；只叫人删放满了的那一样', !ask.ok && all() === was && ask.out.includes('什么也没删') && [words(Date.now()), words(Date.now() - 31 * 864e5), day(0), '问用户今天几号', '再过 30 天才能删', '找不回来', `wb clean ${code(b)} --delete --today`].every((w) => ask.out.includes(w)), ask.out);
        const none = p.wb('clean', code(a), '--delete'); is('一样都没放满的：直接说现在不能删，不用去问', !none.ok && none.out.includes('现在一样也不能删') && !none.out.includes('--today') && all() === was, none.out);
        const no = ['明天', '2026-2-3', '2026-02-30', '20261231', day(-2), day(2)].map((d) => [d, p.wb('clean', code(b), '--delete', '--today', d)]).concat([['没写', p.wb('clean', code(b), '--delete', '--today')]]); is('日期写得不对、或者和这台电脑差两天以上：不删', no.every(([, r]) => !r.ok) && all() === was, no.filter(([, r]) => r.ok).map(([d, r]) => `${d}：${r.out}`).join('\n'));
        // ahead: everything seems to have lain there long enough
        clock(p, 40); const [seen, fast] = [p.wb('clean', code(a), '--delete'), p.wb('clean', code(a), '--delete', ...DAY)]; clock(p, null); is('时钟快了四十天、看着都放满了：问用户的时候写着它以为的日期；用户说了真的日期就不删', seen.out.includes(day(40)) && !fast.ok && fast.out.includes('差 40 天') && fast.out.includes('时钟调对') && all() === was, seen.out + fast.out);
        const late = p.wb('clean', code(b), '--delete', '--today', day(1)); is('差一天不要紧：有的地方已经过了零点', late.ok && !lying().includes(code(b)) && lying().includes(code(a)), late.out);
        // the list too is made by the slow clock, in a library nobody wrote to for long: that somebody looked on a later day stays known
        const q = project(); const s = stock(q); s.sign(); const [x, y] = ['丁', '戊'].map((n) => s.add(`没人用的${n}`)); s.age(); const still = () => { for (const f of ['index.json', 'history.jsonl']) if (fs.existsSync(s.lib(f))) fs.utimesSync(s.lib(f), Date.now() / 1000 - 80 * 86400, Date.now() / 1000 - 80 * 86400); };
        still(); const z = s.add('刚换下来的'); still(); clock(q, -60); const list = q.wb('clean'); const move = q.wb('clean', listOf(list), s.at(list, x), '--yes'); clock(q, null);
        is('时钟慢着的时候列的清单，自己先说时钟慢了；接着照它挪，也不挪', list.ok && list.out.includes('时钟多半慢了') && list.out.includes('--today') && list.out.includes(`照这台电脑的时钟，今天是 ${day(-60)}`) && fs.readFileSync(s.lib(`cleanup/${listOf(list)}.html`), 'utf8').includes('时钟多半慢了') && !move.ok && !s.lying().length && [x, y, z].every(s.there), list.out + move.out);
        const next = q.wb('clean'); is('时钟调对以后：慢着的时候才第一次看到没人用的，不会一下子算成放了两个月', !next.out.includes('时钟多半慢了') && s.onList(next).map((i) => i.key).sort().join() === [x, y].sort().join() && s.idle()[z] > Date.now() - 864e5, next.out);
        // the last who wrote that record was a workbench from before it kept the latest day
        const { seen: _, ...rest } = read(s.lib('idle.json')); write(s.lib('idle.json'), { ...rest, at: Date.now() - 60 * 864e5 }); still(); clock(q, -60); const again = q.wb('clean'); clock(q, null); is('旧版的工作台最后写过记录，里面没有看到过的最晚日子：照样看得出时钟慢了，没人用的起点也不往前挪', again.out.includes('时钟多半慢了') && s.idle()[z] === rest.since[z], again.out);
        // the other way round: it was ahead once, and everything written down then is from days to come
        clock(q, 50); q.wb('clean'); clock(q, null); const [odd2, told2] = [q.wb('clean'), q.wb('clean', ...DAY)]; is('时钟快过一次：清单说记录是以后的日子；用户说的日期对得上，以后照这台电脑的算', odd2.out.includes('时钟多半慢了') && told2.ok && !told2.out.includes('时钟多半慢了') && !q.wb('clean').out.includes('时钟多半慢了') && !q.wb('clean', '--today', day(5)).ok, odd2.out + told2.out);
        // nothing in the library tells, but somebody's commit is from later
        const g = project({ git: true }); const t = stock(g); t.sign(); const w = t.add('没人用的己'); t.age(); const when = { ...process.env, GIT_COMMITTER_DATE: `@${Math.floor(Date.now() / 1000) + 30 * 86400} +0000` }; spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'later'], { cwd: g.root, env: when });
        const lg = g.wb('clean'); const [stop, go] = [g.wb('clean', listOf(lg), t.at(lg, w), '--yes'), g.wb('clean', listOf(lg), t.at(lg, w), '--yes', ...DAY)]; is('素材库里看不出来，git 里有更晚的提交：也先停下来问', lg.out.includes('时钟多半慢了') && !stop.ok && stop.out.includes(day(30)) && stop.out.includes('什么也没动') && go.ok && !t.there(w), lg.out + stop.out + go.out);
    },
    // Which branches still say what is needed (branches.mjs). Everything here is made just now: a clock ten days ahead makes it old.
    async '快照和旧分支不算在用'() {
        const p = project({ git: true }); const { lib, sign, add, there, age, onList, card, at } = stock(p); sign(); const DAYS = 10; const later = `@${Math.floor(Date.now() / 1000) + DAYS * 86400} +0000`;
        const { git, side, file, swap, once, apart } = history(p, card);
        const K = Object.fromEntries(['标签上', '并进去的旧分支', '换了提交号并进去的', '远端的旧分支', '有自己改动的分支', '快照里', '干净的旧工作区', '旧工作区里没提交的', '锁着的工作区', '没有分支的工作区', '存起来的改动', '没人用的'].map((n) => [n, add(n)]));
        once('tagged', K.标签上, () => git(['tag', 'v1'])); once('done', K.并进去的旧分支, () => git(['branch', 'done'])); once('far', K.远端的旧分支, (id) => git(['update-ref', 'refs/remotes/origin/far', id])); for (const [id, key] of [['tidy', K.干净的旧工作区], ['held', K.锁着的工作区]]) once(id, key, () => git(['branch', id])); let loose; once('loose', K.没有分支的工作区, (id) => (loose = id)); git(['branch', 'messy']);
        apart('again', K.换了提交号并进去的); git(['commit', '-q', '--allow-empty', '-m', '中间又有别的']); git(['cherry-pick', 'again']); swap('again'); apart('own', K.有自己改动的分支);
        apart('shot', K.快照里); git(['update-ref', 'refs/tool/checkpoints/a/1', 'shot']); git(['branch', '-qD', 'shot']);
        for (const id of ['tidy', 'messy', 'held']) git(['worktree', 'add', '-q', side(id), id]); git(['worktree', 'lock', side('held')]); git(['worktree', 'add', '-q', '--detach', side('loose'), loose]); card(path.join(side('messy'), 'ai/workbench'), 'new', { cover: K.旧工作区里没提交的 }); write(path.join(side('tidy'), 'ai/workbench/auto/now.json'), {});
        card(p.at, 'stashed', { cover: K.存起来的改动 }); git(['stash', 'push', '-q', '-u', '--', file('stashed')]);
        const names = (r) => onList(r).map((x) => x.name.replace(/\.\w+$/, '')).sort().join(); const same = (r, list) => names(r) === [...list].sort().join();
        age(); const fresh = p.wb('clean'); is('工具自己存的快照不算有人在用；刚动过的分支、工作区都算', fresh.ok && same(fresh, ['快照里', '没人用的']) && fresh.out.includes('工具自己存的快照 1 份，在 refs/tool/checkpoints/ 下') && !fresh.out.includes('旧分支'), fresh.out);
        // half a card, on a branch from before it was put right
        write(path.join(p.root, file('cut')), '{"cover": "'); git(['add', '-f', file('cut')]); git(['commit', '-qm', 'cut']); git(['branch', 'cut']); git(['rm', '-qf', file('cut')]); git(['commit', '-qm', '-cut']); const stop = p.wb('clean');
        clock(p, DAYS); age(); const old = p.wb('clean'); const free = ['快照里', '没人用的', '并进去的旧分支', '换了提交号并进去的', '远端的旧分支', '干净的旧工作区'];
        is('改动都并进去了、一个多星期没人动的分支和工作区，不再算；有自己的改动、没提交的文件、锁着的、标签、没有分支的、存起来的，都还算', old.ok && same(old, free), `${names(old)}\n${old.out}`);
        is('坏掉的卡片在还算数的分支上才拦着', !stop.ok && stop.out.includes('cards/cut.json') && old.ok, stop.out);
        is('清单上写明不算的是哪几条、旧分支还提到哪几样；没人动、可是还算着的也说，为什么', ['again', 'cut', 'done', 'tidy', 'far'].every((b) => old.out.includes(b)) && old.out.includes('own（有没并进去的改动）') && old.out.includes('messy（工作区里有没提交的文件）') && !old.out.includes('held（') && old.out.includes('只有旧分支上的 ai/workbench/cards/done.json 还提到它') && fs.readFileSync(lib(`cleanup/${listOf(old)}.html`), 'utf8').includes('只有旧分支上的 ai/workbench/cards/done.json 还提到它') && !/没人用的\.png.*只有旧分支/.test(old.out), old.out);
        // somebody goes on there: it counts again, and what was put away meanwhile comes back by itself
        const moved = p.wb('clean', listOf(old), at(old, K.并进去的旧分支), at(old, K.换了提交号并进去的), '--yes'); const kept = [p.wb('clean', '--back'), p.wb('clean', `${listOf(old)}-${at(old, K.并进去的旧分支)}`, '--delete')]; is('挪进回收处以后，看单子、问能不能真删的时候，也写着旧分支还提到它', kept.every((r) => r.out.includes('放进来那天，只有旧分支上的 ai/workbench/cards/done.json 还提到它')), kept.map((r) => r.out).join('')); const more = git(['commit-tree', 'done^{tree}', '-p', 'done', '-m', '又接着做'], { env: { ...process.env, GIT_COMMITTER_DATE: later, GIT_AUTHOR_DATE: later } }); git(['update-ref', '-m', 'x', 'refs/heads/done', more], { env: { ...process.env, GIT_COMMITTER_DATE: later } });
        const back = p.wb('clean'); is('又有人在那条分支上接着做：它重新算在用，挪走的那一样自己放回来，别的不动', moved.ok && !moved.out.includes('没动') && back.ok && back.out.includes('从回收处放回来了：并进去的旧分支') && there(K.并进去的旧分支) && !there(K.换了提交号并进去的), moved.out + back.out);
        // a workspace somebody only looked into again
        fs.utimesSync(path.join(side('tidy'), 'ai/workbench/auto/now.json'), Date.now() / 1000 + 9 * 86400, Date.now() / 1000 + 9 * 86400); p.wb('clean'); is('旧工作区里又动过文件：也重新算', !Object.keys(read(lib('idle.json')).since).includes(K.干净的旧工作区)); clock(p, null);
    },
    async '拿不准的旧分支照样算'() {
        const { look, how, signIn, openData, setHome } = await asking(); const board = (at) => path.join(at, 'ai/workbench');
        const p = project({ git: true }); const { sign, add, card, idle } = stock(p); sign(); const { git, trunk, side, put, drop, swap, once, apart } = history(p, card);
        const K = Object.fromEntries(['同一分支的第二个工作区里没提交的', '工作区里正改着代码', '工作区打不开', '发布分支', '没记下什么时候动过', '并了可是没拿', '并进去又撤掉', '并进去又用一次合并撤掉', '拣进去又撤掉', '并进去又整张删掉', '撤掉以前那张卡又添过别的', '换回主分支早先用过的、并进去又换了回来', '主分支只在别的卡上用过、新卡没拿', '换回主分支早先用过的、合并时没拿', '工作区的文件夹空了', '数据文件夹搬了地方', '搬了地方，那里的脚本提到的', '搬了地方，那里还没提交的', '变基停在一半、先收起来的', '名字就是长期留着的', '刚开的、没留下记录', '撤掉又放回来、后来换掉', '普通的旧分支', '并进去以后又换掉', '旧文档里的图'].map((n) => [n, add(n)])); K.只有旧分支提到的文档 = add('只有旧分支提到的文档', { original: true, stay: false }, 'md', `![](${K.旧文档里的图})`); const [plain, taken] = [K.普通的旧分支, K.并进去以后又换掉]; const [theirs, called] = ['别人的主分支', '别人的主分支叫别的名字'].map((n) => add(n)); const OFF = ['撤掉又放回来、后来换掉', '普通的旧分支', '并进去以后又换掉', '旧文档里的图', '只有旧分支提到的文档'];
        git(['branch', 'both']); git(['worktree', 'add', '-q', side('one'), 'both']); git(['worktree', 'add', '-q', '-f', side('two'), 'both']); card(board(side('two')), 'fresh', { cover: K.同一分支的第二个工作区里没提交的 });
        for (const [id, key] of [['busy', K.工作区里正改着代码], ['away', K.工作区打不开]]) once(id, key, () => git(['branch', id])), git(['worktree', 'add', '-q', side(id), id]); write(path.join(side('busy'), 'src.mjs'), '改到一半'); fs.renameSync(side('away'), `${side('away')} 搬走了`);
        once('release', K.发布分支, () => git(['branch', 'release/1.0'])); const ends = []; once('theirs', theirs, (id) => ends.push(id)); once('called', called, (id) => ends.push(id)); once('unlogged', K.没记下什么时候动过, () => git(['-c', 'core.logAllRefUpdates=false', 'branch', 'unlogged']));
        const merge = (id, ...how) => git(['merge', '-q', '--no-ff', ...how, '-m', `merge ${id}`, id]); apart('ours', K.并了可是没拿); merge('ours', '-s', 'ours'); apart('undone', K.并进去又撤掉); merge('undone'); git(['commit', '-q', '--allow-empty', '-m', '中间又有别的']); git(['revert', '--no-edit', '-m', '1', 'HEAD~1']);
        apart('back', K.并进去又用一次合并撤掉); merge('back'); git(['checkout', '-q', '-b', 'fix']); git(['revert', '--no-edit', 'back']); git(['checkout', '-q', trunk]); git(['commit', '-q', '--allow-empty', '-m', '又有别的']); merge('fix'); apart('pick', K.拣进去又撤掉); git(['commit', '-q', '--allow-empty', '-m', '别的']); git(['cherry-pick', 'pick']); git(['revert', '--no-edit', 'HEAD']);
        apart('again', K['撤掉又放回来、后来换掉']); merge('again'); git(['revert', '--no-edit', '-m', '1', 'HEAD']); git(['revert', '--no-edit', 'HEAD']); swap('again');
        // taken back out in other ways than by git's own words for it; or never taken over, though the picture had been there
        apart('gone', K.并进去又整张删掉); merge('gone'); drop('gone'); apart('grew', K.撤掉以前那张卡又添过别的); merge('grew'); const more = { versions: [{ img: 'feedfeedfeedfeed.png' }] }; put('grew', K.撤掉以前那张卡又添过别的, more); put('grew', undefined, { ...more, say: '先撤掉 grew' });
        put('swung', K['换回主分支早先用过的、并进去又换了回来']); const was = swap('swung'); apart('swung', K['换回主分支早先用过的、并进去又换了回来']); merge('swung'); put('swung', was, { say: '还是原来那张好' });
        once('seen', K['主分支只在别的卡上用过、新卡没拿']); apart('pitch', K['主分支只在别的卡上用过、新卡没拿']); merge('pitch', '-s', 'ours'); once('turn', K['换回主分支早先用过的、合并时没拿']); apart('turn', K['换回主分支早先用过的、合并时没拿']); merge('turn', '-s', 'ours'); swap('turn');
        once('hollow', K.工作区的文件夹空了, () => git(['branch', 'hollow'])); git(['worktree', 'add', '-q', side('hollow'), 'hollow']); fs.renameSync(side('hollow'), `${side('hollow')} 搬空了`); fs.mkdirSync(side('hollow'));
        // the data folder was moved on a branch, and something else is left where it was
        write(path.join(p.at, 'tools/a.mjs'), '1'); git(['add', '-f', 'ai/workbench/tools']); git(['commit', '-qm', 'tools']); git(['worktree', 'add', '-q', '-b', 'moved', side('moved')]); const cwd = side('moved'); const docs = path.join(cwd, 'docs/workbench'); fs.mkdirSync(docs, { recursive: true }); for (const x of ['workbench.json', 'cards']) git(['mv', `ai/workbench/${x}`, `docs/workbench/${x}`], { cwd });
        card(docs, 'moved', { cover: K.数据文件夹搬了地方 }); write(path.join(docs, 'tools/b.mjs'), `'${K['搬了地方，那里的脚本提到的']}'`); git(['add', '-A', 'docs'], { cwd }); git(['commit', '-qm', 'moved'], { cwd }); card(docs, 'fresh', { cover: K['搬了地方，那里还没提交的'] });
        const [one, two] = ['aaaaaaaaaaaaaaa1.png', 'aaaaaaaaaaaaaaa2.png']; apart('stuck', one); put('stuck', two); git(['worktree', 'add', '-q', side('stuck'), 'stuck']); card(board(side('stuck')), 'stuck', { cover: one, about: K['变基停在一半、先收起来的'] }); try { git(['rebase', '--autostash', trunk], { cwd: side('stuck') }); } catch {} card(board(side('stuck')), 'stuck', { cover: one });
        once('qa', K.名字就是长期留着的, () => git(['branch', 'qa'])); once('young', K['刚开的、没留下记录'], () => git(['branch', 'young'])); git(['reflog', 'expire', '--expire=now', 'refs/heads/young']); fs.utimesSync(path.join(p.root, '.git/refs/heads/young'), Date.now() / 1000 + 9 * 86400, Date.now() / 1000 + 9 * 86400);
        once('doc', K.只有旧分支提到的文档, () => git(['branch', 'doc'])); once('plain', plain, () => git(['branch', 'plain'])); git(['worktree', 'add', '-q', side('plain'), 'plain']); apart('taken', taken); merge('taken'); swap('taken');
        const u = look(p.at); const got = Object.entries(K).map(([n, k]) => `${n} ${how(u, k)}`); is('拿不准的都算：同一条分支开了两个工作区、正改着代码没提交、工作区打不开、发布分支、没记下什么时候动过、并了可是没拿、并进去又撤掉或删掉的、数据文件夹在那里搬了地方的；主分支用过、又换成新的才不算', Object.entries(K).every(([n, k]) => how(u, k) === (OFF.includes(n) ? '旧' : '算')), got.join('\n'));
        is('清单上写得出是哪几条、为什么还算', ['both（工作区里有没提交的文件）', 'busy（工作区里有没提交的文件）', ...['ours', 'undone', 'back', 'pick', 'gone', 'grew', 'swung', 'pitch', 'turn'].map((b) => `${b}（它提到的 1 样，主分支没拿，或者只是拿掉、没换上新的）`)].every((w) => u.kept.includes(w)) && ['away', 'hollow'].every((b) => u.kept.some((k) => k.startsWith(`${b}（它的工作区`) && k.endsWith('在这台电脑上打不开）'))) && u.looked.join().includes('另有 2 个在这台电脑上打不开，里面没提交的看不到') && !/plain|taken|release|unlogged|qa|young/.test(u.kept.join()), u.kept.join('\n'));
        // where the command is run somebody is at work; and so it is where another project has its workbench open
        const [here, q] = [look(p.at, { here: board(side('plain')) }), project()]; q.set((c) => (c.library = p.library)); signIn(openData(q.at)); const apartFrom = look(q.at); setHome(board(side('plain'))); const open = look(q.at); is('在哪个旧工作区里跑命令，哪个就还算；别的项目的工作台开在哪个工作区，哪个也算', how(here, plain) === '算' && how(here, taken) === '旧' && how(apartFrom, plain) === '旧' && how(open, plain) === '算', [here, apartFrom, open].map((x) => `${how(x, plain)} ${how(x, taken)}`).join('\n'));
        setHome(p.at); clock(p, 10); const there = p.wb('clean', '--data', board(side('plain'))); const seen = Object.keys(idle()); p.wb('clean'); clock(p, null); is('从旧工作区里跑 wb clean 也一样', there.ok && there.out.includes('批注记在那里') && !seen.includes(plain) && seen.includes(taken) && Object.keys(idle()).includes(plain), there.out);
        // the main branches of two others: they stopped long ago, and took nothing of all this
        git(['config', 'remote.team/origin.url', 'x']); git(['update-ref', `refs/remotes/team/origin/${trunk}`, ends[0]]); git(['update-ref', 'refs/remotes/old/team/work', ends[1]]); git(['symbolic-ref', 'refs/remotes/old/team/HEAD', 'refs/remotes/old/team/work']); const wide = look(p.at); is('别人的主分支总算，叫别的名字也认得出；它们没走到那一步，旧分支提到的就都还算', [theirs, called, plain, taken].every((k) => how(u, k) !== '算' && how(wide, k) === '算'), [theirs, called, plain, taken].map((k) => `${how(u, k)} ${how(wide, k)}`).join('\n'));
        git(['branch', '-m', trunk, '主线']); git(['update-ref', '-d', `refs/remotes/team/origin/${trunk}`]); git(['symbolic-ref', '-d', 'refs/remotes/old/team/HEAD']); const lost = look(p.at); is('认不出哪条是主分支：旧分支都算，清单上说一声', how(lost, plain) === '算' && how(lost, taken) === '算' && lost.looked.join().includes('没认出哪条是主分支'), lost.looked.join('\n'));
        // the workbench is opened in a workspace of its own; what only that one took over still waits for the main branch
        const b = project({ git: true }); const s = stock(b); s.sign(); const h = history(b, s.card); const [pr, on] = ['只并进了自己这边', '主分支上的'].map((n) => s.add(n)); const mine = h.side('mine'); b.set((c) => (c.library = b.library)); h.git(['commit', '-qam', 'the library for every workspace']); h.put('hero', on); h.git(['worktree', 'add', '-q', '-b', 'mine', mine]); h.apart('pr', pr); h.git(['merge', '-q', '--no-ff', '-m', 'pr', 'pr'], { cwd: mine }); h.swap('pr', mine); h.drop('hero', mine);
        const waits = look(board(mine)); is('工作台开在自己的工作区里：主分支总算；只并进了自己这边、还没进主分支的，也还算', how(waits, on) === '算' && how(waits, pr) === '算' && waits.kept.includes('pr（有没并进去的改动）'), waits.kept.join('\n'));
        h.git(['rm', '-rqf', 'ai/workbench']); h.git(['commit', '-qm', 'elsewhere']); remove(b.at); const alone = look(board(mine)); is('主分支上根本没有工作台的数据：照工作台开着的那条分支算', how(alone, pr) === '旧' && alone.looked.join().includes('旧分支 pr'), `${how(alone, pr)}\n${alone.looked.join()}\n${alone.kept.join()}`);
    },

    // What became of a picture on the main branch since an old branch left. Only something new in its place says that it is done with
    async '旧分支提到的，原处换成新的才不算'() {
        const { look, how, signIn, openData } = await asking(); const p = project({ git: true }); const { lib, sign, add, card } = stock(p); sign(); const { git, trunk } = history(p, card); const v = (...all) => all.map(([name, img]) => ({ ...(name && { name }), img }));
        // each card before the branch left, as it left, and the steps since. X is what is asked about; null: the card is taken away
        const CASES = {
            '旧 换成新的': [0, { cover: 'X' }, { cover: 'A' }],
            '旧 换成新的，旁边又添了别的': [0, { cover: 'X', versions: v(['一', 'A']) }, { cover: 'B', versions: v(['二', 'C'], ['一', 'A']) }],
            '旧 那一版换了图，又排到后面去了': [0, { versions: v(['一', 'X']) }, { versions: v(['二', 'A'], ['一', 'B']) }],
            '算 只拿掉，留下的本来就有': [0, { cover: 'X', versions: v(['一', 'A']) }, { versions: v(['一', 'A']) }],
            '算 先添上新的，过后只把它拿掉': [0, { cover: 'X' }, { cover: 'X', versions: v(['二', 'A']) }, { versions: v(['二', 'A']) }],
            '算 拿掉一版，同时别处添了一张': [0, { versions: v(['一', 'A'], ['二', 'X']) }, { cover: 'B', versions: v(['一', 'A']) }],
            '算 没名字的一列，拿掉以后后面的顶上来': [0, { versions: v(['', 'X'], ['', 'A']) }, { versions: v(['', 'A']) }],
            '算 换回早先用过的': [{ cover: 'A' }, { cover: 'X' }, { cover: 'A' }],
            '算 换回早先用过的，再换成新的': [{ cover: 'A' }, { cover: 'X' }, { cover: 'A' }, { cover: 'B' }],
            '算 两处都用着，只有一处换成新的': [0, { cover: 'X', versions: v(['一', 'X']) }, { cover: 'A', versions: [] }],
            '算 整张卡删掉': [0, { cover: 'X' }, null],
            '算 主分支放在别处，分支拿它当封面，合并时没拿': [0, { versions: v(['一', 'X']) }, { versions: v(['一', 'A']) }],
            '算 说是撤掉，先放一张占位的': [0, { cover: 'X' }],
        };
        const DEMOS = [['base'], ['base', 'foo', ['x', 'one']], ['base', 'foo', 'bar', ['x', 'two']], ['base', 'bar', ['x', 'two']]].map((l) => l.map((d) => (Array.isArray(d) ? { id: d[0], name: d[0], from: d[1] } : { id: d, name: d }))); for (const d of ['base', 'foo', 'bar', 'one', 'two']) write(lib('demos', d, 'index.html'), d);
        const names = Object.keys(CASES); const K = Object.fromEntries(names.map((n) => [n, add(n)])); const others = {}; const put = (n, state) => card(p.at, `c${names.indexOf(n)}`, JSON.parse(JSON.stringify(state).replace(/"([ABCX])"/g, (_, l) => `"${l === 'X' ? K[n] : (others[n + l] ||= `${String(Object.keys(others).length + 1).padStart(16, '0')}.png`)}"`))); const commit = (say) => (git(['add', '-A', 'ai/workbench/cards', 'ai/workbench/workbench.json']), git(['commit', '-qm', say]), git(['rev-parse', 'HEAD']));
        const step = (k) => { for (const n of names) CASES[n][k] ? put(n, CASES[n][k]) : CASES[n][k] === null && remove(path.join(p.at, 'cards', `c${names.indexOf(n)}.json`)); p.set((c) => ((c.library = p.library), (c.demos = DEMOS[k]))); return commit(`第 ${k} 步`); };
        const [wish, off] = names.slice(-2); const start = step(0); step(1); git(['branch', 'left']); git(['checkout', '-q', '-b', 'wish']); put(wish, { cover: 'X', versions: v(['一', 'X']) }); commit('当封面'); git(['checkout', '-q', trunk]); git(['merge', '-q', '-s', 'ours', '-m', 'wish', 'wish']); step(2); step(3); put(off, { cover: 'A' }); const end = commit('先撤掉，放一张占位的');
        const all = (u) => names.map((n) => `${how(u, K[n])} ← ${n}`).concat(['foo', 'one'].map((d) => `${how(u, d, 'builds')} ← ${d}`)).join('\n'); const right = `${names.map((n) => `${n[0]} ← ${n}`).join('\n')}\n算 ← foo\n旧 ← one`; const every = right.replace(/^旧/gm, '算');
        const u = look(p.at); is('旧分支提到的，主分支在同一张卡的同一个位置上换成新的才不算；只拿掉、换回老的、别处添了新的、没拿过的都还算，设置里的试玩版也一样', all(u) === right, all(u)); is('清单上写明那条旧分支还有几样算着', ['left（它提到的 10 样', 'wish（它提到的 11 样'].every((w) => u.kept.includes(`${w}，主分支没拿，或者只是拿掉、没换上新的）`)), u.kept.join('\n'));
        // the main branch of this computer is not up to date; the one of somebody else never took any of it
        git(['update-ref', `refs/remotes/origin/${trunk}`, end]); git(['update-ref', `refs/heads/${trunk}`, start]); const late = look(p.at); is('这台电脑上的主分支只是落后了：照远端那条看', all(late) === right, all(late));
        git(['update-ref', `refs/remotes/upstream/${trunk}`, start]); const theirs = look(p.at); is('有一条主分支还没走到那一步：都还算', all(theirs) === every, all(theirs)); git(['update-ref', '-d', `refs/remotes/upstream/${trunk}`]);
        git(['update-ref', `refs/heads/${trunk}`, end]); const cut = path.join(top, `浅${count}`); git(['clone', '-q', '--depth', '5', pathToFileURL(p.root).href, cut]); git(['update-ref', 'refs/remotes/origin/left', 'HEAD~4'], { cwd: cut }); const before = all(look(p.at)); signIn(openData(path.join(cut, 'ai/workbench'))); const shallow = look(p.at); is('只有最近一截历史的那份检出：看不全，都还算', before === right && all(shallow) === every, `${before}\n\n${all(shallow)}`);
    },

    async '和报告同名的旧网页'() {
        const p = project(); const { lib, age, onList, card, lying } = stock(p); const NAMES = ['free', 'listed', 'path', 'port', 'panel', 'value', 'before', 'beside', 'inner', 'odd', 'second', 'abroad', 'joined', 'played', 'noted']; const old = (n) => `旧网页 ${n}${/^(played|noted)$/.test(n) ? '' : '<nav class="toc"></nav>'}${n === 'played' ? '' : '<script data-annotate data-title="t">1</script>'}`; const builds = (r) => onList(r).filter((x) => x.kind === '试玩版').map((x) => x.name).sort().join();
        p.wb('report', 'free', page(p, '报告', { more: `<p data-source="源稿/free/稿.md">源稿/free/稿.md</p><a href="http://free.localhost:${port}/">以前的地址</a><a href="/report/free">这一份</a>` }), '--on', '1', '--name', '报告'); const v = read(p.notes); for (const n of NAMES) (v.reports[n] = structuredClone(v.reports.free)), write(lib('demos', n, 'index.html'), old(n)); v.reports.before.editions[0].old = true;
        v.notes.push(note('rep00001', { report: 'free', on: 1, addr: '报告/free/整份', view: '#/play/free' })); write(p.notes, v); p.wb('backup'); p.set((c) => (c.demos = [{ id: 'listed', name: '还列着的', kind: 'report' }]));
        const said = `[打开](http://localhost:${port}/report/free) http://free.localhost:${port}/ ${JSON.stringify({ to: `http://free.localhost:${port}/` })} http://free.localhost:${port}/，里面有 http://free.localhost:${port}/index.html，还有 http://free.localhost:${port}/（点开看） http://free.localhost:${port}/#/3.`; card(p.at, 'cat', { about: said, link: { report: 'free' } }); write(path.join(p.at, 'tools/reports.mjs'), `const ALL = {\n    'free': ['一']\n};\nopen('reports/free/files/x.html');`); write(lib('检查/走一遍.mjs'), `goto('http://free.localhost:${port}')`);
        card(p.at, 'dog', { about: `demos/path/a.png http://port.localhost:${port + 1}/ [带面板](#/play/panel/debug) [并排](#/play/value/second) ![旧图](http://beside.localhost:${port}/shots/1.png) http://inner.localhost:${port}/comps/a.html ![](http://odd.localhost:${port}/(1).png) https://out.test/x/abroad/`, play: 'value' }); write(path.join(p.at, 'tools/look.mjs'), 'open(`${dir}/joined/index.html`)');
        age(); const l = p.wb('clean'); is('同名的旧网页：报告的登记、批注、网址、源稿的文件夹提到的是报告，不算有人在用', builds(l) === 'free', `${builds(l)}\n${l.out}`);
        is('提到的真是那份旧网页的，照旧算在用：设置里列着、demos/ 下的路径、别的端口、别处的网址、网页旁边的图和别的网页、带面板或并排打开、说不清的、还没搬走的老报告；能玩的那一版只是和报告同名，也算，能在上面写批注的也一样', l.ok && NAMES.slice(1).every((n) => !l.out.includes(`demos/${n}`)), l.out);
        // its old address goes on to the report, also when the page is gone; a build that can be played opens as it is
        p.set((c) => c.demos.push({ id: 'value', name: '能玩的' }, { id: 'x1', name: '换了文件夹的', from: 'panel' })); await opened(p); const to = async (n, at = '/') => { const r = await call(at, { headers: { host: `${n}.localhost:${port}` } }); return `${r.code} ${String(r.body)}`; }; const on = (t, n) => t.startsWith('200') && t.includes(`/#/play/${n}`) && !t.includes('旧网页'); write(lib('demos/free/comps/a.html'), '旁边的一页'); const [still, listed, plays, from, near] = [await to('free'), await to('listed'), await to('value'), await to('panel'), await to('free', '/comps/a.html')]; remove(lib('demos/free')); const gone = await to('free'); const none = await to('nothing'); const [picture, left] = [await to('free', '/a.png'), await to('free', '/comps/a.html')]; await shut(p);
        is('以前的地址带到报告那里，旧网页删了也一样；它旁边的网页还在就打开那一页；设置里能玩的那一版照样打开自己；没有的还是没有', on(still, 'free') && on(gone, 'free') && on(left, 'free') && near === '200 旁边的一页' && on(listed, 'listed') && plays === `200 ${old('value')}` && from === `200 ${old('panel')}` && none.startsWith('404') && picture.startsWith('404'), [still, gone, listed, plays, from, none, picture, near, left].map((x) => x.slice(0, 80)).join('\n'));
        // another project takes from the same library: what it says of that name is not about a report of ours
        write(lib('demos/free/index.html'), old('free')); remove(lib('检查')); p.wb('clean', '--alone'); age(); const l2 = p.wb('clean'); const away = p.wb('clean', listOf(l2), String(onList(l2).find((x) => x.name === 'free')?.n), '--yes'); const l3 = p.wb('clean'); is('旧网页挪进回收处以后，报告自己的登记不会又把它叫回来', away.ok && lying().length === 1 && l3.ok && !l3.out.includes('放回来了'), away.out + l3.out); p.wb('clean', listOf(l2), '--back');
        const twin = project(); twin.set((c) => (c.library = p.library)); twin.wb('size'); age(); const both = p.wb('clean'); card(twin.at, 'theirs', { about: `http://free.localhost:${port}/` }); const theirs = p.wb('clean');
        is('别的项目也用这个素材库：自己写的还分得清；别的项目写到这个名字，就算在用', builds(both) === 'free' && theirs.ok && !builds(theirs), both.out + theirs.out);
    },
    async '回收处和别的命令'() {
        const p = project({ git: true }); const { lib, index, spots, sign, add, there, age, goods, at, lying } = stock(p); sign();
        // one picture that was taken in under two endings has one preview
        const a = add('没人用的甲'); const jpg = a.replace('.png', '.jpg'); const i = index(); i.assets[jpg] = { ...i.assets[a], name: '同一张.jpg', from: '' }; write(lib('index.json'), i); p.wb('demo', 'old-one', 'build', '--name', '旧版'); p.set((x) => (x.demos = [])); const b = add('没人用的乙', {}, 'png', '乙'.repeat(3e5));
        age(); const l = p.wb('clean'); const n = listOf(l); const was = goods(); const size = () => +/^素材库 (\d+) MB/m.exec(p.wb('size').out)[1]; const full = size();
        const r = p.wb('clean', n, at(l, a), '--yes'); is('同一张图收过两种后缀、共用一张预览：挪走一个，另一个照样看得到', r.ok && !index().assets[a] && index().assets[jpg] && fs.existsSync(spots(jpg)[1]) && lying().length === 1, r.out); const back = p.wb('clean', n, '--back'); is('放回来也不多不少', back.ok && goods() === was && !lying().length, back.out);
        const m = p.wb('clean', n, at(l, 'demos/old-one'), at(l, b), '--yes'); const said = p.wb('size'); is('挪进回收处的不再算进素材库的大小，另外写一个数', m.ok && full - size() >= 1 && /回收处另有 [1-9]\d* MB/.test(said.out), `${full}\n${said.out}`);
        const again = p.wb('demo', 'old-one', 'build', '--name', '又一版'); is('用回收处里那个编号收新的一版：不收，说怎么放回来', !again.ok && again.out.includes(`wb clean ${n}-${at(l, 'demos/old-one')} --back`) && !fs.existsSync(lib('demos/old-one')), again.out);
        p.set((x) => (x.demos = [{ id: 'new-one', name: '又写进设置的', from: 'old-one' }])); const told = p.wb('check'); p.set((x) => (x.demos = [])); is('设置里又写上了回收处里的那一版：wb check 说在哪、怎么放回来', !told.ok && told.out.includes(`demos/old-one 在回收处。放回来：wb clean ${n}-${at(l, 'demos/old-one')} --back`), told.out);
        // meanwhile somebody put another one there
        write(lib('demos/old-one/index.html'), '别人放的'); const taken = p.wb('clean', `${n}-${at(l, 'demos/old-one')}`, '--back'); is('原处已经有了别的：不盖掉，回收处的那一份也留着；原处那个也不写成我们收的', taken.ok && taken.out.includes('原处已经又有一份') && !index().marks?.['demos/old-one'] && fs.readFileSync(lib('demos/old-one/index.html'), 'utf8') === '别人放的' && fs.readFileSync(lib('recycle', `${n}-${at(l, 'demos/old-one')}`, 'files/demos/old-one/index.html'), 'utf8').includes('构建'), taken.out);
        remove(lib('demos/old-one')); p.wb('clean', n, '--back'); is('原处空出来以后，放得回去', goods() === was && !lying().length, lying().join());
        // a folder somebody has open cannot be moved on Windows; elsewhere one that may not be changed cannot
        const held = WIN ? spawn(process.execPath, ['-e', 'console.log(1);setTimeout(() => {}, 60000)'], { cwd: lib('demos/old-one'), stdio: ['ignore', 'pipe', 'ignore'] }) : null; if (held) await new Promise((ok) => held.stdout.once('data', ok)); else fs.chmodSync(lib('demos'), 0o555);
        age(); const l2 = p.wb('clean'); const before = goods(); const half = p.wb('clean', listOf(l2), at(l2, 'demos/old-one'), at(l2, b), '--yes'); if (held) held.kill(), await new Promise((ok) => held.once('exit', ok)); else fs.chmodSync(lib('demos'), 0o755);
        is('有一样挪不动：它原样留着，说为什么，别的照挪', half.ok && half.out.includes('没挪动') && fs.existsSync(lib('demos/old-one/index.html')) && index().marks?.['demos/old-one'] && !there(b) && lying().length === 1, half.out); const free = p.wb('clean', listOf(l2), at(l2, 'demos/old-one'), '--yes'); is('空出来以后，照同一份清单再挪一次就行', free.ok && !fs.existsSync(lib('demos/old-one')) && lying().length === 2, free.out); p.wb('clean', listOf(l2), '--back'); is('都放回来，还是原来那样', goods() === before && !lying().length);
        // a document that lies in the recycle place and is named again needs what it names itself
        const pic = add('文档里的图'); const doc = add('清掉的文档', { original: true, stay: false }, 'md', `![](${pic})`); age(); const l5 = p.wb('clean'); const put = p.wb('clean', listOf(l5), at(l5, doc), '--yes'); write(path.join(p.at, 'cards/fox.json'), { id: 'fox', name: 'fox', group: '符号', records: [{ name: '文档', doc }] }); const needs = p.wb('clean', listOf(l5), at(l5, pic), '--yes'); is('回收处里的文档又有人用了：它里面的图也算在用，挪不走', put.ok && !needs.ok && needs.out.includes('又有人用上了') && there(pic), put.out + needs.out);
        // a project that is no more, whose reports lie in the library
        const twin = project(); twin.set((c) => (c.library = p.library)); twin.wb('report', 'his', page(twin, '一'), '--on', '1', '--name', '隔壁的'); fs.renameSync(twin.root, `${twin.root}-没了`); const stop = p.wb('clean'); const gone = p.wb('clean', '--gone', twin.at); const go = p.wb('clean'); is('有过报告的项目不在了：用户说了不要了，就不再拦着', !stop.ok && stop.out.includes(twin.at) && gone.ok && go.ok, gone.out + go.out);
    },
    // a file that is cut off, or that somebody's workbench we do not see into, may name the very thing on the list
    async '卡片坏了就不清'() {
        const p = project({ git: true }); const { lib, sign, add, there, age, card, at, lying } = stock(p); sign();
        const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: p.root, encoding: 'utf8' }); if (r.status) throw new Error(`git ${a.join(' ')}：${r.stderr}`); };
        const [a, b] = ['甲', '乙'].map((n) => add(`没人用的${n}`)); age(); const l = p.wb('clean'); const n = listOf(l); const f = path.join(p.at, 'cards/cat.json');
        card(p.at, 'cat', { about: '一只猫', cover: a }); const whole = fs.readFileSync(f, 'utf8'); const cut = whole.slice(0, whole.indexOf(a) + 6);
        const tries = (word) => [p.wb('clean'), p.wb('clean', n, at(l, a), '--yes')].map((r) => ({ ...r, good: !r.ok && word.every((w) => r.out.includes(w)) && !listOf(r) && there(a) && there(b) && !lying().length }));
        write(f, cut); let r = tries(['cat.json', '坏了']); is('卡片被截掉一半：列清单、挪走都停下，说是哪一个文件', r.every((x) => x.good), r.map((x) => x.out).join('\n'));
        write(f, `<<<<<<< HEAD\n${whole}\n=======\n{}\n>>>>>>> x\n`); r = tries(['cat.json', '坏了']); is('卡片里留着合并的记号：一样停下', r.every((x) => x.good), r.map((x) => x.out).join('\n'));
        for (const [what, text] of [['一个字也没有', ''], ['一串东西，不是一张卡', `["${a}"]`], ['一个 null', 'null']]) { write(f, text); r = tries(['cat.json', '坏了']); is(`卡片里是${what}：一样停下`, r.every((x) => x.good), r.map((x) => x.out).join('\n')); }
        remove(f); fs.mkdirSync(path.join(p.at, 'prompts'), { recursive: true }); write(path.join(p.at, 'prompts/本子.json'), '{"x": {"img": "'); r = tries(['本子.json', '坏了']); is('生图记录坏了：一样停下', r.every((x) => x.good), r.map((x) => x.out).join('\n')); remove(path.join(p.at, 'prompts/本子.json'));
        git('checkout', '-q', '-b', '画猫的分支'); write(f, cut); git('add', '-f', 'ai/workbench/cards/cat.json'); git('commit', '-qm', 'y'); git('checkout', '-q', '-'); r = tries(['cards/cat.json', '画猫的分支', '坏了']); is('坏的那张在另一条分支上：说是哪条分支的哪个文件', !fs.existsSync(f) && r.every((x) => x.good), r.map((x) => x.out).join('\n'));
        git('checkout', '-q', '画猫的分支'); write(f, whole); git('add', '-f', 'ai/workbench/cards/cat.json'); git('commit', '-qm', 'z'); git('checkout', '-q', '-'); const mended = p.wb('clean', n, at(l, a), at(l, b), '--yes'); is('修好以后：它用的留下，没人用的才挪', mended.ok && there(a) && !there(b) && lying().length === 1, mended.out);
        write(f, whole.replace(a, a.toUpperCase().replace('.PNG', '.png'))); git('branch', '-qD', '画猫的分支'); const loud = p.wb('clean'); is('编号写成大写的也认得', loud.ok && !fs.readFileSync(lib('idle.json'), 'utf8').includes(a), loud.out);
        write(f, whole.replace(a, encodeURIComponent(`/a/${a}`).replace(a[0], `%${a.charCodeAt(0).toString(16)}`))); const coded = p.wb('clean'); is('编号在网址里转成了百分号的也认得', coded.ok && !fs.readFileSync(lib('idle.json'), 'utf8').includes(a), coded.out);
    },
    async '看不到别人在用什么就不清'() {
        const p = project({ git: true }); const { lib, index, sign, add, there, age, onList, card, at, older, lying } = stock(p); sign();
        // another project with a workbench from before projects signed in: it takes from the same library, has cards and nothing else, and has never run this one
        const twin = path.join(top, `旧版的${count}`); const his = path.join(twin, 'ai/workbench'); write(path.join(his, 'workbench.json'), { title: '隔壁', library: p.library, limitMB: 500, lines: [], rounds: [] });
        const [mineA, mineB] = ['甲', '乙'].map((n) => add(`没人用的${n}`)); const theirs = add('隔壁在用的', { by: undefined }, 'png', '隔壁', path.join(twin, '素材')); card(his, 'cat', { cover: theirs });
        age(); const l = p.wb('clean'); is('旧版的工作台共用素材库、只有卡片：从收来的地方找得到它，它在用的不在清单上', l.ok && onList(l).map((x) => x.key).sort().join() === [mineA, mineB].sort().join() && l.out.includes('隔壁'), l.out);
        const s = read(lib('used-by.json')); is('清单先说一声：有的东西没写是哪个项目收的；要问的是除了看得到的这两个还有没有别的', l.out.includes('没写是哪个项目收的') && l.out.includes('除了「检查」、「隔壁」，还有没有别的项目') && l.out.includes('--alone') && fs.readFileSync(lib(`cleanup/${listOf(l)}.html`), 'utf8').includes('没写是哪个项目收的') && s.projects.length === 1, l.out);
        // taken from somewhere outside of that project: nobody can tell from here whose it is
        const lost = add('看不出是谁的', { by: undefined }, 'png', '别处', path.join(top, '桌面')); card(his, 'dog', { cover: lost }); fs.renameSync(twin, `${twin}-看不到了`); age(); const l2 = p.wb('clean'); const n = listOf(l2);
        const no = p.wb('clean', n, at(l2, mineA), '--yes'); is('有没写来处的，一样也挪不走，说去问用户', !no.ok && no.out.includes('--alone') && no.out.includes('什么也没动') && [mineA, mineB, theirs, lost].every(there) && !lying().length, no.out);
        const said = p.wb('clean', '--alone'); const yes = p.wb('clean', n, at(l2, mineA), '--yes'); is('用户说了没有别的项目在用，才挪得走', said.ok && yes.ok && !there(mineA) && [mineB, lost].every(there) && lying().length === 1, said.out + yes.out);
        const later = add('后来又冒出来的', { by: undefined }, 'png', '又一张', path.join(top, '桌面')); const l3 = p.wb('clean'); const stop = p.wb('clean', listOf(l3), at(l3, mineB), '--yes'); is('说过以后又有没写来处的进来：再停下来问', !stop.ok && stop.out.includes('--alone') && there(mineB) && there(later), stop.out);
        const del = (older(lying()[0], 31), p.wb('clean', lying()[0], '--delete', ...DAY)); is('真删之前也一样要问清楚', !del.ok && del.out.includes('--alone') && lying().length === 1, del.out);
        p.wb('clean', '--alone'); const stray = 'originals/ab/abcdabcdabcdabcd.png'; write(lib('demos/放进来的/index.html'), '手工放的'); write(lib(stray), '索引里没有的'); age(); const l4 = p.wb('clean'); const both = [at(l4, 'demos/放进来的'), at(l4, stray)]; const hand = p.wb('clean', listOf(l4), ...both, at(l4, mineB), '--yes'); is('手工放进去的试玩版、索引里没有的文件：看不出是谁的，只拦它们自己，说为什么', hand.ok && fs.existsSync(lib('demos/放进来的/index.html')) && fs.existsSync(lib(stray)) && !there(mineB) && hand.out.includes('不是用 wb demo 收进来的') && hand.out.includes('索引里没有它'), hand.out);
        p.wb('clean', '--alone'); const then = p.wb('clean', listOf(l4), ...both, '--yes'); is('问过用户以后，它们也挪得走，放回来还是问过的', then.ok && !fs.existsSync(lib(stray)) && !fs.existsSync(lib('demos/放进来的')) && p.wb('clean', listOf(l4), '--back').ok && [stray, 'demos/放进来的'].every((x) => fs.existsSync(lib(x)) && index().marks[x]), then.out);
    },
    async '文件夹是链接就不清'() {
        const p = project({ git: true }); const { lib, index, sign, add, there, age, onList, at, lying } = stock(p); sign(); p.wb('report', 'rep', page(p, '第一版'), '--on', '1', '--name', '对比');
        const [a, b] = ['甲', '乙'].map((n) => add(`没人用的${n}`)); p.wb('demo', 'old-one', 'build', '--name', '旧版'); p.set((x) => (x.demos = [])); age(); const l = p.wb('clean'); const n = listOf(l);
        // each of these folders lies elsewhere, and what is in there is somebody else's
        const away = path.join(top, `外面${count}`); const sub = a.slice(0, 2);
        for (const [k, rel, key = a] of [['试玩版的文件夹', 'demos', 'demos/old-one'], ['预览图的文件夹', `previews/${sub}`], ['原图的文件夹', 'originals'], ['报告的文件夹', 'reports/rep/files'], ['一个试玩版', 'demos/old-one', 'demos/old-one']]) {
            const [from, to] = [lib(rel), path.join(away, k)]; const had = fs.existsSync(from); fs.mkdirSync(away, { recursive: true }); had ? fs.renameSync(from, to) : fs.mkdirSync(to); write(path.join(to, k === '一个试玩版' ? '别人的.txt' : `${k === '原图的文件夹' ? 'ab/' : ''}abcdabcdabcdabcd.png`), '外面的'); if (k === '试玩版的文件夹') write(path.join(to, '别人的/index.html'), '外面的'); const was = treeOf(to);
            fs.symlinkSync(to, from, 'junction'); const r = [p.wb('clean'), p.wb('clean', n, at(l, key), at(l, b), '--yes')];
            is(`${k}是个链接：停下来说指到哪，外面的一样没动`, r.every((x) => !x.ok && x.out.includes('链接') && x.out.includes(k)) && treeOf(to) === was && !lying().length && index().assets[b], r.map((x) => x.out).join('\n'));
            fs.unlinkSync(from); had ? fs.renameSync(to, from) : remove(to);
            for (const f of ['别人的', '别人的.txt', 'abcdabcdabcdabcd.png']) remove(path.join(from, f));
        }
        const deep = path.join(away, '里面的'); write(path.join(deep, '别人的.txt'), '外面的'); fs.symlinkSync(deep, lib('demos/old-one/里面'), 'junction'); const inner = p.wb('clean', n, at(l, 'demos/old-one'), '--yes'); is('试玩版里面夹着一个链接：不挪它，说为什么，外面的一样没动', !inner.ok && inner.out.includes('链接') && fs.existsSync(lib('demos/old-one/index.html')) && fs.existsSync(path.join(deep, '别人的.txt')) && !lying().length, inner.out); fs.unlinkSync(lib('demos/old-one/里面'));
        // a number that leads out of the library was written into the index by somebody
        const i = index(); const strange = '../../外面的.png'; write(path.join(p.root, '外面的.png'), '外面的'); write(lib('index.json'), { ...i, assets: { ...i.assets, [strange]: { name: 'x', from: '', bytes: 1, made: '', original: true, stay: false } } }); const r = p.wb('clean'); is('索引里的编号被改成指到外面的路径：停下来说', !r.ok && r.out.includes(strange) && fs.existsSync(path.join(p.root, '外面的.png')), r.out); write(lib('index.json'), i);
        // the library as a whole may lie somewhere else, behind a link
        const real = path.join(top, `搬走的素材库${count}`); fs.renameSync(p.library, real); fs.symlinkSync(real, p.library, 'junction'); const ok = p.wb('clean', n, at(l, a), '--yes'); is('整个素材库放在别处、这里是个链接：照常能用', ok.ok && !there(a) && there(b) && lying().length === 1, ok.out); const back = p.wb('clean', n, '--back'); is('也放得回来', back.ok && there(a) && !lying().length, back.out);
    },
    async '清到一半停下'() {
        const p = project({ git: true }); const { lib, index, spots, sign, add, there, age, goods, at, older, lying } = stock(p); sign();
        const a = add('没人用的甲', { original: true, stay: false }); write(spots(a)[1], '预览'); const b = add('没人用的乙'); age(); const l = p.wb('clean'); const n = listOf(l); const code = `${n}-${at(l, a)}`; const was = goods(); const full = index();
        const moved = p.wb('clean', n, at(l, a), '--yes'); const less = index(); const dir = lib('recycle', code); const files = ['originals', 'previews'].map((d, i) => [path.join(dir, 'files', path.relative(p.library, spots(a)[i])), spots(a)[i]]);
        const to = (pairs) => { for (const [from, at] of pairs) { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.renameSync(from, at); } };
        const away = goods();
        to(files.map(([x, y]) => [x, y])); write(lib('index.json'), full); p.wb('clean'); is('刚记下要挪、还没动手就停了：当没挪过，收拾干净', moved.ok && goods() === was && !lying().length);
        p.wb('clean', n, at(l, a), '--yes'); const again = p.wb('clean', '--back'); if (!lying().length) { age(); const m = p.wb('clean'); p.wb('clean', listOf(m), at(m, a), '--yes'); } const now = lying()[0]; const here = lib('recycle', now); const pairs = files.map(([x, y]) => [x.replace(dir, here), y]);
        to(pairs.slice(1)); p.wb('clean'); is('挪到一半停了：下一次接着挪完，两处都不缺', goods() === away && pairs.every(([x]) => fs.existsSync(x)), lying().join());
        to(pairs); p.wb('clean'); is('索引改好了、文件还没挪就停了：也接着挪完', goods() === away && pairs.every(([x]) => fs.existsSync(x)), lying().join());
        write(lib('index.json'), full); to(pairs.slice(0, 1)); p.wb('clean'); is('放回到一半停了：下一次接着放完', goods() === was && !lying().length, lying().join());
        age(); const m = p.wb('clean'); p.wb('clean', listOf(m), at(m, a), '--yes'); const last = lying()[0]; const what = lib('recycle', last, 'what.json'); write(what, { ...read(what), going: Date.now() }); remove(lib('recycle', last, 'files', 'originals')); p.wb('clean'); is('删到一半停了：接着删完，别的不动', !lying().length && goods() === away && there(b), lying().join());
        // a note in there that somebody changed: the key would lead out of the library
        const far = ['demos/../../外面的', 'demos/..', 'demos/a/../../../外面的', 'originals/../../外面的.png', '../外面的', 'snapshots/../../外面的.html'].map((key, i) => [key, `abcde${i}-1`]); for (const [key, code] of far) write(lib('recycle', code, 'what.json'), { key, kind: '试玩版', name: 'x', bytes: 1, at: Date.now() - 40 * 864e5 }), write(path.join(lib('recycle', code, 'files'), key, 'x.txt'), '里面的'); const before = treeOf(p.root); const [bring, drop] = ['--back', '--delete'].map((how) => far.map(([, code]) => p.wb('clean', code, how)));
        is('回收处的说明被改成指到外面：看不懂，不放回，也不删', [...bring, ...drop].every((r) => !r.ok && r.out.includes('回收处没有')) && treeOf(p.root) === before && !fs.existsSync(path.join(p.root, '外面的')), [...bring, ...drop].map((r) => r.out).join('')); for (const [, code] of far) remove(lib('recycle', code));
        // a note in there that nobody can read
        write(lib('recycle/abcdef-1/what.json'), '{"key": "'); write(lib('recycle/abcdef-1/files/x.png'), '图'); write(lib('recycle/别的东西/a.txt'), '字'); const odd = p.wb('clean', '--back'); const r = p.wb('clean', 'abcdef-1', '--delete', ...DAY); is('回收处里看不懂的：说一声，不动它', odd.ok && odd.out.includes('abcdef-1') && odd.out.includes('别的东西') && !r.ok && fs.existsSync(lib('recycle/abcdef-1/files/x.png')) && fs.existsSync(lib('recycle/别的东西/a.txt')), odd.out + r.out);
    },
    // The same, by itself: at every single file it touches, the way a power cut would. (halfway.mjs)
    async '停在每一步'() {
        const dir = path.join(top, '停在每一步'); fs.mkdirSync(dir);
        const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'halfway.mjs'), path.join(ASSETS, 'workbench'), dir], { encoding: 'utf8', env, timeout: 150e3 }); let got = {}; try { got = JSON.parse(r.stdout); } catch {}
        for (const [what, name] of [['away', '挪进回收处'], ['back', '放回原处'], ['delete', '真的删掉']]) { const wrong = (got.wrong || [r.stderr]).filter((x) => !got.wrong || x.startsWith(what)); is(`${name}的每一步都断一次电：下一条命令接得上，每一样都完整地在一处`, got.tried?.[what] > 15 && !wrong.length, `${got.tried?.[what]} ${wrong.join('\n')}`); }
    },
    async '一次挪很多样'() {
        const p = project({ git: true }); const { lib, index, spots, sign, add, there, age, onList, goods, at, older, lying } = stock(p); sign();
        const all = Array.from({ length: 24 }, (_, i) => add(`没人用的${i}`)); p.wb('demo', 'old-one', 'build', '--name', '旧版'); p.set((x) => (x.demos = [])); age(); const l = p.wb('clean'); const n = listOf(l); const was = goods(); const code = (k) => `${n}-${at(l, k)}`; const every = onList(l).map((x) => String(x.n));
        // everybody who takes from the library waits meanwhile, the page with a note to save as well
        const seen = path.join(p.root, 'writes'); const patch = path.join(p.root, 'count.mjs'); write(patch, `import fs from 'node:fs';const r=fs.renameSync;fs.renameSync=(a,b)=>{if(/[\\\\/]index\\.json$/.test(b))fs.appendFileSync(${JSON.stringify(seen)},'x');return r(a,b)};`);
        const times = (...words) => { remove(seen); p.env.NODE_OPTIONS = `--import=${pathToFileURL(patch).href}`; const r = p.wb('clean', ...words); delete p.env.NODE_OPTIONS; return { ...r, n: fs.existsSync(seen) ? fs.statSync(seen).size : 0 }; };
        const go = times(n, ...every, '--yes'); const away = lying().length; const back = times(n, '--back'); is('一次挪很多样、放回很多样：素材库的索引各写一次，不是每样写一次', go.ok && away === 25 && go.n === 1 && back.ok && back.n === 1 && goods() === was && !lying().length, `挪 ${away} 样写了 ${go.n} 次，放回写了 ${back.n} 次\n${go.out.slice(0, 300)}`);
        const tight = path.join(p.root, 'tight.mjs'); write(tight, `import fs from 'node:fs';let n=0;const w=fs.writeFileSync;fs.writeFileSync=(f,...a)=>{if(/what\\.json/.test(f)&&++n>5)throw Object.assign(new Error('ENOSPC: no space left on device, write'),{code:'ENOSPC'});return w(f,...a)};`);
        age(); const l1 = p.wb('clean'); p.env.NODE_OPTIONS = `--import=${pathToFileURL(tight).href}`; const full = p.wb('clean', listOf(l1), ...onList(l1).map((x) => String(x.n)), '--yes'); delete p.env.NODE_OPTIONS; is('挪到一半硬盘满了：一样也没挪，回收处里不留半截的', !full.ok && full.out.includes('硬盘满了') && !lying().length && goods() === was, full.out);
        age(); const l2 = p.wb('clean'); const n2 = listOf(l2); const its = (k) => `${n2}-${at(l2, k)}`; p.wb('clean', n2, ...onList(l2).map((x) => String(x.n)), '--yes'); const old = its('demos/old-one'); const inside = lib('recycle', old, 'files/demos/old-one'); const free = await hold(inside);
        const some = p.wb('clean', its(all[0]), old, its(all[1]), '--back'); is('放回好几样，有一样正被程序开着：别的都放回去，这一样说为什么，还在回收处', !some.ok && there(all[0]) && there(all[1]) && some.out.includes('没放回：有程序正开着它') && !some.out.includes('EPERM') && fs.existsSync(path.join(inside, 'index.html')) && !fs.existsSync(lib('demos/old-one')), some.out);
        // two endings, one preview; the first of them cannot be moved
        const x = add('同一张', { original: true, stay: false }); const y = x.replace('.png', '.jpg'); const i = index(); i.assets[y] = { ...i.assets[x], name: '同一张.jpg' }; write(lib('index.json'), i); write(spots(x)[1], '预览'); write(spots(y)[0], '另一种');
        age(); const l3 = p.wb('clean'); const stuck = path.join(p.root, 'stuck.mjs'); write(stuck, `import fs from 'node:fs';const r=fs.renameSync;fs.renameSync=(a,b)=>{if(String(a).endsWith(${JSON.stringify(x)}))throw Object.assign(new Error('EPERM: x'),{code:'EPERM'});return r(a,b)};`);
        p.env.NODE_OPTIONS = `--import=${pathToFileURL(stuck).href}`; const pair = p.wb('clean', listOf(l3), at(l3, x), at(l3, y), '--yes'); delete p.env.NODE_OPTIONS; const its2 = lying().find((c) => c === `${listOf(l3)}-${at(l3, y)}`);
        is('共用一张预览的两样，有一样挪不动：它的原图和预览都还在，另一样也带着预览走', pair.ok && +at(l3, x) < +at(l3, y) && pair.out.includes('没挪动：有程序正开着它') && spots(x).every((f) => fs.existsSync(f)) && index().assets[x] && !index().assets[y] && its2 && spots(y).every((f) => fs.existsSync(lib('recycle', its2, 'files', path.relative(p.library, f)))), pair.out);
        // needed again, and it cannot be moved back just now
        p.set((x) => (x.demos = [{ id: 'old-one', name: '旧版' }])); older(old, 31); older(its(all[2]), 31); const no = p.wb('clean', old, its(all[2]), '--delete', ...DAY); is('又有人在用、可是放不回去的：不删，说是谁在用；一起点的另一样照删', no.ok && no.out.includes('又有人在用了') && fs.existsSync(path.join(inside, 'index.html')) && !lying().includes(its(all[2])) && no.out.includes('真的删掉了 1 样'), no.out);
        const list = p.wb('clean'); await free(); const last = p.wb('clean');
        is('列清单也不卡住：说哪一样没理顺；松开以后，下一次就放回原处', list.ok && list.out.includes('没理顺') && list.out.includes('old-one') && last.ok && fs.existsSync(lib('demos/old-one/index.html')) && !lying().includes(old), list.out + last.out);
        // somebody still looks into the folder when it is to be deleted, and leaves a moment later
        const l4 = (p.set((x) => (x.demos = [])), age(), p.wb('clean')); p.wb('clean', listOf(l4), at(l4, 'demos/old-one'), '--yes'); const soon = `${listOf(l4)}-${at(l4, 'demos/old-one')}`; older(soon, 31); const what = lib('recycle', soon, 'what.json'); const peek = spawn(process.execPath, ['-e', `const fs=require('fs');console.log(1);setTimeout(()=>process.exit(),60000);setInterval(()=>{let v={going:1};try{v=JSON.parse(fs.readFileSync(${JSON.stringify(what)},'utf8'))}catch{}if(v.going)setTimeout(()=>process.exit(),300)},10)`], { cwd: lib('recycle', soon, 'files/demos/old-one'), stdio: ['ignore', 'pipe', 'ignore'] }); await new Promise((ok) => peek.stdout.once('data', ok));
        const del = p.wb('clean', soon, '--delete', ...DAY); is('真删的那一刻有程序还开着它、马上就关：等一下再删，删得干净', del.ok && !lying().includes(soon), del.out);
        // a file of it is deleted, but somebody still looks at it: to Windows its folder is not empty yet
        const busy = path.join(p.root, 'busy.mjs'); write(busy, `import fs from 'node:fs';const r=fs.rmdirSync;fs.rmdirSync=(d)=>{if(/files/.test(d))throw Object.assign(new Error('ENOTEMPTY: x'),{code:'ENOTEMPTY'});return r(d)};`); older(its(all[3]), 31);
        p.env.NODE_OPTIONS = `--import=${pathToFileURL(busy).href}`; const some3 = p.wb('clean', its(all[3]), '--delete', ...DAY); delete p.env.NODE_OPTIONS; const rest = lying().includes(its(all[3])); p.wb('clean'); const noted = fs.readFileSync(lib('cleanup/deleted.jsonl'), 'utf8').split('\n').filter((x) => x.includes(all[3])).length;
        is('删到一半被占着：说有程序正开着它；下一次接着删完，只记一笔', some3.out.includes('没删：有程序正开着它') && rest && !lying().includes(its(all[3])) && noted === 1, `${some3.out}\n记了 ${noted} 笔`);
    },
    // A copy of a whole project that somebody puts into the library names everything that project ever used
    async '自己放进素材库的文件'() {
        const p = project({ git: true }); const { lib, index, idle, sign, add, there, age, onList, card, at } = stock(p); sign();
        const [a, b, c, d, e] = ['甲', '乙', '丙', '丁', '戊'].map((n) => add(`没人用的${n}`)); card(p.at, 'dog', { cover: d }); const i = index();
        write(lib('备份/换版前/cards/cat.json'), { cover: a }); write(lib('备份/换版前/index.json'), { assets: { [b]: i.assets[b], [d]: i.assets[d] } }); write(lib('说明.md'), `留着 ${a}\n`); write(path.join(p.root, '外面的/单子.txt'), e); fs.symlinkSync(path.join(p.root, '外面的'), lib('链接'), 'junction');
        age(); const l = p.wb('clean'); const page = listOf(l) ? fs.readFileSync(lib(`cleanup/${listOf(l)}.html`), 'utf8') : ''; const says = ['有 3 样', '备份/换版前（2 样）', '说明.md（1 样）', '链接（1 样）'];
        is('只有自己放进素材库的文件还提到的：不算没人用，说有几样、是哪几处提到的', l.ok && onList(l).map((x) => x.key).join() === c && says.every((x) => l.out.includes(x) && page.includes(x)), l.out);
        const n = listOf(l); const was = onList(l)[0]?.n; remove(lib('链接')); fs.mkdirSync(path.join(p.root, '挪出来的')); fs.renameSync(lib('备份'), path.join(p.root, '挪出来的/备份')); fs.renameSync(lib('说明.md'), path.join(p.root, '挪出来的/说明.md')); const l2 = p.wb('clean'); is('挪到素材库外面以后：不再说这一句，从那时起算 7 天', l2.ok && !/没列出来/.test(l2.out) && [a, b, e].every((k) => Date.now() - idle()[k] < 6e4 && there(k)) && !idle()[d] && onList(l2).map((x) => x.key).join() === c, l2.out);
        // whatever it is called, and however Windows wrote it down
        const [f, g, h] = ['己', '庚', '辛'].map((n) => add(`没人用的${n}`)); write(lib('demos/弹簧/index.html'), '旧的'); write(lib('改动.patch'), `+ "cover": "${f}"\n`); write(lib('单子'), g); write(lib('录像.mp4'), h); write(lib('不是文字.dat'), Buffer.concat([Buffer.from([0, 1, 2, 0]), Buffer.from(h)]));
        const wide = Buffer.from(`\ufeff${b}\r\ndemos/弹簧/\r\n`, 'utf16le'); write(lib('列表.txt'), wide); write(lib('反过来写的.txt'), Buffer.from(Buffer.from(`\ufeff${e}`, 'utf16le')).swap16()); age(); const l4 = p.wb('clean');
        is('叫什么名字、Windows 用哪种编码存的，都读得出来；图和短片不当文字读', l4.ok && onList(l4).map((x) => x.key).sort().join() === [a, c, h].sort().join() && ['改动.patch（1 样）', '单子（1 样）', '列表.txt（2 样）', '反过来写的.txt（1 样）'].every((x) => l4.out.includes(x)), l4.out);
        const none = project({ git: true }); const its = stock(none); its.sign(); const only = its.add('只有它'); write(its.lib('备份.md'), only); its.age(); const l3 = none.wb('clean'); is('全都只有这些文件提到：清单是空的，也说得出为什么', l3.ok && /没人用满 7 天的：没有/.test(l3.out) && l3.out.includes('备份.md（1 样）'), l3.out);
    },
    async '做完的挪进存档'() {
        const p = project(); const file = path.join(p.root, 'line/登记.md'); const past = path.join(p.root, 'line/登记.第一期.md'); const text = (f) => fs.readFileSync(f, 'utf8');
        const row = (name, final, issue = '没有') => `| ${name} | 图 | a.js | ${final} | ${issue} | 甲 | 没有 |`; const TOP = ['| 东西 | 由哪些做法组合 | 代码在哪 | 终稿吗 | 已知问题 | 谁做的，谁验过 | 图或短片 |', '|---|---|---|---|---|---|---|'];
        const bar = (title, ...steps) => [`## ${title}`, '', '| 块 | 走到哪一步 | 一句话 |', '|---|---|---|', ...steps.map((s, i) => `| 块${i + 1} | ${s} | 话 |`), ''];
        const all = ['# 一号线', '下一步：画狗', '', '<!-- 怎么写：', '## 做完的东西', '| 东西 | -->', '## 做完的东西', '', ...TOP, row('猫', '是，带 `代码`'), '<!-- 夹一句', '| 夹在里面 | 图 | a | 是 | 没有 | 甲 | 没有 | -->', row('狗', '不是，还在改'), row('鱼', '是', '尾巴会闪'), row('鸟', '是'), row('龟', '是'), row('虾', '是'), '', ...bar('登录页', '验过', '**验过**'), ...bar('首页', '验过', '在做'), '## 说明', '', '一段话', '', '## 已知问题', '', '- 鱼的尾巴', ''];
        const before = all.join('\r\n'); write(file, before); p.set((c) => { c.lines = { registers: ['line/登记.md'], nocard: ['一号线/虾'] }; c.tracks = [{ name: '总表', file: 'line/登记.md', heading: '## 登录页', parts: ['块1', '块2'] }]; });
        for (const [name, id] of [['猫', 'cat'], ['鱼', 'fish'], ['龟', 'slow']]) p.wb('card', name, '--id', id, '--brief', name, '--state', '在画', '--row', `一号线/${name}`);
        write(file, before.replace(row('龟', '是'), row('龟', '是，后来又改过'))); const start = text(file);
        const now = () => { const r = p.wb('refresh'); if (!r.ok) throw new Error(r.out); return read(path.join(p.at, 'auto/now.json')).lines[0]; }; const bars = () => p.wb('check').out.split('\n').filter((x) => x.startsWith('进度：')).sort(); const b0 = bars(); const l0 = now();
        const a = p.wb('archive', '第一期'); const line = (r, x) => r.out.split('\n').find((t) => t.includes(x)) || '';
        is('先只说：哪些能挪，哪些留下、为什么；一个字没动', a.ok && line(a, '能挪 2 样').includes('猫、虾') && line(a, '整节能挪').includes('登录页') && ['狗：还不是终稿', '鱼：已知问题', '鸟：还没有卡', '龟：这一行后来改过', '「首页」这一节：还没有全部验过', '「说明」这一节'].every((x) => a.out.includes(x)) && text(file) === start && !fs.existsSync(past), a.out);
        for (const [args, why] of [[[], '写明是哪一期'], [['a/b'], '哪一期'], [['第一期', '--yes', '--with', '一号线/没有的'], '登记表里没有'], [['第一期', '--yes', '--line', '二号线'], '这条线'], [['第一期', '--yes', '--with', '已知问题'], '现在的样子']]) { const r = p.wb('archive', ...args); is(`写错了就不挪：${args.join(' ') || '没写哪一期'}`, !r.ok && r.out.includes(why) && text(file) === start && !fs.existsSync(past), r.out); }
        const y = p.wb('archive', '第一期', '--yes'); const moved = [row('猫', '是，带 `代码`'), row('虾', '是')]; const l1 = now();
        is('挪走的一字不差在存档里，留下的一字不差在登记表里', y.ok && moved.every((r) => text(past).includes(`${r}\r\n`)) && text(past).includes(bar('登录页', '验过', '**验过**').slice(0, -1).join('\r\n')) && text(file) === start.replace(`${moved[0]}\r\n`, '').replace(`${moved[1]}\r\n`, '').replace(bar('登录页', '验过', '**验过**').join('\r\n') + '\r\n', ''), `${y.out}\n${text(past)}\n——\n${text(file)}`);
        is('存档写明是哪一期、从哪来的', /^# 一号线\r\n存档：第一期\r\n从：登记\.md\r\n存于：\d{4}-/.test(text(past)), text(past));
        is('进度条一条不少，数字没变', b0.length === 4 && bars().join() === b0.join(), [...b0, '——', ...bars()].join('\n'));
        const cat = l1.past?.[0]?.done.find((d) => d.name === '猫'); is('页面上那条线下面翻得到：东西、卡和进度条都在', l1.past?.length === 1 && l1.past[0].round === '第一期' && cat?.at === '一号线/猫' && cat.mark === l0.done.find((d) => d.name === '猫').mark && cat.cards?.[0]?.id === 'cat' && l1.past[0].figures.join() === 'track/一号线 · 登录页' && !l1.done.some((d) => d.name === '猫'), JSON.stringify(l1));
        const rows = p.wb('rows'); is('挪走的不再催着做卡，留下的照旧提醒', !/猫|虾/.test(rows.out) && ['一号线/鸟', '一号线/龟'].every((x) => rows.out.includes(x)), rows.out);
        const again = p.wb('archive', '第一期', '--yes'); is('再跑一次：没有东西可挪，存档没变多', again.ok && again.out.includes('没有能挪的') && text(past).split(moved[0]).length === 2, again.out);
        // the period goes on for a moment, then the next one begins with a table of the same name
        const w = p.wb('archive', '第一期', '--with', '一号线/鸟', '--with', '说明', '--but', '首页', '--yes'); is('点名的也挪，进同一份存档、同一张表；写明留下的不动', w.ok && text(past).includes([...moved, row('鸟', '是')].join('\r\n')) && text(past).includes('一段话') && !text(file).includes('一段话') && text(file).includes('## 首页'), text(past));
        fs.appendFileSync(file, `\r\n${bar('登录页', '在做', '没开始').join('\r\n')}`); const l2 = now(); const shown = read(path.join(p.at, 'auto/tracks.json')).map((t) => `${t.name} ${t.percent}`); is('下一期又有一张同名的表：两条进度各是各的', l2.figures.includes('track/一号线 · 登录页') && l2.past[0].figures.join() === 'track/一号线 · 登录页（第一期）' && shown.includes('一号线 · 登录页（第一期） 100') && shown.some((x) => /^一号线 · 登录页 (?!100)\d+$/.test(x)), JSON.stringify([shown, l2.figures, l2.past]));
        // what does not come out the same is put back as it was
        p.set((c) => { c.tracks = [{ name: '撞名', file: 'line/登记.md', heading: '## 资源', parts: ['块1'] }]; }); fs.appendFileSync(file, `\r\n${[...bar('资源', '验过'), ...bar('资源二', '在做')].join('\r\n')}`); const full = text(file); const had = text(past);
        const bad = p.wb('archive', '第一期', '--yes'); is('挪完进度对不上：原样放回去，说哪里对不上', !bad.ok && bad.out.includes('撞名') && bad.out.includes('放回去') && text(file) === full && text(past) === had, bad.out);
        write(path.join(p.root, 'line/登记.第二期.md'), '# 别的\n\n我自己记的\n'); p.set((c) => delete c.tracks); const other = p.wb('archive', '第二期', '--yes'); is('同名的文件不是存档：不往里写，什么也不挪', !other.ok && text(file) === full && text(path.join(p.root, 'line/登记.第二期.md')).endsWith('我自己记的\n'), other.out);
        const none = project(); const r = none.wb('archive', '第一期', '--yes'); is('没有登记表的项目：说不适用，不算出错', r.ok && r.out.includes('没有登记表'), r.out);
    },
    async '越写越大的'() {
        const p = project(); const lib = (...x) => path.join(p.library, ...x); const lines = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
        const old = [100, 99, 70, 69, 41, 20, 3, 1].flatMap((n) => [{ at: day(n), kind: 'commit', repo: 'x', hash: `h${n}`, text: `提交 ${n}` }, { at: day(n), kind: 'work', by: '甲', who: '甲', title: `事 ${n}`, state: 'done' }]);
        write(lib('history.jsonl'), old.map((e) => JSON.stringify(e)).join('\n') + '\n{"at":"写到一半'); p.wb('refresh'); p.wb('refresh');
        const months = fs.readdirSync(lib('history')); const kept = lines(lib('history.jsonl')); const away = months.flatMap((m) => lines(lib('history', m))); const both = [...kept, ...away];
        is('40 天以前的整月挪进按月的文件，近的留着', months.length >= 2 && months.every((m) => /^\d{4}-\d\d\.jsonl$/.test(m) && lines(lib('history', m)).every((x) => x.includes(`"at":"${m.slice(0, 7)}`))) && [1, 3, 20].every((n) => kept.some((x) => x.includes(`h${n}"`))) && !kept.some((x) => x.includes('"h100"')), [...months, ...kept].join('\n'));
        is('一条不丢，也没有记两遍', old.every((e) => both.filter((x) => x.includes(`"${e.hash || e.title}"`)).length === 1), both.join('\n'));
        const tell = () => { p.wb('refresh'); return read(path.join(p.at, 'auto/now.json')).room || ''; }; const calm = tell(); p.set((c) => (c.freeGB = 1e6)); const disk = tell(); const size = p.wb('size');
        p.set((c) => { delete c.freeGB; c.limitMB = 1; }); write(lib('originals/aa/aaaaaaaaaaaaaaaa.png'), 'x'.repeat(950 * 1024)); const near = tell(); const check = p.wb('check');
        is('放得下的时候不吵；硬盘快满、素材库快到上限，提前说', !calm && disk.includes('硬盘只剩') && size.out.includes('告诉用户') && near.includes('上限') && check.out.includes('告诉用户'), JSON.stringify([calm, disk, size.out, near, check.out]));
    },
    async '换了新面板的旧版'() {
        // the lines of the page that say where a build is opened, on their own
        const src = fs.readFileSync(path.join(ASSETS, 'workbench/app.js'), 'utf8'); const at = vm.runInNewContext(`const boot = { port: 1, panel: { query: 'skip&debug' } }; ${src.slice(src.indexOf('const demoUrl = '), src.indexOf('// A build only a register tells of'))}; demoUrl`);
        const old = { id: 'v1', query: '?lang=zh', same: '?skip&debug&seed=3', fold: '.x' }; const now = { ...old, panelFrom: 'v1-panel' }; const all = (d) => [at(d), at(d, true), at(d, false, true)].join(' ');
        is('没写 panelFrom 的，每个入口的地址和以前一样', all(old) === 'http://v1.localhost:1/?lang=zh http://v1.localhost:1/?skip&debug&seed=3 http://v1.localhost:1/?lang=zh&skip&debug&unfold', all(old));
        is('写了的：带面板的入口开新的那一份，别的照旧开留底', all(now) === 'http://v1.localhost:1/?lang=zh http://v1-panel.localhost:1/?skip&debug&seed=3&fold http://v1-panel.localhost:1/?lang=zh&skip&debug', all(now));
        is('正在跑的有自己的地址，不受影响', at({ ...now, url: 'http://127.0.0.1:9/' }, true) === 'http://127.0.0.1:9/?skip&debug&seed=3');
        const p = project(); p.set((c) => { c.panel = { query: 'debug', mark: '有面板' }; c.demos = [{ id: 'v1', name: '一版', making: '在做', panelFrom: 'v1-panel' }]; }); write(path.join(p.library, 'demos/v1/index.html'), '旧的');
        const lost = p.wb('check'); write(path.join(p.library, 'demos/v1-panel/index.html'), '有面板'); const good = p.wb('check'); const l = p.wb('clean');
        is('新的那一份不在，check 说是哪一个；在了就核对它有没有面板', !lost.ok && lost.out.includes('demos/v1-panel') && good.ok && !good.out.includes('v1-panel'), lost.out + good.out);
        is('新的那一份也算在用，不列进没人用的', l.ok && !fs.readFileSync(path.join(p.library, 'idle.json'), 'utf8').includes('demos/'), l.out);
        // a build opened with its panel is sent with one more line at its end: it presses the button that folds the panel
        p.set((c) => (c.demos = [{ id: 'v1', name: '一版', fold: '#x</script>' }])); await opened(p); const sent = async (q) => String((await call(q, { headers: { host: `v1.localhost:${port}` } })).body);
        const [folded, shown, plain] = [await sent('/?skip&debug&seed=3'), await sent('/?skip&debug&unfold'), await sent('/')]; await shut(p);
        is('带着面板打开的旧版：面板先收起来；要看面板的、没带面板的，原样给', folded.startsWith('旧的<script>') && folded.includes('querySelector("#x\\u003c/script>")') && folded.includes('b.click()') && shown === '旧的' && plain === '旧的', [folded, shown, plain].join('\n'));
    },
    async '几个工作区'() {
        const p = project({ git: true }); const other = path.join(top, `另一个${count}`);
        spawnSync('git', ['worktree', 'add', '-q', '-b', 'side', other], { cwd: p.root });
        const q = { ...p, at: path.join(other, 'ai/workbench') }; const inQ = (...a) => { p.cwd = other; const r = p.wb(...a); p.cwd = p.root; return r; };
        fs.cpSync(p.library, path.join(other, 'library'), { recursive: true });
        const ignored = spawnSync('git', ['check-ignore', ...['notes.json', 'local.json', 'auto/now.json', 'workbench.json', 'cards/cat.json'].map((f) => `ai/workbench/${f}`)], { cwd: p.root, encoding: 'utf8' }).stdout;
        is('新建的工作台，批注一开始就不进 git', ignored.trim().split('\n').map((f) => path.basename(f)).join() === 'notes.json,local.json,now.json', ignored);
        write(p.notes, { notes: [note('aaaa1111')] });
        const lost = inQ('notes'); is('还没说过以哪份为准时，另一个工作区会提醒批注在哪', lost.out.includes(p.at) || lost.out.includes('有。要读那一份'), lost.out);
        p.wb('home', '--here'); say(p, 'a', [item('x')]); p.wb('refresh'); const mark = decided(p, 'x');
        is('另一个工作区读到同一份批注', inQ('notes').out.includes('aaaa1111'));
        const b = inQ('begin', 'x', '--mark', mark, '--who', '甲'); const again = p.wb('begin', 'x', '--mark', mark, '--who', '乙');
        is('在一个工作区开始了，另一个就不能再开始', b.ok && !again.ok && again.out.includes('已经开始了'), b.out + again.out);
        inQ('card', '狗', '--id', 'dog', '--brief', '一只狗');
        is('卡片还是各跟各的分支', fs.existsSync(path.join(q.at, 'cards/dog.json')) && !fs.existsSync(path.join(p.at, 'cards/dog.json')));
        is('另一个工作区没有多出一份批注', !fs.existsSync(path.join(q.at, 'notes.json')));
        inQ('home', '--here'); fs.renameSync(other, `${other}没了`); const gone = p.wb('notes');
        const kept = path.join(top, `留着${count}`); fs.renameSync(`${other}没了`, other); write(path.join(q.at, 'notes.json'), { notes: [note('gone0001')] }); inQ('backup'); fs.renameSync(other, kept); const lib2 = path.join(kept, 'library/backups'); fs.cpSync(lib2, path.join(p.library, 'backups'), { recursive: true });
        p.wb('home', '--here'); const from = p.wb('restore'); const pick = /^\S*\/notes-\S+/m.exec(from.out)?.[0]; const back = p.wb('restore', pick || '无'); is('放批注的工作区没了：换个地方接着用，它的备份另外列出来，点名才补', from.out.includes('已经不在') && from.out.includes('「检查」') && back.ok && read(p.notes).notes.some((n) => n.id === 'gone0001'), from.out + back.out);
        is('放批注的工作区没了：停下说清楚，不当成没有批注', !gone.ok && gone.out.includes('没有了') && !gone.out.includes('没有要处理'), gone.out);
    },
    async '旧的不盖新的'() {
        const p = project();
        say(p, 'a', [item('x', { title: '旧' })], { slow: 2500 });
        const cli = path.join(p.assets, 'workbench/wb.mjs');
        const slow = spawn(process.execPath, [cli, 'refresh'], { cwd: p.root, env: p.env, stdio: 'ignore' }); const done = new Promise((ok) => slow.on('close', ok));
        await wait(1500); say(p, 'a', [item('x', { title: '新' })]); p.wb('refresh');
        const mid = thing(p, 'x')?.title; await done;
        is('先开始、后写完的那次读取，不盖后开始的', mid === '新' && thing(p, 'x').title === '新', `${mid} → ${thing(p, 'x')?.title}`);
        say(p, 'a', [], { fail: true }); p.wb('refresh');
        is('一次没读到：留着上次的，标明读不到，不能点', thing(p, 'x').title === '新' && thing(p, 'x').ask.old && view(p).sources[0].ok === false);
    },
    // Who is at what is read by the whole look, and by the short one of every half minute. What one of them did not read stands
    async '谁在做什么'() {
        const p = project({ git: true }); const [list, file] = [path.join(p.root, 'team.json'), path.join(p.at, 'auto/now.json')]; const now = () => read(file); const on = () => now().team.map((t) => `${t.who} ${t.doing}`).join(); const all = () => JSON.stringify([now().team, now().unread, now().problems]);
        const team = (doing, more = {}) => write(list, { people: [{ who: '甲', place: 'one', doing, state: 'working' }], ...more });
        write(path.join(p.root, 'team.mjs'), `import fs from 'node:fs';const f=process.argv[2];const v=JSON.parse(fs.readFileSync(f,'utf8'));if(v.slow){fs.writeFileSync(f+'.began','');await new Promise((ok)=>setTimeout(ok,v.slow))}if(v.fail){console.error('连不上');process.exit(3)}console.log(JSON.stringify(v.people))`);
        p.set((c) => { c.work = { command: 'node team.mjs team.json' }; c.repos = [{ name: '主线', path: '.' }]; delete c.overview; });
        team('画猫'); p.wb('refresh'); const whole = now(); team('画狗'); const quick = p.wb('refresh', '--quick');
        is('短的一次只换它读的那几样：提交还是整次读到的那些', quick.ok && on() === '甲 画狗' && whole.commits.length === 1 && JSON.stringify(now().commits) === JSON.stringify(whole.commits) && Object.keys(whole).every((k) => k in now()), quick.out + JSON.stringify([whole, now()]));
        for (const how of [['--quick'], []]) { team('', { fail: true }); const r = p.wb('refresh', ...how); is(`名单没读到（${how.length ? '短的' : '整的'}一次）：上次的人都留着，写明是几点的，也说没读到`, r.ok && on() === '甲 画狗' && !!now().unread && now().problems.some((x) => x.includes('连不上')), all()); }
        write(list, { people: [] }); p.wb('refresh', '--quick'); is('读到了、一个人也没有：照新的，不留着上次的', on() === '' && !now().unread, all());
        // begun before a whole one, and done after it
        team('很早以前的', { slow: 2500 }); const late = later(p, 'refresh', '--quick'); await until(() => fs.existsSync(`${list}.began`)); team('刚写的'); const full = p.wb('refresh'); const then = fs.readFileSync(file, 'utf8'); const r = await late;
        is('短的一次先开始、后写完：不盖掉中间那次整的', full.ok && r.ok && on() === '甲 刚写的' && fs.readFileSync(file, 'utf8') === then && r.out.includes('不盖上去'), r.out + all());
    },
    async '并起来和拆开'() {
        const p = project(); const rules = (r) => p.set((c) => (c.overview.rules = r));
        const go = (id, who = '乙') => p.wb('begin', id, '--mark', thing(p, id)?.ask?.mark || '无', '--who', who);
        const fresh = (a, b) => { remove(p.notes); remove(path.join(p.at, 'auto')); say(p, 'a', a); say(p, 'b', b); };
        // 1 begun apart, then made one
        rules({}); fresh([item('x')], [item('y')]); p.wb('refresh'); const m = decided(p, 'y'); p.wb('begin', 'y', '--mark', m, '--who', '甲');
        rules({ same: { 'b:y': 'x' } }); p.wb('refresh'); let r = go('x');
        is('开始以后并成一件：换个编号也不能再开始', !r.ok && /已经开始了|还没定/.test(r.out) && read(p.notes).decisions.some((d) => d.taken && !d.result && d.thing === 'x'), r.out);
        // 2 begun as one, then taken apart
        rules({ same: { 'b:y': 'x' } }); fresh([item('x')], [item('y')]); p.wb('refresh'); p.wb('begin', 'x', '--mark', decided(p, 'x'), '--who', '甲');
        rules({ same: { 'b:y': 'x' }, apart: ['b:y'] }); p.wb('refresh');
        is('开始以后拆开：先不拆，写明为什么', !view(p).things.some((t) => t.id === 'b-y') && read(path.join(p.at, 'auto/now.json')).problems.some((x) => x.includes('先不算')));
        r = p.wb('end', 'x', '--result', '好'); p.wb('refresh'); is('写了结果，再拆就拆开了', r.ok && view(p).things.some((t) => t.id === 'b-y'), r.out);
        // 3 begun as one, the line in the settings simply taken out
        rules({ same: { 'b:y': 'x' } }); fresh([item('x')], [item('y')]); p.wb('refresh'); p.wb('begin', 'x', '--mark', decided(p, 'x'), '--who', '甲'); rules({}); p.wb('refresh');
        is('开始以后把「并成一件」那行删了：也绕不过去', !view(p).things.some((t) => t.id === 'y') || !go('y').ok && thing(p, 'y').ask === undefined);
        // 4 an id that another source still uses is not moved from under it
        rules({ same: { 'b:x': 'z' } }); fresh([item('x'), item('z')], [item('x')]); write(p.notes, { notes: [note('aaaa1111', { thing: 'x', addr: '总览/x · 事 x' })] }); p.wb('refresh');
        is('别的来源还在用的编号：批注不搬走', read(p.notes).notes[0].thing === 'x');
        // 5 a new name
        rules({}); fresh([item('old')], []); p.wb('refresh'); p.wb('begin', 'old', '--mark', decided(p, 'old'), '--who', '甲'); say(p, 'a', [item('new')]); rules({ renamed: { old: 'new' } }); p.wb('refresh'); r = go('new');
        is('改了编号：新编号上也不能再开始', !r.ok && r.out.includes('已经开始了'), r.out);
    },
    async '别人在做的'() {
        const p = project(); const passing = (on, rules = {}) => p.set((c) => { c.overview.rules = rules; c.overview.sources = c.overview.sources.map((x) => (x.id === 'b' ? { ...x, passing: on || undefined } : x)); });
        const hers = (more) => ({ id: 'e-1', title: '她写的名字', lane: 'doing', crew: [{ who: '甲', now: '第二段' }], ...more }), held = { id: 'x', title: '工作台', lane: 'hold', stuck: '在等：甲做完' };
        passing(true, { same: { 'b:e-1': 'x' } }); say(p, 'a', [held]); say(p, 'b', [hers()]); p.wb('refresh'); let t = view(p).things;
        is('两个人各有一条的同一件事：只出现一次，按正在做的算，名字用排前面的那份', t.length === 1 && t[0].id === 'x' && t[0].lane === 'doing' && t[0].title === '工作台' && t[0].crew[0].who === '甲' && t[0].crew[0].now === '第二段', JSON.stringify(t));
        is('有人在做的，不再写它在等', t[0].stuck === undefined);
        say(p, 'b', [], { fail: true }); p.wb('refresh'); t = view(p).things;
        is('那个人的读不到：还在「在做」，写明是几点读到的，不掉回「在等」', t.length === 1 && t[0].lane === 'doing' && t[0].stuck === undefined && t[0].old?.[0].what.includes('谁在做'), JSON.stringify(t));
        say(p, 'b', []); p.wb('refresh'); t = view(p).things;
        is('那个人不在做了、不再列：回到原来的「在等」，不留「来源里没有了」', t.length === 1 && t[0].lane === 'hold' && t[0].stuck === held.stuck && !t[0].crew && !t[0].gone, JSON.stringify(t));
        // begun under one name holds under the other, whichever list it came from
        passing(true); remove(p.notes); remove(path.join(p.at, 'auto')); say(p, 'a', [item('x')]); say(p, 'b', [hers()]); p.wb('refresh'); p.wb('begin', 'x', '--mark', decided(p, 'x'), '--who', '乙');
        passing(true, { same: { 'b:e-1': 'x' } }); p.wb('refresh'); const again = p.wb('begin', 'x', '--mark', thing(p, 'x').ask.mark, '--who', '丙');
        is('开始以后才并进来：还是不能再开始一次', !again.ok && view(p).things.length === 1 && read(p.notes).decisions.filter((d) => d.taken).length === 1, again.out);
        // alone on the list
        passing(true); remove(p.notes); remove(path.join(p.at, 'auto')); say(p, 'a', [held]); say(p, 'b', ['1', '2', '3', '4', '5'].map((n) => hers({ id: `e-${n}` }))); p.wb('refresh'); const five = view(p).things.length; say(p, 'b', [hers()]); p.wb('refresh');
        is('手上的事从 5 件变成 1 件：照新的，不当成没读全；不在做的不留在「在做」', five === 6 && view(p).things.filter((x) => x.lane === 'doing').map((x) => x.id).join() === 'e-1' && view(p).sources[1].ok, JSON.stringify(view(p).things));
        write(p.notes, { notes: [note('aaaa1111', { thing: 'e-1', addr: '总览/e-1 · 她写的名字' })] }); say(p, 'b', []); p.wb('refresh');
        t = thing(p, 'e-1'); is('不在做的那件上还有没处理的批注：留着，写「不在做了」，不算做完', t?.lane === 'doing' && t.left && !!t.gone && !t.crew, JSON.stringify(t));
        say(p, 'b', [], { fail: true }); p.wb('refresh'); is('接着又读不到：说法不变', thing(p, 'e-1')?.left === true);
        say(p, 'a', [held, { id: 'e-1', title: '她写的名字', lane: 'hold', stuck: '在等：乙' }]); say(p, 'b', []); p.wb('refresh'); t = thing(p, 'e-1');
        is('看得出转到哪一栏：跟过去，批注还在它上面', t.lane === 'hold' && !t.left && !t.gone && read(p.notes).notes[0].thing === 'e-1' && read(p.notes).notes[0].state === 'open', JSON.stringify(t)); say(p, 'a', [held]);
        remove(p.notes); say(p, 'b', [hers()]); p.wb('refresh'); say(p, 'b', [], { fail: true }); p.wb('refresh'); t = thing(p, 'e-1');
        is('一个人的读不到：留着上次的，写明是几点的；别人的照常', t.lane === 'doing' && t.old?.[0].what.includes('谁在做') && !thing(p, 'x').old && view(p).sources[0].ok && !view(p).sources[1].ok, JSON.stringify(t));
        remove(path.join(p.at, 'auto/sources/b.json')); p.wb('refresh'); p.wb('refresh'); t = thing(p, 'e-1');
        is('读不到，上次的缓存也没了：不拿掉，写明读不到', t?.lane === 'doing' && !t.gone && t.old?.[0].source === view(p).sources[1].name && !!t.old[0].at, JSON.stringify(t));
        // whose word counts for the lane: a = what the main list says, b = who works on it; each read now or not
        const lane = (mine, aFails, bFails) => { remove(p.notes); remove(path.join(p.at, 'auto')); passing(true, { same: { 'b:e-1': 'x' } }); say(p, 'a', [{ ...item('x'), ...mine }]); say(p, 'b', [hers()]); p.wb('refresh'); if (aFails) say(p, 'a', [], { fail: true }); if (bFails) say(p, 'b', [], { fail: true }); p.wb('refresh'); return thing(p, 'x'); };
        const plain = (l) => ({ lane: l, ask: undefined, when: new Date().toISOString() });
        t = lane(plain('done'), false, true); is('别人说做完了、他的读不到：算做完，不写他在做', t.lane === 'done' && !t.crew, JSON.stringify(t));
        t = lane(plain('done')); is('别人说做完了、这次真读到他还在做：算在做', t.lane === 'doing', JSON.stringify(t));
        t = lane({}, true, true); is('全都读不到：上次「等你定」的还在「等你定」，写明是旧的', t.lane === 'you' && !!t.ask.old, JSON.stringify(t));
        t = lane(plain('bad'), true, true); is('全都读不到：上次「出问题」的还在「出问题」', t.lane === 'bad', JSON.stringify(t));
        t = lane({}, true, false); is('只有主要那份读不到、他的读到了：「等你定」不变成「在做」', t.lane === 'you' && !!t.ask.old, JSON.stringify(t));
        t = lane({}); is('两边都读到、一边写等你定、他还在做：留在「等你定」', t.lane === 'you' && !t.ask.old, JSON.stringify(t));
        // a choice is not undone by somebody finishing their part
        passing(true, { same: { 'b:e-1': 'x' } }); say(p, 'a', [{ ...item('x'), about: undefined, means: undefined, line: undefined }]); say(p, 'b', [hers({ about: ['y'], means: '她的标准', line: '她的说明' })]); p.wb('refresh'); decided(p, 'x'); say(p, 'b', []); p.wb('refresh');
        is('点过「可以」以后他不在做了：点过的还算数', !thing(p, 'x').means && !thing(p, 'x').about && !read(p.notes).decisions.at(-1).void, JSON.stringify([thing(p, 'x'), read(p.notes).decisions]));
        // which things it covers, not the order a source happens to give them in, is what a choice was made on
        say(p, 'a', [{ ...item('x'), about: ['p-2', 'p-1', 'p-3'] }]); p.wb('refresh'); const [one, given] = [thing(p, 'x').ask.mark, thing(p, 'x').about]; say(p, 'a', [{ ...item('x'), about: ['p-3', 'p-2', 'p-1'] }]); p.wb('refresh');
        is('管着的几件只换了先后：点过的还算数，页面照来源的先后列', given.join() === 'p-2,p-1,p-3' && thing(p, 'x').about.join() === 'p-3,p-2,p-1' && thing(p, 'x').ask.mark === one, JSON.stringify([given, thing(p, 'x').about]));
        say(p, 'a', [{ ...item('x'), about: ['p-3', 'p-2'] }]); p.wb('refresh'); is('管着的少了一件：要重新点', thing(p, 'x').ask.mark !== one);
        write(path.join(p.root, 'b.json'), ''); p.set((c) => (c.overview.sources[1].command = `node -e "console.log(JSON.stringify({items:[],unsure:['甲 7 号「某事」']}))"`)); const told = p.wb('refresh');
        is('分不清是哪个项目的：不列，刷新时说出来', told.out.includes('甲 7 号「某事」') && !thing(p, 'e-7'), told.out);
    },
    async '开始和结果'() {
        const p = project(); say(p, 'a', [item('x')]); p.wb('refresh'); const mark = decided(p, 'x');
        const cli = path.join(p.assets, 'workbench/wb.mjs');
        const go = (who) => new Promise((ok) => { const c = spawn(process.execPath, [cli, 'begin', 'x', '--mark', mark, '--who', who], { cwd: p.root, env: p.env, stdio: 'ignore' }); c.on('close', ok); });
        const codes = await Promise.all(['甲', '乙', '丙', '丁'].map(go));
        is('四个 agent 同时开始同一件：只有一个成', codes.filter((c) => c === 0).length === 1, codes.join());
        say(p, 'a', [item('x', { title: '换了说法' })]); p.wb('refresh');
        is('开始以后内容变了、没有结果：仍然拦住', !p.wb('begin', 'x', '--mark', thing(p, 'x').ask?.mark || '无', '--who', '戊').ok);
        await opened(p); await until(async () => !JSON.parse((await call('/api/boot')).body).refreshing); const press = await put('/api/decide', { thing: 'x', choice: 'yes', mark: thing(p, 'x').ask.mark });
        is('页面上也不能改正在做的事', press.code === 409, press.body); await shut(p);
        // from a snapshot: what was pressed there against what has happened since
        const one = (id, tag) => `1. [总览/x · 事 x · ${tag}]（编号 ${id}）\n${tag}\n`;
        const snap = (q) => { q.wb('overview', '--file'); return fs.readdirSync(path.join(q.library, 'snapshots')).filter((f) => f.endsWith('.json')).sort().at(-1).slice(0, 13); };
        const stamp = (ms) => (Date.now() + ms).toString(36);
        const q = project(); say(q, 'a', [item('x')]); q.wb('refresh'); const code = snap(q); const paste = (id) => (write(path.join(q.root, 'p.txt'), `批注｜检查（总览快照 ${code}）\n\n${one(id, '可以')}`), q.wb('take', 'p.txt'));
        { const words = (t) => `1. [总览/x · 事 x]（编号 ${stampId}）\n${t}\n`; const stampId = `${stamp(-90e3)}cc`; const send = (t) => (write(path.join(q.root, 'w.txt'), `批注｜检查（总览快照 ${code}）\n\n${words(t)}`), q.wb('take', 'w.txt')); send('原来的话');
            const v = read(q.notes); const mine = v.notes.find((n) => n.note === '原来的话'); mine.state = 'deleted'; mine.deleted = new Date().toISOString(); write(q.notes, v); const as = () => read(q.notes).notes.find((n) => n.id === mine.id);
            send('原来的话'); const still = as().state; const w = send('改过的话'); is('工作台里删掉的批注，快照里又改过字：收回来看得到；没改过的不复活', still === 'deleted' && as().state === 'open' && as().note === '改过的话' && !as().deleted, still + JSON.stringify(as()) + w.out); }
        const early = `${stamp(-60e3)}aa`; decided(q, 'x'); { const v = read(q.notes); v.decisions[0].withdrawn = new Date().toISOString(); write(q.notes, v); }
        paste(early); is('快照里先点的，后来在工作台撤回了：以撤回为准', !q.wb('begin', 'x', '--mark', thing(q, 'x').ask.mark, '--who', '甲').ok);
        paste(`${stamp(60e3)}bb`); is('撤回以后又在快照里点的：算数，只收一次', (paste(`${stamp(60e3)}bb`), read(q.notes).decisions.filter((d) => !d.void && !d.withdrawn).length === 1) && q.wb('begin', 'x', '--mark', thing(q, 'x').ask.mark, '--who', '甲').ok);
    },
    // A clip is recorded over and over under one name. What a card holds of it has to stay as it was when it was taken in.
    async '短片收进来是自己的一份'() {
        const p = project(); const clip = path.join(p.root, '录像.webm'); const list = path.join(p.library, 'index.json');
        const at = (id) => path.join(p.library, 'originals', id.slice(0, 2), id); const held = (id) => fs.readFileSync(at(id), 'utf8');
        const take = () => { const r = p.wb('keep', clip); return /[0-9a-f]{16}\.webm/.exec(r.out)?.[0] || r.out; };
        const again = (text) => fs.writeFileSync(clip, text); // into the same file, as a recorder does
        write(clip, '第一次录的'); const first = take(); again('重新录的，长一点');
        is('同名重录以后，收进来的那一份还是原来的', held(first) === '第一次录的', held(first));
        const second = take(); again('第三次');
        is('重录的再收一次是另一份，两份各是各的', second !== first && held(second) === '重新录的，长一点' && held(first) === '第一次录的', `${first} ${second}`);

        // an older version made a second name for the same file on disk: what is still in one piece is saved, what has changed is said
        const older = (id, from) => { remove(at(id)); fs.linkSync(from, at(id)); const all = read(list); delete all.assets[id].own; write(list, all); };
        const calm = path.join(p.root, '没再录.webm'); write(calm, '只录过一次'); const third = /[0-9a-f]{16}\.webm/.exec(p.wb('keep', calm).out)[0]; older(third, calm);
        older(second, clip); again('第四次，又长了一点');
        p.wb('card', '猫', '--id', 'cat', '--group', '一', '--brief', 'x', '--cover', '图 1.png'); p.wb('add', '猫', 'motion', '--name', '走', '--img', second, '--what', 'x', '--how', 'y', '--who', '甲'); p.wb('add', '猫', 'motion', '--name', '停', '--img', third, '--what', 'x', '--how', 'y', '--who', '甲');
        const look = p.wb('refresh'); fs.writeFileSync(calm, '后来又录了');
        is('旧版本收的，读一次就成了自己的一份', look.ok && held(third) === '只录过一次', look.out);
        const said = p.wb('check').out.split('\n').filter((l) => l.includes('重录'));
        is('以前就被改掉的，核对时说出是哪张卡上的哪一段', said.length === 1 && said[0].includes('猫/motions/0') && said[0].includes('录像.webm'), said.join('\n') || '一句也没说');

        const before = Object.keys(read(list).assets).length; p.set((c) => (c.limitMB = 0.00001)); again('第五次'); const full = p.wb('keep', clip);
        is('素材库到了上限：短片不收，说出来', !full.ok && full.out.includes('上限') && Object.keys(read(list).assets).length === before, full.out);
        { const { keep } = await import(pathToFileURL(path.join(p.assets, 'workbench/lib.mjs')).href); const copy = fs.copyFileSync; fs.copyFileSync = (...a) => { copy(...a); fs.appendFileSync(a[0], '还在录'); };
            let got; try { got = keep(p.library, [{ file: clip }]); } finally { fs.copyFileSync = copy; }
            is('收的时候还在录：不收半截，说录完再收', !got.ids[0] && got.problems[0]?.includes('录完再收') && Object.keys(read(list).assets).length === before, JSON.stringify(got)); }
        is('没有留下拷到一半的', !fs.readdirSync(path.join(p.library, 'originals'), { recursive: true }).some((f) => /half|tmp/.test(f)));
    },
    // Registers and settings are typed by people: one thing written wrong costs that one thing, and the page says which.
    async '登记表和设置写错一处'() {
        const p = project(); const now = path.join(p.at, 'auto/now.json');
        const register = (dir, name, place, ...plays) => write(path.join(p.root, dir, '登记.md'), `# ${name}\n\n工作区：${place}\n\n## 能玩的\n\n| 名字 | 地址 | 一句话 | 封面 |\n|---|---|---|---|\n${plays.map((x) => `| ${x.join(' | ')} |`).join('\n')}\n`);
        register('a', '一线', 'one', ['好的', `http://localhost:${port}/`, 'x', ''], ['坏的', 'http://[', 'x', '']); register('b', '二线', 'two'); fs.appendFileSync(path.join(p.root, 'b/登记.md'), '\n## 做完的东西\n\n| 东西 | 终稿吗 |\n|---|---|\n| 甲物 | 是 |\n| 乙物 | 是 |\n');
        const both = ['a/登记.md', 'b/登记.md'];
        const base = (c) => { c.lines = { registers: both, shared: { name: '共用', places: ['bots/'] } }; c.work = { people: [{ who: '甲', place: 'one-1', state: 'working' }, { who: '乙', place: 'bots/x', state: 'working' }] }; delete c.demos; };
        const look = (change) => { p.set((c) => { base(c); change(c); }); remove(now); const r = p.wb('refresh'); const seen = fs.existsSync(now) ? read(now) : {}; return { ...r, lines: (seen.lines || []).map((l) => l.name).join(), on: (seen.team || []).map((t) => `${t.who}${t.line}`).join(), wrong: seen.problems || [], plays: seen.lines?.[0]?.plays || [] }; };
        const all = (x) => x.ok && x.lines === '一线,二线' && x.on === '甲一线,乙共用';
        const right = look(() => {}); is('都写对的时候', all(right), JSON.stringify(right));
        const one = look((c) => (c.lines.registers = 'a/登记.md'));
        is('登记表写成一句话：当成只有这一张', one.ok && one.lines === '一线', JSON.stringify(one));
        const odd = look((c) => (c.lines.registers = [null, both[0], 5, '', both[1]]));
        is('里面有空的、有数字：别的照读，说出来', all(odd) && odd.wrong.some((x) => x.includes('lines.registers')), JSON.stringify(odd));
        is('共用的地方写成一句话：当成只有这一处', all(look((c) => (c.lines.shared.places = 'bots/'))));
        const mixed = look((c) => (c.lines.shared.places = [null, 3, 'bots/'])); is('共用的地方里有空的、有数字：别的照认', all(mixed) && mixed.wrong.some((x) => x.includes('lines.shared.places')), JSON.stringify(mixed));
        for (const [name, change] of [['半成品怎么收', (c) => (c.lines.drafts = null)], ['共用的几处', (c) => (c.lines.shared = null)]]) { const x = look(change); is(`${name}写成空的：页面照样是新的`, x.ok && x.lines === '一线,二线', JSON.stringify(x)); }
        look((c) => (c.lines.nocard = [7, null, '二线/甲物'])); const rows = p.wb('rows'); is('不用填卡的那几样里有数字、有空的：别的照认', rows.ok && rows.out.includes('二线/乙物') && !rows.out.includes('二线/甲物'), rows.out);
        look((c) => (c.lines.nocard = '二线/甲物')); const single = p.wb('rows'); is('不用填卡的写成一句话：当成只有这一样', single.ok && single.out.includes('二线/乙物') && !single.out.includes('二线/甲物'), single.out);

        const bad = look((c) => (c.demos = [{ id: 'old', name: '设置里的', url: 'http://[', cover: '' }]));
        is('坏地址不当成能打开的，说出在哪张登记表', bad.plays.find((x) => x.name === '坏的')?.url === undefined && bad.plays.find((x) => x.name === '好的')?.url && bad.wrong.some((x) => x.includes('坏的') && x.includes('http://[')), JSON.stringify(bad));
        await opened(p); const up = await call('/api/alive'); const told = up.code === 200 ? JSON.parse(up.body) : {};
        is('有一个坏地址，别的照样查得到开没开', up.code === 200 && Object.values(told).filter(Boolean).length === 1 && told.old === false, `${up.code} ${up.body}`);
        // what still stops a whole look is said on the page, which goes on showing what was read before
        const state = async () => JSON.parse((await call('/api/rev')).body).failed; const before = await state();
        const card = path.join(p.at, 'cards/坏了.json'); write(card, '{'); await put('/api/refresh', null, 'POST'); const during = await state(); remove(card); await put('/api/refresh', null, 'POST');
        is('整次没读成：页面上说得出来，读成了就不再说', !before && during?.includes('坏了.json') && !(await state()), `${before} ${during}`);
        await shut(p);
    },
    // The same name may stand alone after one command and take a word after another. The manual says which it is; so must the commands.
    async '开关和后面带内容的'() {
        const p = project(); p.wb('card', '猫', '--id', 'cat', '--brief', '一句');
        const r = p.wb('add', '猫', 'record', '--name', '验收', '--file', 'report.md', '--who', '甲', '--result', '过'); const [one] = read(path.join(p.at, 'cards/cat.json')).records || [];
        is('add record --file 文档：文档收进来，后面的几项也没丢', r.ok && /^[0-9a-f]{16}\.md$/.test(one?.doc || '') && fs.existsSync(path.join(p.library, 'originals', one.doc.slice(0, 2), one.doc)) && one.who === '甲' && one.result === '过', r.out);
        const usage = p.wb('help').out.split('\n').flatMap((l) => { const [, what, name] = /^  (([a-z-]+) .*?)(?:\s{2,}[^-\s].*)?$/.exec(l) || []; return [...(what || '').matchAll(/--([a-z-]+)(?= [^-\s\]]|)( [^-\s\]])?/g)].map((m) => ({ name, opt: m[1], word: !!m[2] })); });
        const alone = new Set(usage.filter((u) => !u.word).map((u) => u.opt)); const shared = usage.filter((u) => alone.has(u.opt));
        const odd = shared.filter((u) => p.wb(u.name, '--data', '没有这个目录', `--${u.opt}`).out.includes('后面少了内容') !== u.word);
        is('说明里不带内容的开关和同名的，每个命令都照说明里那样认', alone.size > 5 && shared.some((u) => u.word) && !odd.length, JSON.stringify([shared, odd]));
        const no = [['没有的命令'], ['--data', p.at, 'clean']].map((words) => p.wb(...words)); is('命令打错了：说没有这个命令、有哪些，不是一串程序报错', no.every((r) => !r.ok && /^没有「.+」这个命令/.test(r.out) && r.out.includes('wb') && !/^\s+at /m.test(r.out)), no.map((r) => r.out.slice(0, 300)).join('\n'));
    },
    // What failed its check and is put off to the next period waits for that, not for another check in this one.
    async '卡在哪'() {
        const p = project(); const table = (...rows) => write(path.join(p.root, 'table.md'), `# 表\n\n## 验收\n\n| 编号 | 现在 | 等 |\n|---|---|---|\n${rows.map((x) => `| ${x.join(' | ')} |`).join('\n')}\n`);
        write(path.join(p.root, 'meeting.md'), '# 会议\n\n### A-1 大奖\n\n原话\n\n### A-2 按钮\n\n原话\n\n### A-3 天空\n\n原话\n');
        write(path.join(p.root, 'found.md'), '| 编号 | 结果 |\n|---|---|\n| A-1 | 不过 |\n| A-2 | 不过 |\n| A-3 | 过 |\n');
        const set = (holds) => p.set((c) => Object.assign(c.rounds[0], { tables: [{ file: 'table.md', heading: '## 验收', columns: { id: 0, now: 1, waits: 2 } }], holds })); set(['下一期']); p.wb('verdict', 'r1', 'found.md', '--name', '复验');
        const stuck = (...rows) => { table(...rows, ['A-3', '自测过', '—']); const r = p.wb('refresh'); const at = read(path.join(p.at, 'auto/rounds.json'))[0].progress?.stuck; return r.ok ? at : r.out; };
        const later = ['A-1', '接进游戏了，没达标', '下一期重做']; let got = stuck(later, ['A-2', '接进游戏了', '—']);
        is('放到下一期的只写在等下一期；还在这一期的照旧写等复验', got === 'A-1「大奖」 在等下一期；A-2「按钮」 上次没过验收，等复验', got);
        got = stuck(later, ['A-2', '接进游戏了', '下一期一起改']); is('没过的都放到下一期了：不再提复验', got === 'A-1「大奖」、A-2「按钮」 在等下一期', got);
        set(undefined); got = stuck(later, ['A-2', '接进游戏了', '—']); is('配置里没列大家在等什么：那一条自己写了等下一期，也照它写的说', got === 'A-1「大奖」 在等下一期；A-2「按钮」 上次没过验收，等复验', got);
        set(['新盘面']); got = stuck(['A-1', '接进游戏了', '新盘面'], ['A-2', '接进游戏了', '—']); is('等的是这一期里的东西：没过验收照旧写出来', got === 'A-1「大奖」 在等新盘面；A-1「大奖」、A-2「按钮」 上次没过验收，等复验', got);
        // the same words can mean the next check or the next build, and those belong to this period
        set(undefined); const says = (waits) => stuck(['A-1', '接进游戏了', waits], ['A-2', '接进游戏了', '—']); const both = 'A-1「大奖」、A-2「按钮」 上次没过验收，等复验';
        for (const waits of ['以下版本确认后再验', '等下一版构建出来复验', '等下一轮复验']) { got = says(waits); is(`「${waits}」还是这一期的：照旧写等复验`, got === both, got); }
        for (const [waits, name] of [['下轮重做', '下轮'], ['放到下版', '下版'], ['下一版再改', '下一版'], ['下期一起改', '下期'], ['下一期重做，做完再验', '下一期']]) { got = says(waits); is(`「${waits}」是放下了：不写等复验`, got === `A-1「大奖」 在等${name}；A-2「按钮」 上次没过验收，等复验`, got); }
        p.wb('card', '猫', '--id', 'cat', '--brief', '一句', '--notes', 'A-1,A-2'); stuck(later, ['A-2', '接进游戏了', '—']); const kinds = read(path.join(p.at, 'auto/standing.json')).cat.known.map((k) => `${k.note} ${k.when}`).join();
        is('卡片上也一样：放到下一期的写放到下一期，还在这一期的写正在改', kinds === 'A-2 now,A-1 next', kinds);
    },
    // A document that was not kept is worth nothing, however well the line that names it reads.
    async '文档收不下就整条不写'() {
        const p = project(); p.wb('card', '猫', '--id', 'cat', '--brief', '一句'); const file = (n, v) => (write(path.join(p.root, n), v), n); const assets = () => Object.values(read(path.join(p.library, 'index.json')).assets).map((a) => a.name);
        const records = () => read(path.join(p.at, 'cards/cat.json')).records || []; const verdicts = () => read(p.config).rounds[0].verdicts || []; const add = (name, f) => p.wb('add', '猫', 'record', '--name', name, '--file', f, '--result', '过');
        p.wb('keep', 'report.md'); p.set((c) => (c.limitMB = 1)); const big = file('大文档.md', `| A-1 | 过 |\n${'字'.repeat(7e5)}`);
        let r = add('总验收', big); is('素材库到上限：记录不写，退出码不是 0，说文档没收、怎么办', !r.ok && !records().length && r.out.includes('文档没收') && r.out.includes('limitMB') && !/预览|记下了/.test(r.out), r.out);
        r = p.wb('verdict', 'r1', big, '--name', '总验收'); is('收验收报告也一样', !r.ok && !verdicts().length && r.out.includes('文档没收') && !r.out.includes('收好了'), r.out);
        is('素材库里也没留下它的一行', !assets().includes('大文档.md'), assets().join());
        const picture = path.join(p.root, '大图.png'); fs.writeFileSync(picture, Buffer.concat([PNG, Buffer.alloc(2e6)])); r = p.wb('add', '猫', 'version', '--name', '一', '--change', '一', '--why', '一', '--by', '一', '--img', picture); is('图照旧：只留预览，记录照写', r.ok && r.out.includes('只留预览') && read(path.join(p.at, 'cards/cat.json')).versions?.length === 1, r.out);
        r = add('小的', 'report.md'); is('放得下的照收', r.ok && records().length === 1, r.out);
        p.set((c) => (c.limitMB = 2048)); r = add('总验收', big); const doc = records()[1]?.doc || ''; is('调大上限再收一次：文档在', r.ok && fs.existsSync(path.join(p.library, 'originals', doc.slice(0, 2), doc)), r.out);
        // what only looks like a number, and one that is there
        const none = '0123456789abcdef.md'; r = add('写错编号', none); is('写了一个素材库里没有的编号：不记，说没有', !r.ok && records().length === 2 && r.out.includes(none), r.out);
        r = p.wb('card', '猫', '--cover', '0123456789abcdef.png'); is('封面写了没有的编号，也不记', !r.ok && !read(path.join(p.at, 'cards/cat.json')).cover, r.out);
        r = add('写对编号', doc); is('有的编号照用', r.ok && records()[2]?.doc === doc, r.out);
        file(none, '# 名字正好像编号的文件'); r = add('同名的文件', none); is('真有一个这样名字的文件：收它', r.ok && records()[3]?.doc !== none && /^[0-9a-f]{16}\.md$/.test(records()[3]?.doc || ''), r.out);
        // the look for addresses and keys goes over all of it, and holds the library meanwhile
        const t = Date.now(); r = p.wb('keep', file('长串.md', 'a1'.repeat(8e4))); const took = Date.now() - t; is('很长、不断开的一串字：不会查上半天', r.ok && took < 6e3, `${took} 毫秒 ${r.out}`);
        const mail = ['某人', '.x'].join('a@b-c'); is('邮箱照样拦得住，前面贴着一长串也一样', [mail, mail.replace('a@', `${'a1'.repeat(900)}@`)].every((x, i) => !p.wb('keep', file(`信${i}.md`, `写给 ${x}yz 的`)).ok), mail);
    },
    // 没过 is what the page itself says, so it is what people write; and a row that cannot be read is named, never passed over.
    async '验收写的是没过'() {
        const p = project(); const rows = [['A-1', '没过', '字太小'], ['A-2', '**没过**'], ['A-3', '没通过'], ['A-4', '❌ 没过'], ['A-5', '~~过~~ 没过'], ['A-6', '过不了'], ['A-7', '未过'], ['A-8', '不过'], ['A-9', '过'], ['A-10', '✅ 通过'], ['A-11', '没法判'], ['A-12', '部分过']];
        write(path.join(p.root, 'meeting.md'), `# 会议\n\n${rows.map(([id]) => `### ${id} 第几条\n\n原话\n`).join('\n')}`);
        write(path.join(p.root, 'found.md'), `| 编号 | 结果 | 说明 |\n|---|---|---|\n${rows.map((x) => `| ${x.join(' | ')} |`).join('\n')}\n`);
        const r = p.wb('verdict', 'r1', 'found.md', '--name', '验收'); p.wb('card', '猫', '--id', 'cat', '--brief', '一句', '--notes', 'A-1'); p.wb('refresh');
        const [round] = read(path.join(p.at, 'auto/rounds.json')); const of = (pass) => round.items.filter((i) => i.check?.pass === pass).map((i) => i.id).join();
        is('没过、没通过、过不了、前面带记号的、划掉重写的，都收成没过', of(false) === 'A-1,A-2,A-3,A-4,A-5,A-6,A-7,A-8', of(false));
        is('过和通过收成过', of(true) === 'A-9,A-10', of(true));
        is('认不出的不算，当场说是哪几条、写的什么', !round.items.some((i) => /^A-1[12]$/.test(i.id) && i.check) && r.out.includes('A-11「没法判」') && r.out.includes('A-12「部分过」') && !r.out.includes('A-1「'), r.out);
        is('收完说过了几条、没过几条', /过 2，没过 8/.test(r.out), r.out);
        is('没过的条目没写做到哪：按进了游戏算，不说没开始', round.items[0].state === '接进游戏了' && round.items[10].state === '没开始', JSON.stringify(round.items.map((i) => i.state)));
        is('没过的原因上了那张卡', read(path.join(p.at, 'auto/standing.json')).cat.known.some((k) => k.text === '字太小' && k.when === 'now'), JSON.stringify(read(path.join(p.at, 'auto/standing.json')).cat));
        write(path.join(p.root, 'none.md'), '| 编号 | 结果 |\n|---|---|\n| A-1 | 没法判 |\n'); const none = p.wb('verdict', 'r1', 'none.md', '--name', '又一份');
        is('一条都认不出：不收，说看到的是什么', !none.ok && none.out.includes('没过') && none.out.includes('A-1「没法判」') && read(p.config).rounds[0].verdicts.length === 1, none.out);
    },
    // Two lines of work made from the same meeting have the same numbers. What a check found of one says nothing of the other.
    async '两条线同一套编号'() {
        const p = project({ git: true }); p.set((c) => { c.repos = ['甲版', '乙版', '丙版'].map((name) => ({ name, path: '.' })); });
        write(path.join(p.root, 'meeting.md'), '# 会议\n\n### A-1 按钮\n\n原话\n\n### A-2 天空\n\n原话\n'); const at = (r) => read(p.config).rounds[r]?.verdicts?.map((v) => v.name).join() || '';
        const report = (name, one, two) => write(path.join(p.root, `${name}.md`), `| 编号 | 结果 | 说明 |\n|---|---|---|\n| A-1 | ${one} |\n| A-2 | ${two} |\n`); report('甲一', '过 | ', '没过 | 天空太暗'); report('乙一', '没过 | 按钮太小', '过 | '); report('乙二', '过 | ', '过 | ');
        const take = (name, day, ...more) => p.wb('verdict', 'r1', `${name}.md`, '--name', name, '--when', `2026-01-0${day} 10:00`, ...more);
        for (const [name, id, line] of [['猫', 'cat', '甲版'], ['狗', 'dog', '乙版'], ['鸟', 'bird', '丙版']]) p.wb('card', name, '--id', id, '--brief', '一句', '--repo', line, '--notes', 'A-1,A-2');
        const auto = (f) => read(path.join(p.at, `auto/${f}.json`)); const result = (n) => auto('rounds')[n]?.items.map((i) => ({ true: '过', false: '没过' })[i.check?.pass] || '没验').join(); const wrong = (id) => auto('standing')[id].known.map((k) => k.text).join();
        take('甲一', 1); p.wb('refresh'); const first = result(0), much = auto('rounds')[0].progress.percent, bird = wrong('bird');
        const before = fs.readFileSync(p.config, 'utf8'); const asked = take('乙一', 2);
        is('同样编号的又来一份、没写是哪条线：不收，说先前是哪一份、两种情况各怎么写', !asked.ok && ['「甲一」', '--line 甲版', '--line 乙版 或 丙版'].every((x) => asked.out.includes(x)) && fs.readFileSync(p.config, 'utf8') === before, asked.out);
        const wrongName = take('乙一', 2, '--line', '丁版'); is('写了没有的线：不收，说有哪几条', !wrongName.ok && wrongName.out.includes('甲版、乙版、丙版') && fs.readFileSync(p.config, 'utf8') === before, wrongName.out);
        const r = take('乙一', 2, '--line', '乙版'); p.wb('refresh');
        is('写了是哪条线：两条线各算各的，先收的没被盖掉', r.ok && first === '过,没过' && result(0) === first && result(1) === '没过,过' && auto('rounds')[0].progress.percent === much, `${r.out}${[first, result(0), result(1)]}`);
        is('卡片上只出自己那条线没过的；没有单独收过的线照旧看第一条的', wrong('cat') === '天空太暗' && wrong('dog') === '按钮太小' && wrong('bird') === bird, [wrong('cat'), wrong('dog'), wrong('bird'), bird].join('|'));
        const o = await opened(p), boot = JSON.parse(String((await call('/api/boot')).body)), cards = {}; for (const id of ['cat', 'dog', 'bird']) cards[id] = JSON.parse(String((await call(`/api/card/${id}`)).body)); process.kill(o.pid); await until(closed);
        const own = boot.rounds[1]?.id; const [cat, dog, , one, two, now] = drawn({ boot, cards, pages: ['card/cat', 'card/dog', 'card/bird', 'rounds/r1/A-1', `rounds/${own}/A-1`, 'now'] }).pages;
        is('卡片点进去是自己那条线的那一条', cat.hrefs.includes('#/rounds/r1/A-1') && !cat.hrefs.includes(`#/rounds/${own}/A-1`) && dog.hrefs.includes(`#/rounds/${own}/A-1`) && !dog.hrefs.includes('#/rounds/r1/A-1'), JSON.stringify([cat.hrefs, dog.hrefs]));
        is('「迭代」和「现在」上写着是哪条线，相关的卡只列自己的', ['第一期 · 甲版', '第一期 · 乙版'].every((x) => one.text.includes(x) && now.text.includes(x)) && one.hrefs.includes('#/card/cat') && !one.hrefs.includes('#/card/dog') && two.hrefs.includes('#/card/dog') && !two.hrefs.includes('#/card/cat'), now.text.slice(0, 300));
        is('先前写在「第一期」上的批注，位置没变；两条线的位置不一样', one.anchors.includes('迭代/第一期/A-1') && two.anchors.includes('迭代/第一期 · 乙版/A-1') && !two.anchors.includes('迭代/第一期/A-1'), JSON.stringify([one.anchors, two.anchors]));
        take('乙二', 3, '--line', '乙版'); p.wb('refresh'); is('同一条线再验一遍：进它自己那一期，新的算数', read(p.config).rounds.length === 2 && result(1) === '过,过' && result(0) === first, `${read(p.config).rounds.length} ${result(1)}`);
        // as it was written down before a line could be said: both in one round
        p.set((c) => { c.rounds[0].verdicts.push(c.rounds[1].verdicts[0]); c.rounds.length = 1; }); p.wb('refresh'); const mixed = result(0);
        const move = p.wb('verdict', 'r1', '--name', '乙一', '--line', '乙版'); p.wb('refresh');
        is('以前混在一起的照样读得出来，说一声是哪条线的就分开', mixed === '没过,过' && move.ok && at(0) === '甲一' && at(1) === '乙一' && result(0) === first && result(1) === '没过,过', `${mixed} ${move.out} ${at(0)}|${at(1)}`);
        const none = p.wb('verdict', 'r1', '--name', '没有这份', '--line', '乙版'); is('挪一份没有的：说收过哪些，什么也不动', !none.ok && none.out.includes('「甲一」') && none.out.includes('「乙一」') && at(0) === '甲一' && at(1) === '乙一', none.out);
        // written by hand as a round of its own, and nothing says which it was made from
        p.set((c) => { const [a, b] = c.rounds; c.rounds = [{ ...a, repo: '甲版' }, { ...b, id: 'hand', name: '乙版那一期' }]; delete c.rounds[1].of; }); p.wb('refresh');
        is('手写成两期的，也按卡片是哪条线的认', wrong('cat') === '天空太暗' && wrong('dog') === '按钮太小', [wrong('cat'), wrong('dog')].join('|'));
        const q = project(); q.wb('verdict', 'r1', 'report.md', '--name', '一'); const again = q.wb('verdict', 'r1', 'report.md', '--name', '二'); is('只有一条线的项目：照旧，再验一遍不用多写什么', again.ok && read(q.config).rounds[0].verdicts.length === 2 && !again.out.includes('--line'), again.out);
    },
    // Known, and left as it is: a kind of its own. What was written before there was one says so only in its words.
    async '知道，不改'() {
        const p = project(); const HEAD = '| 东西 | 怎么做的 | 代码在哪 | 是不是终稿 | 谁验收的 | 有没有卡 | 已知问题 | 图 |\n|---|---|---|---|---|---|---|---|';
        p.wb('card', '猫', '--id', 'cat', '--brief', '一句'); const r = p.wb('known', '猫', '--text', '尾巴比样片短', '--when', 'leave'); p.wb('known', '猫', '--text', '眨眼太快', '--when', 'plan');
        const card = () => read(path.join(p.at, 'cards/cat.json')).known; const standing = (id) => read(path.join(p.at, 'auto/standing.json'))[id].known;
        is('能写「知道，不改」，列出来也这么说', r.ok && p.wb('known', '猫').out.includes('[知道，不改] 尾巴比样片短') && p.wb('known', '猫').out.includes('[打算改] 眨眼太快'), r.out + p.wb('known', '猫').out);
        p.wb('refresh'); is('存的写法旧版页面也认得：它照旧画，不会整张卡打不开', card()?.length === 2 && [...card(), ...standing('cat')].every((k) => ['now', 'plan', 'check', 'next'].includes(k.when)), JSON.stringify([card(), standing('cat')]));
        const no = p.wb('known', '猫', '--text', '一', '--when', '随便'); is('写错的时候，五种都列出来', !no.ok && ['now', 'plan', 'check', 'next', 'leave'].every((k) => no.out.includes(k)), no.out);
        const odd = p.wb('known', '猫', '--text', '毛边留着不改', '--when', 'plan'); is('写着不改、又说打算改：当场说页面上会显示成什么', odd.ok && odd.out.includes('「知道，不改」'), odd.out);
        // what words mean it, and what words only sound like it
        const words = {
            leave: ['字比别的牌素，是故意的，让贵的牌先被看见', '有人会以为画错：是有意的。', '再压画面就弱了，留着不改', '左右不一样是有意这样画的', '用户定了不改', '尾巴短一点。不改了', '不用改'],
            next: ['会闪。这一期不改，正式上线前必须压到 3 次以内', '宽屏还有 5 到 5.5 次，这一轮不再动', '碎壳淡得太早；火纹没了。这一版不改', '这次不改，给别人玩之前必须先改', '先不改', '留着不改，下一期要重做'],
            plan: ['文件没下到，会停在那里不动：比如船那份', '停着不动时，箱子看着比猫还贵', '改不改等你定', '这一版不改字体，只改颜色', '换了语言，标题不改', '不是故意的', '看不出是故意的', '字素是故意的；按钮点不动', '按钮点不动。字素，是故意的', '颜色留着不改，字要改大', '转到一半停住，这次不动', '图标下一轮才换']
        };
        const all = Object.entries(words).flatMap(([kind, list]) => list.map((text) => [kind, text])); write(path.join(p.at, 'cards/words.json'), { id: 'words', name: '话', group: '一', brief: '一', known: all.map(([, text]) => ({ text, when: 'plan', since: '2026-01-01' })) });
        p.wb('refresh'); const kinds = new Map(standing('words').map((k) => [k.text, k.leave ? 'leave' : k.when])); const off = all.filter(([kind, text]) => kinds.get(text) !== kind);
        is(`以前只能写成打算改的 ${all.length} 句：写明不改的认出来，听着像的不算`, all.length > 20 && !off.length, off.map(([kind, text]) => `${text} → ${kinds.get(text)}，该是 ${kind}`).join('\n'));
        write(path.join(p.root, 'line/登记.md'), `# 一号线\n\n## 做完的东西\n\n${HEAD}\n| 狗 | 画的 | \`a.js\` | 是 | 甲 | 没有 | 耳朵不一样高，是有意的 | |\n| 船 | 画的 | \`b.js\` | 是 | 甲 | 没有 | 会停在那里不动 | |\n`); p.set((c) => (c.lines = { registers: ['line/登记.md'] }));
        p.wb('card', '狗', '--id', 'dog', '--row', '一号线/狗'); p.wb('card', '船', '--id', 'boat', '--row', '一号线/船'); p.wb('refresh');
        const o = await opened(p), boot = JSON.parse(String((await call('/api/boot')).body)), cards = {}; for (const id of ['cat', 'dog', 'boat']) cards[id] = JSON.parse(String((await call(`/api/card/${id}`)).body)); process.kill(o.pid); await until(closed);
        const [cat, dog, boat, assets] = drawn({ boot, cards, pages: ['card/cat', 'card/dog', 'card/boat', 'assets'] }).pages.map((x) => x.wrong || x.text);
        is('卡片页上：不改的写着「知道，不改」，要改的照旧', cat.includes('知道，不改尾巴比样片短') && cat.includes('打算改眨眼太快'), cat.slice(0, 400));
        is('照登记表开的卡：那一格写着是有意的，不说打算改；别的照旧', dog.includes('知道，不改耳朵不一样高') && !dog.includes('打算改') && boat.includes('打算改会停在那里不动'), `${dog.slice(0, 300)}\n${boat.slice(0, 300)}`);
        is('卡片墙上分得出有几处不改', assets.includes('已知 3 处问题，其中 2 处不改') && assets.includes('已知 1 处问题，都不改'), assets.slice(0, 600));
    },
    // Progress that is kept somewhere else already: the overview and 「现在」 read it from there, and nobody writes a register.
    async '不建登记表，从别处读'() {
        const p = project();
        const far = [item('t-1', { title: '选哪个' }), item('t-2', { title: '登录页', lane: 'doing', ask: undefined, crew: [{ who: '甲', now: '在写测试' }] }), item('t-3', { title: '付款页', lane: 'hold', ask: undefined, who: '乙', stuck: '等接口' }), item('t-4', { title: '首页', lane: 'done', ask: undefined, who: '甲', line: '是终稿', when: new Date().toISOString() })];
        say(p, 'a', far);
        const folder = path.join(p.root, '甲的地方'); fs.mkdirSync(path.join(folder, '.meta/wip'), { recursive: true }); fs.writeFileSync(path.join(folder, '.meta/wip/半成品.webm'), '片'.repeat(2000));
        write(path.join(p.root, 'team.mjs'), `console.log(JSON.stringify([{who:'甲',place:'one',folder:${JSON.stringify(folder)},state:'working',note:{text:'在做：登录页。下一步：付款页',at:Date.now()}},{who:'乙',place:'two',state:'waiting',items:[{title:'付款页',state:'waiting',note:'等接口'}]}]))`);
        p.set((c) => { delete c.lines; c.work = { command: 'node team.mjs' }; c.pages = ['overview', 'now', 'cards']; });
        const r = p.wb('refresh'); const seen = view(p).things;
        is('那边有几件，总览就列几件，栏也对', r.ok && far.every((x) => seen.find((t) => t.id === x.id)?.lane === x.lane) && seen.length === far.length, `${r.out} ${seen.map((t) => t.id + t.lane)}`);
        await opened(p); await until(async () => !JSON.parse((await call('/api/boot')).body).refreshing);
        const at = path.join(p.root, 'job.json'); write(at, { from: `http://localhost:${port}`, parts: false, pages: ['overview', 'now'] });
        const got = JSON.parse(spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'page.mjs'), path.join(p.assets, 'workbench'), at], { encoding: 'utf8', env, maxBuffer: 2 ** 26 }).stdout || '{}'); await shut(p);
        const [all = '', now = ''] = (got.pages || []).map((x) => x.text);
        is('总览写着谁在做、做到哪、在等什么', ['登录页', '在写测试', '付款页', '等接口', '首页'].every((x) => all.includes(x)), all);
        is('「现在」页人都在，不说谁没登记', ['甲', '在做：登录页', '乙', '等接口'].every((x) => now.includes(x)) && !now.includes('没登记'), now);
        is('各人工作区里的半成品照样收', Object.values(read(path.join(p.at, 'auto/films.json'))).some((f) => f.endsWith('半成品.webm')));
        const [rows, check] = [p.wb('rows'), p.wb('check')];
        is('没有登记表不算出错', rows.ok && rows.out.includes('没有登记表') && !check.out.includes('登记表'), rows.out + check.out);
    },
    // A register nobody can read must not pass for one in which everything is done
    async '登记表读不出来'() {
        const p = project(); const at = (f) => path.join(p.root, f); const good = '# 一线\n\n## 做完的东西\n\n| 东西 | 终稿吗 |\n|---|---|\n| 甲物 | 是 |\n'; const FINE = '登记表里做完的东西，都有卡，也都没再变';
        const tell = (...registers) => { p.set((c) => (c.lines = { registers })); const r = p.wb('refresh'); const seen = read(path.join(p.at, 'auto/now.json')); return { ok: r.ok, lines: (seen.lines || []).map((l) => l.name).join(), wrong: (seen.problems || []).join('\n'), rows: p.wb('rows').out, check: p.wb('check') }; };
        for (const [name, body] of [['空文件', ''], ['只有空行和注释', '\n\n<!-- 还没写 -->\n'], ['一个标题也没有的字', '甲物做完了\n'], ['一张图', PNG], ['存成 UTF-16 的', Buffer.from('\ufeff' + good, 'utf16le')]]) {
            write(at('坏/登记.md'), body); const x = tell('坏/登记.md');
            is('登记表是' + name + '：说出是哪一份，不说「都有卡」', x.ok && x.wrong.includes('坏/登记.md') && x.rows.includes('坏/登记.md') && x.rows.includes('一份登记表也没读到') && !x.rows.includes('都有卡') && !x.check.ok && x.check.out.includes('坏/登记.md'), JSON.stringify(x));
        }
        write(at('好/登记.md'), good); write(at('坏/登记.md'), '');
        for (const [where, ...files] of [['后', '好/登记.md', '坏/登记.md'], ['前', '坏/登记.md', '好/登记.md']]) { const both = tell(...files); is(`有一份读不出来，排在${where}面：别的照读，哪几样没有卡照说`, both.lines === '一线' && both.rows.includes('还没有卡：一线/甲物') && both.rows.includes('坏/登记.md'), JSON.stringify(both)); }
        const lost = tell('好/登记.md', '没有/登记.md'); is('有一份找不到：别的照读，说出找不到哪一份', lost.lines === '一线' && [lost.wrong, lost.rows, lost.check.out].every((x) => x.includes('没有/登记.md')) && lost.rows.includes('还没有卡：一线/甲物') && !lost.check.ok, JSON.stringify(lost));
        write(at('坏/登记.md'), Buffer.concat([Buffer.from('# '), Buffer.from([0xd2, 0xbb, 0xcf, 0xdf]), Buffer.from('\n')])); const odd = tell('坏/登记.md'); is('不是存成 UTF-8 的：说出来', odd.wrong.includes('坏/登记.md') && odd.wrong.includes('UTF-8'), JSON.stringify(odd));
        const star = tell('线/*/登记.md'); is('写了 * 却一份也没配上：说一声；还没有人建也可能，check 只提醒', star.wrong.includes('线/*/登记.md') && star.rows.includes('线/*/登记.md') && star.rows.includes('一份登记表也没读到') && !star.rows.includes('都有卡') && star.check.ok && /提醒：照 线\/\*\/登记\.md/.test(star.check.out), JSON.stringify(star));
        p.set((c) => (c.lines = { registers: ['好/登记.md', '线/*/登记.md'] })); const put = p.wb('archive', '第一期'); is('这样也不挡着把做完的挪进存档', put.ok && put.out.includes('线/*/登记.md'), put.out);
        const card = p.wb('card', '甲物', '--id', 'jia', '--brief', 'x', '--row', '一线/甲物'); if (!card.ok) throw new Error(card.out); write(at('坏/登记.md'), '');
        const most = tell('好/登记.md', '坏/登记.md'); is('读到的都有卡、有一份没读到：说的只是读到的', most.rows.includes('读到的登记表里') && !most.rows.includes(FINE) && most.rows.includes('坏/登记.md'), most.rows);
        const right = tell('好/登记.md'); is('都读到了、都有卡：和以前说的一样', right.rows.trim() === FINE && !right.wrong && right.lines === '一线', JSON.stringify(right));
    },
    // What was found lying in a folder is taken in through no link: not one that was there, and not one put there the moment it is read
    async '收的时候换成了链接'() {
        const p = project(); const at = (f) => path.join(p.root, f); const lib = () => (fs.existsSync(path.join(p.library, 'index.json')) ? Object.entries(read(path.join(p.library, 'index.json')).assets) : []); const problems = () => read(path.join(p.at, 'auto/now.json')).problems.join('\n');
        const drawn = (k) => Buffer.concat([PNG, Buffer.alloc(5000, k)]); const idOf = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16); const [ours, theirs] = [drawn(1), drawn(2)]; const kind = WIN ? 'junction' : 'dir';
        const fresh = () => { for (const d of ['半成品', '半成品-原来的', '外面']) remove(at(d)); write(at('半成品/图.png'), ours); write(at('外面/图.png'), theirs); remove(p.library); };
        // the moment the file is opened, its folder's name leads to another one; in the second round it leads back again right after
        write(at('swap.mjs'), `import fs from 'node:fs';import path from 'node:path';
const { dir, away, back } = JSON.parse(process.env.WB_SWAP); let done = false; const same = (f) => typeof f === 'string' && path.resolve(f) === path.join(dir, '图.png');
for (const k of ['openSync', 'readFileSync']) { const was = fs[k]; fs[k] = function (f, ...a) { if (done || !same(f)) return was.call(this, f, ...a); done = true; fs.renameSync(dir, dir + '-原来的'); fs.symlinkSync(away, dir, '${kind}');
    try { return was.call(this, f, ...a); } finally { fs.writeFileSync(dir + '-换过', ''); if (back) { fs.unlinkSync(dir); fs.renameSync(dir + '-原来的', dir); } } }; }`);
        const round = (back, change) => { fresh(); remove(at('半成品-换过')); p.set((c) => { delete c.lines; change(c); }); p.env.WB_SWAP = JSON.stringify({ dir: at('半成品'), away: at('外面'), back }); p.env.NODE_OPTIONS = '--import ' + pathToFileURL(at('swap.mjs')).href; const r = p.wb('refresh', '--quick'); delete p.env.NODE_OPTIONS; return { ...r, tried: fs.existsSync(at('半成品-换过')), in: lib().map(([id]) => id.slice(0, 16)) }; };
        const work = (c) => (c.lines = { registers: ['登记.md'] });
        write(at('登记.md'), '# 一线\n\n## 半成品\n\n- 半成品 | 甲\n'); for (const back of [false, true]) { const r = round(back, work); is(`半成品被收的一瞬间，文件夹换成链接${back ? '、马上又换回来' : ''}：外面的图进不来，说出来`, r.ok && r.tried && !r.in.includes(idOf(theirs)) && problems().includes('没收：'), r.out + r.in); }
        write(at('登记.md'), '# 一线\n\n## 能玩的\n\n| 名字 | 地址 | 一句话 | 封面 |\n|---|---|---|---|\n| 第一版 | 在做 | x | 半成品/图.png |\n'); const c = round(false, work); is('封面也一样', c.ok && c.tried && !c.in.includes(idOf(theirs)) && problems().includes('没收：'), c.out + c.in);
        fresh(); const plain = p.wb('refresh', '--quick'); is('没有人换的时候照收，预览也做得出来', plain.ok && lib().map(([id]) => id.slice(0, 16)).join() === idOf(ours) && fs.existsSync(path.join(p.library, 'previews', idOf(ours).slice(0, 2), idOf(ours) + '.webp')) && !problems(), plain.out + problems());

        // covers through a link that was there all along, and a document by the name of a picture
        fresh(); fs.symlinkSync(at('外面'), at('夹'), kind); let link = true; try { fs.symlinkSync(at('外面/图.png'), at('链接.png'), 'file'); } catch { link = false; console.log('  这台电脑不让建链接文件，那一种没查'); }
        write(at('其实是字.png'), '这是一份文档'); const covers = ['夹/图.png', ...(link ? ['链接.png'] : []), '其实是字.png', '半成品/图.png'];
        write(at('登记.md'), `# 一线\n\n## 能玩的\n\n| 名字 | 地址 | 一句话 | 封面 |\n|---|---|---|---|\n${covers.map((f, i) => `| 第${i} | 在做 | x | ${f} |`).join('\n')}\n`); const r = p.wb('refresh', '--quick'); const plays = read(path.join(p.at, 'auto/now.json')).lines[0].plays;
        is('封面写的是链接，或者在链接进去的文件夹里：不收，说它真正在哪', r.ok && !lib().some(([id]) => id.startsWith(idOf(theirs))) && problems().includes(at('外面')) && problems().includes('夹/图.png') && (!link || problems().includes('链接.png')), problems());
        is('改名成图的文档不收，素材库里也不留一条打不开的记录', problems().includes('其实是字.png') && lib().map(([id]) => id.slice(0, 16)).join() === idOf(ours), JSON.stringify(lib()));
        is('旁边写得对的那张封面照收', plays.map((x) => !!x.cover).join() === [...covers.slice(1).map(() => false), true].join(), JSON.stringify(plays));
        const by = p.wb('keep', '其实是字.png'); is('自己去收也一样', !by.ok && by.out.includes('其实是字.png') && !lib().some(([, a]) => a.name === '其实是字.png'), by.out);

        // a clip is shown from where it lies, so the same goes for the moment it is asked for
        fresh(); write(at('半成品/片.webm'), '里面的'.padEnd(5000, '.')); write(at('外面/片.webm'), '外面的'.padEnd(5000, '.')); write(at('登记.md'), '# 一线\n\n## 半成品\n\n- 半成品 | 甲\n'); p.wb('refresh', '--quick');
        const [[film] = []] = Object.entries(read(path.join(p.at, 'auto/films.json'))); await opened(p); const get = (headers) => call('/live/' + film, { headers }); const [all, piece, twice] = [await get({}), await get({ range: 'bytes=0-8' }), await get({})]; const same = await get({ 'if-none-match': all.head.etag });
        is('没做完的短片从原处放：整段、分段都取得到', all.code === 200 && all.body.toString().startsWith('里面的') && all.body.length === Number(all.head['content-length']) && piece.code === 206 && piece.body.toString() === '里面的' && twice.code === 200 && same.code === 304, [all.code, piece.code, twice.code, same.code].join());
        let free = true; try { fs.renameSync(at('半成品'), at('半成品-原来的')); } catch { free = false; } is('放完就把文件松开，不占着', free); fs.symlinkSync(at('外面'), at('半成品'), kind); const gone = await get({}); is('它的文件夹后来换成了链接：不给外面的', gone.code === 404 && !gone.body.toString().includes('外面的'), gone.code + gone.body.toString().slice(0, 20));
        await shut(p);
    },
    // A build is opened as <its folder>.localhost: anything but a plain name in front of that is the address of something else on this machine
    async '试玩的编号拼不出别处的地址'() {
        const p = project(); const EVIL = '127.0.0.1:9/#'; for (const d of ['v1', 'v1-new', 'V2']) write(path.join(p.library, 'demos', d, 'index.html'), 'x');
        p.set((c) => { c.panel = { query: 'debug' }; c.demos = [{ id: 'v1', name: '第一版', panelFrom: EVIL }, { id: 'v3', name: '第三版', from: EVIL }, { id: EVIL, name: '第四版' }, { id: 'v5', name: '第五版', panelFrom: 'v1-new', from: 'V2' }, { id: '第六', name: '第六版', making: '在做' }, { id: '第七', name: '第七版', url: 'http://127.0.0.1:9/' }]; });
        const check = p.wb('check'); is('check 说是哪几项写错了', !check.ok && ['demos 第 1 项的 panelFrom', 'demos 第 2 项的 from', 'demos 第 3 项的 id'].every((x) => check.out.includes(x)) && !/demos 第 [4-6] 项/.test(check.out), check.out);
        await opened(p); const at = path.join(p.root, 'job.json'); write(at, { from: `http://localhost:${port}`, parts: false, pages: ['play', 'play/v1/debug', 'play/v3', 'play/' + encodeURIComponent(EVIL), 'play/v5/debug', 'play/v5'] });
        const got = JSON.parse(spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'page.mjs'), path.join(p.assets, 'workbench'), at], { encoding: 'utf8', env, maxBuffer: 2 ** 26 }).stdout || '{}'); await shut(p);
        const [all, v1, v3, v4, debug, v5] = got.pages || []; const to = (x) => (x?.hrefs || []).filter((h) => /^http/.test(h)).join();
        is('写错的不拼进网址：开的还是这一版自己的那一份', to(v1) === `http://v1.localhost:${port}/?debug` && to(v3) === `http://v3.localhost:${port}/`, [to(v1), to(v3)].join(' '));
        is('编号本身就写错的：摆出来，说打不开，没有网址', all.text.includes('编号写错了') && v4.text.includes('编号写错了，还不能玩') && !to(v4), JSON.stringify([all.text, v4]));
        is('写对的照旧，大写的也认', to(debug) === `http://v1-new.localhost:${port}/?debug` && to(v5) === `http://V2.localhost:${port}/`, [to(debug), to(v5)].join(' '));
    },
    async '还没写仓库'() {
        const p = project(); p.set((c) => (c.repos = [])); write(path.join(p.at, 'cards/cat.json'), { id: 'cat', name: '猫', group: '符号', brief: 'x', game: ['src/cat.ts'], effects: [{ name: '叫', code: [{ file: 'src/cat.ts', from: 'x' }] }] });
        const r = p.wb('refresh'); const seen = fs.readFileSync(path.join(p.at, 'auto/now.json'), 'utf8') + fs.readdirSync(path.join(p.at, 'auto')).filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(p.at, 'auto', f), 'utf8')).join();
        is('卡片要查进没进主线：说还没写仓库，不冒出英文报错', r.ok && !/Cannot read|undefined/.test(r.out + seen) && r.out.includes('猫') && r.out.includes('repos 里还没写仓库'), r.out);
    },
    // Drafts are looked for in folders the registers name: what lies elsewhere stays there, whatever points at it.
    async '半成品里的链接和封面'() {
        const p = project(); const big = (f, text) => write(path.join(p.root, f), text.padEnd(5000, '.')); const films = () => Object.values(read(path.join(p.at, 'auto/films.json')));
        big('外面/密钥.txt', '外面的'); big('外面/夹/外面的.webm', '外面的'); big('半成品/里面的.webm', '里面的'); big('a/说明.json', '{"a":1}'); big('a/说明.txt', '字'); big('a/片子.webm', '片'); fs.writeFileSync(path.join(p.root, 'a/封面.png'), PNG);
        const link = (to, from, kind) => { try { fs.symlinkSync(path.join(p.root, to), path.join(p.root, from), kind); return true; } catch { return false; } };
        const file = link('外面/密钥.txt', '半成品/链接.webm', 'file'); link('外面/夹', '半成品/夹', WIN ? 'junction' : 'dir');
        const plays = ['说明.json', '说明.txt', '片子.webm', '封面.png'].map((c, i) => `| 第${i} | 在做 | x | ${c} |`);
        write(path.join(p.root, 'a/登记.md'), `# 一线\n\n## 半成品\n\n- ../半成品 | 甲\n\n## 能玩的\n\n| 名字 | 地址 | 一句话 | 封面 |\n|---|---|---|---|\n${plays.join('\n')}\n`);
        p.set((c) => (c.lines = { registers: ['a/登记.md'] })); const r = p.wb('refresh'); const seen = read(path.join(p.at, 'auto/now.json'));
        is('文件夹里的半成品照收', r.ok && films().some((f) => f.endsWith('里面的.webm')), r.out);
        if (file) is('文件夹里的链接不跟过去，外面的内容到不了页面', !films().some((f) => f.endsWith('链接.webm')), films().join('\n'));
        else console.log('  这台电脑不让建链接文件，这一条没查');
        is('链接的文件夹也不跟', !films().some((f) => f.includes('外面的')), films().join('\n'));
        const kept = Object.values(read(path.join(p.library, 'index.json')).assets).map((a) => a.name);
        is('封面只收图：写成文档、短片的不进素材库', kept.join() === '封面.png', kept.join());
        is('哪个封面不对，说出来', ['说明.json', '说明.txt', '片子.webm'].every((c) => seen.problems.some((x) => x.includes(c))) && seen.lines[0].plays.map((x) => !!x.cover).join() === 'false,false,false,true', seen.problems.join('\n'));
    }
};

// Whatever was opened here wrote its number into this check's own folder; stopped even when the check itself falls over. Once
// a page has ended, its number may be that of another program, of this check or of anybody: so what has it now is looked
// at first. A page of this check was started with the name of this check's folder, which ends in six letters of its own
const over = new Set();
const gather = () => { if (fs.existsSync(top)) for (const d of fs.readdirSync(top)) try { const { pid } = read(path.join(top, d, 'ai/workbench/auto/serve.json')); if (!over.has(pid)) mine.add(pid); } catch {} };
const isOurs = (pid) => {
    if (!alive(pid)) return false;
    const [cmd, ...a] = WIN ? ['powershell', '-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${+pid}').CommandLine`] : ['ps', '-ww', '-o', 'args=', '-p', String(pid)];
    return (spawnSync(cmd, a, { encoding: 'utf8', windowsHide: true, timeout: 20e3 }).stdout || '').includes(top.slice(-7));
};
// on Windows a folder stays as long as a program that was started in it runs
const clear = () => { for (let i = 0; i < 25; i++) try { return remove(top); } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); } };
process.on('exit', () => { gather(); for (const pid of mine) if (isOurs(pid)) process.kill(pid); clear(); });
for (const s of ['SIGINT', 'SIGTERM', ...(WIN ? [] : ['SIGALRM'])]) process.on(s, () => process.exit(130));
process.on('unhandledRejection', (e) => is('没有漏接的错误', false, e.stack));

async function run(name) {
    const before = results.length;
    console.log(`\n— ${name} —`);
    try { await groups[name](); } catch (e) { is(`${name}：跑完`, false, e.stack); }
    if (results.length === before) is(`${name}：查了东西`, false); // a group that checks nothing has not passed
    gather();
    let open; // the page that is there now says its number itself
    try { open = JSON.parse((await call('/api/who')).body).pid; } catch {}
    for (const pid of mine) if (pid === open || isOurs(pid)) { process.kill(pid); await until(() => !alive(pid), 4e3); }
    for (const pid of mine) over.add(pid);
    mine.clear();
}
// The groups have nothing to do with one another, so several run at a time. Each is given a port by number: one the system
// picks while another group has just closed the same one would be used twice. A hundred of them belong to one run as long as
// it keeps the first; a second run beside it takes other ones.
const LONG = 6 * 60e3;
const NEED = 250; // MB: a group with its workbench and the commands it runs, at its largest
// How many MB are not in use. A Mac says only what is quite empty, which is next to nothing: it keeps files it has read in
// the rest and gives that back when asked. Of the two ways to count what it can give back, the smaller
function spare() {
    const mac = process.platform === 'darwin' && spawnSync('vm_stat', { encoding: 'utf8' }).stdout;
    const pages = (name) => +new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(mac)?.[1] || 0;
    const free = mac && (pages('Pages free') + Math.min(pages('Pages speculative') + pages('Pages inactive'), pages('File-backed pages') + pages('Pages purgeable'))) * (/page size of (\d+)/.exec(mac)?.[1] || 4096);
    return (free || Math.min(os.freemem(), process.availableMemory?.() ?? Infinity)) / 2 ** 20;
}
const opens = (n) => new Promise((ok) => { const s = net.createServer().once('error', () => ok(null)).listen(n, '127.0.0.1', () => ok(s)); });
async function together(names, most, wary) {
    let first = 20000 + Math.floor(Math.random() * 90) * 100; // below the ones a system hands out by itself
    let guard;
    for (let i = 0; i < 90 && !(guard = await opens(first)); i++) first = 20000 + ((first - 19900) % 9000);
    let last = first;
    const free = async () => {
        while (guard && last < first + 99) {
            const n = ++last; // several ask at the same time: this one's from here on
            const s = await opens(n);
            if (s) return await new Promise((ok) => s.close(() => ok(n)));
        }
        return ''; // none left: the group looks for one itself
    };
    const one = (name, at) => new Promise((ok) => {
        const child = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, WB_GROUP: name, WB_PORT: String(at) }, silent: true });
        let [out, found] = ['', null];
        for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (d) => (out += d));
        child.on('message', (m) => (found = m));
        child.on('close', (code) => {
            process.stdout.write(out);
            if (!found?.length) is(`${name}：跑完`, false, `退出码 ${code}`);
            else results.push(...found);
            ok();
        });
    });
    // the longest first, going by how much is written there; before them the one whose work is written in a file of its own
    const size = (name) => String(groups[name]).length + (/halfway\.mjs/.test(groups[name]) ? 1e5 : 0);
    const queue = [...names].sort((a, b) => size(b) - size(a));
    await Promise.all(Array.from({ length: most }, async (_, i) => {
        for (;;) {
            while (wary && i && queue.length && spare() < 2 * NEED) await wait(1e3); // something else took it: the first goes on alone
            const name = queue.shift();
            if (!name) return;
            await one(name, await free());
        }
    }));
    guard?.close();
}
const t0 = Date.now();
if (process.env.WB_GROUP && process.send) {
    const tell = () => new Promise((ok) => process.send(results, ok));
    process.on('disconnect', () => process.exit(130)); // whoever started this is gone
    setTimeout(async () => { is(`${process.env.WB_GROUP}：${LONG / 60e3} 分钟还没跑完`, false); await tell(); process.exit(1); }, LONG).unref();
    await run(process.env.WB_GROUP);
    await tell();
    process.exit(0);
}
const said = process.argv.slice(2);
const wanted = said.filter((w) => w !== '--one');
const names = Object.keys(groups).filter((name) => !wanted.length || wanted.some((w) => name.includes(w)));
const told = +process.env.WB_JOBS;
const most = said.includes('--one') ? 1 : Math.min(names.length, told || Math.max(1, Math.min(8, os.availableParallelism() >> 1, Math.floor(spare() / 2 / NEED))));
if (most < 2) for (const name of names) await run(name);
else await together(names, most, !told);
const bad = results.filter((r) => !r.pass);
console.log(`\n${results.length - bad.length} 过，${bad.length} 没过，${names.length} 组，${most > 1 ? `同时 ${most} 组，` : ''}${((Date.now() - t0) / 1000).toFixed(0)} 秒（${process.platform}，Node ${process.versions.node}）`);
if (bad.length) console.log(bad.map((b) => `✗ ${b.name}`).join('\n'));
process.exit(bad.length || !names.length ? 1 : 0);
