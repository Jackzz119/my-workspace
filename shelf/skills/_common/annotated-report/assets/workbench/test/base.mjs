// base.mjs — checks what the workbench keeps and when it may be written, without a browser. No dependencies:
//   node test/base.mjs              all of it (needs Node 20 and git; about a minute)
//   node test/base.mjs 备份 开关     only the groups whose names hold one of these words
// WB_ASSETS=<another assets folder> checks that copy instead. Everything is made in a temporary folder and removed; it
// uses one free port, and stops only processes it started itself, by number.
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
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
const write = (f, v) => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v, null, 1)));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (work, ms = 10e3) => { for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await work()) return true; return false; };
const port = await new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => ok(p)); }); });
const env = { ...process.env, NODE_NO_WARNINGS: '1' };
for (const k of ['WB_HELD', 'WB_SKILL', 'CLAUDECODE']) delete env[k];
const results = [];
const is = (name, pass, more = '') => { results.push({ name, pass: !!pass }); console.log(`${pass ? '✓' : '✗'} ${name}${pass || !more ? '' : `\n    ${String(more).trim().slice(0, 600).replace(/\n/g, '\n    ')}`}`); };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let count = 0;
// a project of its own: a repository, a workbench, two sources that say what two files hold
function project({ git = false, assets = ASSETS } = {}) {
    const root = path.join(top, `项目${++count}`);
    fs.mkdirSync(root, { recursive: true });
    const at = path.join(root, 'ai', 'workbench');
    const wb = (...a) => { const r = spawnSync(process.execPath, [path.join(p.assets, 'workbench', 'wb.mjs'), ...a], { cwd: p.cwd, env: p.env, encoding: 'utf8', input: '', timeout: 90e3 }); return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` }; };
    const p = { root, at, wb, assets, cwd: root, env: { ...env }, config: path.join(at, 'workbench.json'), notes: path.join(at, 'notes.json'), library: path.join(root, 'library') };
    const made = wb('init', at, '--title', '检查', '--library', 'library');
    if (!made.ok) throw new Error(made.out);
    const src = `import fs from 'node:fs';const f=process.argv[2];const v=JSON.parse(fs.readFileSync(f,'utf8'));if(v.slow)await new Promise((ok)=>setTimeout(ok,v.slow));if(v.fail)process.exit(3);console.log(JSON.stringify(v))`;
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
const note = (id, more = {}) => ({ id, state: 'open', kind: 'e', addr: '猫/版本/一', note: `意见 ${id}`, at: new Date().toISOString(), ...more });

// the port, seen from outside
const call = (where, { method = 'GET', headers = {}, body } = {}) => new Promise((ok) => {
    const r = http.request({ host: '127.0.0.1', port, path: where, method, headers: { host: `localhost:${port}`, ...headers } }, (res) => { const parts = []; res.on('data', (d) => parts.push(d)); res.on('end', () => ok({ code: res.statusCode, head: res.headers, rules: res.rawHeaders.filter((_, i, all) => i % 2 && /^content-security-policy$/i.test(all[i - 1])), body: Buffer.concat(parts) })); });
    r.on('error', (e) => ok({ code: 0, error: e.code }));
    r.end(body);
});
const put = (where, value, method = 'PUT') => { const body = value ? Buffer.from(JSON.stringify(value)) : undefined; return call(where, { method, headers: { origin: `http://localhost:${port}`, 'x-workbench': '1', 'content-type': 'application/json', ...(body ? { 'content-length': body.length } : {}) }, body }); };
const closed = async () => (await call('/')).code === 0;
const mine = new Set();
// this project's copies: a folder of its own in the library's backups (an older version: that folder itself)
const copiesDir = (p) => { const all = path.join(p.library, 'backups'); for (const d of fs.existsSync(all) ? fs.readdirSync(all) : []) { const w = path.join(all, d, 'whose.json'); if (fs.existsSync(w) && fs.realpathSync(read(w).root) === fs.realpathSync(p.at)) return path.join(all, d); } return all; };
const copies = (p) => (fs.existsSync(copiesDir(p)) ? fs.readdirSync(copiesDir(p)).filter((f) => /^notes-.*\.json$/.test(f)).sort() : []);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// a report's page, with a picture and a clip beside it
const page = (p, text, { clip = '0123456789', more = '' } = {}) => { const d = path.join(p.root, 'page'); write(path.join(d, 'index.html'), `<!doctype html><html><head><title>t</title></head><body><h1>${text}</h1><img src="media/图 1.png"><video src="media/a.mp4"></video>${more}</body></html>`); write(path.join(d, 'media/a.mp4'), clip); fs.writeFileSync(path.join(d, 'media/图 1.png'), PNG); return 'page'; };
const marked = (p, id) => new RegExp(`${id}@([0-9a-f]+)`).exec(p.wb('notes', '--all').out)?.[0] || `${id}@none`;
const servePid = (p) => { try { return read(path.join(p.at, 'auto/serve.json')).pid; } catch { return 0; } };
const opened = async (p) => { let r = await later(p, 'start'); if (r.out.includes('没有「start」')) r = await later(p, 'open'); /* an older copy */ const pid = servePid(p); if (pid) mine.add(pid); if (!r.ok) console.log(r.out); return { ...r, pid }; };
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
  heard = []; await say({ what: 'draft', key: 'n|a|||', draft: d('一') }); await say({ what: 'draft', key: 'n|b|||', draft: d('长'.repeat(3e6)) }); out.kept = heard.filter((m) => m.what === 'kept').map((m) => m.ok); out.stored = (store.get('workbench-drafts:rep') || '').length;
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
        for (const dir of ['workbench', '.']) for (const f of fs.readdirSync(path.join(ASSETS, dir)).filter((x) => /\.m?js$/.test(x))) {
            const text = fs.readFileSync(path.join(ASSETS, dir, f), 'utf8');
            const r = spawnSync(process.execPath, [`--input-type=${/^\s*(import|export)\b/m.test(text) ? 'module' : 'commonjs'}`, '--check', '-'], { input: text, encoding: 'utf8', env });
            is(`${f} 没有写错的地方`, r.status === 0, r.stderr);
        }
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
        is('没开着时 open 说没开，不去开', p.wb('open').out.includes('没开着') && (await closed()));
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
        is('stop 停掉的就是它', p.wb('stop').ok && (await until(() => !alive(pid))));
        const other = http.createServer((_, res) => res.end('hello')).listen(port, '127.0.0.1'); await wait(100);
        const cli = path.join(p.assets, 'workbench/wb.mjs');
        const late = (a) => new Promise((ok) => { const c = spawn(process.execPath, [cli, a], { cwd: p.root, env }); let out = ''; c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d)); c.on('close', (code) => ok({ ok: code === 0, out })); });
        const [s1, s2] = [await late('stop'), await late('start')];
        is('端口上认不出是什么：说清楚，不停也不开', !s1.ok && !s2.ok && s1.out.includes('认不出') && !s1.out.includes('没开着'), s1.out + s2.out);
        await new Promise((ok) => (other.close(ok), other.closeAllConnections()));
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
        fs.rmSync(path.join(p.library, 'shells', first), { recursive: true });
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
        write(path.join(p.root, 'slow.mjs'), 'setTimeout(() => {}, 20000)');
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
        p.set((c) => { c.overview.rules = { same: { 'a:q1': 'bop-7' }, fields: { lane: ['b'] } }; }); say(p, 'a', [item('q1')]); say(p, 'b', [{ id: 'bop-7', title: '单子', lane: 'done', when: long }]); p.wb('refresh');
        is('并进一张早就做完的单子，还没答的仍然在「等你定」', thing(p, 'bop-7')?.lane === 'you' && !!thing(p, 'bop-7').ask, JSON.stringify(view(p).things));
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
        is('没写的当游戏：页名、六种状态、四种手写的一字不变', it.presetOf({ preset: 'game' }).id === game.id && it.look(game).pages.map((x) => game.names[x]).join() === '总览,现在,资产,迭代,报告,试玩,谁做的' && game.states.map((x) => x.name).join() === '在比稿,在画,在改,定稿了，还没进游戏,终稿，在游戏里,你认可了' && game.byHand.join() === '在比稿,在画,在改,定稿了，还没进游戏');
        is('游戏：状态照旧推出来', [[{}, { approved: true, there: true }, '你认可了'], [{}, { there: true, issues: [{ when: 'now' }] }, '在改'], [{}, { there: true }, '终稿，在游戏里'], [won(false), {}, '在比稿'], [{ state: '定稿了，还没进游戏' }, {}, '定稿了，还没进游戏'], [won(true), { there: false }, '定稿了，还没进游戏'], [won(true), {}, '在画']].every(([c, f, want]) => game.stateOf(c, facts(f)) === want));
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
        let bad = 0;
        for (let round = 0; round < 6; round++) {
            const gone = spawnSync(process.execPath, ['-e', '0']).pid; fs.rmSync(path.join(p.root, 'log'), { force: true });
            write(path.join(dir, '.lock/owner'), { pid: gone, word: `dead${round}`, at: Date.now() }); write(path.join(dir, '.lock/pid'), String(gone));
            const start = Date.now() + 400;
            await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((ok) => spawn(process.execPath, [path.join(p.root, 'race.mjs'), String(start), ...(i % 3 ? [] : ['die'])], { stdio: 'ignore' }).on('close', ok))));
            const lines = fs.readFileSync(path.join(p.root, 'log'), 'utf8').trim().split('\n');
            if (lines.length !== 8 * 12 * 2) bad++;
            for (let i = 0; i < lines.length; i += 2) if (lines[i][0] !== '+' || lines[i + 1] !== `-${lines[i].slice(1)}`) { bad++; break; }
        }
        is('8 个进程同时抢死掉的锁，中间还有人拿着锁被杀：同一时间只有一个在写', bad === 0, `${bad} 轮不对`);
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
            const from = Date.now(); const next = p.wb('card', '猫', '--brief', `停在${when}`); const took = Date.now() - from; for (const f of fs.readdirSync(dir).filter((x) => x.startsWith('.lock-new-'))) fs.utimesSync(path.join(dir, f), new Date(Date.now() - 300e3), new Date(Date.now() - 300e3)); p.wb('card', '猫', '--brief', '过了一会儿'); const left = fs.readdirSync(dir).filter((f) => f.startsWith('.lock'));
            if (!(WIN ? cut.status !== 0 : cut.signal === 'SIGKILL') || !next.ok || took > 8000 || left.length) slow.push(`${when}：${cut.signal} ${took}ms ${left} ${next.out.slice(0, 120)}`);
        }
        is('拿锁的每一步被强行停掉：下一个命令马上能写，不留没名字的锁，旁边剩下的也有人清', !slow.length, slow.join('；'));
        write(path.join(dir, '.lock/owner'), { pid: process.pid, word: 'x', at: Date.now() - (os.uptime() + 600) * 1000 });
        is('重启以前留下的锁，就算号码又有人用了，也清掉', p.wb('card', '猫', '--brief', '好猫').ok);
        // one that never lets go: what is said must be enough to look and to clear it by hand
        const sit = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' }); write(path.join(dir, '.lock/owner'), { pid: sit.pid, word: 'stay', at: Date.now() });
        write(path.join(p.root, 'late.mjs'), `import{soon}from ${JSON.stringify(lib)};await soon(${JSON.stringify(dir)},()=>{}).catch((e)=>console.log(e.message))`);
        const told = spawnSync(process.execPath, [path.join(p.root, 'late.mjs')], { encoding: 'utf8', env }).stdout; sit.kill(); fs.rmSync(path.join(dir, '.lock'), { recursive: true, force: true });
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
        fs.rmSync(path.join(files, clip)); fs.writeFileSync(p.notes, '又坏'); const x = p.wb('restore', newest || early); const got = x.ok ? read(p.notes) : {};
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
        for (const [i, v] of vs.entries()) { write(v, `other ${i}`); fs.truncateSync(v, 55 * 2 ** 20); } const h3rd = heavy.wb('report', 'rep', 'page', '--on', '1'); is('真的超过 500 MB：仍然不收，说清楚', !h3rd.ok && h3rd.out.includes('500 MB'), h3rd.out); fs.rmSync(heavy.root, { recursive: true, force: true });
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
        const dir = path.join(ASSETS, 'workbench'), at = path.join(top, 'draw.json');
        const drawn = (job) => { write(at, job); const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'page.mjs'), dir, at], { encoding: 'utf8', env, maxBuffer: 2 ** 26 }); try { return JSON.parse(r.stdout); } catch { return { pages: [{ wrong: r.stderr, text: '', anchors: [], labels: [], hrefs: [], things: {} }], errors: [r.stderr] }; } };
        const site = 'https://t.test/browse/', to = (key) => ({ text: key, href: site + key }), now = new Date().toISOString();
        const list = (things, more = {}) => ({ format: 1, at: now, to: '甲', refs: [{ find: 'BOP-\\d+', href: `${site}$&` }], tracks: { ticket: { title: '走到哪了', unit: '张', steps: ['开发', 'dev'] } }, sources: [{ id: 'a', name: '甲', ok: true, at: now }], facts: [], things, ...more });
        const times = (text, word) => text.split(word).length - 1;
        // a ticket somebody speaks of that the tracker did not send: nothing but its link
        const only = (key, more = {}) => ({ id: key.toLowerCase(), lane: 'path', track: 'ticket', group: '一组', links: [to(key)], ...more });
        const other = { id: 'x', title: '别的事', lane: 'doing', line: '照画' };
        let got = drawn({ view: list([only('BOP-7'), only('BOP-8', { title: 'BOP-8 有名字', at: 1 }), other]) }).pages[0], one = got.things['bop-7'];
        is('没有标题、只带链接的事：总览画得完，别的照画', !got.wrong && got.text.includes('照画') && got.text.includes('有名字'), got.wrong);
        is('名字的位置是单号，点得开，只显示一遍', one?.name === 'BOP-7' && times(one.text, 'BOP-7') === 1 && got.hrefs.filter((x) => x === `${site}BOP-7`).length === 1, JSON.stringify(one));
        is('写在它上面的批注，地址里是单号', one?.about === '总览/bop-7 · BOP-7', one?.about);
        for (const lane of ['bad', 'doing', 'hold', 'queue', 'done']) { got = drawn({ view: list([only('BOP-7', { lane, track: undefined, group: undefined }), other]) }).pages[0]; one = got.things['bop-7']; is(`在「${lane}」一栏也一样`, !got.wrong && one?.name === 'BOP-7' && times(one.text, 'BOP-7') === 1, got.wrong || JSON.stringify(one)); }
        got = drawn({ view: list([only('BOP-7', { links: undefined }), only('BOP-6', { links: [to('BOP-6')], open: 'card/bop-6' }), { id: 'e-5', lane: 'doing' }, { id: 'e-6', lane: 'doing', title: '  ' }]) }).pages[0];
        is('没有链接：照编号写单号，还是点得开', got.things?.['bop-7']?.name === 'BOP-7' && got.hrefs.includes(`${site}BOP-7`), JSON.stringify(got.things?.['bop-7']));
        is('有自己一页的：单号点进那一页，也只显示一遍', got.hrefs.includes('#/card/bop-6') && times(got.things['bop-6'].text, 'BOP-6') === 1, JSON.stringify(got.things?.['bop-6']));
        is('连单号都没有，或者名字是空的：写「没有名字」', got.things?.['e-5']?.name === '没有名字' && got.things['e-6'].name === '没有名字' && got.things['e-5'].about === '总览/e-5 · 没有名字', JSON.stringify([got.things?.['e-5'], got.things?.['e-6']]));
        const ask = { id: 'bop-7', lane: 'you', links: [to('BOP-7')], ask: { question: '可以吗', options: [{ id: 'yes', label: '可以' }] } };
        got = drawn({ view: list([ask, { id: 'e-1', title: '没选项', lane: 'you', ask: { question: '怎么办' } }, { id: 'e-2', lane: 'you' }]) }).pages[0]; one = got.things?.['bop-7'];
        is('等你定的：展开按钮念得出单号', !got.wrong && one?.labels.includes('展开：BOP-7') && one.name.startsWith('BOP-7'), got.wrong || JSON.stringify(one));
        is('没有选项、没有「点了会怎样」、没有内容可定的，都画得出来', !got.wrong && got.things['e-1'].text.includes('这件事没有现成的选项') && got.things['e-2'].text.includes('写下你的想法'), got.wrong || JSON.stringify(got.things));
        is('页面上、念出来的话里、地址里都没有 undefined', !!got.text && !/undefined|null|NaN/.test(JSON.stringify([got.text, got.labels, got.anchors, got.things])), JSON.stringify([got.text, got.labels]).slice(0, 400));
        got = drawn({ view: list([only('BOP-7'), other]), next: list([only('BOP-7', { at: 1 }), other]) }).pages[0];
        is('变了以后写「刚更新」，单号还是只有一遍', !got.wrong && got.things['bop-7'].text.includes('刚更新') && times(got.things['bop-7'].text, 'BOP-7') === 1, got.wrong || JSON.stringify(got.things['bop-7']));
        // on the lane 「走到哪了」, and nobody said on which track
        for (const [what, view] of [['一件没写', list([{ id: 'p', title: '没写走哪条', lane: 'path' }, only('BOP-8', { title: '写了的', at: 1 })])], ['都没写', list([{ id: 'p', title: '没写走哪条', lane: 'path' }, other])], ['写了配置里没有的', list([{ id: 'p', title: '没写走哪条', lane: 'path', track: 'nix' }, other])], ['配置里一条都没有', list([{ id: 'p', title: '没写走哪条', lane: 'path' }, other], { tracks: undefined })]]) { got = drawn({ view }).pages[0]; is(`在「走到哪了」一栏、走哪条${what}：画得完，写「走到哪不知道」`, !got.wrong && /没写走哪条/.test(got.things.p.text) && got.things.p.text.includes('走到哪不知道') && !got.text.includes('undefined'), got.wrong || JSON.stringify(got.things.p)); }
        const full = { id: 'f', title: '全的', line: '说明', who: '甲', since: now, when: now, links: [to('BOP-1')], crew: [{ who: '乙', now: '写' }], ask: { question: '问', then: '然后', show: [{ title: '原文', text: '字' }], options: [{ id: 'a', label: '好' }] }, track: 'ticket', at: 0, group: '一组', stuck: '在等', about: ['bop-1'], mentions: [{ id: 'bop-2', said: '提到' }], means: '算完', label: '风险', hint: '提示', doubt: true };
        const wrongs = [];
        const lanes = ['you', 'bad', 'doing', 'hold', 'path', 'queue', 'done'];
        for (const lane of lanes) { const things = Object.keys(full).filter((k) => k !== 'id').map((k) => { const { [k]: _, ...rest } = structuredClone(full); return { ...rest, lane, id: `no-${k.toLowerCase()}` }; }).concat({ id: 'none', lane }, { ...structuredClone(full), id: 'crew', lane, crew: [{}] }, { ...structuredClone(full), id: 'link', lane, links: [{ href: site }] }); const r = drawn({ view: list(things) }); const p = r.pages[0]; if (p.wrong || r.errors.length || /undefined|NaN/.test(JSON.stringify([p.text, p.labels, p.things]))) wrongs.push(`${lane}：${p.wrong || r.errors[0] || /.{30}(undefined|NaN).{20}/.exec(JSON.stringify([p.text, p.labels, p.things]))?.[0]}`); }
        is('链接、说明、人、时间、第几步、选项……一样一样拿掉，七栏都画得完，没有 undefined', !wrongs.length, wrongs.join('\n'));
        // one that cannot be drawn at all
        const ill = drawn({ view: list([other, only('BOP-7', { title: '坏的', lane: 'doing', crew: 5 }), { id: 'after', title: '后面的', lane: 'done' }, { id: 'e-9', title: '也坏', lane: 'you', ask: { question: '问', options: [null] } }]) });
        got = ill.pages[0]; is('一件画坏了：那一件写「这一件显示不出来」，带单号，前后的照画', !got.wrong && got.things['bop-7'].text === 'BOP-7 这一件显示不出来。' && got.things['e-9'].text.includes('显示不出来') && got.things.x.text.includes('照画') && got.things.after.text.includes('后面的'), got.wrong || JSON.stringify(got.things));
        is('控制台里留着是哪一件、什么错', ill.errors.length === 2 && ill.errors.some((e) => /bop-7.*TypeError/.test(e)), JSON.stringify(ill.errors));
        // the whole page, as the workbench serves it: overview, tickets, reports, one ticket
        const p = project(); write(path.join(p.at, 'cards/bop-7.json'), { id: 'bop-7', name: 'BOP-7 一张卡', brief: 'x', versions: [] });
        write(path.join(p.root, 'r/index.html'), '<!doctype html><title>t</title><body>x</body>'); p.wb('report', 'rep', path.join(p.root, 'r'), '--on', '1', '--name', '一份');
        say(p, 'a', [only('BOP-9'), { id: 'e-1', lane: 'you', ask, about: ['bop-7'] }, { id: 'e-2', lane: 'doing', mentions: [{ id: 'bop-7', said: '提到' }] }]); p.wb('refresh');
        is('读进来以后，没有标题的事照样在总览的数据里', !!thing(p, 'bop-9') && thing(p, 'bop-9').title === undefined);
        const o = await opened(p), boot = JSON.parse(String((await call('/api/boot')).body)), cards = { 'bop-7': JSON.parse(String((await call('/api/card/bop-7')).body)) }; process.kill(o.pid); await until(closed);
        let all = drawn({ boot, cards, pages: ['overview', 'assets', 'report', 'card/bop-7'] });
        is('整页：总览、单子、报告、单子详情都画得完', all.pages.length === 4 && all.pages.every((x) => !x.wrong && x.text) && !all.errors.length && all.pages[0].text.includes('BOP-9') && all.pages[1].text.includes('一张卡') && all.pages[2].text.includes('一份'), JSON.stringify([all.pages.map((x) => x.wrong), all.errors]));
        is('整页：没有一处 undefined', all.pages.length === 4 && !/undefined/.test(JSON.stringify(all.pages)), /.{40}undefined.{30}/.exec(JSON.stringify(all.pages))?.[0]);
        boot.cards.push({ ...boot.cards[0], id: 'bad', name: '坏卡', known: null }); boot.reports.push({ id: 'odd', name: '坏报告' }); all = drawn({ boot, cards, pages: ['overview', 'assets', 'report'] });
        is('单子页、报告页：坏了一张或一份，别的照列', all.pages.length === 3 && all.pages.every((x) => !x.wrong) && /一张卡/.test(all.pages[1].text) && /显示不出来/.test(all.pages[1].text) && /一份/.test(all.pages[2].text) && /显示不出来/.test(all.pages[2].text), JSON.stringify(all.pages.map((x) => x.wrong || x.text.slice(0, 200))));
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
const wants = async () => { port.postMessage({ what: 'out', url: 'https://out.test/x' }); await rest(400); return !box(page).hidden; };
const out = {}; page = R.one('a'); here('a'); out.first = await wants(); press(box(page), '不开'); out.shut = box(page).hidden;
now += 3400; here('a'); out.reloaded = await wants(); page = R.one('a'); here('a'); out.again = await wants();
now += 6700; out.later = await wants(); press(box(page), '不开'); page = R.one('b'); here('b'); out.other = await wants();
process.stdout.write(JSON.stringify(out)); process.exit(0);`;
        const f = path.join(top, 'no.mjs'); write(f, code); const r = spawnSync(process.execPath, [f, pathToFileURL(path.join(ASSETS, 'workbench')).href], { encoding: 'utf8', env }); let out = {}; try { out = JSON.parse(r.stdout); } catch { /* said below */ }
        is('先问，点「不开」就收起', out.first === true && out.shut === true, r.stdout + r.stderr);
        is('3.4 秒后报告自己刷新：10 秒没到，不再问', out.reloaded === false && out.again === false, r.stdout);
        is('过了 10 秒：再问', out.later === true, r.stdout);
        is('换到另一份报告：重新算，照问', out.other === true, r.stdout);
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
        process.kill(o.pid);
        await until(closed);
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
        fs.rmSync(flag);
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
    async '清理'() {
        const p = project(); const files = () => fs.readdirSync(path.join(p.library, 'reports/rep/files')); const log = path.join(p.library, 'reports/unused.json');
        page(p, '一', { clip: 'first' }); p.wb('report', 'rep', 'page', '--on', '1'); page(p, '二', { clip: 'second' }); p.wb('report', 'rep', 'page', '--on', '1'); page(p, '三', { clip: 'third' }); p.wb('report', 'rep', 'page', '--on', '1');
        const all = files().length; fs.rmSync(path.join(p.library, 'backups'), { recursive: true, force: true });
        const old = (ms) => write(log, Object.fromEntries(Object.entries(read(log)).map(([k]) => [k, Date.now() - ms])));
        p.wb('clean', '--yes'); is('刚没人用的，写了确认也不删', files().length === all); old(8 * 864e5);
        const l = p.wb('clean'); is('满 7 天的只列出来，不写确认不删', l.ok && files().length === all && l.out.includes('能删'), l.out);
        write(path.join(p.library, 'backups/notes-20260101-000000000.json'), '坏'); is('有一份备份读不出来：一个也不删', !p.wb('clean', '--yes').ok && files().length === all); fs.rmSync(path.join(p.library, 'backups/notes-20260101-000000000.json'));
        const un = path.join(p.library, 'backups/别人的/unreadable-notes-20260101-000000000.txt'); write(un, '坏'); const u1 = p.wb('clean', '--yes'); is('有一份读不出来的批注留着：一个也不删，说原因和它在哪', !u1.ok && files().length === all && u1.out.includes(un), u1.out); fs.rmSync(un, { force: true });
        const them = path.join(p.library, 'backups/别人的/notes-20260101-000000000.json'); const spare = files().find((f) => f !== read(p.notes).reports.rep.editions[0].page && f.endsWith('.html')); write(them, { reports: { rep: { editions: [{ n: 1, page: spare }] } } }); const l2 = p.wb('clean'); is('别的项目的备份还要的，不算没人用', l2.ok && !l2.out.includes(spare), l2.out); fs.rmSync(path.join(p.library, 'backups/别人的'), { recursive: true, force: true }); p.wb('clean'); old(8 * 864e5); // wanted for a while: its week starts again
        const users = path.join(p.library, 'reports/used-by.json'); const was = read(users); write(users, [...was, path.join(top, '不在')]); is('还有别的项目用同一个素材库、现在读不到它：一个也不删', !p.wb('clean', '--yes').ok && files().length === all); write(users, was);
        p.wb('clean', '--yes'); is('写了确认才删，正在用的一个不动', files().length === 3 && read(p.notes).reports.rep.editions[0].page && files().includes(read(p.notes).reports.rep.editions[0].page), files().join());
        // somebody cleans up in the middle of turning, everything counting as long unused
        const cli = path.join(p.assets, 'workbench/wb.mjs'); const one = (...x) => new Promise((ok) => spawn(process.execPath, [cli, ...x], { cwd: p.root, env: p.env, stdio: 'ignore' }).on('close', ok)); let broken = 0;
        for (let i = 1; i < 7; i++) {
            const v = read(p.notes); v.notes.push(note(`turn000${i}`, { report: 'rep', on: i, state: 'done', doneIn: i })); write(p.notes, v); page(p, `期${i}`, { clip: `clip${i}` });
            // the same content lies there already and has long been unused
            const lib = await import(pathToFileURL(path.join(p.assets, 'workbench/editions.mjs'))); const L = await import(pathToFileURL(path.join(p.assets, 'workbench/lib.mjs'))); const got = lib.takeIn(L.openData(p.at), 'rep', path.join(p.root, 'page')); const u = fs.existsSync(log) ? read(log) : {}; for (const b of Object.keys(got.sizes)) u[`rep/${b}`] = 1; write(log, u);
            await Promise.all([one('report-next', 'rep', 'page', '--from', String(i)), one('clean', '--yes'), one('clean', '--yes')]);
            let e = read(p.notes).reports.rep.editions; if (e.length === i) { await one('report-next', 'rep', 'page', '--from', String(i)); e = read(p.notes).reports.rep.editions; } // refused: said so, and run again
            if (e.length !== i + 1 || ![e.at(-1).page, ...Object.values(e.at(-1).files)].every((b) => files().includes(b))) broken++;
        }
        is('翻期中途有人清理：新一期要用的文件都在', broken === 0, `${broken} 轮`);
    },
    async '几个工作区'() {
        const p = project({ git: true }); const other = path.join(top, `另一个${count}`);
        spawnSync('git', ['worktree', 'add', '-q', '-b', 'side', other], { cwd: p.root });
        const q = { ...p, at: path.join(other, 'ai/workbench') }; const inQ = (...a) => { p.cwd = other; const r = p.wb(...a); p.cwd = p.root; return r; };
        fs.cpSync(p.library, path.join(other, 'library'), { recursive: true });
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
    async '并起来和拆开'() {
        const p = project(); const rules = (r) => p.set((c) => (c.overview.rules = r));
        const go = (id, who = '乙') => p.wb('begin', id, '--mark', thing(p, id)?.ask?.mark || '无', '--who', who);
        const fresh = (a, b) => { fs.rmSync(p.notes, { force: true }); fs.rmSync(path.join(p.at, 'auto'), { recursive: true, force: true }); say(p, 'a', a); say(p, 'b', b); };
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
        passing(true); fs.rmSync(p.notes, { force: true }); fs.rmSync(path.join(p.at, 'auto'), { recursive: true, force: true }); say(p, 'a', [item('x')]); say(p, 'b', [hers()]); p.wb('refresh'); p.wb('begin', 'x', '--mark', decided(p, 'x'), '--who', '乙');
        passing(true, { same: { 'b:e-1': 'x' } }); p.wb('refresh'); const again = p.wb('begin', 'x', '--mark', thing(p, 'x').ask.mark, '--who', '丙');
        is('开始以后才并进来：还是不能再开始一次', !again.ok && view(p).things.length === 1 && read(p.notes).decisions.filter((d) => d.taken).length === 1, again.out);
        // alone on the list
        passing(true); fs.rmSync(p.notes, { force: true }); fs.rmSync(path.join(p.at, 'auto'), { recursive: true, force: true }); say(p, 'a', [held]); say(p, 'b', ['1', '2', '3', '4', '5'].map((n) => hers({ id: `e-${n}` }))); p.wb('refresh'); const five = view(p).things.length; say(p, 'b', [hers()]); p.wb('refresh');
        is('手上的事从 5 件变成 1 件：照新的，不当成没读全；不在做的不留在「在做」', five === 6 && view(p).things.filter((x) => x.lane === 'doing').map((x) => x.id).join() === 'e-1' && view(p).sources[1].ok, JSON.stringify(view(p).things));
        write(p.notes, { notes: [note('aaaa1111', { thing: 'e-1', addr: '总览/e-1 · 她写的名字' })] }); say(p, 'b', []); p.wb('refresh');
        t = thing(p, 'e-1'); is('不在做的那件上还有没处理的批注：留着，写「不在做了」，不算做完', t?.lane === 'doing' && t.left && !!t.gone && !t.crew, JSON.stringify(t));
        say(p, 'b', [], { fail: true }); p.wb('refresh'); is('接着又读不到：说法不变', thing(p, 'e-1')?.left === true);
        say(p, 'a', [held, { id: 'e-1', title: '她写的名字', lane: 'hold', stuck: '在等：乙' }]); say(p, 'b', []); p.wb('refresh'); t = thing(p, 'e-1');
        is('看得出转到哪一栏：跟过去，批注还在它上面', t.lane === 'hold' && !t.left && !t.gone && read(p.notes).notes[0].thing === 'e-1' && read(p.notes).notes[0].state === 'open', JSON.stringify(t)); say(p, 'a', [held]);
        fs.rmSync(p.notes, { force: true }); say(p, 'b', [hers()]); p.wb('refresh'); say(p, 'b', [], { fail: true }); p.wb('refresh'); t = thing(p, 'e-1');
        is('一个人的读不到：留着上次的，写明是几点的；别人的照常', t.lane === 'doing' && t.old?.[0].what.includes('谁在做') && !thing(p, 'x').old && view(p).sources[0].ok && !view(p).sources[1].ok, JSON.stringify(t));
        fs.rmSync(path.join(p.at, 'auto/sources/b.json')); p.wb('refresh'); p.wb('refresh'); t = thing(p, 'e-1');
        is('读不到，上次的缓存也没了：不拿掉，写明读不到', t?.lane === 'doing' && !t.gone && t.old?.[0].source === view(p).sources[1].name && !!t.old[0].at, JSON.stringify(t));
        // whose word counts for the lane: a = what the main list says, b = who works on it; each read now or not
        const lane = (mine, aFails, bFails) => { fs.rmSync(p.notes, { force: true }); fs.rmSync(path.join(p.at, 'auto'), { recursive: true, force: true }); passing(true, { same: { 'b:e-1': 'x' } }); say(p, 'a', [{ ...item('x'), ...mine }]); say(p, 'b', [hers()]); p.wb('refresh'); if (aFails) say(p, 'a', [], { fail: true }); if (bFails) say(p, 'b', [], { fail: true }); p.wb('refresh'); return thing(p, 'x'); };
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
    }
};

// whatever was opened here wrote its number into this check's own folder; stopped even when the check itself falls over
const over = new Set();
const gather = () => { if (fs.existsSync(top)) for (const d of fs.readdirSync(top)) try { const { pid } = read(path.join(top, d, 'ai/workbench/auto/serve.json')); if (!over.has(pid)) mine.add(pid); } catch {} };
process.on('exit', () => { gather(); for (const pid of mine) if (alive(pid)) process.kill(pid); fs.rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
for (const s of ['SIGINT', 'SIGTERM', ...(WIN ? [] : ['SIGALRM'])]) process.on(s, () => process.exit(130));
process.on('unhandledRejection', (e) => is('没有漏接的错误', false, e.stack));

const wanted = process.argv.slice(2);
const t0 = Date.now();
for (const [name, work] of Object.entries(groups)) {
    if (wanted.length && !wanted.some((w) => name.includes(w))) continue;
    console.log(`\n— ${name} —`);
    try { await work(); } catch (e) { is(`${name}：跑完`, false, e.stack); }
    gather();
    for (const pid of mine) if (alive(pid)) { process.kill(pid); await until(() => !alive(pid), 4e3); }
    for (const pid of mine) over.add(pid);
    mine.clear();
}
const bad = results.filter((r) => !r.pass);
console.log(`\n${results.length - bad.length} 过，${bad.length} 没过，${((Date.now() - t0) / 1000).toFixed(0)} 秒（${process.platform}，Node ${process.versions.node}）`);
if (bad.length) console.log(bad.map((b) => `✗ ${b.name}`).join('\n'));
process.exit(bad.length ? 1 : 0);
