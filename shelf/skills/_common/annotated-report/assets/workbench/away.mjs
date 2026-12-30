// away.mjs — a report taken along to where the workbench is not. `takeAlong` makes its page so that it stands alone, as it
// is in the workbench at this moment; `bringBack` puts what was written on it with the notes on the same report.
import fs from 'node:fs';
import path from 'node:path';
import { inlineAnnotate, plainTemplates, topOf, withLayer } from '../inline.mjs';
import { TYPES, asScript, bringNote, changeNotes, listWriter, readJson, writeJson } from './lib.mjs';
import { blobPath, current, oldDir, reportsOf, takeIn } from './editions.mjs';
import { NOTE, noteFrom } from './line.js';

const MB = 2 ** 20;
const LIMIT = 15 * MB; // a page on the web holds 16 MB, with the pictures and clips written into it
const PAGE = /\.html?$/i;
const dirOf = (data) => path.join(data.library, 'snapshots');
const recordOf = (data, id, code) => path.join(dirOf(data), `${id}-${code}.json`);
const find = (data, id) => reportsOf(data).find((r) => r.id === id);

// One page with everything in it. With pages that go with the report, or too much for one page: a folder, everything beside.
export function takeAlong(data, id) {
    const r = find(data, id);
    if (!r) throw new Error(`没有「${id}」这份报告。有哪几份看 wb report`);
    const now = current(r);
    const e = now.old ? { ...now, ...takeIn(data, id, oldDir(data, id)) } : now; // from before there were editions: only its folder
    const at = new Date();
    const said = at.toLocaleString('sv'); // 2026-12-29 17:05:12
    const [code, when] = [said.replace(/[-:]/g, '').replace(' ', '-'), said.slice(5, 16)];
    const address = new RegExp(`/r/${id}/f/([0-9a-f]{16}\\.\\w{2,5})`, 'g');
    const sizeOf = (blob) => fs.statSync(blobPath(data, id, blob), { throwIfNoEntry: false })?.size;
    if (!e.page || sizeOf(e.page) === undefined) throw new Error(`「${id}」的网页在素材库里找不到了。原来的网页还在的话，先跑 wb report 补上`);
    const pages = Object.entries({ ...e.files, 'index.html': e.page }).filter(([name, blob]) => PAGE.test(name) && sizeOf(blob) !== undefined).map(([name, blob]) => ({ name, html: fs.readFileSync(blobPath(data, id, blob), 'utf8') }));
    const used = pages.flatMap((p) => [...p.html.matchAll(address)].map((m) => m[1])).filter((blob) => sizeOf(blob) !== undefined);
    const inside = used.reduce((n, blob) => n + (sizeOf(blob) * 4) / 3, 0);
    const apart = pages.length > 1 || inside > LIMIT;

    const as = { source: `工作台的报告 ${id}`, title: r.name || id };
    const own = `${listWriter()}${asScript('away.js')}`.replace(/^\s*\/\/.*\n/gm, '');
    let left = false;
    const stands = ({ name, html }) => {
        const up = '../'.repeat(name.split('/').length - 1);
        const whole = html.replace(address, (all, blob) => (!used.includes(blob) ? all : apart ? `${up}f/${blob}` : `data:${TYPES[path.extname(blob)]};base64,${fs.readFileSync(blobPath(data, id, blob), 'base64')}`));
        const cut = topOf(whole);
        const layer = withLayer(plainTemplates(whole.slice(cut)), as);
        left ||= layer.left;
        const page = layer.ours || layer.left ? layer.html : inlineAnnotate(layer.html, { ...as, ...(name === 'index.html' ? {} : { page: name, pageName: path.basename(name).replace(PAGE, ''), home: `${up}index.html` }) });
        const me = JSON.stringify({ id, n: now.n, code, when, title: as.title, shut: layer.left || undefined }).replace(/</g, '\\u003c');
        const lead = `<meta charset="utf-8">${/<meta[^>]+name=["']?viewport/i.test(whole) ? '' : '<meta name="viewport" content="width=device-width,initial-scale=1">'}`;
        return `${whole.slice(0, cut) || '<!doctype html>'}\n${lead}<script>(()=>{${`window.__annotateMax=${NOTE};\n${own}beginAway(${me});`.replace(/<\/script/gi, '<\\/script')}})()</script>\n${page}`;
    };
    // always the same place: the newest is the one to send, and sent again from there it keeps its address
    const [single, folder] = [path.join(dirOf(data), `报告-${id}.html`), path.join(dirOf(data), `报告-${id}`)];
    const out = pages.map((p) => [apart ? path.join(folder, p.name) : single, stands(p)]);
    for (const old of [single, folder]) fs.rmSync(old, { recursive: true, force: true });
    for (const [file, page] of out) (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, page));
    if (apart) for (const blob of new Set(used)) (fs.mkdirSync(path.join(folder, 'f'), { recursive: true }), fs.copyFileSync(blobPath(data, id, blob), path.join(folder, 'f', blob)));
    writeJson(recordOf(data, id, code), { report: id, n: now.n, updated: now.updated, page: e.page, at: at.toISOString() });
    const size = out.reduce((n, [, page]) => n + Buffer.byteLength(page), 0) + (apart ? [...new Set(used)].reduce((n, blob) => n + sizeOf(blob), 0) : 0);
    return { file: apart ? path.join(folder, 'index.html') : single, folder: apart ? folder : null, pages: pages.length, big: size > LIMIT, n: now.n, when, size, left };
}

