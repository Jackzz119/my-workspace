// overview.mjs — the overview as data and as a file: ask the sources, put them together, write a page that needs no server.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { HERE, changeNotes, everyNote, openData, readJson, writeJson } from './lib.mjs';
import { CHANGED, answered, loose, merge, renamer, settle } from './merge.mjs';
import { inlineAnnotate } from '../inline.mjs';

// an id as it is now, whatever it was called when it was written down
export const nowId = (data) => renamer({ ...data.config.overview?.rules?.renamed, ...readJson(data.auto('overview.json'), {}).rules?.moves });
export const readDecisions = (data) => everyNote(data).decisions || [];
// While the buttons are closed nothing chosen before stays chosen: opened again, it is asked again. What somebody has started on did happen.
export const shut = (decisions = [], at = new Date().toISOString()) => decisions.filter(loose).map((d) => (d.void = { at, why: '按钮关过' }));
// Each source is a command of the project's: it prints { items, facts }. One that fails keeps what it said last time, and so
// does one that suddenly says less than half of it: more likely half a page was read than half the work was finished.
const FEW = 4;
// Two readings may run at once, and the one that began first may end last. Each notes when it began, and what is put down is
// always the newest answer and the newest try, whoever comes to write last.
export function collect(data, problems = [], { accept } = {}) {
    const tries = (data.config.overview?.sources || []).map((s) => {
        const began = Date.now();
        const run = spawnSync(s.command, { encoding: 'utf8', shell: true, cwd: data.at('.'), windowsHide: true, timeout: Math.min(s.seconds || 60, 60) * 1e3, maxBuffer: 2 ** 26 });
        try {
            if (run.status !== 0) throw new Error(run.error?.code === 'ETIMEDOUT' ? `${s.seconds || 60} 秒还没读完，停了` : (run.stderr || `退出码 ${run.status}`).trim().slice(-200));
            const said = JSON.parse(run.stdout);
            if (!Array.isArray(said.items)) throw new Error('没有 items');
            return { id: s.id, began, said };
        } catch (err) {
            return { id: s.id, began, error: err.message };
        }
    });
    // under the lock choices are made under, so that nobody chooses, or starts, on a list that is being replaced
    return changeNotes(data, (notes, all) => {
        const { sources = [], ...set } = openData(data.root).config.overview || {}; // as the settings are now, not when this began
        const read = sources.map((s) => {
            const file = data.auto(`sources/${s.id}.json`);
            const had = readJson(file, null) || {};
            const now = tries.find((t) => t.id === s.id);
            let kept = had;
            if (now) {
                const few = !s.passing && now.said && had.items?.length >= FEW && now.said.items.length < had.items.length / 2 && accept !== s.id;
                const error = few ? `只读到 ${now.said.items.length} 件，上次有 ${had.items.length} 件，先当没读全。真的少了就跑 wb accept ${s.id}` : now.error;
                if (!error && now.began >= (had.began ?? 0)) kept = { ...had, at: now.said.at || new Date(now.began).toISOString(), items: now.said.items, facts: now.said.facts, unsure: now.said.unsure, began: now.began };
                kept = { ...kept, id: s.id, name: s.name, tried: now.began >= (had.tried?.began ?? 0) ? { began: now.began, error } : had.tried };
                writeJson(file, kept);
            }
            const { tried, began, ...rest } = kept;
            const error = tried?.error || (kept.items ? undefined : '还没读过');
            if (error) problems.push(`总览：${s.name}读不到，${error}`);
            if (kept.unsure?.length) problems.push(`总览：${s.name}里有 ${kept.unsure.length} 件分不清是不是这个项目的，没有列：${kept.unsure.join('、')}`);
            return { ...rest, items: kept.items || [], id: s.id, name: s.name, adds: s.adds, passing: s.passing, ok: !error, error, known: !!kept.items };
        });
        const was = readJson(data.auto('overview.json'), null);
        const rules = settle(set.rules, was?.rules, read, all.decisions, problems);
        const today = renamer({ ...rules.renamed, ...rules.moves });
        const move = (x) => { const id = x.thing && today(x.thing); if (id !== x.thing) Object.assign(x, { renamed: x.thing, thing: id, ...(x.addr ? { addr: x.addr.replace(`总览/${x.thing}`, `总览/${id}`) } : {}) }); };
        notes.forEach(move);
        (all.decisions || []).forEach(move);
        const out = merge(read, { ...set, rules, was, notes, decisions: all.decisions, dropped: all.dropped });
        // the wording changed under a choice: it stops holding for good. One somebody has started on stays, it did happen
        for (const d of all.decisions || []) {
            const t = out.things.find((x) => x.id === d.thing);
            if (t?.ask && !d.void && !d.taken && d.mark !== t.ask.mark) d.void = { at: out.at, why: CHANGED };
            // nobody asks it any more, and every source could say so: should it be asked again, that is another time
            else if (loose(d) && !t?.ask && read.every((s) => s.ok || s.known)) d.void = { at: out.at, why: '这件事中间不问了', gone: true };
        }
        if (set.decide !== true) shut(all.decisions, out.at);
        writeJson(data.auto('overview.json'), out);
        return answered(out, all.decisions || [], set.decide === true);
    });
}

