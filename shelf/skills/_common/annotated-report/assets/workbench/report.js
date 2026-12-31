// report.js — the reports: the list of them, and one of them in its frame (/report/<id>). A report is at one edition; the
// frame stays with the edition it was opened on, takes that edition's new words in place, and never turns by itself.
import { PICTURES, noteFrom, noteId, wordings, pageBlob, pageIn, placeOn, shownIn, turnNumber, wayTo, withDraft } from './line.js';
import { linksOf, opener, strip } from './out.js';
import { leave, showBack } from './trail.js';
import { h, orSay } from './text.js';

const SANDBOX = 'allow-scripts allow-modals allow-downloads';
const words = (addr) => (addr || '').replace(/^报告\/[^/]+\/?/, '').replace(/^整份$/, '');

export function reports({ boot, api, link, stamp, listeners, afterWrite }) {
    const find = (id) => boot().reports?.find((r) => r.id === id);
    const waiting = (id) => boot().notes.filter((n) => n.report === id && n.state !== 'done').length;
    const edition = (r, n) => r.editions.find((e) => e.n === n) || r.editions.at(-1);

    // ---- the list ----
    function list() {
        const all = [...(boot().reports || [])].sort((a, b) => (b.editions?.at(-1)?.updated || '').localeCompare(a.editions?.at(-1)?.updated || ''));
        const plain = (boot().demos || []).filter((d) => d.group === '报告' && d.kind !== 'report'); // from before there was this page
        const item = (r) => {
            const now = r.editions.at(-1);
            const left = waiting(r.id);
            return h('li', { class: 'box', 'data-anchor': `报告/${r.id}` }, h('h2', null, h('a', { href: `/report/${r.id}` }, r.name || r.id)), r.about && h('p', null, r.about),
                h('p', { class: 'dim' }, [r.editions.length > 1 && `现在是报告第 ${now.n} 期，前面的都能翻看`, now.updated && `内容更新于 ${stamp(now.updated)}`, left > 0 && `${left} 条批注还没处理`].filter(Boolean).join(' · ')));
        };
        return [h('h1', null, '报告'),
            all.length || plain.length ? h('ul', { class: 'reports' }, all.map((r) => orSay(r, [], () => item(r))), plain.map((d) => h('li', { class: 'box', 'data-anchor': `报告/${d.id}` }, h('h2', null, h('a', { href: link('play', d.id) }, d.name || d.id)), d.about && h('p', null, d.about), h('p', { class: 'dim' }, ['以前的报告', d.when].filter(Boolean).join(' · '))))) : h('p', { class: 'empty' }, '还没有报告。做好第一份就会出现在这里。'),
            boot().rounds?.length > 0 && h('section', null, h('h2', null, '评测会议记录'), h('div', { class: 'row' }, boot().rounds.map((r) => h('a', { class: 'chip', href: link('rounds', r.id) }, r.label || r.name))))];
    }

    // ---- one report ----
    const asked = strip((url) => away.open(url));
    const away = opener(globalThis, asked);
    // read by this page from the file, never told by the report
    const linksIn = (s) => {
        const at = new URL(address(s), location.href).href;
        return fetch(at).then((r) => (r.ok ? r.text() : Promise.reject())).then((t) => linksOf(new DOMParser().parseFromString(t, 'text/html'), at)).catch(() => null);
    };
    let seat = null; // the one on screen: { id, n, frame, line, blob, name, place, news }
    const draftsKey = (id) => `workbench-drafts:${id}`;
    const drafts = (id) => { try { return JSON.parse(localStorage.getItem(draftsKey(id))) || {}; } catch { return {}; } };
    // true when it is kept; one that cannot be leaves what was kept before as it is
    const keepDraft = (id, key, draft) => {
        const all = withDraft(drafts(id), key, draft); // read again: the same report may be open in another tab
        if (!all) return false;
        try { localStorage.setItem(draftsKey(id), JSON.stringify(all)); } catch { return false; }
        // the pictures it has are this report's while its note is there; they still are when the note was taken away elsewhere
        const own = new Set(boot().notes.filter((n) => n.report === id).flatMap((n) => n.imgs || []));
        for (const p of all[key]?.imgs || all[key]?.n?.imgs || []) if (own.has(p)) noteSent(id, p);
        return true;
    };
    const pictures = new Set(); // on this report's notes, or sent in from its page: no other may be put on a note from there
    // Those sent in from here before, also in another tab: a note that waited for the workbench goes in with its pictures.
    // Kept by this page, which is what a script in the report cannot get at
    const sentKey = (id) => 'workbench-pictures:' + id;
    const sentIn = (id) => { try { return [].concat(JSON.parse(localStorage.getItem(sentKey(id))) || []); } catch { return []; } };
    const noteSent = (id, picture) => { if (id === seat?.id) pictures.add(picture); if (!sentIn(id).includes(picture)) try { localStorage.setItem(sentKey(id), JSON.stringify([...sentIn(id), picture].slice(-200))); } catch { /* then this tab alone knows */ } };
    const over = () => seat.n < find(seat.id).editions.at(-1).n;
    const mine = () => boot().notes.filter((n) => n.report === seat.id);
    const notesOf = () => mine().filter((n) => shownIn(n, seat.n)).map((n) => ({ ...n, loc: words(n.addr), source: undefined }));
    const go = (to) => {
        const r = find(seat.id);
        leave({ key: `/report/${seat.id}`, url: `/report/${seat.id}${r.editions.length > 1 ? `?n=${seat.n}` : ''}`, name: '报告', place: seat.place, n: seat.n });
        location.href = `/${to}`;
    };
    const address = (s) => `/r/${s.id}/@${s.n}/${s.name === 'index.html' ? '' : s.name.split('/').map(encodeURIComponent).join('/')}`;

    function one(id, left) {
        const r = find(id);
        const n = edition(r, left?.n || +new URLSearchParams(location.search).get('n')).n;
        if (seat?.id !== id) asked.anew();
        const frame = h('iframe', { sandbox: SANDBOX, title: r.name || id, allow: 'clipboard-write; fullscreen' });
        seat?.line?.close();
        seat = { id, n, frame, name: pageIn(edition(r, n), left?.place?.name) || 'index.html', place: left?.place, again: left?.place, news: '', bar: h('div', { class: 'reader-bar' }) };
        load();
        bar();
        return [h('div', { class: 'reader', 'data-anchor': `报告/${id}` }, h('div', null, seat.bar, asked.box), frame)];
    }
    // Whatever the reason, a report whose layer has not said it is up can keep no word: that is said above it, and taken back
    // when the layer comes late. Slow is not broken: it is said once the page is there, or after a time in which most are
    const LATE = 20e3;
    function load() {
        const s = seat;
        Object.assign(s, { up: false, bare: false, links: null });
        asked.end();
        clearTimeout(s.late);
        const none = () => s === seat && !s.up && !s.bare && ((s.bare = true), bar());
        s.frame.onload = () => setTimeout(none, 3e3);
        s.late = setTimeout(() => s.here || none(), LATE);
        s.here = false;
        s.frame.src = address(s);
    }
    function bar() {
        const r = find(seat.id);
        const [now, last] = [edition(r, seat.n), r.editions.at(-1)];
        const many = r.editions.length > 1;
        const round = boot().rounds?.find((x) => x.id === r.round);
        const open = (e) => ((e.preventDefault(), go(e.currentTarget.getAttribute('href'))));
        const next = now.n < last.n;
        const news = next ? [seat.turned ? `报告第 ${last.n} 期好了，你写到一半的都留着。` : '这是以前的一期，只能看。', h('a', { class: 'button main', href: `/report/${r.id}` }, `看第 ${last.n} 期`)]
            : seat.news === 'no' ? ['内容有新的，点了才换。', h('button', { class: 'main', onclick: reopen }, '换上新内容')]
                : seat.left || seat.bare ? ['这份报告里写的字存不住，请在工作台的「留言」里写，写明是哪份报告。', h('a', { class: 'button main', href: link('report'), onclick: () => sessionStorage.setItem('workbench-say', '1') }, '去写留言')]
                    : seat.news === 'later' ? ['内容有新的，等正在放的短片停了就换上。'] : now.missing?.length ? [`有 ${now.missing.length} 处图或短片找不到，页面上写了是哪里。`] : [];
        const eds = r.editions.map((e) => h('a', { href: `/report/${r.id}${e === last ? '' : `?n=${e.n}`}`, 'aria-current': e === now ? 'page' : undefined }, `第 ${e.n} 期`));
        const pick = h('select', { 'aria-label': '看报告第几期', onchange: (e) => (location.href = `/report/${r.id}?n=${e.target.value}`) }, r.editions.toReversed().map((e) => h('option', { value: e.n, selected: e === now }, `报告第 ${e.n} 期`)));
        seat.bar.replaceChildren(...[
            h('a', { href: link('report'), 'aria-label': '所有报告' }, '‹ 报告'), ...(seat.name === 'index.html' ? [h('b', null, r.name || r.id)] : [h('b', null, `附带页面：${seat.titled || seat.name}`), h('small', null, `属于报告「${r.name || r.id}」`)]),
            many && (eds.length > 4 ? pick : h('nav', { class: 'editions', 'aria-label': '看报告第几期' }, eds)),
            now.updated && h('small', null, `内容更新于 ${stamp(now.updated)}${seat.news === 'done' ? '，刚换上' : ''}`),
            round && h('a', { class: 'chip', href: link('rounds', round.id), onclick: open }, `会议记录：${round.label || round.name}`),
            now.scripts && h('div', { class: 'reader-news', role: 'status' }, `这份报告的脚本太多（${now.scripts} 个），在有的浏览器里打不开。`),
            news.length > 0 && h('div', { class: 'reader-news', role: 'status' }, news)
        ].filter(Boolean));
    }
    // the same edition from the start, where the reader was
    function reopen() {
        seat.news = '';
        seat.again = seat.place;
        seat.blob = null;
        load();
        bar();
    }
    const pageOf = (r) => edition(r, seat.n).pages?.[seat.name];
    // a page's words, by number: this report's own files and nothing else on this server
    const source = async (id, blob) => {
        if (!pageBlob(blob)) throw new Error('编号不对');
        const res = await fetch(`/r/${id}/f/${blob}?raw=1`);
        if (!res.ok) throw new Error(res.statusText);
        return res.text();
    };
    // what a page that goes with the report is called: its own name for the list, or its title. Text, and only that
    async function nameIt() {
        const s = seat;
        s.titled = '';
        if (s.name === 'index.html') return;
        // read where the frame reads it: a report from before there were editions has no number for it
        const doc = await fetch(address(s)).then((r) => (r.ok ? r.text() : Promise.reject())).then((t) => new DOMParser().parseFromString(t, 'text/html'), () => null);
        if (!doc || s !== seat) return;
        s.titled = (doc.querySelector('[data-page-name]')?.dataset.pageName || doc.title || '').trim().slice(0, 60);
        bar();
    }
    async function renew() {
        const to = pageOf(find(seat.id));
        const s = seat;
        if (!s.line || !to || s.blob === null || to === s.blob || s.sent === to) return;
        if (!s.blob) return (s.news = 'no'), bar();
        s.sent = to;
        try {
            const from = s.blob;
            const [old, next] = await Promise.all([from, to].map((b) => source(s.id, b)));
            if (s === seat && s.sent === to) s.line.postMessage({ what: 'swap', old, next, from, blob: to });
        } catch {
            s.sent = null; // asked again at the next look
        }
    }
    // after every look at the project: what this one shows may have changed, or the report may have turned
    function look() {
        if (!seat?.frame.isConnected) return;
        const was = seat.last;
        seat.last = find(seat.id)?.editions.at(-1).n;
        if (!seat.last) return;
        if (was && seat.last > was) seat.turned = true;
        if (over()) seat.line?.postMessage({ what: 'host', host: { readonly: true } });
        else renew();
        bar();
    }

    // ---- the private line: everything the report's page may ask for; what each word of it must be is in line.js ----
    let spent = [];
    async function answer(port, m) {
        if (!m || typeof m !== 'object') return;
        const { id, n } = seat;
        if (m.what === 'list') return port.postMessage({ what: 'docs', docs: notesOf() });
        if (m.what === 'out') return void away.want(m.url, seat.links, () => port === seat?.line);
        if (m.what === 'layer') {
            if (m.up === true) (seat.up = true), (seat.bare = false);
            else if (!seat.up) seat.bare = true;
            return bar();
        }
        if (m.what === 'place') return void (seat.place = placeOn(seat.name, m.place));
        if (m.what === 'draft') return port.postMessage({ what: 'kept', n: turnNumber(m.n), ok: keepDraft(id, m.key, m.draft) });
        if (m.what === 'go') {
            const to = wayTo(m.to, boot());
            return void (to && ((seat.place = placeOn(seat.name, m.place)), go(to)));
        }
        if (m.what === 'swapped') {
            if (!seat.sent || m.blob !== seat.sent || !/^(done|no|later)$/.test(m.state)) return; // only about what was sent last
            if (m.state === 'done') (seat.blob = seat.sent), (seat.sent = null), (seat.links = linksIn(seat));
            seat.news = m.state;
            bar();
            return void renew(); // it may have moved on meanwhile
        }
        const [now, turn] = [Date.now(), turnNumber(m.n)];
        spent = spent.filter((t) => now - t < 60e3);
        try {
            if (spent.push(now) > 60) throw new Error('写得太快了，过一分钟再试');
            if (m.what === 'image') {
                const type = PICTURES.find((t) => m.blob instanceof Blob && t === m.blob.type);
                if (!type) throw new Error('只收图片');
                if (m.blob.size > 12e6) throw new Error('图太大');
                const got = await api(`/api/image?report=${id}`, { method: 'POST', headers: { 'content-type': type }, body: m.blob });
                noteSent(id, got.id);
                return port.postMessage({ n: turn, value: got });
            }
            const note = noteId(m.id);
            if (!note) throw Object.assign(new Error('编号不对'), { final: true });
            for (const x of mine()) for (const p of x.imgs || []) pictures.add(p); // kept when the note goes: it may be taken back
            for (const p of sentIn(id)) pictures.add(p);
            const old = boot().notes.find((x) => x.id === note); // whose note it is, the server looks up itself
            const base = wordings(m.base);
            let got;
            let less = 0; // pictures it was to have, and may not
            if (m.what === 'delete') got = await api(`/api/notes/${note}?report=${id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ base }) });
            else if (m.what === 'set') {
                const r = find(id);
                const body = noteFrom(m.value, { report: id, n, editions: r.editions, pictures, old, build: edition(r, n).updated, view: link('play', id) });
                less = Math.max(0, (Array.isArray(m.value?.imgs) ? m.value.imgs.length : 0) - (body.imgs || []).length);
                got = await api(`/api/notes/${note}?report=${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, base }) });
            } else throw new Error('不认识');
            // it is written: the page catching up is another matter. The notes first, so that what it is told next is not older
            await afterWrite().catch(() => {});
            port.postMessage({ n: turn, value: { was: got.was, less } });
        } catch (err) {
            port.postMessage({ n: turn, error: err.message, gone: err.gone, now: err.now, final: err.final });
        }
    }
    // A page of the report says it is there, the report itself or one that goes with it: it gets a line of its own.
    addEventListener('message', (e) => {
        if (!seat || e.source !== seat.frame.contentWindow || e.data?.what !== 'workbench-here' || e.data.id !== seat.id) return;
        seat.line?.close();
        const { port1, port2 } = new MessageChannel();
        // a page this edition no longer has: it can be read, and is brought up to date by opening the report again
        const name = pageIn(edition(find(seat.id), seat.n), e.data.name);
        Object.assign(seat, { here: true, up: false, bare: false, line: port1, name: name || 'index.html', left: e.data.left === true, blob: name && pageBlob(e.data.blob), sent: null, news: '', last: find(seat.id).editions.at(-1).n });
        port1.onmessage = ({ data }) => seat?.line === port1 && answer(port1, data);
        // a sandboxed page has no origin to name; what can be in this frame at all is limited by this page's frame-src
        seat.frame.contentWindow.postMessage({ what: 'workbench-notes', id: seat.id }, '*', [port2]);
        const again = seat.again?.name === seat.name ? seat.again : null;
        seat.again = null;
        port1.postMessage({ what: 'host', host: { on: seat.n, readonly: over(), shut: closed, drafts: drafts(seat.id) }, place: again || undefined });
        showBack(seat.name !== 'index.html'); // a page that goes with the report has its own way back to it
        bar();
        nameIt();
        asked.end();
        seat.links = linksIn(seat);
        renew();
    });
    listeners.add(() => seat?.frame.isConnected && seat.line?.postMessage({ what: 'docs', docs: notesOf() }));
    // the notes cannot be read, or can be again: the page in the frame is told what to say, '' when all is well
    let closed = '';
    const shut = (why) => {
        closed = why;
        if (seat?.frame.isConnected) seat.line?.postMessage({ what: 'host', host: { shut: why } });
    };
    // What was typed on a report at its old address, and never saved: each taken in once, beside what is here and never over
    // it. Written down one by one, so that what did not fit is tried again the next time. Gives back how many did not
    const bring = (id, all) => {
        const key = `workbench-drafts-brought:${id}`;
        const list = Object.entries(all && typeof all === 'object' ? all : {}).filter(([, d]) => typeof d?.text === 'string' && d.text);
        let done;
        try { done = new Set([].concat(JSON.parse(localStorage.getItem(key)) || [])); } catch { done = new Set(); }
        let left = 0;
        for (const [k, d] of list) {
            const name = `${d.at}|${d.text.length}|${k.slice(0, 200)}`;
            if (done.has(name)) continue;
            const here = drafts(id);
            let to = k;
            for (let i = 1; here[to] && here[to].text !== d.text; i++) to = `${k}~old${i > 1 ? i : ''}`;
            if (here[to] || keepDraft(id, to, d)) done.add(name);
            else left++;
        }
        if (list.length) try { localStorage.setItem(key, JSON.stringify([...done])); } catch { /* asked again the next time */ }
        if (list.length && seat?.id === id) seat.line?.postMessage({ what: 'host', host: { drafts: drafts(id) } });
        return left;
    };
    // the same report in another tab wrote its drafts, or used them up
    addEventListener('storage', (e) => seat?.frame.isConnected && e.key === draftsKey(seat.id) && seat.line?.postMessage({ what: 'host', host: { drafts: drafts(seat.id) } }));
    // the workbench answers again: what the page could not get in is sent now
    const flush = () => seat?.frame.isConnected && seat.line?.postMessage({ what: 'flush' });
    return { list, one, look, find, shut, bring, flush };
}
