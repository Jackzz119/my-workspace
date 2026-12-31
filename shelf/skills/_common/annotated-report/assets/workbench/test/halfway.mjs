// halfway.mjs <workbench> <empty folder>: moves into the recycle place, the way back and deleting, each stopped at every
// single file it touches, the way a power cut would stop it. What was being written is cut off, a folder that was being
// deleted has lost some files; no `catch` and no `finally` of the workbench runs any more. Then the next command begins, and
// everything has to be there: wholly in the library, or wholly in the recycle place. Prints what was tried, as JSON.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const NOW = Date.parse('2026-01-02T03:04:05Z');
const own = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const files = (dir, rel = '') => (fs.existsSync(path.join(dir, rel)) ? fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, `${rel}${e.name}/`) : [`${rel}${e.name}`])) : []);
const inOrder = (v) => (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, inOrder(v[k])])) : v);

if (!isMainThread) {
    // counts what is done to files, and ends this thread at the one it was told
    const { workbench, library, job, stop } = workerData;
    const real = { ...fs };
    const cut = (at, text, flag) => { const fd = real.openSync(at, flag); real.writeSync(fd, text); real.closeSync(fd); };
    const HALF = {
        writeFileSync: (at, text) => cut(at, String(text).slice(0, 30), 'w'),
        appendFileSync: (at, text) => cut(at, String(text).slice(0, 30), 'a'),
        copyFileSync: (at, to) => cut(to, real.readFileSync(at, 'utf8').slice(0, 1), 'w')
    };
    const NOTHING = { mkdirSync: (at) => real.existsSync(at) }; // there already
    let [n, inside] = [0, false]; // in Node one of them may use another: that counts once
    for (const name of ['renameSync', 'copyFileSync', 'writeFileSync', 'appendFileSync', 'mkdirSync', 'unlinkSync', 'rmdirSync'])
        fs[name] = (...args) => {
            if (inside) return real[name](...args);
            if (!NOTHING[name]?.(...args) && ++n === stop) {
                HALF[name]?.(...args);
                process.exit();
                for (;;); // it ends at the next turn of a loop, not before
            }
            inside = true;
            try {
                return real[name](...args);
            } finally {
                inside = false;
            }
        };
    fs.fsyncSync = () => {}; // nothing is really switched off here
    const { binsIn, bringBack, deleteBin, putAway } = await import(pathToFileURL(path.join(workbench, 'recycle.mjs')).href);
    if (job.things) putAway(library, job.things, NOW);
    else if (job.back) bringBack(library, binsIn(library).bins);
    else for (const bin of binsIn(library).bins.filter((b) => job.gone.includes(b.key))) deleteBin(library, bin, NOW);
    parentPort.postMessage('done');
} else {
    const [workbench, top] = process.argv.slice(2);
    fs.fsyncSync = () => {};
    const { binsIn, bringBack, inPlace, isAsset, placesOf, putAway, settle } = await import(pathToFileURL(path.join(workbench, 'recycle.mjs')).href);
    const { remove } = await import(pathToFileURL(path.join(workbench, 'lib.mjs')).href);

    // one of each kind; two pictures under two endings have one preview: of one pair both go, of the other only one
    const [both, pair, half, film, left] = ['both', 'pair', 'half', 'film', 'left'].map(own);
    const KEYS = [`${both}.png`, `${pair}.jpg`, `${pair}.png`, `${half}.png`, `${film}.mp4`, 'demos/old', `originals/${left.slice(0, 2)}/${left}.png`, 'snapshots/总览-20260101-0000.html', 'reports/rep/0123456789abcdef.png'];
    const make = (library) => {
        const put = (rel, text = rel) => (fs.mkdirSync(path.dirname(path.join(library, rel)), { recursive: true }), fs.writeFileSync(path.join(library, rel), text));
        const ids = [...KEYS.filter(isAsset), `${half}.jpg`];
        for (const id of ids) for (const rel of placesOf(id)) if (!rel.startsWith('previews') || !id.startsWith(film)) put(rel);
        for (const rel of ['demos/old/index.html', 'demos/old/a/b.js', KEYS[6], 'snapshots/总览-20260101-0000.html', 'snapshots/20260101-0000.json', 'reports/rep/files/0123456789abcdef.png', 'demos/kept/index.html']) put(rel);
        const mark = { by: 'me' };
        put('index.json', JSON.stringify({ assets: Object.fromEntries(ids.map((id) => [id, { name: id, by: 'me' }])), paths: Object.fromEntries(ids.map((id) => [`/x/${id}`, { id, by: 'me' }])), marks: { 'demos/old': mark, 'demos/kept': mark, [KEYS[6]]: mark } }));
    };
    const goods = (library) => JSON.stringify([files(library).filter((f) => !/^(cleanup|recycle)\/|^(idle|index|reports\/unused)\.json(\.\d+\.tmp)?$/.test(f)).sort().map((f) => [f, fs.readFileSync(path.join(library, f), 'utf8')]), inOrder(JSON.parse(fs.readFileSync(path.join(library, 'index.json'), 'utf8')))]);
    const SOME = [KEYS[0], KEYS[5], KEYS[7]]; // enough to delete: they go one by one
    const things = KEYS.map((key, i) => ({ key, kind: 'x', name: key, bytes: 1, code: `abcdef-${i + 1}` }));
    const lines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : []).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });

    const wrong = [];
    const tried = {};
    let count = 0;
    // stopped at the one with that number; false when it was through before that
    const stopped = (library, job, stop) => new Promise((ok, no) => { let through = false; new Worker(fileURLToPath(import.meta.url), { workerData: { workbench, library, job, stop } }).on('message', () => (through = true)).on('error', no).on('exit', () => ok(!through)); });
    const one = async (what, stop) => {
        const library = path.join(top, String(count++));
        make(library);
        const was = goods(library);
        const texts = Object.fromEntries(files(library).map((f) => [f, fs.readFileSync(path.join(library, f), 'utf8')]));
        if (what !== 'away') putAway(library, things, NOW);
        const some = await stopped(library, { away: { things }, back: { back: true }, delete: { gone: SOME } }[what], stop);
        const say = (more) => wrong.push(`${what} ${stop}：${more}`);
        try {
            const problems = settle(library);
            if (problems.length) say(problems.join('；'));
            const { bins, odd } = binsIn(library);
            if (odd.length) say(`看不懂 ${odd.join('、')}`);
            const index = JSON.parse(fs.readFileSync(path.join(library, 'index.json'), 'utf8'));
            const log = lines(path.join(library, 'cleanup/deleted.jsonl')).map((x) => x.key);
            for (const key of KEYS) {
                const mine = Object.keys(texts).filter((f) => placesOf(key).some((rel) => f === rel || f.startsWith(`${rel}/`)));
                const whole = (dir) => mine.every((f) => fs.existsSync(path.join(dir, f)) && fs.readFileSync(path.join(dir, f), 'utf8') === texts[f]);
                const bin = bins.find((b) => b.key === key);
                const home = inPlace(library, { key, places: placesOf(key) }, index);
                if (bin && !whole(path.join(bin.dir, 'files'))) say(`${key} 在回收处不全`);
                if (home && !whole(library)) say(`${key} 在原处不全`);
                if (home && bin) say(`${key} 两处都有`);
                if (!home && !bin && !(what === 'delete' && log.filter((k) => k === key).length === 1)) say(`${key} 不见了`);
                if (bin && log.includes(key)) say(`${key} 还在，却记着删了`);
            }
            for (const f of [...placesOf(`${half}.jpg`), 'demos/kept/index.html']) if (!fs.existsSync(path.join(library, f)) || fs.readFileSync(path.join(library, f), 'utf8') !== texts[f]) say(`没要挪的 ${f} 不全了`);
            const away = new Set(bins.map((b) => b.key));
            const gone = KEYS.filter((k) => !away.has(k) && !inPlace(library, { key: k, places: placesOf(k) }, index));
            bringBack(library, bins);
            if (what !== 'delete' && goods(library) !== was) say('放回来和原来不一样');
            if (what === 'delete') for (const f of Object.keys(texts)) if (f !== 'index.json' && !gone.some((k) => placesOf(k).some((rel) => f === rel || f.startsWith(`${rel}/`))) && (!fs.existsSync(path.join(library, f)) || fs.readFileSync(path.join(library, f), 'utf8') !== texts[f])) say(`没删的 ${f} 不一样了`);
            if (files(library).some((f) => f.startsWith('recycle/'))) say('回收处还剩东西');
        } catch (err) {
            say(err.stack);
        }
        remove(library);
        return some;
    };
    // four of each side by side: most of the time goes into starting a thread
    await Promise.all(['away', 'back', 'delete'].map(async (what) => {
        let [next, end] = [1, Infinity];
        await Promise.all([1, 2, 3, 4].map(async () => { while (next < end) { const stop = next++; if (!(await one(what, stop))) end = Math.min(end, stop); } }));
        tried[what] = end - 1;
    }));
    console.log(JSON.stringify({ tried, wrong }));
}