// the browser files as one script: no import, no export
export const bundle = () => ['text.js', 'overview.js'].map((f) => fs.readFileSync(path.join(HERE, f), 'utf8').replace(/^import .*$/gm, '').replace(/^export (?=const|function|async)/gm, '')).join('\n');
const LIMIT = 3 * 2 ** 20;
export function snapshot(data, view) {
    const two = (n) => String(n).padStart(2, '0');
    const d = new Date(view.at);
    const code = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
    const dir = path.join(data.library, 'snapshots');
    const title = `${data.config.title} 总览`;
    const css = ['style.css', 'overview.css'].map((f) => fs.readFileSync(path.join(HERE, f), 'utf8')).join('\n');
    const safe = JSON.stringify(view).replace(/</g, '\\u003c');
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${css}</style></head><body><main></main><script>(()=>{${bundle().replace(/<\/script/gi, '<\\/script')}
const view=${safe};
const main=document.querySelector('main');
const layer=()=>window.__annotate;
const page=mount(main,{mode:'snapshot',decide:async(t,choice)=>{for(const n of layer().notes().filter((n)=>n.extra?.thing===t.id&&n.tag&&n.extra.mark))layer().remove(n.id);if(choice){const o=t.ask.options.find((x)=>x.id===choice);layer().put(document.getElementById('t-'+t.id),o.label,{mark:t.ask.mark});return{choice,at:new Date().toISOString()}}}});
const tell=()=>page.notes(layer().notes().map((n)=>({...n,...n.extra})));
const back=()=>{for(const n of layer().notes())if(n.extra?.mark){const t=view.things.find((x)=>x.id===n.extra.thing);const o=t?.ask?.options.find((x)=>x.label===n.tag);if(o)t.answer={choice:o.id,at:n.at}}};
addEventListener('DOMContentLoaded',()=>{Object.assign(layer(),{about:(el)=>page.about(el),extra:(t)=>({el:document.createElement('span'),read:()=>({thing:t.thing,was:t.was})}),label:plainly,stamp:(n)=>'（编号 '+n.id+'）',changed:tell});back();page.update(view);tell();layer().repaint()});
})()</script></body></html>`;
    const page = inlineAnnotate(html, { source: `总览快照 ${code}`, title });
    if (page.length > LIMIT) throw new Error(`快照有 ${(page.length / 2 ** 20).toFixed(1)} MB，超过 3 MB`);
    fs.mkdirSync(dir, { recursive: true });
    writeJson(path.join(dir, `${code}.json`), view);
    const file = path.join(dir, `总览-${code}.html`);
    fs.writeFileSync(file, page);
    return { file, code, size: page.length };
}

// What the reader copied out of a snapshot, told apart again: [{ id, addr, thing, tag, note }]
export function readPasted(text) {
    const head = /^批注｜.*（总览快照 (\d{8}-\d{4})）\s*$/m.exec(text);
    if (!head) throw new Error('这不是从总览快照里复制出来的：第一行要有「总览快照」和时间');
    const out = [];
    for (const line of text.slice(head.index + head[0].length).split(/\r?\n/)) {
        const m = /^\d+\. \[(总览\/([\w.-]+)[^\]]*|留言)\]（编号 ([\w-]+)）/.exec(line);
        if (m) out.push({ id: m[3], addr: m[2] ? m[1].split(' · ').slice(0, 2).join(' · ') : '', thing: m[2] || '', tag: m[2] ? m[1].split(' · ')[2] || '' : '', lines: [] });
        else out.at(-1)?.lines.push(line);
    }
    return { code: head[1], notes: out.map(({ lines, ...n }) => ({ ...n, note: lines.join('\n').trim() })) };
}