// ---- and back ----
const bare = (s) => String(s || '').replace(/…$/, '').replace(/\s/g, '');
// a number that is no character's is shown as 「\ufffd」 by a browser
const letter = (n) => (n > 0 && n < 0x110000 && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '\ufffd');
const plain = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, n, x, name) => (name ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[name.toLowerCase()] ?? all : letter(n ? +n : parseInt(x, 16))));
// what a page says, and what its pictures are called, with no spaces: the way a note's words are looked for on it (annotate.js)
const wordsOf = (html) => {
    const body = html.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi, '');
    return [body.replace(/<[^>]*>/g, ''), ...[...body.matchAll(/\salt\s*=\s*"([^"]*)"/gi)].map((m) => m[1])].map((s) => bare(plain(s)));
};
// The same note again changes nothing, also when it was dealt with, taken away or reworded here since. Reworded on the page
// it was written on, it is reworded here too. A number that is another note's here, on another report or anywhere else, is
// not taken: that one stays as it is.
export function bringBack(data, { report: id, n, code, notes }) {
    const r = find(data, id);
    if (!r) throw new Error(`这些批注是写在「${id}」那份报告上的，这个工作台里没有它。看看是不是别的项目的。这一份没有收`);
    if (!notes.length) throw new Error('里面一条批注也没有，没有东西可收');
    const last = current(r);
    const from = (c) => (/^\d{8}-\d{6}$/.test(c) ? readJson(recordOf(data, id, c), null) : null);
    const got = { name: r.name || id, n, now: last, known: from(code), notes: [], lost: [] };
    changeNotes(data, (all) => {
        let pos = 0;
        for (const [i, x] of notes.entries()) {
            const page = from(x.code || code);
            const on = r.editions.find((e) => e.n === (page?.n ?? n)) || last;
            const at = new Date(parseInt(x.id.slice(0, 8), 36) || Date.now()); // a note's number begins with when it was written
            pos = Math.max(pos + 1, +at); // in the order they are listed in there
            let made;
            try {
                made = noteFrom({ ...x, quote: x.quote || '', note: x.note || x.tag || '', at: at.toISOString(), pos, on: on.n, ...(x.kind === 'n' ? {} : { off: x.off || 0 }) }, { report: id, n: on.n, editions: r.editions, pictures: new Set(), build: page?.updated, view: `#/play/${id}` });
            } catch (err) {
                throw new Error(`第 ${i + 1} 条（编号 ${x.id}）收不进来，这一份都没有收：${err.message}`);
            }
            if (x.bare) delete made.tag; // nobody said
            got.notes.push({ ...x, ...bringNote(all, x.id, { ...made, via: `报告静态页 ${code}`, saved: new Date().toISOString() }, (old) => old.report === id) });
        }
    });
    // They are in by now: whether the words they are on are still there is only something to say
    if (last.page) try {
        const pages = Object.entries({ ...last.files, 'index.html': last.page }).filter(([name]) => PAGE.test(name));
        const says = new Map(pages.map(([name, blob]) => [name, fs.existsSync(blobPath(data, id, blob)) ? wordsOf(fs.readFileSync(blobPath(data, id, blob), 'utf8')) : null]));
        // of a thing on the page the beginning is enough: what is folded away in it was not in the quote
        const gone = (x) => { const [all, q] = [says.get(x.page || 'index.html'), bare(x.quote).slice(0, x.kind === 'e' ? 24 : undefined)]; return all !== null && x.kind !== 'n' && q && !/^<.*>$/.test(x.quote) && !all?.some((s) => s.includes(q)); };
        got.lost = got.notes.filter((x) => x.is !== 'other' && gone(x));
    } catch (err) {
        got.unread = err.message;
    }
    return got;
}
