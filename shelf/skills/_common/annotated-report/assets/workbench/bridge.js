// bridge.js — put in front of a report's own scripts. The report runs in a sandbox: an origin of its own that is nobody's,
// with no storage and no way to the server. It gets a private line to the workbench page around it. Over that line go the
// reader's notes (a window.claude with a database), what was typed and not saved, where the reader is, and the page's new
// words when the report is brought up to date. Opened by itself it goes to the workbench, where it can be written on.
(() => {
    const ME = __HERE__; // { id, name, blob, n, left }: the report, this page of it, its content, its edition; left: nothing can be written on it
    if (window.top === window) return location.replace(`/report/${ME.id}`);

    let rooted = () => {}; // told of every shadow root: a click in a closed one names its link only in there

    // ---- no way out by the browser's calls ----
    // The rules a report is served with stop requests, pictures and forms, and say nothing about WebRTC (no browser takes the
    // rule for it), which can carry the reader's words out without a click. So it is taken away here, before any script of the
    // page has run. A frame inside the page would have it again, and no report uses one: each is taken out as soon as it is put
    // in, before what is in it can run, also inside a shadow root. What would let one in unseen is taken away as well.
    (() => {
        const call = Function.prototype.call.bind.bind(Function.prototype.call); // held here: the page may put others in their place
        const [each, off] = [call(Document.prototype.querySelectorAll), call(Element.prototype.remove)];
        const eachIn = call(DocumentFragment.prototype.querySelectorAll);
        const watched = call(MutationObserver.prototype.observe);
        const shadow = call(Element.prototype.attachShadow);
        const Watch = MutationObserver;
        const guard = (root, find) => {
            const sweep = () => { const all = find(root, 'iframe,frame,object,embed,fencedframe,portal'); for (let i = 0; all[i]; i++) off(all[i]); };
            watched(new Watch(sweep), root, { __proto__: null, childList: true, subtree: true });
        };
        const put = (on, name, value) => Object.defineProperty(on, name, { __proto__: null, value, writable: false, configurable: false });
        for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) if (name in window) (delete window[name], put(window, name, undefined));
        guard(document, each);
        put(Element.prototype, 'attachShadow', function attachShadow(init) {
            const root = shadow(this, { __proto__: null, mode: init.mode, delegatesFocus: !!init.delegatesFocus, slotAssignment: init.slotAssignment || 'named', clonable: false, serializable: false });
            guard(root, eachIn);
            rooted(root);
            return root;
        });
        // A script the page's own scripts make may run as it always could: only the ones in the page are known by content. The
        // mark for it opens no address outside, that is the second rule's (server.mjs); it is kept from the page all the same
        const once = '__ONCE__';
        document.currentScript.textContent = '';
        const mark = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'nonce');
        const hide = (on, name, set) => on && Object.defineProperty(on, name, { __proto__: null, get: () => '', set, configurable: false });
        hide(HTMLElement.prototype, 'nonce', mark.set);
        hide(window.SecurityPolicyViolationEvent?.prototype, 'originalPolicy');
        if ('ReportingObserver' in window) (delete window.ReportingObserver, put(window, 'ReportingObserver', undefined));
        const make = call(Document.prototype.createElement);
        const give = call(mark.set);
        put(Document.prototype, 'createElement', function createElement(...what) {
            const el = make(this, ...what);
            if (el instanceof HTMLScriptElement) give(el, once);
            return el;
        });
        const no = () => { throw new DOMException('报告里不能用这个', 'NotSupportedError'); };
        for (const [on, names] of [[Document.prototype, ['write', 'writeln', 'open']], [Element.prototype, ['setHTMLUnsafe']], [ShadowRoot.prototype, ['setHTMLUnsafe']], [Document, ['parseHTMLUnsafe']]]) for (const name of names) if (name in on) put(on, name, no);
    })();
    let line;
    let tell = () => {};
    let n = 0;
    let docs = new Map();
    const asked = new Map();
    const own = (el) => el.closest?.('[data-annotate-ui],[data-wb]');

    // ---- the annotation layer's side of it ----
    let kept = {};
    window.__annotateMax = __MAX__;
    window.__annotateHome = '工作台';
    const host = (window.__annotateHost = {
        drafts: {}, on: ME.n, readonly: false,
        // a promise of whether all of it is kept. `quiet`: whoever asked says so in their own words
        keep(all, quiet) {
            const went = [];
            for (const key of new Set([...Object.keys(kept), ...Object.keys(all)])) if (JSON.stringify(all[key]) !== JSON.stringify(kept[key])) went.push(open.then((l) => (l ? ask('draft', { key, draft: all[key] }) : false)).then((ok) => (quiet || window.__annotate?.kept?.(ok), ok)));
            kept = { ...all };
            return Promise.all(went).then((all) => all.every(Boolean));
        },
        tell(note) {
            const d = docs.get(note.id) || note;
            return [d.on && d.on < ME.n && `报告第 ${d.on} 期写的`, d.state === 'done' ? `处理过${d.reply ? `：${d.reply}` : ''}` : d.who && `${d.who} 在改`].filter(Boolean).join('。');
        }
    });
    const heard = {
        docs: (m) => ((docs = new Map(m.docs.map((d) => [d.id, d]))), tell(m.docs)),
        host(m) {
            Object.assign(host, m.host);
            if (m.host.drafts) kept = { ...m.host.drafts };
            window.__annotate?.hosted?.();
            if (m.place) goTo(m.place);
        },
        flush() {
            window.__annotate?.flush?.();
        },
        kept: (m) => (asked.get(m.n)?.[0](m.ok), asked.delete(m.n)),
        swap: (m) => swap(m)
    };
    const open = new Promise((ok) => {
        const hear = (e) => {
            if (e.source !== parent || e.origin !== location.origin || e.data?.what !== 'workbench-notes' || e.data.id !== ME.id || !e.ports[0]) return;
            removeEventListener('message', hear);
            line = e.ports[0];
            line.onmessage = ({ data }) => {
                if (heard[data.what]) return heard[data.what](data);
                const [good, bad] = asked.get(data.n) || [];
                asked.delete(data.n);
                data.error ? bad?.(Object.assign(new Error(data.error), { gone: data.gone, now: data.now, final: data.final })) : good?.(data.value);
            };
            ok(line);
        };
        addEventListener('message', hear);
        parent.postMessage({ what: 'workbench-here', ...ME }, location.origin);
        setTimeout(() => ok(null), 15e3);
    });
    // Whether the layer is there to write with. It starts when the page is read through: not there soon after is told, and so
    // is its coming later
    addEventListener('DOMContentLoaded', () => {
        const up = (is) => open.then((l) => l?.postMessage({ what: 'layer', up: is }));
        const late = setTimeout(up, 1500, false);
        const look = setInterval(() => document.querySelector('.ann-dock[data-annotate-ui]') && (clearInterval(look), clearTimeout(late), up(true)), 100);
    });
    const ask = (what, more) => new Promise((good, bad) => (asked.set(++n, [good, bad]), line.postMessage({ n, what, ...more })));
    const put = (id, value, more) => ask('set', { id, value, base: more?.base });
    const col = {
        onSnapshot(cb) {
            tell = (list) => cb({ docs: list.map((d) => ({ id: d.id, data: () => d })), metadata: { fromCache: false } });
            line.postMessage({ what: 'list' });
            return () => (tell = () => {});
        },
        doc: (id) => ({ set: (value, more) => put(id, value, more), update: (value) => put(id, value), delete: (more) => ask('delete', { id, base: more?.base }) })
    };
    window.claude = { use: async (name) => ((await open) ? { db: { collection: () => col }, assets: { upload: async (blob) => ask('image', { blob }), delete: async () => {} } }[name] || null : null) };

    // ---- where the reader is: told to the page around it, which gives it back when they return ----
    const folds = () => [...document.querySelectorAll('details')].filter((d) => !own(d));
    // what is on screen, the nearest to the reader's eye first (a third of the way down)
    const lines = () => [...document.querySelectorAll('p,li,h1,h2,h3,h4,tr,summary,pre,figure,video,img')].filter((e) => !own(e));
    const seen = () => {
        const eye = innerHeight / 3;
        return lines().map((el, i) => ({ el, i, r: el.getBoundingClientRect() })).filter(({ r }) => r.height && r.bottom > 0 && r.top < innerHeight).sort((x, y) => Math.abs(x.r.top - eye) - Math.abs(y.r.top - eye));
    };
    const spot = () => { const [s] = scrollY > 0 ? seen() : []; return s && { i: s.i, top: Math.round(s.r.top) }; };
    const place = () => ({ name: ME.name, y: Math.round(scrollY), at: spot(), open: folds().flatMap((d, i) => (d.open ? [i] : [])) });
    let soon;
    const moved = () => (soon ||= setTimeout(() => ((soon = 0), line?.postMessage({ what: 'place', place: place() })), 200));
    addEventListener('scroll', moved, { passive: true });
    addEventListener('toggle', moved, true);
    function goTo({ y, at, open: on }) {
        const ready = document.readyState === 'loading' ? new Promise((ok) => addEventListener('DOMContentLoaded', ok, { once: true })) : Promise.resolve();
        ready.then(() => {
            folds().forEach((d, i) => (d.open = on.includes(i)));
            const el = at && lines()[at.i];
            const hold = () => scrollTo({ top: el?.getClientRects().length ? scrollY + el.getBoundingClientRect().top - at.top : y, behavior: 'instant' });
            // pictures that come in late push the text: it is held there for a moment, or until the reader takes over
            const root = document.documentElement;
            root.style.overflowAnchor = 'none';
            hold();
            const watch = new ResizeObserver(hold);
            watch.observe(document.body);
            const off = new AbortController();
            const end = () => (off.abort(), watch.disconnect(), (root.style.overflowAnchor = ''));
            for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart']) addEventListener(type, end, { signal: off.signal, passive: true, capture: true });
            setTimeout(end, 1500);
        });
    }
    // a link to another view of the workbench (#/rounds/…): the page around this one goes there and knows the way back
    addEventListener('click', (e) => {
        const a = e.target.closest?.('a[href^="#/"]');
        if (!a || own(a)) return;
        e.preventDefault();
        line?.postMessage({ what: 'go', to: a.getAttribute('href'), place: place() });
    }, true);

    // A link that leaves this page is opened by the page around it: the report itself may open no window at all (not every
    // browser holds back one that nobody clicked for) and ask for no address outside, not even its name (`REACH` in server.mjs)
    // What can be opened there and what cannot, that page says as well: a click that does nothing has to be explained
    const away = (href, apart) => {
        try {
            const to = new URL(href, document.baseURI);
            if (to.protocol === 'javascript:') return null; // the page's own doing
            if (/^https?:$/.test(to.protocol)) return apart || to.host !== location.host ? to.href : null;
            return apart || !/^(blob|data|about):$/.test(to.protocol) ? to.href : null;
        } catch { return null; }
    };
    const go = (url) => line?.postMessage({ what: 'out', url });
    const hrefOf = (a) => a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href'); // the old way of a drawing
    const links = new WeakMap(); // a click → the link it is on
    const take = (e) => {
        const a = links.get(e);
        if (!a || !e.isTrusted || e.defaultPrevented || e.button > 1 || a.hasAttribute('download')) return;
        const to = away(hrefOf(a), !/^(_self|_top|_parent)?$/i.test(a.getAttribute('target') || '') || e.button === 1 || e.ctrlKey || e.metaKey || e.shiftKey);
        if (to) e.preventDefault(), go(to);
    };
    // Seen on its way down, before the page's own scripts: which link it is (inside a shadow root only from in there), and
    // should one of them stop it on its way, it is dealt with right after that one, when it is known if they refused it
    const linkOf = (e) => {
        const a = e.composedPath().find((x) => /^(a|area)$/.test(x.localName) && hrefOf(x) !== null);
        if (a && !links.has(e)) for (const name of ['stopPropagation', 'stopImmediatePropagation']) {
            const stop = e[name];
            Object.defineProperty(e, name, { configurable: true, value() { stop.call(e); queueMicrotask(() => take(e)); } });
        }
        if (a) links.set(e, a);
    };
    rooted = (on) => { for (const type of ['click', 'auxclick']) on.addEventListener(type, linkOf, true); };
    rooted(window);
    for (const type of ['click', 'auxclick']) addEventListener(type, take);
    window.open = function open(url) {
        try { go(new URL(url || 'about:blank', document.baseURI).href); } catch { /* no address */ }
        return null;
    };

    // ---- pictures and clips ----
    // one that is not there is said in its place; the words go last in its box, so no other element changes its number
    addEventListener('error', (e) => {
        const el = e.target.localName === 'source' ? e.target.parentElement : e.target;
        if (!/^(img|video|audio)$/.test(el?.localName) || own(el) || el.dataset.gone || (e.target !== el && e.target.nextElementSibling?.localName === 'source')) return;
        el.dataset.gone = '1';
        el.style.display = 'none';
        const p = document.createElement('p');
        p.dataset.wb = 'gone';
        p.style.cssText = 'margin:0;padding:18px 14px;border:1px dashed currentColor;border-radius:8px;font-size:14px;opacity:.75';
        const name = decodeURIComponent((el.currentSrc || el.src || e.target.src || '').split(/[/?#]/).filter(Boolean).pop() || '');
        p.textContent = `这${el.localName === 'img' ? '张图' : '段短片'}找不到了${/^[0-9a-f]{16}\./.test(name) || !name ? '' : `：${name}`}`;
        el.parentElement.append(p);
    }, true);
    const still = matchMedia('(prefers-reduced-motion:reduce)');
    const calm = (v) => {
        if (!v.controls && (still.matches || !v.autoplay)) v.controls = true;
        if (still.matches && v.autoplay) (v.autoplay = false), v.pause();
    };
    const watch = new MutationObserver((list) => {
        for (const m of list) for (const el of m.addedNodes) if (el.nodeType === 1) for (const v of el.localName === 'video' ? [el] : el.getElementsByTagName('video')) calm(v);
    });
    watch.observe(document, { childList: true, subtree: true });

    // ---- the page's new words, put in place: only what differs is touched, so what is open, playing or being typed stays ----
    // It is worked out from the page as it was made (`old`) and as it is made now (`next`); where the page on screen is not
    // built like `old` any more, or its scripts or styles are others, nothing is touched and the reader gets a button.
    const LEAF = /^(video|audio|picture|iframe|svg|canvas|object|noscript)$/i;
    const key = (x) => (x.nodeType === 1 ? x.outerHTML : `${x.nodeType}${x.data}`);
    const blank = (x) => x.nodeType === 3 && !x.data.trim();
    const mine = (x) => x.nodeType === 1 && (x.hasAttribute('data-annotate-ui') || x.hasAttribute('data-wb'));
    const kids = (el) => [...el.childNodes].filter((x) => !mine(x));
    const pairs = (s) => { const t = s.replace(/\s/g, '').slice(0, 1500); return new Set([...t].map((c, i) => c + (t[i + 1] || ''))); };
    const alike = (a, b) => {
        if (a.nodeName !== b.nodeName) return false;
        if (a.nodeType !== 1) return !blank(a) && !blank(b);
        if ((a.id && a.id === b.id) || (a.dataset?.anchor && a.dataset.anchor === b.dataset.anchor)) return true;
        const [x, y] = [pairs(a.textContent), pairs(b.textContent)];
        return x.size + y.size === 0 || (2 * [...x].filter((c) => y.has(c)).length) / (x.size + y.size) >= 0.4;
    };
    // which of the old children is which of the new: the same ones first, then between them those that are alike
    function match(a, b) {
        const [ka, kb] = [a.map(key), b.map(key)];
        const worth = (i) => (blank(a[i]) ? 0.01 : 1);
        const best = Array.from({ length: a.length + 1 }, () => new Float32Array(b.length + 1));
        for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i][j] = ka[i] === kb[j] ? worth(i) + best[i + 1][j + 1] : Math.max(best[i + 1][j], best[i][j + 1]);
        const from = new Map(); // place among the new → place among the old
        const between = (i0, i1, j0, j1) => {
            let i = i0;
            for (let j = j0; j < j1; j++) for (let k = i; k < i1; k++) if (alike(a[k], b[j])) { from.set(j, k); i = k + 1; break; }
        };
        let [i, j, i0, j0] = [0, 0, 0, 0];
        while (i < a.length && j < b.length) {
            if (ka[i] === kb[j]) (between(i0, i, j0, j), from.set(j, i), (i0 = ++i), (j0 = ++j));
            else best[i + 1][j] >= best[i][j + 1] ? i++ : j++;
        }
        between(i0, a.length, j0, b.length);
        return from;
    }
    function plan(was, now, live, todo) {
        if (was.isEqualNode(now)) return;
        if (/^(SCRIPT|STYLE|LINK)$/.test(was.nodeName)) throw new Error('scripts');
        if (was.nodeType !== 1) return todo.put.push(() => (live.data = now.data));
        for (const { name } of [...was.attributes, ...now.attributes]) {
            if (was.getAttribute(name) === now.getAttribute(name) || (name === 'open' && was.localName === 'details')) continue;
            if (!LEAF.test(was.localName)) todo.put.push(() => (now.hasAttribute(name) ? live.setAttribute(name, now.getAttribute(name)) : live.removeAttribute(name)));
        }
        if (LEAF.test(was.localName)) return todo.gone.push(live), todo.put.push(() => live.replaceWith(document.importNode(now, true)));
        if (live.dataset.gone) todo.put.push(() => { delete live.dataset.gone; live.style.display = ''; live.parentElement.querySelector(':scope>[data-wb=gone]')?.remove(); });
        const [a, b, c] = [[...was.childNodes], [...now.childNodes], kids(live)];
        if (a.length !== c.length || a.some((x, i) => x.nodeName !== c[i].nodeName)) throw new Error('changed by its own scripts');
        const from = match(a, b);
        const stay = new Set(from.values());
        const out = a.map((x, i) => (stay.has(i) ? null : [key(x), c[i]])).filter(Boolean);
        if (out.concat(b.filter((_, j) => !from.has(j)).map((x) => [0, x])).some(([, x]) => x.nodeType === 1 && (x.matches('script,style,link') || x.querySelector('script,style,link')))) throw new Error('scripts');
        for (const [j, i] of from) plan(a[i], b[j], c[i], todo);
        if (!out.length && b.length === from.size) return;
        todo.gone.push(...out.map(([, x]) => x));
        todo.take.push(() => out.forEach(([k, x]) => (x.remove(), x.nodeType === 1 && todo.pool.set(k, x))));
        todo.put.push(() => {
            let at = live.firstChild;
            b.forEach((x, j) => {
                while (at && mine(at)) at = at.nextSibling;
                if (from.has(j)) {
                    const stays = c[from.get(j)];
                    if (stays.isConnected) return void (at = stays.nextSibling); // or it was exchanged as a whole, in its place
                    return void (at &&= at.nextSibling);
                }
                const again = todo.pool.get(key(x)); // only moved: the same one, as open as it was
                todo.pool.delete(key(x));
                live.insertBefore(again || document.importNode(x, true), at);
            });
        });
    }
    const page = (html) => new DOMParser().parseFromString(html, 'text/html');
    const rest = (d) => [...d.head.children].filter((e) => e.localName !== 'title').map((e) => e.outerHTML).join('');
    const say = (state, blob) => line.postMessage({ what: 'swapped', state, blob });
    let last;
    function swap(m) {
        last = m;
        if (document.readyState === 'loading') return addEventListener('DOMContentLoaded', () => last === m && swap(m), { once: true });
        if (m.from !== ME.blob) return say('no', m.blob); // worked out from other words than the ones here
        const todo = { gone: [], take: [], put: [], pool: new Map() };
        const [was, now] = [page(m.old), page(m.next)];
        try {
            if (rest(was) !== rest(now)) throw new Error('styles');
            plan(was.body, now.body, document.body, todo);
        } catch (err) {
            return say('no', m.blob);
        }
        const plays = [...document.querySelectorAll('video,audio')].find((v) => !v.paused && !v.ended && todo.gone.some((x) => x.contains(v)));
        if (plays) {
            plays.addEventListener('pause', () => last === m && setTimeout(swap, 0, m), { once: true });
            return say('later', m.blob);
        }
        // what is on screen keeps its height there: what is being written on first, then what is nearest the reader's eye
        const near = seen();
        const on = window.__annotate?.on?.();
        if (on) near.unshift({ el: on, r: on.getBoundingClientRect() });
        const root = document.documentElement;
        root.style.overflowAnchor = 'none';
        document.title = now.title;
        for (const f of [...todo.take, ...todo.put]) f();
        const stays = scrollY > 0 || on ? near.find(({ el }) => el.isConnected && el.getClientRects().length) : null;
        if (stays) scrollBy({ top: stays.el.getBoundingClientRect().top - stays.r.top, behavior: 'instant' });
        setTimeout(() => (root.style.overflowAnchor = ''), 300);
        ME.blob = m.blob;
        window.__annotate?.moved?.();
        document.dispatchEvent(new Event('report-updated'));
        dispatchEvent(new Event('resize')); // whatever is laid over the page by position
        moved();
        say('done', m.blob);
    }
})();
