// parts.js — components: one .mjs each, drawn with nothing but what is handed over here. One that breaks shows a line in
// its own place; the rest of the page never notices.
import { h as make, md } from './text.js';

export const VERSION = 1; // goes up only when something is taken away or changes its meaning
export const MINOR = 1; // goes up when something is added; a part may ask for the least it needs: min
// 1.1: about, settle, picture, report, say, steps, whole, linked
const LENT = ['about', 'settle', 'picture', 'report', 'say', 'steps', 'whole', 'linked'];
const SLOW = 5000;
const line = (title, what, why) => make('div', { class: 'fail', role: 'note' }, make('b', null, `「${title}」${what}`), make('small', null, why));
const within = (promise) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('等了 5 秒还没画完')), SLOW))]);

// where: the box it may fill.   spec: { file, data }   shell: what the workbench lends, and broken(), called when the part could not be drawn
export async function put(where, { file, title = file, data }, shell) {
    const stop = new AbortController();
    const fail = (what, err) => (where.replaceChildren(line(title, what, err.message || String(err))), shell.broken?.({ file, what, why: err.message || String(err) }));
    let part;
    try {
        part = (await within(import(file))).default;
    } catch (err) {
        return fail('没载入', err), stop;
    }
    if (!part || part.api !== VERSION) return fail('要换新写法', new Error(`它按第 ${part?.api ?? '？'} 版约定写的，这个工作台是第 ${VERSION} 版`)), stop;
    if ((part.min || 0) > MINOR) return fail('要等工作台更新', new Error(`它要约定 ${VERSION}.${part.min}，这个工作台是 ${VERSION}.${MINOR}`)), stop;
    title = part.title;
    if (data === undefined || data === null) return where.replaceChildren(make('p', { class: 'dim' }, `${title}：没有记录`)), stop;
    try {
        const wrong = part.check?.(data);
        if (wrong) return fail('的数据不对', new Error(wrong)), stop;
        // a handler that throws, now or later, marks this part and no other
        const guard = (f) => (e) => { try { Promise.resolve(f(e)).catch((err) => fail('出错了', err)); } catch (err) { fail('出错了', err); } };
        const h = (tag, props, ...kids) => make(tag, props && Object.fromEntries(Object.entries(props).map(([k, v]) => [k, k.startsWith('on') && typeof v === 'function' ? guard(v) : v])), ...kids);
        const note = (key, name, el) => (el.setAttribute('data-anchor', [shell.card ? `${shell.card.id}` : '', part.id, key].filter(Boolean).join('/')), el.setAttribute('data-name', name), el);
        const ctx = Object.freeze({ h, md, note, image: shell.image, link: shell.link, decide: shell.decide, card: shell.card || null, signal: stop.signal, ...Object.fromEntries(LENT.map((k) => [k, k === 'about' ? structuredClone(shell.about ?? null) : shell[k] || (() => '')])) });
        const drawn = await within(Promise.resolve(part.draw(ctx, structuredClone(data))));
        drawn ? where.replaceChildren(drawn) : where.replaceChildren();
    } catch (err) {
        stop.abort();
        fail('没画出来', err);
    }
    return stop;
}
