// page.mjs — the pages themselves, drawn from given data into plain objects: no browser, nothing to look at, but whatever
// throws while a page is drawn throws here too. It knows no layout and no clicks.
//   node page.mjs <assets/workbench> <job.json>
//   job  { view, notes }                       the overview alone, from the list as the page gets it
//        { boot, cards, parts, pages }         the whole page (app.js), told what the server would say
//        { from, parts, pages: 'all' }         the same, asking a workbench that runs; reads only
//   A page named '' is the bare address, with nothing after the #. `write`: { on, note } writes one on what `on` finds there,
//   as the note layer hands it over; `wrote` is what would have been put down. `box`: how the box it was written in stands
//   there at that moment, 'fading' or still 'open'. `marks`: notes as they were kept, looked up on every page drawn: is it
//   on this one, what stands in its place there, and where does a jump to it lead. `jump`: one of them, gone to from the
//   last page as from the list of notes.
// Prints { pages: [{ at, text, anchors, labels, navs, lanes, marks, wrong }], errors, wrote, jumped }
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, file] = [path.resolve(process.argv[2]), process.argv[3]];
const job = JSON.parse(fs.readFileSync(file, 'utf8'));

// ---- as much of a document as drawing needs ----
const camel = (s) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const ONE = /:nth-child\((\d+)\)|([.#]?[\w-]+)|\[([\w-]+)(?:(\^?=)["']?([^\]"']*)["']?)?\]|:is\(([^)]*)\)/g;
const fits = (e, one) => {
    const parts = [...one.matchAll(ONE)];
    return parts.length > 0 && parts.every(([, nth, name, attr, op, value]) => nth ? e.parentElement?.children[nth - 1] === e : attr ? (op ? (op === '=' ? e.getAttribute(attr) === value : (e.getAttribute(attr) || '').startsWith(value)) : e.hasAttribute(attr))
        : name?.[0] === '.' ? e.className.split(/\s+/).includes(name.slice(1)) : name?.[0] === '#' ? e.id === name.slice(1) : e.localName === name);
};
class Node {
    childNodes = []; parentElement = null; nodeType = 1; attrs = {}; id = ''; className = ''; style = { setProperty() {} };
    dataset = new Proxy({}, { get: (_, k) => this.attrs[`data-${kebab(String(k))}`], set: (_, k, v) => ((this.attrs[`data-${kebab(k)}`] = String(v)), true) });
    classList = { add: (c) => (this.className += ` ${c}`), remove: (c) => (this.className = this.className.split(' ').filter((x) => x !== c).join(' ')), contains: (c) => this.className.split(' ').includes(c), toggle: (c, on = !this.classList.contains(c)) => (this.classList.remove(c), on && this.classList.add(c), on) };
    constructor(name = '') { this.localName = name; }
    get tagName() { return this.localName.toUpperCase(); }
    get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
    get firstChild() { return this.childNodes[0] || null; }
    get nextSibling() { const all = this.parentElement?.childNodes || []; return all[all.indexOf(this) + 1] || null; }
    get nextElementSibling() { const all = this.parentElement?.children || []; return all[all.indexOf(this) + 1] || null; }
    get isConnected() { return document.contains(this); }
    get textContent() { return this.nodeType === 3 ? this.data : this.childNodes.map((c) => c.textContent).join(''); }
    set textContent(v) { this.nodeType === 3 ? (this.data = String(v)) : this.replaceChildren(String(v)); }
    set innerHTML(v) { this.replaceChildren(new Node('svg')); }
    #in(list) { return list.map((k) => { const n = k instanceof Node ? k : text(k); n.remove(); n.parentElement = this; return n; }); }
    append(...k) { this.childNodes.push(...this.#in(k)); }
    appendChild(k) { this.append(k); return k; }
    prepend(...k) { this.childNodes.unshift(...this.#in(k)); }
    insertBefore(k, at) { const [n] = this.#in([k]); const i = at ? this.childNodes.indexOf(at) : -1; this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, n); return n; }
    replaceChildren(...k) { for (const c of this.childNodes) c.parentElement = null; this.childNodes = []; this.append(...k); }
    replaceWith(...k) { const p = this.parentElement; if (!p) return; const i = p.childNodes.indexOf(this); this.remove(); p.childNodes.splice(i, 0, ...p.#in(k)); }
    after(...k) { const p = this.parentElement; p?.childNodes.splice(p.childNodes.indexOf(this) + 1, 0, ...p.#in(k)); }
    before(...k) { const p = this.parentElement; p?.childNodes.splice(p.childNodes.indexOf(this), 0, ...p.#in(k)); }
    remove() { const p = this.parentElement; if (p) p.childNodes = p.childNodes.filter((c) => c !== this); this.parentElement = null; }
    setAttribute(k, v) { k === 'class' ? (this.className = String(v)) : k === 'id' ? (this.id = String(v)) : (this.attrs[k] = String(v)); }
    getAttribute(k) { return k === 'class' ? this.className : k === 'id' ? this.id || null : this.attrs[k] ?? null; }
    hasAttribute(k) { return this.getAttribute(k) !== null; }
    removeAttribute(k) { delete this.attrs[k]; }
    contains(n) { for (; n; n = n.parentElement) if (n === this) return true; return false; }
    matches(q) { return q.split(',').some((s) => { const [last, ...up] = s.trim().split(/\s+/).reverse(); let [e, next] = [this, false]; return fits(this, last) && up.every((x) => { if (x === '>') return (next = true); do e = e.parentElement; while (e && !next && !fits(e, x)); next = false; return e && fits(e, x); }); }); }
    closest(q) { for (let e = this; e; e = e.parentElement) if (e.matches(q)) return e; return null; }
    querySelectorAll(q) { return this.children.flatMap((c) => [...(c.matches(q) ? [c] : []), ...c.querySelectorAll(q)]); }
    querySelector(q) { return this.querySelectorAll(q)[0] || null; }
    getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
    getClientRects() { return []; }
    addEventListener() {} removeEventListener() {} focus() {} click() {} scrollIntoView() {}
}
const text = (s) => Object.assign(new Node(), { nodeType: 3, data: String(s) });
const texts = (e) => e.childNodes.flatMap((c) => (c.nodeType === 3 ? [c] : texts(c)));
const document = new Node('#document');
const [body, main, top] = [new Node('body'), new Node('main'), Object.assign(new Node('header'), { className: 'top' })];
body.append(top, main);
document.append(body);
const heard = {};
class Watch { observe() {} unobserve() {} disconnect() {} }
const kept = new Map();
const box = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
Object.assign(document, {
    body, documentElement: body, activeElement: body, hidden: false,
    createElement: (t) => new Node(t), createElementNS: (_, t) => new Node(t), createTextNode: text, getElementById: (id) => document.querySelector(`#${id}`),
    createTreeWalker: (el, _, keep) => { const all = texts(el).filter((n) => keep(n) === 1); let i = -1; return { nextNode: () => ++i < all.length, get currentNode() { return all[i]; } }; }
});
const location = { pathname: '/', search: '', hash: '', href: 'http://localhost/', replace() {}, reload() {} };
Object.assign(globalThis, {
    window: globalThis, document, Node, Element: Node, HTMLElement: Node, NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 }, location, localStorage: box, sessionStorage: box, history: { state: null, replaceState: (_, __, to) => (location.hash = to), back() {} },
    addEventListener: (t, f) => (heard[t] ||= []).push(f), removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), requestAnimationFrame: () => 1, ResizeObserver: Watch, MutationObserver: Watch, IntersectionObserver: Watch,
    innerWidth: 1440, innerHeight: 900, scrollY: 0, scrollTo() {}, scrollBy() {}, getSelection: () => null, CSS: { escape: String }
});

// ---- what was drawn, and what went wrong ----
const errors = [];
const said = (e) => String(e?.stack || e).split('\n').slice(0, 4).join(' ');
console.error = (...a) => errors.push(a.map(said).join(' '));
process.on('unhandledRejection', (e) => errors.push(said(e)));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const pages = [];
let wrote, jumpedTo;
const look = (at, root, wrong) => pages.push({
    at, text: root.textContent, wrong: wrong && said(wrong),
    anchors: root.querySelectorAll('[data-anchor]').map((e) => e.dataset.anchor), labels: root.querySelectorAll('[aria-label]').map((e) => e.getAttribute('aria-label')), navs: root.querySelectorAll('nav').map((e) => e.textContent), lanes: root.querySelectorAll('[id^="lane-"]').map((e) => e.id.slice(5)), hrefs: root.querySelectorAll('a[href]').map((e) => e.getAttribute('href'))
});
const load = (f) => import(pathToFileURL(path.join(dir, f)).href);

if (job.view) {
    const root = new Node('div');
    main.append(root);
    let page, wrong;
    try {
        page = (await load('overview.js')).mount(root, { link: (t) => t.open && `#/${t.open}` });
        page.notes(job.notes || []);
        page.update(job.view);
        if (job.next) page.update(job.next);
    } catch (err) { wrong = err; }
    look('overview', root, wrong);
    // each thing by itself: what stands there, and what a note on it would be about
    pages[0].things = Object.fromEntries((job.next || job.view).things.map((t) => {
        const el = root.querySelector(`#t-${t.id}`);
        let about;
        try { about = el && page.about(el)?.loc; } catch (err) { about = said(err); }
        return [t.id, el && { text: el.textContent, name: el.querySelector('.name')?.textContent, about, labels: el.querySelectorAll('[aria-label]').map((e) => e.getAttribute('aria-label')) }];
    }));
} else {
    if (job.parts) registerHooks({ resolve: (what, ctx, next) => (what.startsWith('/parts/') ? { url: pathToFileURL(path.join(job.parts, what.slice(7))).href, shortCircuit: true } : next(what, ctx)) });
    const real = globalThis.fetch;
    const answer = (v) => ({ ok: true, status: 200, json: async () => structuredClone(v), text: async () => JSON.stringify(v) });
    const sent = [];
    globalThis.fetch = async (u, { method = 'GET', headers, body } = {}) => {
        if (method === 'PUT' && job.write && u.startsWith('/api/notes/')) return sent.push({ ...JSON.parse(body), id: u.split('/').at(-1), state: 'open' }), answer({ ok: true });
        if (method !== 'GET') throw new TypeError('只读');
        if (job.from) return real(job.from + u, { headers });
        const id = /^\/api\/card\/(.+)$/.exec(u)?.[1];
        return u === '/api/boot' ? answer(job.boot) : u === '/api/notes' ? answer([...(job.boot.notes || []), ...sent]) : id ? answer({ prompts: {}, code: {}, assets: {}, ...job.cards?.[decodeURIComponent(id)] }) : answer({});
    };
    const list = job.pages === 'all' ? ['overview', 'assets', 'report'] : job.pages;
    location.hash = list[0] && `#/${list[0]}`;
    let wrong;
    await load('app.js').catch((err) => (wrong = err));
    const jumped = [];
    const layer = () => { globalThis.__annotate = { repaint() {}, jump: (id) => jumped.push(id) }; document.querySelectorAll('script').at(-1).onload(); };
    const standing = (n) => {
        const { here, place, find } = __annotate, was = location.hash, on = here(n);
        const el = on && n.path ? place?.(n) ?? document.querySelector(n.path) : null;
        const goes = !on && find(n) ? location.hash : '';
        location.hash = was;
        return { here: on, on: el && [el.localName, el.closest('[id]')?.id, el.textContent].join(' '), goes };
    };
    if (job.marks && !wrong) layer();
    const all = job.pages === 'all' && !wrong ? [...list, ...(await (await fetch('/api/boot')).json()).cards.map((c) => `card/${c.id}`)] : list;
    for (const at of all) {
        if (at !== list[0]) {
            wrong = undefined;
            main.replaceChildren();
            location.hash = `#/${at}`;
            try { for (const f of heard.hashchange || []) await f(); } catch (err) { wrong = err; }
        }
        await wait(at.startsWith('card/') ? 60 : 20); // the project's components come a moment later
        look(at, main, wrong);
        if (job.marks && !wrong) pages.at(-1).marks = Object.fromEntries(job.marks.map((n) => [n.id, standing(n)]));
    }
    if (job.jump) {
        await wait(150); // what was still on its way from the pages before
        jumped.length = 0;
        const gone = __annotate.find(job.marks.find((n) => n.id === job.jump));
        for (const f of heard.hashchange || []) await f();
        await wait(150);
        jumpedTo = { gone, hash: location.hash, asked: [...jumped], ...standing(job.marks.find((n) => n.id === job.jump)) };
    }
    if (job.write) {
        layer();
        const pathOf = new Function('document', 'CSS', `${/const pathOf = \(el\) => \{[\s\S]*?\n {4}\};/.exec(fs.readFileSync(path.join(dir, '..', 'annotate.js'), 'utf8'))[0]}; return pathOf`)(document, CSS);
        const el = main.querySelector(job.write.on), more = { path: pathOf(el), ...__annotate.about(el) }, { thing, was } = __annotate.extra(more).read();
        const notes = (await window.claude.use('db')).collection(), typed = Object.assign(new Node('div'), { className: 'ann-panel ann-composer' });
        if (job.write.box) body.append(typed);
        if (job.write.box === 'fading') typed.setAttribute('inert', '');
        await notes.doc('note0001').set({ kind: 'e', note: job.write.note, quote: '', loc: more.loc, path: more.path, thing, was, view: __annotate.view() });
        const shown = () => el.textContent.includes(job.write.note);
        wrote = { ...sent[0], here: __annotate.here(sent[0]), old: __annotate.here({ ...sent[0], view: '#/now' }), shown: shown() };
        typed.remove();
        for (let i = 0; i < 20 && !shown(); i++) await wait(50);
        wrote.soon = shown();
    }
}
process.stdout.write(JSON.stringify({ pages, errors, wrote, jumped: jumpedTo }), () => process.exit(0));
