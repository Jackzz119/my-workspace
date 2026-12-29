// line.js — what the page around a report takes from the report's page. That page was made by somebody and may say anything:
// whatever goes into an address, a key or a file's name has to be one the workbench knows by itself, and the rest is only
// ever shown as words, of the kind and length that is expected. Each of these gives back a value of its own making, never
// the one it was given.

// The edition a note was dealt with on. An older version of the workbench did not write it down: then the one it was written on
export const dealtOn = (note) => note.doneIn || note.on || 1;
// What edition n shows of the reader's notes: written on it or before it, and either not dealt with yet or not before it
export const shownIn = (note, n) => (note.on || 1) <= n && (note.state !== 'done' || dealtOn(note) >= n);

const words = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const number = (v) => (Number.isFinite(v) ? v : undefined);
const count = (v) => Number.isInteger(v) && v >= 0;
const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// a page's content, by its number; '' when it is not one
export const pageBlob = (v) => (typeof v === 'string' && /^[0-9a-f]{16}\.html$/.test(v) ? v : '');
// a page this edition has; '' when it has none by that name
export const pageIn = (edition, v) => (typeof v === 'string' && Object.hasOwn(edition.pages || {}, v) ? v : '');
// a name every object has already (constructor, __proto__) is nobody's number
export const noteId = (v) => (typeof v === 'string' && /^[\w-]{4,40}$/.test(v) && !(v in {}) ? v : '');
export const turnNumber = (v) => (count(v) ? v : -1);
export const PICTURES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

// where the reader is on a page; which page it is, the page around it says
export const placeOn = (name, v) => {
    const { y, at, open } = plain(v);
    const { i, top } = plain(at);
    return { name, y: number(y) ?? 0, ...(count(i) && number(top) !== undefined ? { at: { i, top } } : {}), open: Array.isArray(open) ? open.filter(count).slice(0, 2000) : [] };
};

// #/card/cat/versions → the same address made again from its parts, or null. A thing nobody knows: the page it would be on.
export const wayTo = (to, { cards = [], rounds = [], reports = [], demos = [] }) => {
    if (typeof to !== 'string' || to.length > 600 || !to.startsWith('#/')) return null;
    let parts;
    try { parts = to.slice(2).split('/').filter(Boolean).map(decodeURIComponent); } catch { return null; }
    const [page, id, ...rest] = parts;
    const things = { overview: null, now: null, assets: null, makers: null, card: cards, rounds, report: [...reports, ...demos], play: [...reports, ...demos] };
    if (!Object.hasOwn(things, page || '')) return null;
    const list = things[page];
    if (list ? id !== undefined && !list.some((x) => x.id === id) : parts.some((p) => p in {})) return `#/${page === 'card' ? 'assets' : page}`;
    if (page === 'card' && id === undefined) return '#/assets';
    return `#/${[page, id, ...rest.filter((p) => !(p in {}))].filter((p) => p !== undefined).map(encodeURIComponent).join('/')}`;
};

// ---- what was typed and not saved ----
// All of a browser's storage is a few MB and every report shares it: one of them gets this much, in characters.
export const DRAFTS = 200e3;
const MANY = 200;
// The wordings a note may have had for its reader; undefined when none were said (a report from before). Of many the last
// ones, and always the first: that is what was there when the reader began
const few = (list) => (list.length > 10 ? [list[0], ...list.slice(-9)] : list);
export const wordings = (v) => (Array.isArray(v) ? few(v.filter((x) => typeof x === 'string').map((x) => x.slice(0, NOTE))) : undefined);
const texts = (v, max, many) => (Array.isArray(v) && v.length ? v.filter((x) => typeof x === 'string').map((x) => x.slice(0, max)).slice(-many) : undefined);
const spot = (t) => {
    const { kind, loc, path, off, quote, tag, page, pname, on } = plain(t);
    return { kind: /^[ten]$/.test(kind) ? kind : 'e', loc: words(loc, 200), path: words(path, 600), off: number(off), quote: words(quote, 4000), tag: words(tag, 60), page: words(page, 120), pname: words(pname, 120), on: count(on) ? on : undefined };
};
// The report's drafts with this one put in or taken out, or null when it cannot be kept. t|, e|, n|: written on a place.
// edit|<note>: a note's new words. wait|<note>: a note that is not in the workbench yet, the whole of it.
export const withDraft = (all, key, draft) => {
    if (typeof key !== 'string' || key.length > 6000 || !/^(?:[ten]|edit|wait)\|/.test(key)) return null;
    const next = { ...all };
    delete next[key];
    if (!draft) return next;
    const { text, at, t, id, base, bases, own: past, imgs, gone, now, n } = plain(draft);
    const pictures = texts(imgs, 80, 6);
    if (typeof text !== 'string' || (!text && !pictures && !key.startsWith('wait|'))) return null;
    const own = { text, at: number(at) ?? 0, ...(pictures ? { imgs: pictures } : {}), ...(t || /^[ten]/.test(key) ? { t: t && spot(t) } : {}) };
    if (key.startsWith('edit|')) {
        if (!noteId(id)) return null;
        Object.assign(own, { id, base: wordings(base), gone: /^(deleted|changed|gone|refused)$/.test(gone) ? gone : undefined, now: words(now, NOTE) });
    }
    if (key.startsWith('wait|')) {
        const v = plain(n);
        if (!noteId(v.id) || key !== `wait|${v.id}`) return null;
        Object.assign(own, { bases: wordings(bases), own: texts(past, 16, 400), n: { ...spot(v), id: v.id, note: text, at: words(v.at, 40), pos: number(v.pos), ed: number(v.ed), cloud: v.cloud ? 1 : undefined, wait: v.wait ? 1 : undefined, imgs: texts(v.imgs, 80, 6) } });
    }
    next[key] = own;
    return Object.keys(next).length <= MANY && JSON.stringify(next).length <= DRAFTS ? next : null;
};

// ---- a note, as it goes to the server ----
// What the reader wrote is never cut: longer than this it is not taken at all, and they are told by how much.
export const NOTE = 8000;
export const tooLong = (note) => (typeof note === 'string' && note.length > NOTE ? `这条太长，多出 ${note.length - NOTE} 字，没有存。删短，或者分成两条写` : '');
// known: { report, n (the edition on screen), editions, pictures (a Set), old (this note as it is), build, view }
export const noteFrom = (value, { report, n, editions, pictures, old, build, view }) => {
    const v = plain(value);
    if (tooLong(v.note)) throw new Error(tooLong(v.note));
    const loc = words(v.loc, 200);
    return {
        at: words(v.at, 40), pos: number(v.pos), off: number(v.off), kind: /^[ten]$/.test(v.kind) ? v.kind : undefined, tag: words(v.tag, 60), note: words(v.note, NOTE), quote: words(v.quote, 1200), path: words(v.path, 600),
        page: words(v.page, 120), pname: words(v.pname, 120), // both only shown: neither is an address here
        imgs: Array.isArray(v.imgs) ? v.imgs.filter((p) => pictures.has(p)).slice(0, 6) : undefined,
        on: editions.some((e) => e.n === v.on) ? v.on : n,
        report, build, view, ...(old && loc === undefined ? {} : { addr: `报告/${report}/${loc || '整份'}` })
    };
};
