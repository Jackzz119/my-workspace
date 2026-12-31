// overview.js — the one page that says how everything stands. One thing is one <li>, known by its id and nothing else;
// an update changes only the things that changed, never while somebody writes, and keeps what is on screen where it is.
// The workbench, the snapshot file and nothing-but-a-browser all draw with this same code.
import { h, inline, md, nameOf, nameless, numberOf, orSay } from './text.js';

// an address as the reader sees it: the name, without the number it is kept under
export const plainly = (loc) => String(loc || '').replace(/^总览\/[\w.-]+ · /, '').replace(/^(单子|报告)\/[^/]+\//, '');
export const LANES = [['you', '等你定'], ['bad', '出问题和风险'], ['doing', '在做'], ['hold', '在等'], ['path', '走到哪了'], ['queue', '排队'], ['done', '最近做完']];
const FOLDED = new Set(['queue', 'done']);
export const laneName = (id) => LANES.find(([k]) => k === id)?.[1] || id;
// The parts of this page that are no things have an address of their own now. Before, a note on one said which in the row it
// was, and the row has changed since: 「在做」 stood third, behind the surroundings and what went wrong. Where such a path
// leads today, and to which lane; null for any other
export function placeNow(path) {
    const [, at, more] = /^body > main:nth-child\(\d+\)(?: > div:nth-child\(\d+\))? > (header:nth-child\(1\)|p:nth-child\(2\)|nav:nth-child\(3\)|div:nth-child\(4\))(?: > (.+))?$/.exec(path || '') || [];
    const steps = more?.split(' > ') || [];
    if (!at) return null;
    const [, kind, k] = (at.startsWith('div') && /^(\w+):nth-child\((\d)\)$/.exec(steps[0])) || [];
    if (!kind) return { path: ['#overview', at, ...steps].join(' > ') };
    const beside = kind === 'div'; // the one box in the row that holds two: the surroundings, then what went wrong
    const lane = beside ? (steps[1]?.startsWith('section') ? 'bad' : 'facts') : { 1: 'you', 2: 'doing', 3: 'doing', 4: 'hold', 5: 'path', 6: 'queue', 7: 'done' }[k];
    return lane ? { lane, path: [`#lane-${lane}`, ...steps.slice(beside ? 2 : 1)].join(' > ') } : null;
}
// what a note remembers of the thing it was written on, and what is compared later
export const words = (t) => [t.line, t.stuck].filter(Boolean).join('。').replace(/。+/g, '。');
export const wasOf = (t) => ({ lane: t.lane, text: words(t) });
export const clock = (when, day = true) => {
    const d = new Date(when);
    if (isNaN(d)) return '';
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return day ? `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${hm}` : hm;
};
// how long something has waited. The project says since when; a page that stays open counts on by itself
export const waited = (since, now) => {
    const m = (now - Date.parse(since)) / 6e4;
    return !(m >= 0) ? '' : m < 1 ? '不到 1 分钟' : m < 60 ? `${Math.floor(m)} 分钟` : m < 2880 ? `${Math.round(m / 60)} 小时` : `${Math.round(m / 1440)} 天`;
};
// a name of either script, set in a sentence with the space Chinese puts beside Latin letters
const spaced = (s) => s.replace(/([\u4e00-\u9fff])([A-Za-z0-9])/g, '$1 $2').replace(/([A-Za-z0-9])([\u4e00-\u9fff])/g, '$1 $2');
// what may follow a number in a whole address, down to one remark: it ends where the sentence goes on
const REST = '(?:[/?#][^\\s（）()，。、；：！？「」『』【】《》<>"\'|]*[^\\s（）()，。、；：！？「」『』【】《》<>"\'|.,;:!?])?';
const near = (when, now) => (new Date(when).toDateString() === new Date(now).toDateString() ? clock(when, false) : clock(when));

// every number the project knows how to link (view.refs) becomes a link, wherever the text came from; never inside a button
export function linked(el, refs = []) {
    if (!el || !refs.length) return el;
    // the whole address of one, written out, is shown as its number
    const exact = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const whole = refs.map((r) => new RegExp(`^${r.href.split('$&').map(exact).join(`(${r.find})`)}${REST}$`));
    for (const a of el.querySelectorAll('a[href]')) {
        const said = a.textContent === a.getAttribute('href') && whole.map((w) => w.exec(a.textContent)?.[1]).find(Boolean);
        if (!said) continue;
        a.textContent = said;
        a.classList.add('ref');
        // the space that ended the address, before a sign that needs none
        if (a.nextSibling?.nodeType === 3) a.nextSibling.data = a.nextSibling.data.replace(/^ +(?=[、，。；：）])/, '');
    }
    const find = new RegExp(refs.map((r) => `(${r.href.endsWith('$&') ? `${exact(r.href.slice(0, -2))}(?:${r.find})${REST}|` : ''}${r.find})`).join('|'), 'g');
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (n) => (n.parentElement.closest('a,button,summary,textarea') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    const texts = [];
    while (walk.nextNode()) texts.push(walk.currentNode);
    for (const n of texts) {
        const out = [];
        let at = 0;
        for (const m of n.data.matchAll(find)) {
            const r = refs[m.slice(1).findIndex((x) => x !== undefined)];
            const base = r.href.endsWith('$&') && m[0].startsWith(r.href.slice(0, -2)) ? r.href.slice(0, -2) : '';
            const said = new RegExp(`^(?:${r.find})`).exec(m[0].slice(base.length))[0];
            out.push(n.data.slice(at, m.index), h('a', { href: base ? m[0] : r.href.replace('$&', said), target: '_blank', rel: 'noopener noreferrer', class: 'ref' }, said));
            at = m.index + m[0].length;
        }
        if (at) n.replaceWith(...out, n.data.slice(at));
    }
    return el;
}

// where a choice stands: put down and still the reader's to take back, being worked on, or over
export const stands = (a) => (a.result ? 'over' : a.taken ? 'taken' : 'kept');
// Nothing here is sent to anybody. That is said once on a screen, on a line that stays in sight, and not again at each thing.
// mine: { href, n }, where the reader's own notes are listed with what was answered, when the page has no entry for that
export function sayLine({ to = '处理的人', mode, n = 0, mine } = {}) {
    const bar = document.querySelector('.top');
    return h('p', { class: 'say-when', role: 'status', style: `--bar:${bar?.offsetHeight || 0}px` }, n > 0 && h('b', null, `已存 ${n} 条`), mine?.n > 0 && h('a', { href: mine.href }, '看写过的和回复'), mode === 'snapshot' ? `写完点「复制全部」，在聊天里贴给 ${to}。` : `想说什么，点「批注」写下来。都写好了，在聊天里说一声，${to} 才会来处理。`);
}
// One thing to settle, drawn the same wherever it is shown; it is one record. env: { decide(t, choice), write(), again(focus), mode, to, refs }
// told: the page around it has said already that the source cannot be read.   skip(show): leave out what the page around it shows already.   both: say what else the choice covers
export function askView(t, { decide, write, again, mode, now = Date.now(), to = '处理的人', refs, skip = () => false, both, told, off, closed }) {
    giveWay();
    const a = t.answer;
    const box = h('div', { class: 'settle' });
    const wrong = h('p', { class: 'wrong', role: 'alert', hidden: true });
    const send = async (choice) => {
        for (const b of box.querySelectorAll('button')) b.disabled = true;
        try {
            t.answer = (await decide(t, choice)) || undefined;
            again();
        } catch (err) {
            for (const b of box.querySelectorAll('button')) b.disabled = false;
            Object.assign(wrong, { hidden: false, textContent: err.message || '没存上，再点一次试试。' });
        }
    };
    const undo = h('button', { 'data-key': 'undo', disabled: off, onclick: () => send(null) }, '撤回');
    const quotes = (t.ask.show || []).filter((s) => !skip(s)).map((s) => h('div', { class: 'quote' }, h('p', { class: 'src' }, s.link && h('a', { href: s.link.href, target: '_blank', rel: 'noopener noreferrer', class: 'ref' }, s.link.text), s.title), md(s.text)));
    const { failed, before } = a ? {} : t.ask;
    box.append(...[failed && h('p', { class: 'old' }, h('b', null, '上次没做成'), spaced(`：${failed.text}。${near(failed.at, now)} ${failed.who}写的。要再做一次就重新点。`.replace(/。。/, '。'))), before && h('p', { class: 'dim' }, spaced(`你上次点的「${before.label}」已经处理完：${before.text}。后来内容变了，请看新的。`.replace(/。。/, '。'))), t.ask.stale && h('p', { class: 'old' }, t.ask.why ? `你点过「${t.ask.stale}」，现在不算了：${t.ask.why}。${t.ask.hidden || t.ask.old || closed || !t.ask.options?.length ? '' : '要重新点。'}` : `内容在你上次点「${t.ask.stale}」以后变了，那次不算，请重新看。`), t.ask.withdrawn && !a && h('p', { class: 'dim' }, spaced(`你在 ${clock(t.ask.withdrawn, false)} 撤回了。${to}还没动手，不会去做。`)), ...quotes, both && h('p', { class: 'both' }, both)].filter(Boolean));
    if (a) {
        const o = t.ask.options?.find((x) => x.id === a.choice) || {};
        const at = mode === 'snapshot' ? 'copy' : stands(a);
        const say = { copy: '只记在这份文件里。', kept: `${to}动手之前都能撤回。`, taken: `${near(a.taken?.at || 0, now)} ${a.taken?.who}开始处理了，还没有结果。不能再撤回，要改就写一句。${a.changed ? '开始以后内容变过，上面是你同意时的原文；有了结果再按新内容问你。' : ''}`, over: `${near(a.result?.at || 0, now)} ${a.taken?.who}处理完了：${a.result?.text}` }[at];
        box.append(h('div', { class: 'answered', role: 'status' }, h('p', null, h('b', null, `已记下：${a.label || o.label || a.choice}`), spaced(say)), at !== 'over' && h('p', null, o.next), h('div', { class: 'row' }, (o.write || at === 'taken' || at === 'over') && h('button', { class: 'main', onclick: write }, o.write || '写一句'), at !== 'taken' && at !== 'over' && undo), off && at === 'kept' && h('p', { class: 'old' }, '工作台没开着，现在不能撤回。'), wrong));
    } else if (t.ask.old) box.append(h('div', { class: 'choices' }, h('p', { class: 'q' }, t.ask.question), told ? h('p', { class: 'dim' }, '现在点不了，要说的可以先写下来。') : h('p', { class: 'old' }, spaced(`这件事是 ${near(t.ask.old.at, now)} 读到的，${t.ask.old.source}现在读不到，可能已经变了。读到了才能点，要说的可以先写下来。`)), h('div', { class: 'row' }, h('button', { onclick: write }, '写一句'))));
    // a word of it had to be taken out: agreeing to what is left would send something else than was read
    else if (t.ask.hidden) box.append(h('div', { class: 'choices' }, h('p', { class: 'q' }, t.ask.question), h('p', { class: 'old' }, '原文里有不能显示的内容，请在聊天里定。')));
    // the project has not opened the buttons yet, or nobody wrote what there is to choose from
    else if (closed || !t.ask.options?.length) box.append(h('div', { class: 'choices' }, h('p', { class: 'q' }, t.ask.question), t.ask.then && h('p', { class: 'dim' }, t.ask.then), h('p', { class: 'dim' }, spaced(closed ? `这里的按钮还没打开，现在只能看。定了就在聊天里告诉${to}，或者写一句。` : '这件事没有现成的选项，想怎么做直接写。')), h('div', { class: 'row' }, h('button', { 'data-clear': '', onclick: write }, '写一句'))));
    else box.append(h('div', { class: 'choices' }, h('p', { class: 'q' }, t.ask.question), h('div', { class: 'row' }, t.ask.options.map((o, i) => h('button', { class: i ? '' : 'main', 'data-key': `o-${o.id}`, disabled: off, onclick: () => send(o.id) }, o.label))), off && h('p', { class: 'old' }, '工作台没开着，现在点不了。开了以后这里会自己变回来。'), h('p', { class: 'dim' }, `${t.ask.then || ''}${mode === 'snapshot' ? '' : spaced(`${to}动手之前都能撤回。`)}`), wrong));
    return linked(box, refs);
}

// where a thing is on its track, with the names of the steps under it
const whereOf = (t, name) => (name ? `到「${name}」` : '走到哪不知道'); // no source can say: then no step is marked
const trackLine = (t, steps) => h('span', { class: `track-line${t.wait === 'you' ? ' you' : ''}`, style: `grid-template-columns:repeat(${steps.length || 1},minmax(0,1fr))`, role: 'img', 'aria-label': steps[t.at] ? `走到「${steps[t.at]}」，第 ${t.at + 1} 步，共 ${steps.length} 步` : whereOf(t) }, steps.map((_, i) => h('i', { class: i < t.at ? 'past' : i === t.at ? 'now' : '' })));
export const stepLine = (t, steps) => h('div', { class: 'stepped on-its-own' }, trackLine(t, steps),
    h('span', { class: 'stepnames', style: `grid-template-columns:repeat(${steps.length},minmax(0,1fr))`, 'aria-hidden': 'true' }, steps.map((s, i) => (i === t.at ? h('b', null, s) : h('span', null, s)))));
// words somebody else wrote, as they are; folded only when they are long
export function whole(text, refs) {
    const box = h('div', { class: 'quote' }, md(text));
    if (text.length < 420) return linked(box, refs);
    box.classList.add('cut');
    const more = h('button', { 'aria-expanded': 'false', onclick: () => { const on = box.classList.toggle('cut'); more.textContent = on ? '看全文' : '收起'; more.setAttribute('aria-expanded', String(!on)); } }, '看全文');
    return h('div', { class: 'whole' }, linked(box, refs), more);
}

// The note buttons float over the page. Where they would lie on a button that settles something, they move up above it.
let watching = false;
export function giveWay() {
    if (watching) return;
    watching = true;
    let asked = 0;
    const look = () => {
        asked = 0;
        const dock = document.querySelector('.ann-dock');
        if (!dock?.offsetHeight) return;
        const [left, right, top, high] = [dock.offsetLeft, dock.offsetLeft + dock.offsetWidth, dock.offsetTop, dock.offsetHeight]; // where it rests, whatever it has moved
        const rows = [...document.querySelectorAll('.settle button,[data-clear]')].map((b) => b.getBoundingClientRect()).filter((r) => r.height && r.right > left - 6 && r.left < right + 6).sort((a, b) => b.top - a.top);
        let up = 0;
        for (const r of rows) if (r.top < top - up + high + 6 && r.bottom > top - up - 6) up = top + high + 8 - r.top;
        document.documentElement.style.setProperty('--ann-up', `${up < innerHeight / 2 ? Math.round(up) : 0}px`);
    };
    const soon = () => (asked ||= requestAnimationFrame(look));
    addEventListener('scroll', soon, { passive: true });
    addEventListener('resize', soon);
    new ResizeObserver(soon).observe(document.body);
    new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open'] });
    soon();
}

// a page sent elsewhere may hold addresses of the machine it was made on: it says so beside them
const onlyHere = (el) => {
    for (const a of el.querySelectorAll('a[href]')) if (/^https?:\/\/(localhost|127\.0\.0\.1|[\w-]+\.localhost)([:/]|$)/i.test(a.getAttribute('href')) && !a.nextElementSibling?.matches('.only-here')) a.after(h('small', { class: 'only-here' }, '只能在这台电脑玩'));
};

const FEW = 3; // more tickets than this are told by their number
// Somebody has a note box open. One that was closed stands there a moment longer while it fades, and that one is inert
export const composing = (box = '.ann-composer') => [...document.querySelectorAll(box)].some((e) => !e.closest('[inert]'));

export function mount(root, { mode = 'live', now: tick = Date.now, decide = async () => {}, link = () => null, stay = () => false, folds = [], known = () => true, off = () => false, mine } = {}) {
    giveWay();
    let data;
    let notes = [];
    let waiting = null; // an update that came while somebody was writing
    let timer;
    const nodes = new Map(); // key → { el, sign }
    const opened = new Map(folds); // which folds the reader opened or closed
    const fresh = new Map(); // id → when it changed on screen
    const thing = (id) => data.things.find((t) => t.id === id);
    const anchor = (id) => `总览/${id}`;

    const fold = (key, on, props, ...kids) => h('details', { ...props, open: (opened.has(key) ? opened.get(key) : on) || undefined, ontoggle: (e) => opened.set(key, e.target.open) }, kids);
    const ticket = (l) => l && h('a', { href: l.href, target: '_blank', rel: 'noopener noreferrer', class: 'ref' }, l.text);
    // a thing with many tickets does not list them before its name: how many, and the way to where they stand together
    const isTicket = (l) => (data.refs || []).some((r) => new RegExp(`^(?:${r.find})$`).test(l.text));
    const grouped = (t) => !nameless(t) && data.things.some((x) => x.lane === 'path' && x.group === t.title);
    const manyOf = (t) => (t.links || []).filter(isTicket).length > FEW;
    const tickets = (t) => {
        const all = (t.links || []).filter((l) => l !== own(t));
        const many = all.filter(isTicket);
        if (!manyOf(t)) return all.map((l) => [ticket(l), ' ']);
        const words = `管 ${many.length} 张单`;
        const rest = all.filter((l) => !many.includes(l)).map((l) => [ticket(l), ' ']);
        return [grouped(t) ? h('button', { class: 'covers', 'data-key': 'covers', onclick: () => showGroup(t.title) }, words) : fold(`covers-${t.id}`, false, { class: 'covers' }, h('summary', null, words), many.map((l) => [ticket(l), ' '])), ' ', rest];
    };
    const comeTo = (el) => {
        for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
        el.tabIndex = -1;
        el.focus({ preventScroll: true });
        // clear of what stays at the top of the window, which takes two lines on a phone
        const stays = ['.top', '.say-when', ...(el.matches('.group') ? ['.step-names'] : [])].map((x) => document.querySelector(x)?.offsetHeight || 0);
        el.style.scrollMarginTop = `${stays.reduce((a, b) => a + b, 10)}px`;
        el.scrollIntoView({ block: el.offsetHeight > innerHeight * 0.7 ? 'start' : 'center' }); // a long one: from where it begins
    };
    const showGroup = (name) => {
        const li = nodes.get(`g-${name}`)?.el;
        if (!li) return;
        li.querySelector('details').open = true;
        comeTo(li);
        li.scrollIntoView({ block: 'start' });
    };
    // tickets its text speaks of, when it is linked to none: which of them it covers nobody said
    const unsaid = (t) => !t.about?.length && t.mentions?.length > 0 && h('small', { class: 'dim' }, `没写明管哪几张单，提到的有：${t.mentions.map((m) => m.id.toUpperCase()).join('、')}。`);
    const notesOn = (id) => notes.filter((n) => n.thing === id);
    const noteBox = (t) => {
        const list = notesOn(t.id).filter((n) => !n.tag || n.note !== n.tag);
        const now = wasOf(t);
        return list.length > 0 && h('ul', { class: 'mine' }, list.map((n) => {
            const moved = n.was?.text && (n.was.text !== now.text || n.was.lane !== now.lane);
            return h('li', null,
                h('b', null, n.state === 'done' ? '你的批注，处理过了' : t.lane === 'done' || t.gone ? '你的批注还没处理' : '你的批注'), h('span', null, n.note),
                n.reply && h('small', null, `回复：${n.reply}`),
                moved && h('small', { class: 'was' }, `你写的时候这条是：${n.was.lane !== now.lane ? `在「${laneName(n.was.lane)}」，` : ''}${n.was.text}`));
        }));
    };
    const stale = (t) => (t.old || []).map((o) => h('small', { class: 'dim' }, spaced(`${o.what}是 ${near(o.at, data.at)} 读到的，${o.source}现在读不到`)));
    // A source that cannot be read is said once, under the name of the lane. The things themselves say it only where they differ.
    const said = {}; // lane → { key, all }
    const from = (o) => `${o.source}|${o.at}`;
    const unread = (id, list) => {
        const olds = list.filter((t) => t.old);
        const many = {};
        for (const t of olds) if (t.old.length === 1) (many[from(t.old[0])] ||= []).push(t);
        const [key, same] = Object.entries(many).sort((a, b) => b[1].length - a[1].length)[0] || [];
        const all = !!same && same.length === list.length;
        said[id] = same && (all || same.length > 1) ? { key, all } : null;
        if (!said[id]) return '';
        const { source, at } = same[0].old[0];
        const what = same.every((t) => t.old[0].what === same[0].old[0].what) ? same[0].old[0].what : '';
        const when = near(at, data.at);
        return spaced(id === 'you' && all ? `这一栏是 ${when} 读到的，${source}现在读不到，可能已经变了。读到了才能点，要说的可以先写下来。` : all ? `这一栏是 ${when} 读到的，${source}现在读不到。` : `标着「旧的」的 ${same.length} 件，${what}是 ${when} 读到的，${source}现在读不到。`);
    };
    const told = (t) => t.old?.length === 1 && said[t.lane]?.key === from(t.old[0]) && said[t.lane];
    const oldTag = (t) => told(t) && !told(t).all && h('small', { class: 'doubt was-read' }, '旧的');
    const tail = (t, apart) => [!apart && read(t), t.hint && h('small', { class: 'dim' }, t.hint), t.lost ? h('small', { class: 'old' }, lost(t)) : t.gone && h('small', { class: 'old' }, spaced(`${t.left ? '不在做了，转到哪一栏看不出来' : '来源里没有这件事了'}，这是 ${near(t.gone, data.at)} 的内容`)), !t.ask?.old && !told(t) && stale(t), unsaid(t), noteBox(t)];
    const lost = (t) => spaced(`${{ started: `${t.answer?.taken?.who || data.to || '处理的人'}开始了，还没有结果`, chosen: '你定了，还没人开始', failed: '上次没做成，你还没重新定' }[t.lost] || '你还没定'}，记录里就没有这件事了。这是 ${near(t.gone, data.at)} 的内容，${data.to || '处理的人'}要来说清楚。`);
    const tag = (t) => [oldTag(t), fresh.has(t.id) && h('small', { class: 'fresh-tag' }, '刚更新')];
    const read = (t) => t.report && mode !== 'snapshot' && known(t.report) && h('a', { class: 'read-it', href: `/report/${t.report}`, 'data-key': 'report' }, '看报告');
    // a number that stands before the name as a link is not said again at its end
    // nor right at its start, unless the numbers are only counted there
    const bare = (t) => (t.links || []).reduce((s, l) => (!manyOf(t) && s.startsWith(l.text) && /^\s*[：:\s]\s*(?=\S)/.exec(s.slice(l.text.length)) ? s.slice(l.text.length).replace(/^\s*[：:]?\s*/, '') : s), atEnd(t));
    // no name: its number stands there instead, as the link it is, and not before it as well
    const own = (t) => nameless(t) && !manyOf(t) && (t.links || []).find((l) => l.text && l.text === numberOf(t, data.refs));
    const atEnd = (t) => (t.links || []).reduce((s, l) => (/[（(]([^（()）]+)[)）]$/.exec(s)?.[1] === l.text ? s.replace(/\s*[（(][^（()）]+[)）]$/, '') : s), nameOf(t, data.refs));
    const title = (t) => own(t) && !link(t) ? h('b', { class: 'name' }, ticket(own(t))) : (link(t) ? h('a', { href: link(t), class: 'name' }, bare(t)) : h('b', { class: 'name' }, bare(t)));
    // when it counts as done is for whoever does it: there for those who open it
    const means = (t, more) => (t.means || more) && fold(`means-${t.id}`, false, { class: 'means' }, h('summary', null, [more && '说明', t.means && '做到怎样算完'].filter(Boolean).join('，')), more && h('p', { class: 'line' }, inline(more)), t.means && h('p', { class: 'line' }, more && h('b', null, '做到怎样算完：'), inline(t.means)));
    const hands = (t) => t.crew?.map((c) => h('p', { class: 'at-work' }, h('b', null, spaced(`${c.who || '有人'}在做`)), c.now && `：${c.now}`));

    const state = (t) => {
        if (t.answer) return { taken: '开始了，还没有结果', over: t.answer.result?.failed ? '没做成' : '处理完了' }[stands(t.answer)] || `已记下：${t.answer.label || t.ask.options?.find((o) => o.id === t.answer.choice)?.label || t.answer.choice}`;
        if (t.ask.old) return '现在读不到';
        if (t.ask.failed) return '没做成，等你重新定';
        const long = t.since && waited(t.since, mode === 'snapshot' ? Date.parse(data.at) : tick());
        const wait = long ? `等了 ${long}` : '等你';
        return data.closed ? `${wait}。按钮还没打开，请在聊天里回` : wait;
    };
    // ---- one thing the reader has to settle: the number in its name is a link, so what folds it is a button beside it ----
    const asking = (t) => {
        const key = `ask-${t.id}`;
        const on = opened.has(key) ? opened.get(key) : !!t.open;
        const body = h('div', { class: 'body', id: `b-${t.id}`, hidden: !on }, askView(t, { told: !!told(t)?.all, off: off(), closed: data.closed, decide, mode, now: tick(), to: data.to, write: () => window.__annotate?.note(nodes.get(t.id).el), again: () => {
            opened.set(key, true);
            paint(t, true);
            (nodes.get(t.id).el.querySelector('[data-key=undo]') || nodes.get(t.id).el.querySelector('.choices button'))?.focus({ preventScroll: true });
            count();
        } }));
        const knob = h('button', { class: 'knob', 'data-key': 'fold', 'aria-expanded': String(on), 'aria-controls': `b-${t.id}`, 'aria-label': `展开：${nameOf(t, data.refs)}` });
        const turn = () => ((body.hidden = !body.hidden), opened.set(key, !body.hidden), knob.setAttribute('aria-expanded', String(!body.hidden)));
        return h('div', { class: 'ask' }, h('div', { class: 'ask-top', onclick: (e) => e.target.closest('a') || getSelection().toString() || turn() }, knob, h('h3', { class: 'name' }, nameOf(t, data.refs), tag(t)), h('p', { class: 'line' }, t.line), h('span', { class: `state${t.answer ? (stands(t.answer) === 'taken' ? ' open' : ' ok') : ''}` }, state(t))), body, means(t), tail(t));
    };

    // ---- one thing on a track of steps ----
    const track = (t) => trackLine(t, data.tracks?.[t.track]?.steps || []);
    const step = (t) => data.tracks?.[t.track]?.steps?.[t.at];
    const doubt = (t) => t.doubt && h('small', { class: 'doubt' }, data.doubt?.name || '没核对到');
    const onTrack = (t) => [h('span', { class: 'what' }, h('span', null, tickets(t), title(t), tag(t))), track(t), h('span', { class: 'here' }, whereOf(t, step(t))), h('span', { class: 'hold' }, t.stuck && t.stuck !== shared.get(t.group || '') && h('span', null, t.stuck), doubt(t), read(t)), h('span', { class: 'more' }, tail(t, true))];
    // what most of a group waits for is said once, under its name, when every one of them waits for something
    const shared = new Map();
    const common = (list) => {
        const n = {};
        for (const t of list) n[t.stuck || ''] = (n[t.stuck || ''] || 0) + 1;
        const [text, most] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
        return !n[''] && most > 1 && most > list.length / 2 ? text : '';
    };
    // the track they are on: of a list where one does not say, that of the others
    const wayOf = (list) => ({ title: laneName('path'), steps: [], ...list.map((t) => data.tracks?.[t.track]).find(Boolean) });
    // everything that waits for the same: one line that says how many are where, the things themselves under it
    const bundle = (name, list) => {
        const { steps, unit = '件' } = wayOf(list);
        const at = steps.map((_, i) => list.filter((t) => t.at === i).length);
        const lost = list.filter((t) => !steps[t.at]).length;
        const some = [...at.flatMap((n, i) => (n ? [`${n} ${unit}在 ${steps[i]}`] : [])), ...(lost ? [`${lost} ${unit}走到哪不知道`] : [])];
        const [odd, left] = [list.filter((t) => t.doubt).length, notes.filter((n) => n.state !== 'done' && list.some((t) => t.id === n.thing)).length];
        return h('summary', null, h('span', { class: 'what' }, h('b', { class: 'name' }, name), h('small', null, `${list.length} ${unit}`)),
            h('span', { class: `track-line sum${list.some((t) => t.wait === 'you') ? ' you' : ''}`, 'aria-hidden': 'true' }, at.map((n) => h('i', null, n ? h('b', null, n) : ''))),
            h('span', { class: 'some' }, some.join('，')), h('span', { class: 'hold' }, odd > 0 && h('small', { class: 'doubt' }, `${odd} ${unit}${data.doubt?.name || '没核对到'}`), left > 0 && h('small', { class: 'left' }, `${left} 条批注还没处理`)), shared.get(name) && h('span', { class: 'for-all' }, shared.get(name)));
    };
    // what stands still says first whom or what it waits for
    const halted = (t) => [h('p', { class: 'head' }, tickets(t), labelled(t), title(t), tag(t)), h('p', { class: 'for' }, t.stuck || '没写在等什么'), means(t, t.line), tail(t)];
    const labelled = (t) => t.label && h('small', { class: 'label' }, t.label);
    const plain = (t) => [h('p', { class: 'head' }, tickets(t), labelled(t), title(t), tag(t), t.when && h('small', null, near(t.when, data.at))), t.line && h('p', { class: 'line' }, inline(t.line)), hands(t), (t.who || t.stuck || t.track) && h('p', { class: 'dim' }, [t.who, t.stuck, t.track && step(t) && `到「${step(t)}」`].filter(Boolean).join(' · ')), t.lane === 'you' && !t.ask && h('p', null, h('button', { 'data-clear': '', onclick: () => window.__annotate?.note(nodes.get(t.id).el) }, '写下你的想法')), means(t), tail(t)];

    // ---- things are kept by id: what did not change is not touched ----
    const put = (key, sign, make) => {
        const had = nodes.get(key);
        if (had && had.sign === sign) return had.el;
        const el = had?.el || h('li');
        el.replaceChildren(...make(el).flat(Infinity).filter((x) => x));
        if (mode === 'snapshot') onlyHere(el);
        nodes.set(key, { el, sign });
        return el;
    };
    const signOf = (t, make) => { try { return make(); } catch { return JSON.stringify(t); } }; // why, it says when it is drawn
    const paint = (t, force) => {
        const sign = signOf(t, () => JSON.stringify([t, notesOn(t.id), fresh.has(t.id), t.track && data.tracks?.[t.track], t.lane === 'path' && shared.get(t.group || '') === t.stuck, t.answer && stands(t.answer), t.ask && state(t), told(t), grouped(t), !!t.ask && [off(), data.closed]]));
        if (force) nodes.get(t.id) && (nodes.get(t.id).sign = '');
        return put(t.id, sign, (el) => {
            el.id = `t-${t.id}`;
            el.dataset.anchor = anchor(t.id);
            el.className = `thing ${t.lane === 'you' && t.ask ? 'to-settle' : t.lane === 'path' ? 'stepped' : 'plain'}${t.gone ? ' gone' : ''}`;
            return orSay(t, data.refs, () => [t.lane === 'you' && t.ask ? asking(t) : t.lane === 'path' ? onTrack(t) : t.lane === 'hold' ? halted(t) : plain(t)].flat(Infinity).filter((x) => x).map((x) => linked(x, data.refs)));
        });
    };
    // children in this order, moving only what is out of place
    const order = (box, list) => {
        for (const c of [...box.children]) if (!list.includes(c)) c.remove();
        list.forEach((el, i) => box.children[i] !== el && box.insertBefore(el, box.children[i] || null));
    };
    const boxes = Object.fromEntries(LANES.map(([id, name]) => {
        const list = h('ul', { class: 'things' });
        const n = h('span', { class: 'n' });
        const head = h('h2', null, name, n);
        const old = h('p', { class: `lane-old ${id === 'you' ? 'old' : 'dim'}`, hidden: true });
        const own = { id: `lane-${id}`, class: `lane ${id}` };
        const el = FOLDED.has(id) ? fold(`lane-${id}`, false, own, h('summary', null, head), old, list) : h('section', own, head, old, list);
        return [id, { el, list, n, head, old }];
    }));
    const top = h('header', { class: 'over-top' });
    const jumps = h('nav', { class: 'jumps', 'aria-label': '跳到' });
    const facts = h('ul', { id: 'lane-facts', class: 'facts-strip', 'aria-label': '环境' });
    root.classList.add('overview');
    root.id ||= 'overview';
    let say = h('p');
    root.replaceChildren(top, say, jumps, h('div', { class: 'lanes' }, boxes.you.el, boxes.doing.el, h('div', { class: 'beside' }, facts, boxes.bad.el), boxes.hold.el, boxes.path.el, boxes.queue.el, boxes.done.el));

    function count() {
        const n = data.things.filter((t) => t.lane === 'you' && !t.answer).length;
        const read = (s) => (s.ok ? h('span', null, `${s.name} ${near(s.at, data.at)}`) : h('span', { class: 'unread' }, `${s.name} 读不到${s.at ? `，下面是 ${near(s.at, data.at)} 的` : '，还没读到过'}`));
        top.replaceChildren(h('div', null, h('h1', null, n ? `${n} 件事等你定` : '现在没有要你定的事'), !data.things.some((t) => t.lane === 'you') && h('p', { class: 'later' }, '有要你定的，会排在最前面。'), mode === 'snapshot' ? h('p', { class: 'snap' }, `${clock(data.at)} 的快照，不会自己更新`) : false),
            h('p', { class: 'read' }, h('span', null, '读到的时间：'), (data.sources || []).map(read)));
        const kept = data.things.filter((t) => t.answer && stands(t.answer) === 'kept').length + notes.filter((x) => x.state !== 'done' && !x.who && !x.extra?.mark).length;
        const line = sayLine({ to: data.to, mode, n: kept, mine: mine && { href: mine, n: notes.length } });
        say.replaceWith(line);
        say = line;
        const many = { you: n, bad: data.things.filter((t) => t.lane === 'bad').length, doing: data.things.filter((t) => t.lane === 'doing' && !t.left).length };
        jumps.replaceChildren(...Object.entries({ you: '等你定', doing: '在做', bad: '出问题' }).map(([id, name]) => h('button', { onclick: () => { const to = boxes[id].el.hidden ? top : boxes[id].el; to.tabIndex = -1; to.scrollIntoView({ block: 'start' }); to.focus({ preventScroll: true }); } }, h('b', null, many[id]), ` ${name}`)));
    }
    function draw() {
        count();
        order(facts, (data.facts || []).map((f) => put(`fact-${f.id}`, JSON.stringify([f, notesOn(f.id)]), (el) => ((el.id = `t-${f.id}`), (el.dataset.anchor = anchor(f.id)), [h('b', null, f.name), h('span', null, f.line), (f.note || f.links) && h('small', null, f.note, (f.links || []).map((l, i) => [i ? '、' : '', ticket(l)]), f.after), noteBox({ ...f, lane: 'fact' })]))));
        for (const [id] of LANES) {
            const list = data.things.filter((t) => t.lane === id);
            const out = [];
            boxes[id].old.textContent = unread(id, list);
            boxes[id].old.hidden = !said[id];
            if (id === 'you') boxes.you.el.hidden = !list.length; // the head of the page says so
            if (id === 'hold') {
                // shown only where a source uses it
                boxes.hold.el.hidden = !list.length;
                if (!list.length) continue;
                for (const t of list) out.push(paint(t));
            } else if (id === 'path') {
                boxes.path.el.hidden = !list.length;
                if (!list.length) continue;
                const way = wayOf(list);
                boxes.path.head.firstChild.data = way.title;
                out.push(put('steps', JSON.stringify(way), (el) => ((el.className = 'stepped step-names'), el.setAttribute('aria-hidden', 'true'), [h('span'), h('span', { class: 'track-line' }, way.steps.map((s) => h('i', null, s))), h('span')])));
                for (const name of new Set(list.map((t) => t.group || ''))) {
                    const mine = list.filter((t) => (t.group || '') === name);
                    const key = `g-${name}`;
                    shared.set(name, common(mine));
                    const li = put(key, 'fold', () => [h('details', { class: 'bundle', open: (opened.has(key) ? opened.get(key) : mine.some((t) => t.bad || t.gone || t.old)) || undefined, ontoggle: (e) => opened.set(key, e.target.open) }, h('summary'), h('ul', { class: 'things' }))]);
                    li.className = 'group';
                    li.querySelector('summary').replaceWith(bundle(name, mine));
                    order(li.querySelector('ul'), mine.map((t) => paint(t)));
                    out.push(li);
                }
                if (list.some((t) => t.doubt) && data.doubt) out.push(put('doubt', data.doubt.text, (el) => ((el.className = 'none foot'), [h('small', { class: 'doubt' }, data.doubt.name), data.doubt.text])));
            } else for (const t of list) out.push(paint(t));
            if (!list.length) {
                const none = { you: ' ', bad: '没有已知的问题。', doing: (data.sources || []).every((s) => s.ok) ? '没有登记在做的事。' : '读到的记录里没有在做的事，但有的来源现在读不到。' }[id] || '没有';
                out.push(put(`none-${id}`, none, (el) => ((el.className = 'none'), [none])));
            }
            order(boxes[id].list, out);
            // a folded lane says so when a note in it is still waiting
            const left = FOLDED.has(id) ? notes.filter((n) => n.state !== 'done' && !n.extra?.mark && list.some((t) => t.id === n.thing)).length : 0;
            boxes[id].n.replaceChildren(String((id === 'you' ? data.things.filter((t) => t.lane === 'you' && !t.answer).length : list.filter((t) => !t.left).length) || ''), left ? h('b', { class: 'left' }, `${left} 条批注还没处理`) : '');
        }
        for (const [k, { el }] of nodes) if (!root.contains(el)) nodes.delete(k);
    }

    // somebody is writing here: a note box is open, a field has the cursor, or words are selected
    const busy = () => {
        const s = getSelection();
        const at = document.activeElement;
        return composing() || stay() || (root.contains(at) && /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)) || (s && !s.isCollapsed && root.contains(s.anchorNode));
    };
    const changes = (a, b) => {
        const old = new Map(a.things.map((t) => [t.id, JSON.stringify(t)]));
        return b.things.filter((t) => old.get(t.id) !== JSON.stringify(t)).map((t) => t.id).concat(a.things.filter((t) => !b.things.some((x) => x.id === t.id)).map((t) => t.id));
    };
    let writingOn = '';
    function held() {
        document.querySelectorAll('.held').forEach((e) => e.remove());
        if (!waiting) return;
        const n = changes(data, waiting).length;
        if (!n) return;
        const el = nodes.get(writingOn)?.el || top;
        el.append(h('span', { class: 'held', role: 'status' }, `有 ${n} 处更新，写完就换上`));
    }
    function apply(next) {
        const bar = (document.querySelector('.top')?.offsetHeight || 0) + say.offsetHeight;
        // the first thing on screen that is still there afterwards keeps its height on screen
        const stays = [...root.querySelectorAll('.thing')].filter((e) => next.things.some((t) => `t-${t.id}` === e.id && t.lane === thing(t.id)?.lane) && e.getClientRects().length);
        const mark = scrollY > 0 && stays.find((e) => e.getBoundingClientRect().bottom > bar + 1);
        const y = mark && mark.getBoundingClientRect().top;
        const focus = document.activeElement;
        const key = root.contains(focus) && [focus.closest('.thing')?.id, focus.dataset.key];
        const now = Date.now();
        for (const [id, at] of fresh) if (now - at > 6e5) fresh.delete(id);
        for (const id of changes(data, next)) fresh.set(id, now);
        data = next;
        draw();
        if (key?.[0] && !focus.isConnected) document.getElementById(key[0])?.querySelector(key[1] ? `[data-key="${key[1]}"]` : 'summary,a,button')?.focus({ preventScroll: true });
        if (mark?.isConnected) scrollBy({ top: mark.getBoundingClientRect().top - y, behavior: 'instant' });
        window.__annotate?.repaint();
    }
    // what came while somebody was writing goes on the page as soon as that is over
    const flush = () => {
        clearInterval(timer);
        const next = waiting;
        waiting = null;
        held();
        next ? apply(next) : draw();
    };
    const later = () => {
        clearInterval(timer);
        timer = setInterval(() => busy() || flush(), 300);
    };
    return {
        // the newest state of everything; put off while somebody writes
        update(next) {
            if (!data) return (data = next), draw();
            if (JSON.stringify(next) === JSON.stringify(data)) return;
            if (!busy()) return apply(next);
            waiting = next;
            held();
            later();
        },
        notes(list) {
            notes = list;
            if (data) busy() ? later() : draw();
        },
        // for the annotation layer: what a note on `el` is about, and what the thing says at this moment
        about(el) {
            const box = el.closest('[data-anchor^="总览/"]');
            if (!box) {
                if (!root.contains(el)) return null;
                writingOn = '';
                const lane = el.closest('.lane, .facts-strip');
                const name = lane === facts ? '环境' : Object.values(boxes).find((b) => b.el === lane)?.head.firstChild.data;
                return { loc: ['总览', name].filter(Boolean).join('/') };
            }
            const id = box.dataset.anchor.slice(3);
            const t = thing(id) || data.facts?.find((f) => f.id === id);
            writingOn = id;
            return { loc: `${anchor(id)} · ${t.name || nameOf(t, data.refs)}`, path: `#${CSS.escape(`t-${id}`)}`, thing: id, was: { ...wasOf(t), at: data.at } };
        },
        // the element a note stands on that is on no thing: undefined, it is found the usual way; null, it is not here any more
        place(n) {
            const at = !n.thing && (placeNow(n.path) || { lane: /^#lane-(\w+)/.exec(n.path || '')?.[1], path: n.path });
            const lane = at && (at.lane === 'facts' ? { el: facts, head: facts } : boxes[at.lane]);
            if (!at || (!lane && at.path === n.path)) return undefined;
            if (lane?.el.hidden) return lane === boxes.you ? top : null; // nothing waits: the head of the page says so
            const el = document.querySelector(at.path);
            return el && !el.closest('.thing') ? el : lane?.head || null; // what stands there now is a thing: it was not about that
        },
        // time went by: how long things have waited, and what can no longer be taken back
        tick: () => data && root.isConnected && !busy() && draw(),
        data: () => data,
        // to one thing, from a page that speaks of it: opened, and in sight
        show(id) {
            const el = nodes.get(id)?.el;
            if (!el) return;
            const knob = el.querySelector('.knob[aria-expanded=false]');
            if (knob) knob.click();
            comeTo(el);
        },
        folds: () => [...opened]
    };
}
