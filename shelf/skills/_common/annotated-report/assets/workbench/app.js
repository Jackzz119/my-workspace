// app.js — the workbench page. Views are drawn from /api/boot and /api/card/<id>; the address bar says which view, so
// every part has a link. Every part also carries data-anchor, its fixed address: a note written on it brings that
// address to whoever handles it.
import { NOTE, noteId, tooLong } from './line.js';
import { put } from './parts.js';
import { h, inline, itemOf, md, nameOf, orSay, subject } from './text.js';
import { colorOf, current, release, viewer } from './model.js';
import { askView, composing, linked, mount, placeNow, plainly, sayLine, stepLine, whole } from './overview.js';
import { isPlaying, moment, player, seekTo, stopAll } from './player.js';
import { reports } from './report.js';
import { fromOf, isDrawn, rowOf } from './ways.js';
import { arrive, forget, leave, showBack } from './trail.js';

const api = async (url, opts = {}, tries = 0) => {
    const res = await fetch(url, { ...opts, headers: { 'x-workbench': '1', ...opts.headers } });
    // a command is writing at this moment: a little later
    if (res.status === 503 && tries < 5) return new Promise((ok) => setTimeout(ok, 1500)).then(() => api(url, opts, tries + 1));
    const body = await res.json();
    if (body?.unread === true && !res.ok) shut(true);
    // `gone`: the note is no longer what it was for the reader. `final`: asked again it would say the same
    if (!res.ok) throw Object.assign(new Error(body.error || res.statusText), { gone: body.gone, now: body.now, final: res.status === 507 || (res.status >= 400 && res.status < 500 && ![408, 423, 429].includes(res.status)) });
    return body;
};
// The file with the notes cannot be read: what is on the page stays, nothing more is saved, and what is typed is a draft
const SHUT = '现在存不了：批注的文件坏了，读不出来。这段先留成草稿，修好了再存';
// nobody there: no answer at all, or one that is not the workbench's
const unheard = (err) => err instanceof TypeError || err instanceof SyntaxError;
const offline = (on) => {
    const moved = !!health.off !== on;
    health.off = on;
    if (route.page === 'overview') over?.tick(); // each time: somebody may have been writing at the last one
    if (!moved) return;
    header();
    if (route.page === 'card') catchUp();
    for (const b of document.querySelectorAll('.approve button')) b.disabled = on;
};
const shut = (on) => {
    if (health.unread === on || !boot) return;
    health.unread = on;
    window.__annotateShut = on ? SHUT : '';
    theReports.shut(window.__annotateShut);
    header();
};
const main = document.querySelector('main');
const top = document.querySelector('.top');
const NONE = '没有记录';
let boot;
const health = {}; // of the workbench itself: { off, refreshing, failed, newer, other, unread }, and the version this page came from (shell)
let cards = {}; // card id → what /api/card said
let route;
let drawn = '';
let assets = {};
const picks = {}; // choices that are not worth an address: hidden layers, compare mode, filters

// ---- small pieces ----
const link = (...parts) => '#/' + parts.filter((p) => p !== undefined && p !== '').map(encodeURIComponent).join('/');
const go = (...parts) => (location.hash = link(...parts));
const ago = (when) => {
    const t = typeof when === 'number' ? when : Date.parse(when);
    if (!t) return '';
    const m = Math.round((Date.now() - t) / 60e3);
    return m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : m < 1440 ? `${Math.round(m / 60)} 小时前` : `${Math.round(m / 1440)} 天前`;
};
const stamp = (when) => {
    const d = new Date(when);
    return isNaN(d) ? String(when || '') : `${d.getMonth() + 1}-${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const size = (id) => assets[id] || {};
const moves = (id) => (size(id).frames || 1) > 1;
const pic = (id, alt, full) => {
    if (!id) return h('span', { class: 'nopic' }, '没有图');
    const s = size(id);
    if (s.missing) return h('span', { class: 'nopic' }, '没找到这张图');
    if (isFilm(id)) return h('span', { class: 'nopic' }, '▶ 短片');
    return h('img', { src: `/${full ? 'a' : 'p'}/${id}`, alt: alt || '', loading: 'lazy', decoding: 'async', width: s.w, height: s.h });
};
// a clip as it was recorded, played as it is; the moving pictures that can be stepped through are player.js's
const isFilm = (id) => /\.(webm|mp4)$/i.test(id || '');
const film = (id, anchor) => h('figure', { class: 'stage', 'data-anchor': anchor }, h('video', { src: `/a/${id}`, controls: true, preload: 'metadata', playsinline: true, loop: true }));
const view = (id, alt, anchor) => (isFilm(id) ? film(id, anchor) : moves(id) ? player([{ url: `/a/${id}`, name: alt, anchor }]) : h('figure', { class: 'stage', 'data-anchor': anchor }, pic(id, alt, true)));
const tabs = (items, now, onpick, label) =>
    h('div', { class: 'tabs', role: 'group', 'aria-label': label }, items.map(([key, name, more]) => h('button', { 'aria-pressed': String(key === now), onclick: () => onpick(key) }, name, more !== undefined && h('small', null, more))));
const fact = (name, value) => value !== undefined && value !== '' && h('div', { class: 'fact' }, h('dt', null, name), h('dd', null, inline(String(value))));
const empty = (text) => h('p', { class: 'empty' }, text);
const spot = (anchor) => [...document.querySelectorAll('[data-anchor]')].find((e) => e.dataset.anchor === anchor) || main;
// line icons, one weight
const ICONS = {
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
    shut: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><path d="M4 4l16 16"/>',
    lock: '<rect class="solid" x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    open: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.8"/>',
    note: '<path d="M20 12.5V16a2 2 0 0 1-2 2H9.5L5 21v-3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6.5"/><path d="M11 13l.6-2.9 6.9-6.9a1.6 1.6 0 0 1 2.3 2.3l-6.9 6.9z"/>',
    back: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};
const icon = (name) => {
    const box = h('span');
    box.innerHTML = `<svg class="i i-${name}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
    return box.firstChild;
};
// Two buttons on everything one can judge. The lock saves at once; the bubble opens the note box and counts what is still open.
// `what` names the thing in the hints; back: the versions one can ask to have back, by name (asking is a note, nothing changes by itself)
const seenHints = () => { try { return localStorage.getItem('wb-hints'); } catch { return 1; } };
const usedHints = () => { try { localStorage.setItem('wb-hints', '1'); } catch {} };
const lockHint = (what) => `锁住：这${what}满意，改别处时别动它`;
const noteHint = (what) => `提修改意见：只改这一${what}`;
const lockButton = (anchor, what) => h('button', { class: 'tool', 'data-lock': anchor, 'data-what': what, 'aria-label': lockHint(what), onclick: (e) => toggleLock(anchor, e.currentTarget) }, icon('open'), icon('lock'), h('span', { class: 'tip', 'aria-hidden': 'true' }));
const verdicts = (anchor, back = [], what = '层') => {
    const say = (v) => window.__annotate?.note(spot(anchor), v);
    return h('div', { class: 'verdicts' },
        h('div', { class: 'row' }, lockButton(anchor, what),
            h('button', { class: 'tool', 'data-open': anchor, 'data-what': what, onclick: () => (usedHints(), say()) }, icon('note'), h('span', { class: 'count', 'aria-hidden': 'true' }), h('span', { class: 'tip', 'aria-hidden': 'true' }, noteHint(what))),
            back.length <= 3 && back.map((n) => h('button', { class: 'backto', onclick: () => say(`用回${n}`) }, icon('back'), `用回${n}`)),
            back.length > 3 && h('span', { class: 'backto' }, icon('back'), h('select', { 'aria-label': '用回哪一版', onchange: (e) => (say(`用回${e.target.value}`), (e.target.value = '')) }, h('option', { value: '' }, '用回哪一版…'), back.map((n) => h('option', { value: n }, n))))),
        h('p', { class: 'wrong', role: 'alert', hidden: true }),
        !seenHints() && h('ul', { class: 'hints' }, h('li', null, icon('open'), lockHint(what)), h('li', null, icon('note'), noteHint(what))));
};
const lockedAt = (addr) => (boot.locks || []).some((l) => l.addr === subject(addr));
async function toggleLock(anchor, button) {
    if (button.disabled) return;
    button.disabled = true;
    usedHints();
    const wrong = button.closest('.verdicts')?.querySelector('.wrong');
    try {
        boot.locks = await api('/api/locks', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ addr: anchor, on: !lockedAt(anchor), view: pinned() }) });
        if (wrong) wrong.hidden = true;
        boot.notes = await api('/api/notes'); // unlocking also closes an old 「留着」 note
    } catch {
        if (wrong) Object.assign(wrong, { hidden: false, textContent: '没存上，再点一次试试。' });
    }
    button.disabled = false;
    button.focus({ preventScroll: true });
    marks();
}
// locks and counts are put on what is already drawn, so a clip that plays goes on playing
function marks() {
    for (const b of document.querySelectorAll('[data-lock]')) {
        const on = lockedAt(b.dataset.lock);
        b.setAttribute('aria-pressed', String(on));
        b.querySelector('.tip').textContent = on ? '已锁住，再点一下解锁' : lockHint(b.dataset.what);
    }
    for (const b of document.querySelectorAll('[data-open]')) {
        const about = subject(b.dataset.open);
        const n = boot.notes.filter((x) => x.state !== 'done' && x.tag !== '留着' && `${subject(x.addr)}/`.startsWith(`${about}/`)).length;
        b.querySelector('.count').textContent = n || '';
        b.setAttribute('aria-label', noteHint(b.dataset.what) + (n ? `。有 ${n} 条还没处理` : ''));
    }
    for (const m of document.querySelectorAll('[data-lockmark]')) m.hidden = !lockedAt(m.dataset.lockmark);
}
// who had a hand in it and with what: one line a person, the model small beside the name
const gearName = (e) => (e?.model || e?.effort ? [boot.models[e.model] || e.model || '模型没有记录', e.effort].filter(Boolean).join(' · ') : '');
const lowGear = (e) => !!e?.effort && e.effort !== boot.efforts.at(-1);
const gear = (e) => gearName(e) && h('span', { class: `gear${lowGear(e) ? ' low' : ''}`, title: lowGear(e) ? `不是最高档，最高是 ${boot.efforts.at(-1)}` : undefined }, gearName(e));
const personOf = (key) => {
    const e = boot.crew[key];
    return e ? [h('span', { title: [e.title, key].filter(Boolean).join(' · ') }, e.who, e.boss && h('small', null, `（${e.boss} 派的）`)), gear(e) || h('span', { class: 'gear' }, `模型${NONE}`)] : [NONE];
};
// all the models and levels behind one thing in as few words as will do, for a tile
const gearsOf = (hands) => {
    const by = {};
    for (const [, k] of hands) (by[boot.crew[k]?.model ? boot.models[boot.crew[k].model] || boot.crew[k].model : `模型${NONE}`] ||= new Set()).add(boot.crew[k]?.effort || '');
    return Object.entries(by).map(([model, efforts]) => [model, [...efforts].filter(Boolean).join('、')].filter(Boolean).join(' · ')).join('；');
};
const drewText = (list) => (list.length ? list.map((m) => boot.models[m] || m).join('、') : '没用生图');
const handList = (hands) => (hands?.length ? h('ul', { class: 'hands' }, hands.map(([did, key]) => h('li', null, h('small', null, did), personOf(key)))) : NONE);
const row = (name, value) => h('div', { class: 'fact' }, h('dt', null, name), h('dd', null, value));
const made = (v) => [row('谁做的', handList(v.hands)), v.drew && fact('出图', drewText(v.drew))];
const checked = (v) => v.checks?.length > 0 && h('ul', { class: 'hands' }, v.checks.map((k) => h('li', null, personOf(k))));
const dev = (...rows) => rows.some(Boolean) && h('details', { class: 'dev' }, h('summary', null, '给开发看'), rows);
const wordy = (text, cls) => {
    const p = h('p', { class: `words ${cls || ''}` }, text);
    return [p, text.length > 260 && h('button', { class: 'more', onclick: (e) => (e.currentTarget.textContent = p.classList.toggle('all') ? '收起' : '展开全文') }, '展开全文')];
};
// the project's own words (presets.mjs): what the pages and the states are called, which colour a state has
const L = () => boot.look;
const W = () => boot.look.words;
const toneOf = (state) => L().states.find((s) => s.name === state)?.tone || L().tones.find(([find]) => new RegExp(find).test(state))?.[1] || '';
const badge = (state) => state && h('span', { class: `state ${toneOf(state)}` }, state);
const WHEN = { now: ['正在改', 'live'], plan: ['打算改', ''], check: ['改好了，等复验', 'ok'], next: ['', ''], leave: ['知道，不改', ''] };
const kind = (k) => WHEN[k.leave ? 'leave' : k.when] || [k.when, '']; // one from a newer version is called what it calls itself
const issue = (k) => h('li', null, h('span', { class: `state ${kind(k)[1]}` }, kind(k)[0] || W().put), h('span', null, k.text, (k.who || k.note) && h('small', null, [k.who && k.when === 'now' ? `${k.who} 在改` : k.who, k.note].filter(Boolean).join(' · '))));
// what is wrong with a card and already known, so nobody has to say it again
function knownBox(c) {
    const s = boot.cards.find((x) => x.id === c.id);
    return h('section', { class: 'box known', 'data-anchor': `${c.name}/已经知道的问题` }, h('h2', null, '已经知道的问题'), s.known.length ? h('ul', null, s.known.map(issue)) : h('p', { class: 'dim' }, '没有。看到哪里不对，直接提。'));
}
function approveButton(c) {
    if (!L().approve) return false;
    const s = boot.cards.find((x) => x.id === c.id);
    const on = !!s.approved?.holds;
    return h('div', { class: 'approve' }, h('button', { 'aria-pressed': String(on), disabled: health.off, onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { boot = await api('/api/approve', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ card: c.id, on: !on }) }); } catch (err) { if (unheard(err)) offline(true); else b.disabled = false; return b.parentElement.append(h('small', { class: 'wrong', role: 'alert' }, unheard(err) ? '没存上：工作台没开着' : `没存上：${err.message}`)); } draw(true); } }, on ? '你认可了，点一下撤回' : '我认可这一版'),
        s.approved && !on && h('small', null, `${stamp(s.approved.at)} 认可过，后来又改了`));
}
// the parts of a line that nobody has tried from end to end yet: the two steps worth most are past that
const left = (p) => p.parts.filter((x) => !p.counts.slice(0, 2).some(([s]) => s === x.state)).map((x) => `${x.name}（${x.state}）`).join('、');
// how far a round, or another line of work, has come: one bar, a part for each step
function bar(p, name, open) {
    return h('div', { class: 'progress', 'data-anchor': `进度/${p.name}` },
        h('div', { class: 'row' }, h('h3', null, name), h('b', { class: 'much' }, `大约 ${p.percent}%`), h('small', null, `验过 ${p.checked} / ${p.of} ${p.unit}`), p.source > 0 && h('small', { class: Date.now() - p.source > 12 * 36e5 ? 'unread' : '', title: `做到哪的那张表，${stamp(p.source)} 最后改过` }, since(p.source), '改过')),
        h('div', { class: 'track' }, p.counts.map(([s, n], i) => n > 0 && h('button', { class: `s${i}`, style: `flex-grow:${n}`, title: L().tips[s], 'aria-label': `${s} ${n} ${p.unit}，看是哪几${p.unit}`, onclick: () => open(s) }, h('span', null, n)))),
        h('ul', { class: 'legend' }, p.counts.map(([s, n], i) => n > 0 && h('li', { title: L().tips[s] }, h('i', { class: `s${i}` }), `${s} ${n}`))),
        p.behind && h('p', null, h('span', { class: 'state bad' }, '可能没跟上'), ` 上次更新做到哪以后，过了 ${p.behind.hours} 小时还有新改动${W().into}，实际可能比这里靠前。`),
        p.stuck && h('p', null, h('b', null, '卡在 '), p.stuck),
        p.parts && left(p) && h('p', null, h('b', null, '还差 '), left(p)),
        h('details', { open: !!picks.track }, h('summary', null, p.parts ? `${p.parts.length} 块各到哪了` : '这个数字怎么来的'),
            p.parts && h('ul', { class: 'blocks' }, p.parts.map((x) => h('li', { class: picks.block === x.state ? 'on' : '' }, h('b', null, x.name), badge(x.state), x.say && h('small', null, inline(x.say))))),
            h('p', { class: 'dim' }, `每一${p.unit}按走到哪一步给分（${p.counts.filter(([s]) => s !== '没写清').reverse().map(([s, , score]) => `${s} ${score}`).join('、')}），取平均；没验过的最多算 ${p.counts[1][2]}。活有大有小，只是个大概。${p.moved?.at > 0 ? `上次变动：${stamp(p.moved.at)}${p.moved.from >= 0 && p.moved.from !== p.percent ? `，从 ${p.moved.from}% 变的` : ''}。` : ''}`)));
}
const roundName = (r) => r.label || r.name; // with the line it is about, where two of them go by the same meeting
// every figure there is, by its name: how to draw it, under a name of one's own
const figures = () => new Map([
    ...boot.rounds.flatMap((r) => (r.progress ? [[r.name, (name) => bar(r.progress, name === r.name ? roundName(r) : name, (s) => ((picks.state = s), go('rounds', r.id)))]] : [])),
    ...(boot.tracks || []).map((t) => [t.name, (name) => bar(t, name, (s) => ((picks.track = true), (picks.block = s), draw(true)))])
]);
const bars = (list = [...figures()]) => list.length > 0 && h('section', { class: 'bars' }, list.map(([name, draw]) => draw(name)));
const teller = () => boot.say && h('p', { class: 'dim' }, '批注只存在这里，不会自动通知谁。写好了在聊天里说一声，才会有人来处理。');

// two pictures of the same thing: side by side, one wiped over the other, or swapping in place
function compare(a, b) {
    const mode = picks.compare || 'side';
    const body = () => {
        if (mode === 'side' || moves(a.img) || moves(b.img)) {
            if (moves(a.img) && moves(b.img)) return player([a, b].map((v) => ({ url: `/a/${v.img}`, name: v.name, anchor: v.anchor })));
            return h('div', { class: 'pair n2' }, [a, b].map((v) => h('figure', { class: 'stage', 'data-anchor': v.anchor }, pic(v.img, v.name, true), h('figcaption', null, v.name))));
        }
        const box = h('div', { class: `stage over ${mode}` }, h('div', null, pic(a.img, a.name, true)), h('div', { class: 'front' }, pic(b.img, b.name, true)), h('span', { class: 'tl' }, a.name), h('span', { class: 'tr' }, b.name));
        if (mode === 'blink') return box;
        return h('div', null, box, h('input', { type: 'range', min: 0, max: 100, value: 50, 'aria-label': '左右拖，看两版的差别', oninput: (e) => box.style.setProperty('--cut', `${e.target.value}%`) }));
    };
    return h('div', { class: 'compare' }, tabs([['side', '并排'], ['slide', '滑着比'], ['blink', '叠着闪']], mode, (m) => ((picks.compare = m), draw(true)), '怎么比'), body());
}

function promptBox(key, data, short) {
    const p = data.prompts[key];
    if (!p) return h('div', { class: 'box' }, h('p', null, `提示词 ${key}：${NONE}`));
    const cost = p.usd ? `$${p.usd.toFixed(2)}${p.tries > 1 ? `（试了 ${p.tries} 次）` : ''}` : /codex/i.test(p.via) ? '没有单独计费（走订阅）' : NONE;
    return h('div', { class: `box prompt${short ? ' short' : ''}`, 'data-anchor': `提示词/${key}` },
        p.img && h('a', { class: 'thumb', href: `/a/${p.img}`, target: '_blank', rel: 'noopener' }, pic(p.img, key)),
        h('div', null,
            data.card.gists?.[key] && h('p', { class: 'gist' }, data.card.gists[key]),
            wordy(p.text || NONE),
            p.style && h('details', null, h('summary', null, '每张图都带的画风要求'), h('p', { class: 'words' }, p.style)),
            p.note && h('details', null, h('summary', null, '关于参考图的说明'), h('p', { class: 'words' }, p.note)),
            p.refs?.length > 0 && h('div', { class: 'refs' }, h('small', null, '参考图'), p.refs.map((r) => h('a', { href: `/a/${r}`, target: '_blank', rel: 'noopener' }, pic(r, '参考图')))),
            short ? h('small', null, [[p.model || NONE, p.quality].filter(Boolean).join(' '), p.via, `花费 ${cost}`, stamp(p.at), key].filter(Boolean).join(' · ')) : h('dl', { class: 'facts' }, fact('模型', [p.model, p.quality].filter(Boolean).join(' · ') || NONE), fact('走哪里', p.via), fact('花费', cost), fact('出图时间', stamp(p.at)), fact('编号', key))
        ));
}

// ---- 现在 ----
const STATES = { needs_you: ['等你', 'bad'], in_progress: ['在做', 'live'], waiting: ['在等', ''], planned: ['排着', ''], working: ['在做', 'live'], completed: ['这一步交了', 'ok'], done: ['这一步交了', 'ok'], failed: ['没做成', 'bad'], closed: ['关了', ''], stopped: ['停了', ''], gone: ['收了', ''] };
const stateOf = (w) => {
    const [name, cls] = w.idle ? ['停着等', ''] : STATES[w.state] || [w.state, ''];
    return h('span', { class: `state ${cls}` }, name);
};
const doing = (t, w, kind) => h('li', { 'data-anchor': `现在/${t.who}/${kind}/${w.title}` }, h('div', { class: 'row' }, stateOf(w), h('b', null, w.title), gear(w.by), since(w.at)), w.note && brief(w.note));
// a time that goes on counting while the page stays as it is; what was said longer ago than OLD is shown as such
const OLD = 45 * 60e3;
const since = (t) => t && h('time', { 'data-at': +new Date(t) }, ago(t));
const longAgo = (t) => Date.now() - new Date(t) > OLD;
function ageing() {
    for (const t of document.querySelectorAll('time[data-at]')) t.textContent = ago(+t.dataset.at);
    for (const b of document.querySelectorAll('[data-said]')) b.classList.toggle('silent', longAgo(+b.dataset.said));
}
const AT = { working: ['在做', 'live'], waiting: ['停着等', ''], idle: ['没在动', ''] };
const hour = (t) => new Date(t).toLocaleTimeString('sv').slice(0, 5);
const today = (t) => new Date(t).toDateString() === new Date().toDateString();
const draftAt = (g) => `半成品/${[g.line, g.whose, g.name !== g.whose && g.name?.replaceAll('/', ' · ')].filter(Boolean).join('/')}`;
// what somebody has made so far: the newest pictures of a folder, taken in by themselves
const strip = (g, whose) => h('div', { class: 'drafts', 'data-anchor': draftAt(g) }, h('small', { title: g.name }, `${[whose === true && !/^[\w-]+$/.test(g.whose) && g.whose, g.called].filter(Boolean).map((n) => `${n} · `).join('')}半成品${g.items.every((x) => x.film) ? '短片' : ''}，最新的 `, since(g.items[0].at)),
    h('div', { class: 'film' }, g.items.map((x) => h('a', { href: link('draft', g.id, x.id), 'data-anchor': `${draftAt(g)}/${x.name}`, title: x.name }, h('span', { class: 'cover' }, x.film ? [h('video', { src: `/live/${x.id}#t=1`, muted: true, preload: 'metadata', playsinline: true, tabindex: -1, 'aria-hidden': 'true' }), h('span', { class: 'play' }, '▶ 短片')] : pic(x.id, x.name)), h('small', null, `${today(x.at) ? '' : `${stamp(x.at).split(' ')[0]} `}${hour(x.at)}`)))));
// a folder is one person's: of several it could mean, whoever is at work, then whoever was heard from last
const owner = (g) => g.whose && (boot.now.team || []).filter((p) => p.line === g.line && [p.place, p.who, p.doing].some((n) => n && n.includes(g.whose))).sort((a, b) => (b.state === 'working') - (a.state === 'working') || new Date(b.now?.at || 0) - new Date(a.now?.at || 0))[0];
const draftsOf = (p) => (boot.now.drafts || []).filter((g) => owner(g) === p);
const saidLater = (p) => p.also && p.now && new Date(p.also.at) > new Date(p.now.at); // said something after writing it down
const bare = (s) => s.replace(/[*`…\s]/g, '').replace(/^(还|正|先)?在等[：:]?/, '');
const heard = (p) => [p.now, saidLater(p) && p.also].filter(Boolean).map((x) => bare(x.text.split(/[。；\n]/)[0])).join('\n'); // the sentences in sight
// One person: at what, since when nobody heard from them, what they wait for, what there is to see. A project whose list does
// not say whether somebody is at work (state) gets everybody shown, and is told where to look instead.
function person(p) {
    const [name, cls] = p.state === 'idle' && p.waits ? AT.waiting : AT[p.state] || ['', ''];
    const task = p.doing && p.doing !== p.who ? p.doing : '';
    const live = p.jobs.filter((w) => w.state === 'working');
    const over = p.jobs.filter((w) => w.state !== 'working');
    return h('section', { class: `box person${p.now && longAgo(p.now.at) ? ' silent' : ''}`, 'data-anchor': `现在/${[p.who, !p.lead && task].filter(Boolean).join('/')}`, 'data-said': p.now?.at && +new Date(p.now.at) },
        h('div', { class: 'row' }, name && h('span', { class: `state ${cls}` }, name), h('h3', null, p.who), p.lead && h('span', { class: 'chip' }, '主管'), gear(p.by)),
        task && !p.lead && h('p', { class: 'dim' }, task),
        p.failed.length > 0 && h('p', { class: 'unread' }, `没读到：${p.failed.join('、')}。不等于没在做。`),
        p.now ? h('div', null, brief(p.now.text), h('small', null, since(p.now.at), p.now.written ? '写的' : '说的', p.now.kept && '，这一轮刚开始，还没说新的', h('span', { class: 'aged' }, p.now.written ? '，之后没再更新，可能已经变了' : '。有一阵没更新了，可能已经变了'))) : h('p', { class: 'dim' }, p.state === 'working' ? '正在做，还没写新的进展。' : '没写进展。'),
        saidLater(p) && h('div', { class: 'just' }, h('small', null, '后来在聊天里说（', since(p.also.at), '）'), brief(p.also.text)),
        p.waits && !heard(p).includes(bare(p.waits)) && h('p', null, h('b', null, '在等 '), p.waits),
        draftsOf(p).map((g) => strip(g)),
        p.items.length > 0 && h('details', { open: !p.state || p.items.some((w) => w.state === 'needs_you') }, h('summary', null, `手上的事 ${p.items.length} 件`), h('ul', { class: 'list' }, p.items.map((w) => doing(p, w, '手上的事')))),
        live.length > 0 && [h('h4', null, '派出去、还没交的'), h('ul', { class: 'list' }, live.map((w) => doing(p, w, '派出去的活')))],
        ((p.also && !saidLater(p)) || p.runs?.length > 0 || p.helpers?.length > 0) && h('details', { open: !p.state }, h('summary', null, [p.also && !saidLater(p) && '再往前说的', p.runs?.length > 0 && '后台在跑的', p.helpers?.length > 0 && '自己带的帮手，正在动'].filter(Boolean).join('，和')), p.also && !saidLater(p) && h('div', null, h('small', null, since(p.also.at)), md(p.also.text)), p.runs?.length > 0 && h('ul', { class: 'list' }, p.runs.map((r) => h('li', null, r))), p.helpers?.length > 0 && h('ul', { class: 'list' }, p.helpers.map((x) => h('li', { 'data-anchor': `现在/${p.who}/帮手/${x.title}` }, h('div', { class: 'row' }, h('b', null, x.title), gear(x.by), since(x.at)))))),
        !p.state && !p.items.length && !live.length && !p.helpers?.length && !p.failed.length && h('p', { class: 'dim' }, '没有登记手上的事，也没有派出去的活；在不在做，看上面最近说的。'),
        over.length > 0 && h('details', null, h('summary', null, `以前派出去、已经交了的 ${over.length} 步`), h('ul', { class: 'list' }, over.map((w) => doing(p, w, '派出去的活')))));
}
const busy = (p) => p.state !== 'idle' || p.lead || p.items.length > 0;
const RANK = { working: 0, waiting: 1, idle: 2 };
const crowd = (list) => {
    const on = list.filter(busy).sort((a, b) => !!b.lead - !!a.lead || (RANK[a.state] ?? 1) - (RANK[b.state] ?? 1) || new Date(b.now?.at || 0) - new Date(a.now?.at || 0));
    const off = list.filter((p) => !busy(p));
    return [on.length > 0 && h('div', { class: 'people' }, on.map(person)), off.length > 0 && h('details', null, h('summary', null, `停了的 ${off.length} 个`), h('div', { class: 'people' }, off.map(person)))];
};
const headcount = (list) => list.some((p) => p.state) ? [['working', '在做'], ['waiting', '停着等']].map(([s, name]) => [list.filter((p) => p.state === s).length, name]).filter(([n]) => n).map(([n, name]) => `${n} 人${name}`).join('，') || '现在没人在干活' : list.length > 0 && `${list.length} 人`;
// what a line has finished, as its register tells it, with the cards that tell more
const finished = (d, more = '') => h('li', { 'data-anchor': `现在/做完的/${d.at}${more}` }, d.pic && h('span', { class: 'cover' }, pic(d.pic, d.name)),
    h('div', null, h('div', { class: 'row' }, h('b', null, d.name), d.final && h('span', { class: `state ${/^是/.test(d.final) ? 'ok' : ''}` }, /^是$/.test(d.final) ? '终稿' : /^是/.test(d.final) ? `终稿${d.final.slice(1)}` : d.final.replace(/^不是[，,]?/, '不是终稿，').replace(/，$/, '')), (d.cards || []).map((c) => h('a', { href: link('card', c.id) }, `看卡：${c.name}`)), !d.cards?.length && h('small', null, '还没做成卡'), d.stale && h('small', { class: 'unread' }, '这一行后来改过，卡还没跟上')),
        h('p', null, inline(d.how)), d.issue && !/^没有$/.test(d.issue) && h('p', { class: 'dim' }, '已知问题：', inline(d.issue)), h('small', null, [d.by, d.code && `代码：${d.code}`].filter(Boolean).join('。'))));
// one line of work: how far, what holds it up, what comes next, then everybody on it
function lineBox(l, all) {
    const on = all.filter((p) => p.line === l.name);
    const loose = (boot.now.drafts || []).filter((g) => g.line === l.name && !on.some((p) => draftsOf(p).includes(g)));
    const known = figures();
    const teller = l.teller ?? '主管'; // read before this was written down
    const told = (name, text, key) => row(name, text ? [inline(text), l.guessed.includes(key) && h('small', null, `（从${teller}最近写的话里摘的）`)] : h('span', { class: 'dim' }, `${l.lead ? '主管' : teller || '还'}没写`));
    return h('section', { class: 'crewline', 'data-anchor': `现在/${l.name}` },
        h('div', { class: 'row' }, h('h2', null, l.name), h('span', { class: 'chip' }, headcount(on) || '现在没人在干活'), l.about && h('span', { class: 'dim' }, l.about), (l.cards || []).filter((n) => lineNames().includes(n)).map((n) => h('button', { onclick: () => ((picks.line = n), (picks.group = ''), go('assets')) }, `看${L().names.assets}：${n}`))),
        h('dl', { class: 'facts' }, told('卡在', l.stuck, 'stuck'), told('下一步', l.next, 'next')),
        bars(l.figures.flatMap((f) => { const draw = known.get(f.replace(/^track\//, '')); return draw ? [[f.includes(' · ') ? f.split(' · ').at(-1) : f, draw]] : []; })),
        crowd(on), loose.map((g) => strip(g, true)),
        l.done?.length > 0 && h('details', null, h('summary', null, `做完的东西 ${l.done.length} 样`), h('ul', { class: 'finished' }, l.done.map((d) => finished(d)))),
        // put away with its period: the same places as before, so that a note on one of them still finds it
        (l.past || []).map((p) => h('details', { 'data-anchor': `现在/${l.name}/${p.round}` }, h('summary', null, `${p.round}做完的${p.done.length ? ` ${p.done.length} 样` : ''}`), bars(p.figures.flatMap((f) => { const draw = known.get(f.replace(/^track\//, '')); return draw ? [[f.split(' · ').at(-1), draw]] : []; })), p.done.length > 0 && h('ul', { class: 'finished' }, p.done.map((d) => finished(d, l.done.some((x) => x.at === d.at) ? `（${p.round}）` : ''))))),
        l.issues.length > 0 && h('details', null, h('summary', null, `已知问题 ${l.issues.length} 条`), h('ul', { class: 'about' }, l.issues.map((x) => h('li', null, inline(x))))));
}
// Everybody, by the lines the project's registers tell of; a project without registers has one list of all its people.
function everyone() {
    const { team = [], lines: told = [], others = [], problems } = boot.now;
    if (!team.length && !told.length) return empty(problems?.some((p) => p.startsWith('读不到谁在做什么')) ? '这次没读到谁在做什么，原因在最下面。不等于没人在做。' : '没有写要读谁，或者还没读过');
    const rest = team.filter((p) => !told.some((l) => l.name === p.line));
    const groups = [...new Set(rest.map((p) => p.line || ''))].sort((a, b) => !!a - !!b);
    return [
        told.map((l) => lineBox(l, team)),
        groups.map((g) => {
            const list = rest.filter((p) => (p.line || '') === g);
            if (g || !told.length) return h('section', { class: 'crewline', 'data-anchor': `现在/${g || '谁在做什么'}` }, h('div', { class: 'row' }, h('h2', null, g || '谁在做什么'), h('span', { class: 'chip' }, headcount(list))), !list.some((p) => p.state) && h('p', { class: 'dim' }, '「这一步交了」只是那一次派的活交了，整期做到哪看', h('a', { href: link('rounds') }, L().names.rounds), '。各人自己动手、又没登记的活，这里只看得到最近说的一句。'), crowd(list));
            return [...new Set(list.map((p) => p.place || ''))].map((place) => h('section', { class: 'crewline', 'data-anchor': `现在/没登记/${place}` }, h('div', { class: 'row' }, h('h2', null, place || '不知道在哪'), h('span', { class: 'state bad' }, '没登记'), h('span', { class: 'dim' }, '有人在这里干活，可是没有哪条线的登记表认领它。那条线的主管补一份登记表，这里就会归好。')), crowd(list.filter((p) => (p.place || '') === place))));
        }),
        others.length > 0 && h('section', { class: 'box', 'data-anchor': '现在/其他会话' }, h('h3', null, '其他正在动的会话'), h('p', { class: 'dim' }, '上面几位的名单里没有的：多半是哪条线的主管自己派的人。'), h('ul', { class: 'list' }, others.map((x) => h('li', { 'data-anchor': `现在/其他会话/${x.title || x.who}` }, h('div', { class: 'row' }, h('b', null, x.who), x.title && x.title !== x.who && h('small', null, x.title), x.boss && h('small', null, `${x.boss} 派的`), gear(x), since(x.at))))))
    ];
}
// a progress note is written by whoever does the work: its first sentence, the rest on demand
function brief(text) {
    const first = text.split(/[。；\n]/)[0];
    return first.length > text.length - 3 ? h('p', null, text) : h('details', { class: 'brief' }, h('summary', null, first), md(text));
}
let past;
function replay() {
    if (!past) {
        api('/api/history').then((r) => ((past = r), draw(true)), () => {});
        return empty('正在读…');
    }
    const dayOf = (e) => new Date(e.at).toLocaleDateString('sv');
    const days = [...new Set(past.events.map(dayOf))].slice(-10);
    if (!days.length) return empty('还没有记录。从第一次刷新起，每次变化都会记下来。');
    Object.assign(assets, past.assets);
    const day = days.includes(picks.day) ? picks.day : days.at(-1);
    const list = past.events.filter((e) => dayOf(e) === day);
    const body = h('div', { class: 'slot' });
    const label = h('b');
    const show = (i) => {
        const now = list[i];
        const before = past.events.filter((e) => e.at <= now.at);
        const work = new Map(before.filter((e) => e.kind === 'work').map((e) => [e.by + e.title, e]));
        label.textContent = stamp(now.at);
        const line = (e, on) => h('li', { class: on ? 'on' : '' }, h('div', { class: 'row' }, h('small', null, stamp(e.at)), h('span', { class: 'state' }, e.kind === 'work' ? (e.state === 'said' ? '说' : e.idle ? '停着等' : e.state === 'working' ? '进展' : STATES[e.state]?.[0] || '进展') : e.kind === 'commit' ? e.repo : '新图'), h('b', null, e.title || e.text || e.name)), e.note && h('p', { class: 'clip' }, e.note), e.img && h('a', { class: 'shot', href: `/a/${e.img}`, target: '_blank', rel: 'noopener' }, pic(e.img, e.name)));
        body.replaceChildren(h('div', { class: 'two' }, h('div', null, h('h3', null, '那一刻前后发生的'), h('ul', { class: 'list' }, before.slice(-6).reverse().map((e, n) => line(e, !n)))), h('div', null, h('h3', null, '那一刻谁在做'), work.size ? h('ul', { class: 'list' }, [...work.values()].filter((w) => w.state === 'working').map((w) => h('li', null, h('b', null, w.title), h('p', { class: 'clip' }, w.note || '没写进展')))) : empty('那时还没开始记'))));
    };
    const bar = h('input', { type: 'range', min: 0, max: list.length - 1, value: list.length - 1, 'aria-label': '拖到哪一刻', oninput: () => show(+bar.value) });
    const step = (n) => ((bar.value = +bar.value + n), show(+bar.value));
    show(list.length - 1);
    return h('div', { class: 'slot' }, tabs(days.map((d) => [d, d.slice(5)]), day, (d) => ((picks.day = d), draw(true)), '哪一天'), h('div', null, h('div', { class: 'row' }, h('button', { onclick: () => step(-1) }, '‹ 前一件'), h('button', { onclick: () => step(1) }, '后一件 ›'), label), bar), body);
}
function nowPage(tab = 'made') {
    const n = boot.now;
    const open = boot.notes.filter((x) => x.state !== 'done');
    const team = n.team || [];
    const asks = team.flatMap((t) => t.items.filter((w) => w.state === 'needs_you').map((w) => [w.title, t.who, w.note])).filter(([title], i, all) => all.findIndex((x) => x[0] === title) === i);
    const lists = {
        made: () => (n.pictures?.length ? h('div', { class: 'grid small' }, n.pictures.map((p) => h('a', { class: 'tile', href: `/a/${p.img}`, target: '_blank', rel: 'noopener', 'data-anchor': `最近产物/${p.name}` }, h('span', { class: 'cover' }, pic(p.img, p.name)), h('small', null, p.name), h('small', { class: 'dim' }, ago(p.at))))) : empty('没有新图')),
        changes: () => h('ul', { class: 'list' }, (n.commits || []).slice(0, 30).map((c) => h('li', { 'data-anchor': `最近改动/${c.hash}` }, h('div', { class: 'row' }, h('span', { class: 'state' }, c.repo), h('small', null, `${ago(c.when)} · ${c.hash}`)), h('p', null, c.text)))),
        replay: () => replay(),
        notes: () => notesList()
    };
    const shown = lists[tab] ? tab : 'made';
    const claimed = new Set((n.lines || []).flatMap((l) => [l, ...(l.past || [])].flatMap((x) => x.figures.map((f) => f.replace(/^track\//, '')))));
    const behind = [...new Set((n.old || []).map((o) => o.card))];
    return [
        h('div', { class: 'row bar' }, h('h1', null, L().names.now), h('span', null, [n.lines?.length && `${n.lines.length} 条线`, team.length && headcount(team), asks.length && `${asks.length} 件事等你`].filter(Boolean).join('，')), teller()),
        n.unread && h('div', { class: 'box lag', role: 'status' }, h('b', null, `这次没读到谁在做什么，下面是 ${hour(n.unread)} 的样子`), h('p', null, '不等于没人在做。过一会儿会自己再读；一直这样，告诉工作台负责人。')),
        n.room && h('div', { class: 'box lag', role: 'status' }, h('b', null, '素材快放不下了'), h('p', null, `${n.room}。跟 agent 说一声：列出没人用的给你挑，你点了头的先挪进回收处；或者把上限调大，把硬盘腾一腾。`)),
        asks.length > 0 && h('section', { class: 'box', 'data-anchor': '现在/等你' }, h('h2', null, '等你'), h('ul', { class: 'about' }, asks.map(([title, who, note]) => h('li', null, inline(note || title), h('small', null, `（${who}${note ? `，${title}` : ''}）`))))),
        bars([...figures()].filter(([name]) => !claimed.has(name))),
        everyone(),
        h('section', null, h('div', { class: 'row bar' }, h('h2', null, L().names.assets), lines()), boot.cards.length ? h('div', { class: 'grid' }, ofLine().flatMap(tileOf)) : empty(`还没有${L().names.assets}`)),
        h('section', null, tabs([['made', '最近产物'], ['changes', '最近改动'], ['replay', '回放'], ['notes', '我的批注', open.length]], shown, (t) => go('now', t), '看哪一样'), lists[shown]()),
        n.resting > Date.now() && h('p', { class: 'dim' }, `电脑正让给别的活，${hour(n.resting)} 以前半成品先不收新的。`),
        n.problems?.length > 0 && h('details', { class: 'dim' }, h('summary', null, `有 ${n.problems.length} 处没读到`), h('ul', null, n.problems.map((p) => h('li', null, p)))),
        behind.length > 0 && h('details', { class: 'dim' }, h('summary', null, `有 ${behind.length} 个立体模型不是最新的`), h('ul', null, behind.map((id) => h('li', null, h('a', { href: link('card', id, 'model') }, n.old.find((o) => o.card === id).name), '：项目里的 ', n.old.filter((o) => o.card === id).map((o) => o.file.split('/').at(-1)).join('、'), ' 后来改过'))))
    ];
}
// one draft as large as it goes, the ones before and after it beside it
function draftPage(group, id) {
    const g = (boot.now.drafts || []).find((x) => x.id === group);
    const i = Math.max(0, g?.items.findIndex((x) => x.id === id) ?? 0);
    const x = g?.items[i];
    const back = () => h('a', { href: link('now') }, `‹ 回到${L().names.now}`);
    if (!x) return [back(), empty('这张半成品已经换成新的了')];
    const step = (n, name) => (g.items[i + n] ? h('a', { class: 'button', href: link('draft', group, g.items[i + n].id) }, name) : h('span', { class: 'button', 'aria-disabled': 'true' }, name));
    return [
        h('div', { class: 'row bar' }, back(), h('b', null, x.name), h('span', { class: 'state live' }, `半成品，${stamp(x.at)}`), h('small', { title: g.name }, [g.line, owner(g)?.who || g.whose, g.called].filter(Boolean).join(' · ')), step(1, '‹ 更早一张'), step(-1, '更新一张 ›')),
        x.film ? h('figure', { class: 'stage', 'data-anchor': `${draftAt(g)}/${x.name}` }, h('video', { src: `/live/${x.id}`, controls: true, preload: 'metadata', playsinline: true })) : view(x.id, x.name, `${draftAt(g)}/${x.name}`),
        verdicts(`${draftAt(g)}/${x.name}`, [], '张')
    ];
}
// cards belong to one line of work or another (card.repo, the first one when it does not say); one is shown at a time
const lineNames = () => [...new Set(boot.cards.map((c) => c.repo))];
const lineNow = () => (lineNames().includes(picks.line) ? picks.line : lineNames()[0]);
const ofLine = () => boot.cards.filter((c) => c.repo === lineNow());
const lines = () => lineNames().length > 1 && tabs(lineNames().map((n) => [n, n, boot.cards.filter((c) => c.repo === n).length]), lineNow(), (n) => ((picks.line = n), (picks.group = ''), draw(true)), '哪一版的');
const countKnown = (list) => {
    const left = list.filter((k) => k.leave).length;
    return `已知 ${list.length} 处问题${list.some((k) => k.when === 'now') ? '，有的正在改' : ''}${left ? (left === list.length ? '，都不改' : `，其中 ${left} 处不改`) : ''}`;
};
const cardTile = (c) => h('a', { class: 'tile', href: link('card', c.id), 'data-anchor': c.name }, h('span', { class: 'cover' }, pic(c.cover, c.name)), badge(c.state), h('b', null, c.name), c.known.length > 0 && h('small', null, countKnown(c.known)), (c.late || c.old) && h('small', { class: 'unread' }, c.late ? '登记表后来改过，还没跟上' : '立体模型不是最新的'), c.made && h('span', { class: 'made' }, c.made), h('small', null, c.brief), c.hands?.length > 0 && !(L().made === false && c.hands.every(([, k]) => !boot.crew[k]?.model)) && h('small', { class: 'by', title: c.hands.map(([did, k]) => `${did}：${boot.crew[k]?.who || NONE} ${gearName(boot.crew[k])}`).join('\n') }, gearsOf(c.hands)));
const tileOf = (c) => orSay(c, boot.overview?.refs, () => [cardTile(c)]);
function notesList() {
    const whole = h('div', { class: 'row' }, h('button', { onclick: () => window.__annotate?.note() }, '写一条整体的话'));
    const locks = boot.locks?.length > 0 && h('details', { open: true }, h('summary', null, `锁住的 ${boot.locks.length} 处`), h('ul', { class: 'list' }, boot.locks.map((l) => h('li', { class: 'row' }, lockButton(l.addr, '处'), h('a', { href: l.view }, l.addr), h('small', null, ago(l.at))))));
    if (!boot.notes.length) return [empty('还没有批注。点右下角「批注」，再点页面上任何一处就能写。'), whole, locks];
    const sorted = [...boot.notes].sort((a, b) => (a.state === 'done') - (b.state === 'done') || (b.pos || 0) - (a.pos || 0));
    return [whole, locks, h('ul', { class: 'list' }, sorted.map((n) => h('li', null,
        h('div', { class: 'row' }, h('span', { class: `state ${n.state === 'done' ? 'ok' : n.who ? 'live' : ''}` }, n.state === 'done' ? '处理过，看看对不对' : n.who ? `${n.who} 在改` : '等处理'), n.tag && h('b', null, n.tag), n.plan && h('span', { class: 'chip' }, n.plan === 'next' ? W().next : W().now), n.view ? h('a', { href: viewOf(n) }, n.addr || '整体留言') : n.addr || '整体留言', h('small', null, ago(n.at))),
        n.note && n.note !== n.tag && h('p', null, n.note),
        n.reply && h('p', { class: 'reply' }, `回复：${n.reply}`))))];
}

// ---- 资产 ----
function assetsPage() {
    const groups = ['全部', ...new Set(ofLine().map((c) => c.group).filter(Boolean))];
    const now = groups.includes(picks.group) ? picks.group : '全部';
    const grid = h('div', { class: 'grid' });
    const fill = () => {
        const q = (picks.search || '').trim().toLowerCase();
        const found = ofLine().filter((c) => (now === '全部' || c.group === now) && (!q || [c.name, c.brief, c.state, ...c.notes].join(' ').toLowerCase().includes(q)));
        grid.replaceChildren(...(found.length ? found.flatMap(tileOf) : [empty(ofLine().length ? '没找到' : `还没有${L().names.assets}`)]));
    };
    fill();
    return [h('div', { class: 'row bar' }, h('h1', null, L().names.assets), lines()), h('div', { class: 'row bar' }, tabs(groups.map((g) => [g, g]), now, (g) => ((picks.group = g), draw(true)), W().group), h('input', { type: 'search', placeholder: W().find, value: picks.search || '', 'aria-label': W().findIn, oninput: (e) => ((picks.search = e.target.value), fill()) })), grid];
}

// ---- 谁做的 ----
let makers; // what /api/makers said
// Layers of one version that went through the same hands are one line: nobody reads the same three names a hundred times.
function batches(list) {
    const out = new Map();
    for (const x of list) {
        const sign = JSON.stringify([x.card, x.kind === 'layers' ? 'versions' : x.kind, x.name, x.hands, x.drew]);
        if (!out.has(sign)) out.set(sign, { ...x, all: [], checks: new Set() });
        const b = out.get(sign);
        b.all.push(x);
        x.checks?.forEach((k) => b.checks.add(k));
        if (x.kind !== 'layers') Object.assign(b, { kind: x.kind, link: x.link, where: x.where });
    }
    return [...out.values()];
}
const gearKey = (e) => `${e?.model || ''}|${e?.effort || ''}`;
function makersPage() {
    if (!makers) {
        api('/api/makers').then((r) => ((makers = batches(r)), draw(true)), () => {});
        return [h('h1', null, L().names.makers), empty('正在读…')];
    }
    const P = (picks.makers ||= { line: '', want: 'all', gear: '' });
    const card = new Map(boot.cards.map((c) => [c.id, c]));
    const mine = makers.filter((b) => !P.line || card.get(b.card)?.repo === P.line);
    const known = (b) => (b.hands || []).map(([did, k]) => [did, boot.crew[k]]).filter(([, e]) => e?.model);
    const low = (b) => known(b).some(([, e]) => lowGear(e));
    const blank = (b) => !b.hands?.length || b.hands.some(([, k]) => !boot.crew[k]?.model);
    const tests = { all: () => true, low, blank };
    // one line for each model and level: how many of each kind of work
    const gears = new Map();
    const count = (e, did) => {
        const g = gears.get(gearKey(e)) || gears.set(gearKey(e), { e, n: {} }).get(gearKey(e));
        g.n[did] = (g.n[did] || 0) + 1;
    };
    for (const b of mine) {
        for (const [did, e] of known(b)) count(e, did);
        for (const e of new Map([...b.checks].map((k) => [gearKey(boot.crew[k]), boot.crew[k]])).values()) if (e?.model) count(e, '验收');
    }
    const rank = (e) => boot.efforts.indexOf(e.effort);
    const table = [...gears.values()].sort((a, b) => rank(b.e) - rank(a.e) || gearName(b.e).localeCompare(gearName(a.e)));
    if (P.gear && !gears.has(P.gear)) P.gear = '';
    const has = (b) => !P.gear || known(b).some(([, e]) => gearKey(e) === P.gear) || [...b.checks].some((k) => gearKey(boot.crew[k]) === P.gear);
    const shown = mine.filter((b) => tests[P.want](b) && has(b));
    const set = (next) => (Object.assign(P, next), draw(true));
    const title = (b) => [{ motions: '动作', effects: '特效', pitches: '比稿', model: '模型' }[b.kind], b.name || '没写名字'].filter(Boolean).join(' · ');
    const batch = (b) => {
        const layers = b.all.filter((x) => x.kind === 'layers');
        return h('li', null, h('div', { class: 'row' }, h('a', { href: link(...b.link) }, title(b)), layers.length > 0 && h('small', null, layers.length < b.all.length ? `连同 ${layers.length} 层` : `${layers.length} 层`)), handList(b.hands),
            h('div', { class: 'row also' }, b.drew && h('small', null, `出图：${drewText(b.drew)}`), b.checks.size > 0 && h('small', null, '验收：', [...b.checks].map((k, i) => [i > 0 && '，', boot.crew[k]?.who || NONE, ' ', gear(boot.crew[k])]))));
    };
    return [
        h('div', { class: 'row bar' }, h('h1', null, L().names.makers), lineNames().length > 1 && tabs([['', '全部'], ...lineNames().map((n) => [n, n])], P.line, (n) => set({ line: n }), '哪一版的')),
        h('p', { class: 'dim' }, `每一版经过谁的手、用的什么模型和档位。档位从低到高：${boot.efforts.join('、')}。出图的模型另外写，不和它们混在一起。`),
        h('div', { class: 'box' }, h('ul', { class: 'gears' }, table.map(({ e, n }) => h('li', null, h('button', { 'aria-pressed': String(P.gear === gearKey(e)), onclick: () => set({ gear: P.gear === gearKey(e) ? '' : gearKey(e) }) }, h('b', null, gearName(e)), h('span', null, Object.entries(n).sort(([a, x], [b, y]) => (a === '验收') - (b === '验收') || y - x).map(([did, k]) => h('span', { class: did === '验收' ? 'dim' : '' }, `${did} `, h('b', null, k)))))))),
            h('p', { class: 'dim' }, '数的是多少版。同一版的各层一样的，合起来算一版；一版经了几手，每一手各算一次。点一行，只看它做的。')),
        tabs([['all', '全部', mine.length], ['low', '不是最高档做的', mine.filter(low).length], ['blank', '没有记录', mine.filter(blank).length]], P.want, (w) => set({ want: w }), '看哪些'),
        P.want === 'low' && h('p', { class: 'dim' }, `做的人里只要有一位不是 ${boot.efforts.at(-1)} 就算。验收的人不算在内，看上面每一行最后的「验收」。`),
        P.gear && h('p', null, `只看 ${gearName(gears.get(P.gear).e)} 做过或验过的。`, h('button', { class: 'link', onclick: () => set({ gear: '' }) }, '看全部')),
        shown.length ? h('div', { class: 'madeby' }, [...new Set(shown.map((b) => b.card))].map((id) => {
            const list = shown.filter((b) => b.card === id);
            const less = list.filter(low).length;
            return h('details', { class: 'box', 'data-anchor': `谁做的/${card.get(id).name}`, open: P.open?.has(id) || undefined, ontoggle: (e) => (P.open ||= new Set())[e.target.open ? 'add' : 'delete'](id) },
                h('summary', null, h('b', null, card.get(id).name), h('small', null, `${list.length} 样`), less > 0 && P.want !== 'low' && h('small', null, `${less} 样不是最高档`), h('small', { class: 'by' }, gearsOf(list.flatMap((b) => b.hands || [])))),
                h('ul', null, list.map(batch)), h('a', { href: link('card', id) }, '打开这张卡 →'));
        })) : empty('没有')
    ];
}

// ---- one card ----
const SLOTS = [
    ['concept', (c) => c.concept || (boot.ways && (c.made?.of || isDrawn(c)))], ['versions', (c) => c.versions?.length], ['model', (c) => c.model?.versions?.length], ['layers', (c) => c.layers], ['prompts', (c) => c.prompts?.length],
    ['motions', (c) => c.motions?.length], ['effects', (c) => c.effects?.length], ['pitches', (c) => c.pitches?.length], ['records', (c) => c.records?.length]
];
function cardPage(id, slot, a, b) {
    const data = cards[id];
    if (!data) return [empty('正在读…')];
    const c = data.card;
    const all = !slot && partsAt('card', c, true); // a component that draws the whole card; an address inside the card still opens the usual page
    if (all.length && !all.some((p) => p.broken)) return all.map((p) => p.box);
    const has = SLOTS.filter(([, test]) => test(c));
    if (!has.some(([key]) => key === slot)) slot = has[0]?.[0];
    const variants = (c.variants?.items || []).filter((v) => c.layers?.sets?.[v.id]);
    const now = c.hands ? c : c.versions?.at(-1);
    const render = { concept, versions, model, layers, prompts, motions, effects, pitches, records }[slot];
    return [
        h('div', { class: 'head', 'data-anchor': c.name },
            h('div', null, h('div', { class: 'row' }, h('h1', null, c.name), badge(boot.cards.find((x) => x.id === c.id)?.state), c.pitches?.length && !c.versions?.length ? L().approve && h('small', { class: 'dim' }, '几版放在一起比的卡，不在这里认可。看中哪一版，它有自己的卡就点进去，没有就在那一版上写一句') : approveButton(c)), c.made && h('p', { class: 'how', 'data-anchor': `${c.name}/怎么做的` }, h('b', { class: 'made' }, c.made.kind), c.made.line, c.model && slot !== 'model' && h('a', { href: link('card', id, 'model') }, '看模型和网格 →')), h('p', { class: 'dim' }, c.brief), now?.hands && h('div', { class: 'whose-card', 'data-anchor': `${c.name}/谁做的` }, h('small', null, c.hands ? '这张卡' : `最新一版「${now.name}」`), handList(now.hands)), c.notes?.length > 0 && h('details', { class: 'about' }, h('summary', null, `你提过的相关意见 ${c.notes.length} 条`), h('ul', null, c.notes.map((n) => h('li', null, h('a', { href: noteLink(c, n) }, `${n} ${noteAt(c, n)?.item.title || ''}`)))))),
            variants.length > 0 && slot !== 'model' && h('div', { class: 'variants' }, h('small', null, `拆开看${c.variants.label}`), tabs(variants.map((v) => [v.id, v.name]), slot === 'layers' ? a || c.open || variants[0].id : '', (v) => go('card', id, 'layers', v), c.variants.label))),
        lagBox(c, data),
        knownBox(c),
        h('nav', { class: 'slots', 'aria-label': '这张卡的格子' }, has.map(([key]) => h('a', { href: link('card', id, key), 'aria-current': key === slot ? 'page' : undefined }, L().slots[key]))),
        h('div', { class: 'slot' }, render ? render(c, data, a, b) : empty('这张卡没有这一格')),
        partsAt('card', c).filter((p) => !p.whole || p.broken).map((p) => p.box)
    ];
}
// what this card has not caught up with yet
const lagBox = (c, { late = [], old = [] }) => (late.length || old.length) && h('div', { class: 'box lag', 'data-anchor': `${c.name}/还没跟上` },
    late.map((d) => h('p', null, h('b', null, `登记表里「${d.name}」后来改过，这张还没跟上。`), d.issue && `那边现在写的已知问题：${d.issue}`)),
    old.length > 0 && h('p', null, h('b', null, `「${L().slots.model}」那一格转着看的还是以前收的一版。`), `项目里的 ${old.map((f) => f.split('/').at(-1)).join('、')} 后来改过，图和说明不受影响。`));
// which item a card means by a number: that of its own line, where two of them go by the same ones
const noteAt = (c, n) => itemOf(boot.rounds, n, boot.cards.find((x) => x.id === c.id)?.repo);
const noteLink = (c, n) => {
    const at = noteAt(c, n);
    return at ? link('rounds', at.round.id, n) : link('rounds');
};
// what it is made of, one way after another. The project says it has this; what is written the old way is shown as it is.
function wayTable(c) {
    const rows = (c.made?.of || []).map((r) => ({ raw: r, ...rowOf(r) }));
    const known = [...new Set(rows.filter((r) => r.way).map((r) => r.way))].sort((a, b) => (boot.ways.indexOf(a) + 1 || 99) - (boot.ways.indexOf(b) + 1 || 99));
    const old = rows.filter((r) => !r.way);
    return h('div', { class: 'box ways', 'data-anchor': `${c.name}/怎么做的/由哪些做法组合` }, h('h4', null, '由哪些做法组合'),
        !rows.length && h('p', { class: 'dim' }, '还没写'),
        known.map((way) => h('section', { class: 'way' }, h('h5', null, way), h('ul', null, rows.filter((r) => r.way === way).map((r) => h('li', { 'data-anchor': `${c.name}/怎么做的/${way}/${r.part}` }, h('b', null, r.part), h('p', null, inline(r.does)), r.files.length > 0 && h('p', { class: 'files' }, r.files.map((f) => h('code', null, f)))))))),
        old.length > 0 && h('dl', { class: 'facts' }, old.map(({ raw: [n, v] }) => fact(n, v))));
}
// where a clip is from stands beside its name, and is not said again in the text
const source = (x) => boot.ways && h('span', { class: `state${fromOf(x.what).from === '游戏录屏' ? ' live' : ''}` }, fromOf(x.what).from || '没标明');
const whatOf = (x) => inline(boot.ways ? fromOf(x.what).rest : x.what || '');
function concept(c, data) {
    const k = c.concept || {};
    const m = c.made;
    const rows = (title, list) => list?.length > 0 && h('div', { 'data-anchor': `${c.name}/怎么做的/${title}` }, h('h4', null, title), h('dl', { class: 'facts' }, list.map(([n, v]) => fact(n, v))));
    return [
        boot.ways && (m?.of || isDrawn(c)) && wayTable(c),
        m && !(boot.ways && !m.change && !m.steps) && h('div', { class: 'box' }, h('div', { class: 'two' }, !boot.ways && rows('由什么组成', m.of), rows('想改，去哪改', m.change)),
            m.steps?.length > 0 && h('details', { class: 'steps' }, h('summary', null, `一步步怎么做出来的（${m.steps.length} 步）`), h('ol', null, m.steps.map((s) => h('li', { 'data-anchor': `${c.name}/怎么做的/${s.name}` }, h('b', null, s.name), h('p', null, inline(s.text)), codeOf(s.code, data)))))),
        c.concept && h('div', { class: 'two' }, linked(h('div', { class: 'prose', 'data-anchor': `${c.name}/概念` }, md(k.text), k.facts && h('dl', { class: 'facts' }, k.facts.map(([n, v]) => fact(n, v)))), boot.overview?.refs), h('div', null, (k.images || []).map((i) => h('figure', { class: 'stage', 'data-anchor': `${c.name}/概念/${i.name}` }, pic(i.img, i.name, true), h('figcaption', null, i.name))))),
        c.missing?.length > 0 && h('div', { class: 'box' }, h('h4', null, NONE), h('ul', null, c.missing.map((m) => h('li', null, inline(m)))))
    ];
}
const detail = (v) => h('dl', { class: 'facts' }, fact('改了什么', v.change || NONE), fact('为什么', v.why || NONE), made(v), row('谁验过', [inline(v.by || NONE), checked(v)]), v.how && fact('怎么做的', v.how), v.commit && dev(`提交 ${v.commit}`));
function versions(c, data, a) {
    const list = c.versions;
    const i = a ? Math.min(list.length, Math.max(1, +a)) - 1 : list.length - 1;
    const v = list[i];
    const old = list[picks.against?.[c.id] ?? i - 1] || list[i - 1];
    const at = (n) => `${c.name}/版本/${list[n].name}`;
    return [
        h('ol', { class: 'strip' }, list.map((x, n) => h('li', null, h('a', { href: link('card', c.id, 'versions', n + 1), 'aria-current': n === i ? 'true' : undefined }, h('span', { class: 'cover' }, pic(x.img, x.name)), h('b', null, x.name), h('small', null, x.when || '时间没有记录'))))),
        h('div', { class: 'two wide' },
            h('div', null, old && old !== v && old.img && v.img ? compare({ img: old.img, name: old.name, anchor: `${at(list.indexOf(old))}/图` }, { img: v.img, name: v.name, anchor: `${at(i)}/图` }) : view(v.img, v.name, `${at(i)}/图`)),
            h('div', { class: 'box', 'data-anchor': at(i) }, h('h3', null, v.name), detail(v), list.length > 2 && h('label', { class: 'row' }, h('small', null, '和哪一版比'), h('select', { onchange: (e) => (((picks.against ||= {})[c.id] = +e.target.value), draw(true)) }, list.map((x, n) => n !== i && h('option', { value: n, selected: x === old }, x.name)))), verdicts(at(i), (i < list.length - 1 ? [v] : list.slice(0, -1)).map((x) => `「${x.name}」`), '版')))
    ];
}
function layers(c, data, set, name) {
    const L = c.layers;
    const many = c.variants?.items?.filter((v) => L.sets[v.id]) || [];
    set = L.sets[set] ? set : L.sets[c.open] ? c.open : Object.keys(L.sets)[0];
    const label = many.find((v) => v.id === set)?.name;
    const list = L.sets[set];
    const [picked, vn] = (name || '').split('@');
    const now = list.find((l) => l.name === picked);
    const base = [c.name, label].filter(Boolean).join('/');
    const hidden = ((picks.hidden ||= {})[`${c.id}/${set}`] ||= new Set());
    const solo = picks.solo && now;
    const [w, height] = (Array.isArray(L.size) ? L.size : L.size?.[set]) || [size(list[0]?.versions.at(-1)?.img).w || 1, size(list[0]?.versions.at(-1)?.img).h || 1];
    const shown = (l) => (l === now && vn ? l.versions[vn - 1] : l.versions.filter((v) => !v.gone).at(-1)) || {};
    const stack = h('div', { class: `stage stack${picks.light ? ' light' : ''}`, style: `aspect-ratio:${w}/${height};--ratio:${w / height}`, 'data-anchor': base + '/整张' },
        list.map((l) => {
            const v = shown(l);
            if (!v.img || l.versions.at(-1).gone && !(l === now && vn)) return null;
            const off = solo ? l !== now : hidden.has(l.name);
            return h('img', { src: `/a/${v.img}`, alt: '', 'data-layer': l.name, class: off ? 'off' : '', style: l.blend && !solo ? `mix-blend-mode:${l.blend}` : '' });
        }));
    const toggle = (l) => ((hidden.has(l.name) ? hidden.delete(l.name) : hidden.add(l.name)), draw(true));
    const gone = (l) => l.versions.at(-1)?.gone;
    const rows = [...list].reverse().map((l) => h('li', { class: `${l === now ? 'on' : ''}${gone(l) ? ' gone' : ''}`, 'data-anchor': `${base}/${l.name}` },
        h('button', { class: 'eye', disabled: gone(l), 'aria-pressed': String(!gone(l) && !hidden.has(l.name)), 'aria-label': `${hidden.has(l.name) ? '显示' : '藏起'}${l.name}`, onclick: () => toggle(l) }, icon(!gone(l) && !hidden.has(l.name) ? 'eye' : 'shut')),
        h('a', { href: link('card', c.id, 'layers', set, l === now ? '' : l.name) }, h('b', null, l.name, h('span', { class: 'lockmark', 'data-lockmark': `${base}/${l.name}`, role: 'img', 'aria-label': '已锁住', hidden: true }, icon('lock'))), h('small', null, gone(l) ? '已去掉' : `${l.versions.length} 版`))));
    return [
        L.intro && !now && h('p', { class: 'dim' }, inline(L.intro)),
        h('div', { class: `bench${w > height ? ' flat' : ''}` },
            h('div', null, stack, h('div', { class: 'row' }, now && h('button', { 'aria-pressed': String(!!picks.solo), onclick: () => ((picks.solo = !picks.solo), draw(true)) }, `只看「${now.name}」`), hidden.size > 0 && h('button', { onclick: () => (hidden.clear(), draw(true)) }, '全部显示'), h('button', { 'aria-pressed': String(!!picks.light), onclick: () => ((picks.light = !picks.light), draw(true)) }, '换浅底'))),
            h('div', null, h('small', { class: 'dim' }, '从最前面到最后面。点名字看这一层，点眼睛藏起它'), h('ul', { class: 'layers' }, rows)),
            now ? layerPanel(c, data, now, `${base}/${now.name}`, set, +vn || 0) : h('div', { class: 'box' }, h('p', null, '点一层，看它的图、提示词和旧版。')))
    ];
}
function layerPanel(c, data, l, base, set, vn) {
    const list = l.versions;
    const i = vn ? vn - 1 : list.length - 1;
    const v = list[i];
    const old = list[i - 1];
    const at = (n) => `${base}/第 ${n + 1} 版`;
    const name = (n) => `第 ${n + 1} 版${list[n].name ? ` · ${list[n].name}` : ''}`;
    const asked = (x) => [].concat(x.prompt || l.prompt || []);
    const keys = asked(v);
    const alike = keys.length > 0 && list.length > 1 && list.every((x) => String(asked(x)) === String(keys));
    const words = h('h4', { class: 'jump' }, '提示词');
    return h('div', { class: 'panel' },
        h('h3', null, l.name), l.what && h('p', null, inline(l.what)),
        list.length > 1 && tabs(list.map((x, n) => [n + 1, name(n)]), i + 1, (n) => go('card', c.id, 'layers', set, `${l.name}@${n}`), '哪一版'),
        old?.img && v.img ? compare({ img: old.img, name: name(i - 1), anchor: `${at(i - 1)}/图` }, { img: v.img, name: name(i), anchor: `${at(i)}/图` }) : v.img ? h('p', { class: 'dim' }, i ? '' : '这是能找到的最早一版。') : h('p', { class: 'dim' }, '这一版没有图。'),
        h('div', { class: 'row verbs' }, verdicts(at(i), (i < list.length - 1 ? [i] : list.slice(0, -1).map((_, n) => n)).map((n) => `第 ${n + 1} 版`)), h('button', { class: 'link', onclick: () => words.scrollIntoView({ block: 'start' }) }, '看提示词 ↓')),
        h('div', { class: 'box', 'data-anchor': at(i) }, detail({ ...v, how: v.how || l.how })),
        v.raw && h('details', null, h('summary', null, '生图模型画出来的原图'), view(v.raw, `${l.name}的原图`, `${at(i)}/原图`)),
        words, alike && h('p', { class: 'dim' }, `这 ${list.length} 版登记的是同一组提示词，差别看上面的「改了什么」。`), keys.length ? keys.map((k, n) => (n ? h('details', null, h('summary', null, `另一条：${data.card.gists?.[k] || k}`), promptBox(k, data, true)) : promptBox(k, data, true))) : h('p', { class: 'dim' }, v.noPrompt || l.noPrompt || NONE)
    );
}
function prompts(c, data, a) {
    const keys = c.prompts;
    const now = keys.includes(a) ? a : keys[0];
    return h('div', { class: 'picker' }, h('div', { class: 'grid tiny' }, keys.map((k) => h('a', { class: 'tile', href: link('card', c.id, 'prompts', k), 'aria-current': k === now ? 'true' : undefined }, h('span', { class: 'cover' }, pic(data.prompts[k]?.img, k)), h('small', null, data.card.gists?.[k]?.split('，')[0] || k.split('/').at(-1))))), promptBox(now, data));
}
// ---- 模型 ----
const mb = (n) => (n < 2 ** 20 ? `${Math.round(n / 1024)} KB` : `${(n / 2 ** 20).toFixed(1)} MB`);
const LOOKS = [['paint', '上色'], ['wire', '只看网格线'], ['both', '网格线叠在上色上'], ['parts', '按零件分色'], ['sheet', '展开的贴图']];
function model(c, data, a) {
    const M = c.model;
    const [picked, n] = (a || '').split('@');
    const i = M.versions[n - 1] ? n - 1 : M.versions.length - 1;
    const v = M.versions[i];
    const base = `${c.name}/模型`;
    const at = (name, k = i) => `${base}/${name}/第 ${k + 1} 版`;
    const P = ((picks.model ||= {})[c.id] ||= { tab: 'parts' });
    const old = M.versions[P.against];
    const both = old && old !== v ? [old, v] : [v];
    const sliders = M.sliders || [];
    const V = viewer(`${c.id}/${both.map((x) => x.mesh + x.skin + x.kit).join('/')}`, both, { yaw: M.views?.[0]?.[1] ?? 30, pitch: M.views?.[0]?.[2] ?? 20, values: Object.fromEntries(sliders.map((s) => [s.key, s.start ?? s.stops[0][1]])), ...P.kept }, (name) => pick(name === picked ? '' : name));
    const S = V.S;
    P.kept = S; // the same look is kept when the versions shown change
    const pick = (name) => go('card', c.id, 'model', name || n ? `${name || ''}${n ? `@${n}` : ''}` : '');
    const look = (next) => (V.set(next), draw(true));
    const got = V.panes?.at(-1);
    if (!got) V.ready.then(() => V === current() && V.panes && route.args[1] === 'model' && draw(true));
    const known = M.parts || [];
    const parts = got ? [...known.filter((p) => got.parts.has(p.name)), ...[...got.parts.keys()].filter((x) => !known.some((p) => p.name === x)).map((name) => ({ name }))] : known;
    const now = parts.find((p) => p.name === picked);
    V.boneNames = (M.bones || []).map((b) => b.name);
    V.set({ part: now?.name || '', solo: !!now && S.solo, bones: P.tab === 'bones' });
    const f = got?.facts;
    // a model drawn into a picture of its own first keeps that picture too: colour and depth, four bytes each
    const screen = M.screen ? M.screen[0] * M.screen[1] * 8 : 0;
    // the slider and what it moves are changed in place: drawing the page again would take the handle out of the hand
    const bars = sliders.map((s) => {
        const [lo, hi] = [s.stops[0][1], s.stops.at(-1)[1]];
        const bar = h('input', { type: 'range', min: lo, max: hi, step: (hi - lo) / 200, value: S.values[s.key], 'aria-label': `${s.name}，拖着看中间怎么变`, oninput: (e) => (V.stop(), V.set({ values: { ...S.values, [s.key]: +e.target.value } })) });
        const stops = tabs(s.stops.map(([name, x]) => [x, name]), S.values[s.key], (x) => (V.stop(), V.set({ values: { ...S.values, [s.key]: x } })), s.name);
        const play = h('button', { onclick: () => (play.dataset.on ? V.stop() : V.play(s.key, lo, hi)) }, '▶ 变一遍');
        V.onplay = (on) => { on ? (play.dataset.on = 1) : delete play.dataset.on; play.textContent = on ? '停' : '▶ 变一遍'; };
        return { s, bar, stops, row: h('div', { class: 'slider' }, h('div', { class: 'row' }, h('small', null, s.name), stops, play), bar) };
    });
    const table = h('dl', { class: 'facts wide' });
    const numbers = () => got?.K.numbers && P.tab === 'bones' && table.replaceChildren(...got.K.numbers(got.json, S.values).map(([k, x]) => fact(k, x)));
    V.onvalues = () => {
        for (const { s, bar, stops } of bars) {
            bar.value = S.values[s.key];
            [...stops.children].forEach((b, k) => b.setAttribute('aria-pressed', String(Math.abs(s.stops[k][1] - S.values[s.key]) < 1e-6)));
        }
        numbers();
    };
    V.onvalues();
    const row = (p, k) => h('li', { class: p === now ? 'on' : '', 'data-anchor': `${base}/${p.name}` }, h('a', { href: link('card', c.id, 'model', `${p === now ? '' : p.name}${n ? `@${n}` : ''}`), 'aria-current': p === now ? 'true' : undefined },
        S.mode === 'parts' && got && h('i', { style: `background:${colorOf(got.parts.get(p.name).i)}` }), h('b', null, p.name, h('span', { class: 'lockmark', 'data-lockmark': `${base}/${p.name}`, role: 'img', 'aria-label': '已锁住', hidden: true }, icon('lock'))), got && h('small', null, got.parts.get(p.name).faces)));
    const panel = now && h('div', { class: 'box part', 'data-anchor': at(now.name) }, h('div', { class: 'row' }, h('h3', null, now.name), got && h('small', null, `${got.parts.get(now.name).faces} 个三角形`)), now.what && h('p', null, inline(now.what)),
        h('div', { class: 'row' }, h('button', { 'aria-pressed': String(S.solo), onclick: () => (V.set({ solo: !S.solo, mode: S.mode === 'sheet' ? 'paint' : S.mode }), V.face(S.yaw, S.pitch), draw(true)) }, '只显示这一件'), S.mode !== 'sheet' && h('button', { onclick: () => look({ mode: 'sheet' }) }, '看它在贴图上的位置'), now.layer && c.layers && h('a', { href: link('card', c.id, 'layers', c.open || Object.keys(c.layers.sets)[0], now.layer) }, '看它的原图和提示词 →')),
        verdicts(at(now.name), M.versions.map((x, k) => k !== i && `「${x.name}」`).filter(Boolean), '件'));
    const side = {
        parts: () => [panel, h('small', { class: 'dim' }, now ? '再点一次名字，回到整个' : '点名字或直接点模型，单看一件。数字是三角形个数'), h('ul', { class: 'parts' }, parts.map(row))],
        bones: () => [h('p', { class: 'dim' }, inline(M.rig || '骨头是看不见的转轴，零件挂在上面，转骨头零件就跟着动。')), h('ol', { class: 'joints' }, (M.bones || []).map((b, k) => h('li', { 'data-anchor': `${base}/骨头/${b.name}` }, h('button', { 'aria-pressed': String(S.bone === k), onclick: () => look({ bone: S.bone === k ? -1 : k }) }, h('i', null, k + 1), h('b', null, b.name), h('small', null, b.what))))), got?.K.numbers && [h('h4', null, '现在转到多少'), table]],
        facts: () => [h('dl', { class: 'facts wide', 'data-anchor': `${base}/数字` }, f ? [fact('顶点', `${f.vertices} 个`), fact('三角形', `${f.triangles} 个`), fact('贴图', `${f.w}×${f.h}`), M.bones && fact('骨头', `${M.bones.length} 根`), fact('网格占显存', mb(f.mesh)), fact('贴图占显存', `${mb(f.skin)}（连着远处用的小图）`), screen > 0 && fact('小画布占显存', `${mb(screen)}。游戏里每帧先把它画在一张 ${M.screen.join('×')} 的小图上，颜色和深度各占一半，开着它才有`), screen > 0 && fact('显存合计', `约 ${mb(f.mesh + f.skin + screen)}`)] : fact('数字', '正在读…'), (M.facts || []).map(([k, x]) => fact(k, x))),
            h('div', { class: 'box', 'data-anchor': `${base}/版本/${v.name}` }, h('h4', null, `第 ${i + 1} 版 · ${v.name}`), detail(v)), h('a', { href: `/a/${v.skin}`, target: '_blank', rel: 'noopener' }, '打开贴图原图')]
    };
    const angles = h('div', { class: 'angles', role: 'group', 'aria-label': '从哪看' }, (M.views || []).map(([name, yaw, pitch]) => h('button', { onclick: () => V.face(yaw, pitch) }, name)));
    V.box.dataset.anchor = `${base}/整个`;
    return [
        M.versions.length > 1 && h('div', { class: 'row bar' }, tabs(M.versions.map((x, k) => [k + 1, `第 ${k + 1} 版 · ${x.name}`]), i + 1, (k) => go('card', c.id, 'model', `${picked}@${k}`), '哪一版'), h('label', { class: 'row' }, h('small', null, '并排比'), h('select', { onchange: (e) => ((P.against = e.target.value), draw(true)) }, h('option', { value: '' }, '不比'), M.versions.map((x, k) => k !== i && h('option', { value: k, selected: x === old }, x.name))))),
        h('div', { class: 'two wide modeling' },
            h('div', { class: 'turn' }, h('div', { class: 'eyeing' }, V.box, S.mode !== 'sheet' && angles), h('p', { class: 'dim sum' }, f ? `${f.vertices} 个顶点 · ${f.triangles} 个三角形 · 贴图 ${f.w}×${f.h}${M.bones ? ` · ${M.bones.length} 根骨头` : ''} · 显存约 ${mb(f.mesh + f.skin + screen)}` : '正在读模型…'),
                h('div', { class: 'row' }, h('small', null, '怎么看'), tabs(LOOKS, S.mode, (m) => look({ mode: m }), '怎么看')), S.mode !== 'sheet' && bars.map((b) => b.row), S.mode === 'sheet' && h('p', { class: 'dim' }, inline(M.sheet || '把表面一块块剪开摊平，就是这张图。点一块，看它是哪一件。'))),
            h('div', null, tabs([['parts', '零件', parts.filter((p) => !p.aside).length], ...(M.bones ? [['bones', '骨头', M.bones.length]] : []), ['facts', '数字和来历']], P.tab, (t) => ((P.tab = t), draw(true)), '看哪一样'), side[P.tab]()))
    ];
}
// one thing at a time out of a list
function chooser(c, slot, list, a, body) {
    const [name, s] = (a || '').split('@');
    const now = list.find((x) => x.name === name) || list[0];
    return [list.length > 1 && tabs(list.map((x) => [x.name, x.name]), now.name, (n) => go('card', c.id, slot, n), '看哪一个'), body(now, +s || 0)];
}
const codeOf = (list, data) => list?.map((k) => {
    const got = data.code[[k.doc || k.file, k.ref || '', k.from || ''].join('|')];
    return h('details', null, h('summary', null, k.name || '代码'), h('small', null, `${k.file}${got ? `:${got.line}` : ''}${k.ref ? `（${k.ref} 时的旧代码）` : ''}`), h('pre', null, got ? got.text : NONE));
});
function motions(c, data, a) {
    return chooser(c, 'motions', c.motions, a, (m, s) => {
        const at = `${c.name}/动作/${m.name}`;
        const both = m.old && picks.withOld;
        return h('div', { class: 'two wide' },
            h('div', null, moves(m.img) ? player([both && { url: `/a/${m.old}`, name: '旧的', anchor: `${at}/旧的` }, { url: `/a/${m.img}`, name: '现在', anchor: `${at}/画面` }].filter(Boolean), { marks: m.marks, start: s, hold: s > 0 }) : view(m.img, m.name, `${at}/画面`), m.old && h('button', { 'aria-pressed': String(!!both), onclick: () => ((picks.withOld = !picks.withOld), draw(true)) }, '和旧的一起放')),
            h('div', { class: 'box', 'data-anchor': at }, h('div', { class: 'row' }, h('h3', null, m.name), source(m)), h('p', null, whatOf(m)), h('dl', { class: 'facts' }, fact('怎么做的', m.how || NONE), made(m)), verdicts(at, m.old ? ['旧的'] : [], '段'), codeOf(m.code, data)));
    });
}
function effects(c, data, a) {
    return chooser(c, 'effects', c.effects, a, (e, s) => {
        const at = `${c.name}/特效/${e.name}`;
        const old = e.versions?.at(-1);
        return h('div', { class: 'two wide' },
            h('div', null, old?.img && picks.withOld ? compare({ img: old.img, name: old.name, anchor: `${at}/${old.name}` }, { img: e.sheet || e.img, name: '现在', anchor: `${at}/画面` }) : moves(e.img) ? player([{ url: `/a/${e.img}`, name: e.name, anchor: `${at}/画面` }], { marks: e.marks, start: s || e.start, hold: s > 0 }) : view(e.img, e.name, `${at}/画面`), e.sheet && h('details', null, h('summary', null, '一格一格的拼图'), h('figure', { class: 'stage', 'data-anchor': `${at}/拼图` }, pic(e.sheet, `${e.name}的拼图`, true))), old?.img && h('button', { 'aria-pressed': String(!!picks.withOld), onclick: () => ((picks.withOld = !picks.withOld), draw(true)) }, `和旧的比：${old.name}`)),
            h('div', { class: 'box', 'data-anchor': at }, h('div', { class: 'row' }, h('h3', null, e.name), source(e)), h('p', null, whatOf(e)), h('dl', { class: 'facts' }, fact('怎么做的', e.how || NONE), made(e)),
                e.params?.length > 0 && h('div', { class: 'scroll' }, h('table', null, h('tr', null, ['参数', '值', '管什么'].map((t) => h('th', null, t))), e.params.map((r) => h('tr', null, r.map((x) => h('td', null, String(x))))))),
                codeOf(e.code, data), old && h('details', null, h('summary', null, `旧的：${old.name}`), detail(old)), verdicts(at, old ? [`「${old.name}」`] : [], '个')));
    });
}
function pitches(c, data, a) {
    return chooser(c, 'pitches', c.pitches, a, (p) => [
        h('div', { class: 'row' }, h('p', { class: 'dim' }, p.when), p.options.filter((o) => isFilm(o.img)).length > 1 && h('button', { onclick: (e) => e.target.closest('main').querySelectorAll('.pitch video').forEach((v) => ((v.currentTime = 0), (v.muted = true), v.play())) }, '一起从头放')), h('div', { class: `grid big pitch${p.options.length === 3 ? ' n3' : ''}` }, p.options.map((o) => h('div', { class: `box${o.won ? ' won' : ''}`, 'data-anchor': `${c.name}/比稿/${p.name}/${o.name}` },
            moves(o.img) ? h('details', { class: 'clipbox', ontoggle: (e) => e.target.open && e.target.children.length < 2 && e.target.append(player([{ url: `/a/${o.img}`, name: o.name }])) }, h('summary', null, pic(o.still || o.img, o.name), h('span', null, '点开放动画'))) : isFilm(o.img) ? film(o.img) : h('figure', { class: 'stage' }, pic(o.img, o.name, true)),
            h('div', { class: 'row' }, h('h3', null, o.name), p.options.some((x) => x.won) && h('span', { class: `state${o.won ? ' ok' : ''}` }, o.won ? '选中' : '没选中')), h('dl', { class: 'facts' }, o.votes && fact('得分和票', o.votes), fact(o.votes ? '评语' : '一句话', o.reason || NONE), made(o)), verdicts(`${c.name}/比稿/${p.name}/${o.name}`, [], '稿')))),
        h('div', { class: 'box', 'data-anchor': `${c.name}/比稿/${p.name}/结论` }, h('h4', null, '最后怎么定'), h('p', null, inline(p.decision || NONE)), docs(p.docs))
    ]);
}
const docs = (list) => list?.length > 0 && h('div', { class: 'row' }, list.map((d) => h('a', { class: 'chip', href: link('doc', d.doc, d.name) }, d.name)));
const records = (c) => h('ul', { class: 'list' }, c.records.map((r) => h('li', { 'data-anchor': `${c.name}/记录/${r.name}` }, h('div', { class: 'row' }, r.kind && h('span', { class: 'state' }, r.kind), r.doc ? h('a', { href: link('doc', r.doc, r.name) }, r.name) : h('b', null, r.name), h('small', null, [r.when, r.who].filter(Boolean).join(' · '))), r.result && h('p', null, inline(r.result)))));

// ---- 迭代 ----
function roundsPage(id, item) {
    const pick = (now) => tabs([...boot.rounds.map((x) => [x.id, roundName(x), x.items.length]), ['mine', '我新写的', boot.notes.length]], now, (x) => go('rounds', x), '哪一期');
    if (id === 'mine') return [h('div', { class: 'row bar' }, h('h1', null, L().names.rounds), pick('mine')), h('p', null, `在工作台上写的批注，和「${L().names.now} › 我的批注」是同一批。`), notesList()];
    const r = boot.rounds.find((x) => x.id === id) || boot.rounds[0];
    if (!r) return [h('h1', null, L().names.rounds), empty('没有会议记录')];
    const states = ['全部', ...r.states.filter((s) => r.items.some((i) => i.state === s)), ...(r.items.some((i) => i.state === NONE) ? [NONE] : [])];
    const now = states.includes(picks.state) ? picks.state : '全部';
    const list = r.items.filter((i) => now === '全部' || i.state === now);
    const it = r.items.find((i) => i.id === item);
    const at = it && `迭代/${r.name}/${it.id}`;
    const near = it ? boot.cards.filter((c) => c.notes.includes(it.id) && noteAt(c, it.id)?.round === r) : [];
    return [
        h('div', { class: 'row bar' }, h('h1', null, L().names.rounds), pick(r.id)),
        r.about && h('p', null, r.about),
        states.length > 2 && tabs(states.map((s) => [s, s, s === '全部' ? r.items.length : r.items.filter((i) => i.state === s).length]), now, (s) => ((picks.state = s), draw(true)), '看哪种状态'),
        h('div', { class: `split${it ? ' picked' : ''}` },
            h('ul', { class: 'list side' }, list.map((i) => h('li', { class: i === it ? 'on' : '', 'data-anchor': i === it ? undefined : `迭代/${r.name}/${i.id}` }, h('a', { href: link('rounds', r.id, i.id) }, h('b', null, i.id), ` ${i.title}`), badge(i.state)))),
            it ? h('div', { class: 'box prose', 'data-anchor': at },
                h('a', { class: 'backlink', href: link('rounds', r.id) }, '‹ 回到清单'), h('h2', null, `${it.id} ${it.title}`), h('div', { class: 'row' }, badge(it.state), it.marks.map((m) => h('span', { class: 'chip' }, inline(m)))),
                near.length > 0 && h('div', { class: 'row' }, h('small', null, '相关的卡'), near.map((c) => h('a', { class: 'chip', href: link('card', c.id) }, c.name))),
                h('dl', { class: 'facts' }, fact('现在', it.now || NONE), fact('还差什么', /^[—-]?$/.test(it.waits || '') ? undefined : it.waits), fact('谁做', it.who), fact('谁验过', it.check && `${it.check.name}（${it.check.when}）：${it.check.pass ? '过' : '没过'}${!it.check.pass && it.check.why ? `，${it.check.why}` : ''}`), it.check?.checks?.length > 0 && row('验的人', checked(it.check)), fact('怎么算过', it.pass)), it.check && docs([{ name: `看「${it.check.name}」全文`, doc: it.check.doc }]), verdicts(at, [], '条'), h('h3', null, '会议记录原文'), md(it.body))
                : h('div', { class: 'box hint' }, '点一条，看你当时的原话、定了什么、现在做到哪。'))
    ];
}

// ---- 试玩 ----
let alive = {};
// `panelFrom`: the same build again with a newer debug panel, in a folder beside the one kept as it was. Every address that brings a
// panel up goes there, so the old panel is never seen; `fold` has it start folded where the panel is not what was asked for.
const demoUrl = (d, same, panel) => {
    const ask = panel ? withPanel(d) : (same && d.same) || d.query || '';
    const newer = !d.url && /[?&]debug(=1)?(&|$)/.test(ask) && d.panelFrom;
    return (d.url || `http://${newer || d.from || d.id}.localhost:${boot.port}/`) + ask + (newer && !panel ? '&fold' : '');
};
// The debug panel: `panel` in the settings says what opens it and what it can do, for every build that does not say otherwise.
const withPanel = (d) => '?' + [...new Set([...(d.query || '').slice(1).split('&'), ...(boot.panel.query || '').split('&'), d.fold && !d.panelFrom && 'unfold'].filter(Boolean))].join('&');
// A build only a register tells of has just what is written there: whether it has a panel at all may be left out.
const unsaid = (d) => d.told && d.panel === undefined;
const reach = (d) => boot.panel && d.panel !== false && !unsaid(d) && (d.told && d.panel === true ? '面板里能跳到哪，登记表没写' : `面板里能直接跳：${typeof d.panel === 'string' ? d.panel : boot.panel.about || NONE}`);
// `making`: a build that is not there yet, shown and not opened; a live one whose address does not answer is shown the same way
const barred = (d) => (d.making ? `${d.making}，还不能玩` : d.url && alive[d.id] === false ? '现在打不开' : '');
const panelLink = (d) => boot.panel && !barred(d) && (d.panel === false || unsaid(d) ? h('small', { class: 'panelled' }, unsaid(d) ? '有没有调试面板，登记表没写' : '这一版没有调试面板') : h('a', { class: 'button panelled', href: link('play', d.id, 'debug'), title: reach(d), 'aria-label': `带调试面板玩 ${d.name}` }, '带调试面板玩'));
// A build is opened once its frame has a size: a game that starts sooner measures itself as 0 wide, draws its board as one
// dot, and is never told otherwise. A frame that is not on show yet opens when it is.
const sized = new ResizeObserver((list) => list.forEach(({ target: f, contentRect: r }) => r.width && (sized.unobserve(f), (f.src = f.next))));
const openIn = (f, url) => { f.next = url; sized.unobserve(f); sized.observe(f); };
function playPage(a, b) {
    const list = boot.demos.filter((d) => d.kind !== 'report'); // those are on their own page
    const picked = [a, b].map((id) => list.find((d) => d.id === id)).filter(Boolean);
    if (picked.length) {
        const panel = b === 'debug' && reach(picked[0]);
        const frames = picked.map((d) => d.making ? empty(`${d.name}：${barred(d)}`) : h('iframe', { title: d.name, allow: 'autoplay' }));
        const restart = (same) => frames.forEach((f, i) => !picked[i].making && openIn(f, demoUrl(picked[i], same, panel)));
        restart();
        return [
            h('div', { class: 'row bar' }, h('a', { href: link('play') }, '‹ 换一个'), h('button', { class: 'main', onclick: () => restart() }, picked.length > 1 ? '两边同时重开' : '重开'),
                picked.length > 1 && picked.every((d) => d.same) && h('button', { title: '两边转出一样的结果，方便对着看', onclick: () => restart(true) }, '用同样的结果重开'), h('button', { onclick: () => window.__annotate?.note(spot(`试玩/${picked[picks.side && picked[1] ? 1 : 0].name}`)) }, '写批注'),
                picked.length === 1 && (panel ? [h('a', { class: 'button', href: link('play', a) }, '不带面板玩'), h('small', null, panel)] : panelLink(picked[0])),
                picked.length > 1 && picked.every((d) => d.same) && picked.some((d) => d.url) && h('small', null, '用同样的结果重开时，实时那一边会多一块调试面板，点「收起」就好。')),
            picked.length > 1 && h('div', { class: 'phone' }, tabs(picked.map((d, i) => [i, `看 ${d.name}`]), picks.side || 0, (i) => { picks.side = i; [...document.querySelectorAll('.screens>div')].forEach((e, n) => e.classList.toggle('back', n !== i)); document.querySelectorAll('.phone button').forEach((b, n) => b.setAttribute('aria-pressed', String(n === i))); }, '看哪一边')),
            h('div', { class: `screens n${picked.length}${panel ? ' withpanel' : ''}` }, picked.map((d, i) => h('div', { class: i !== (picks.side || 0) && picked.length > 1 ? 'back' : '', 'data-anchor': `试玩/${d.name}` }, h('div', { class: 'row' }, h('b', null, d.name), !d.making && h('a', { href: demoUrl(d, false, panel), target: '_blank', rel: 'noopener' }, '单独开一页')), d.url && h('div', { class: 'box lag', hidden: true, 'data-door': d.id, role: 'status' }), frames[i])))
        ];
    }
    const chosen = (picks.play ||= new Set());
    const nameOf = (id) => list.find((d) => d.id === id)?.name;
    // a group with something still in the making, or with several live ones, stays together on its shelf
    const running = list.filter((d) => d.url && d.group).map((d) => d.group);
    const together = new Set([...list.filter((d) => d.making).map((d) => d.group), ...running.filter((g, i) => running.indexOf(g) !== i)]);
    const live = list.filter((d) => d.url && !together.has(d.group));
    const kept = list.filter((d) => !live.includes(d)).sort((x, y) => (together.has(x.group) && x.group === y.group ? 0 : (y.when || '').localeCompare(x.when || '')));
    const groups = [...new Set(list.map((d) => d.group || '版本'))];
    if (!list.length) return [h('h1', null, L().names.play), empty('还没有能玩的版本。')];
    return [
        h('div', null, h('h1', null, L().names.play), h('p', { class: 'dim' }, '点封面就玩。想对比，就在两张封面上点「并排」。', boot.panel && '想直接跳到某一段，点「带调试面板玩」，能跳到哪，打开后写在上面。')),
        live.length > 0 && h('div', { class: 'heroes' }, live.map((d, i) => hero(d, i ? 2 : 3))),
        h('div', { class: 'shelves' }, groups.map((g) => [g, kept.filter((d) => (d.group || '版本') === g)]).filter(([, l]) => l.length).map(([g, l]) => h('section', { style: `--n:${l.length}` }, h('h2', null, g), h('ul', { class: `wall${l.length === 1 ? ' one' : ''}` }, l.map((d) => h('li', { 'data-anchor': `试玩/${d.name}` }, poster(d), h('div', null, h('b', null, d.name), h('small', { title: d.commit && `提交 ${d.commit}` }, [d.when, d.aka, d.shot].filter(Boolean).join(' · ')), h('p', null, d.about), panelLink(d)))))))),
        h('p', { class: 'dim' }, '点了才会载入。每个版本的存档各存各的，互不影响。'),
        chosen.size > 0 && h('div', { class: 'duel', role: 'region', 'aria-label': '并排玩' },
            h('div', { class: 'names', role: 'status' }, chosen.size === 1 ? [h('span', null, '已选 ', h('b', null, nameOf([...chosen][0]))), h('span', null, '再选一个')] : [...chosen].map((id) => h('b', null, nameOf(id)))),
            chosen.size === 2 && h('button', { class: 'main', onclick: () => go('play', ...chosen) }, '并排玩'), h('button', { onclick: () => (chosen.clear(), draw(true)) }, '取消'))
    ];
}
// the cover of a build that runs live is that of the newest one kept beside it
const newestBeside = (d) => {
    const kept = boot.demos.filter((x) => !x.url && !x.making && x.kind !== 'report' && x.group === d.group).sort((x, y) => (y.when || '').localeCompare(x.when || ''));
    return kept.find((x) => d.repo && x.repo === d.repo) || kept.find((x) => !d.repo || !x.repo);
};
// The addresses are asked for again as long as the page is open: one may stop answering while its build is being played.
async function doors() {
    if (route.page !== 'play') return;
    const now = await api('/api/alive').catch(() => null);
    if (!now || route.page !== 'play') return;
    const changed = JSON.stringify(now) !== JSON.stringify(alive);
    alive = now;
    if (!route.args[0]) return changed && draw(true);
    main.querySelectorAll('[data-door]').forEach(door);
}
function door(el) {
    const d = boot.demos.find((x) => x.id === el.dataset.door);
    const frame = el.nextElementSibling;
    const closed = !!d?.url && alive[d.id] === false;
    if (alive[d?.id] !== undefined) el.dataset.met ||= closed ? 'closed' : 'open'; // how it was when it was opened here
    if (el.hidden !== !closed) {
        const kept = d && newestBeside(d);
        el.hidden = !closed;
        el.replaceChildren(h('b', null, '这一版现在打不开'), h('p', null, el.dataset.met === 'open' ? '它的服务刚停。眼前这一局可能还能接着玩，重开就进不去了。' : '它的服务没开着，不是你这边的问题。开了以后这里会自己接上。'), ...(kept ? [h('a', { class: 'button main', href: link('play', kept.id) }, `▶ 玩最近存的一版：${kept.name}`)] : []));
        frame.hidden = closed && el.dataset.met === 'closed';
        if (!closed && el.dataset.met === 'closed') ((el.dataset.met = 'open'), openIn(frame, frame.next));
    }
}
const coverOf = (d) => d.cover || (d.url && newestBeside(d)?.cover);
const still = matchMedia('(prefers-reduced-motion:reduce)');
function poster(d) {
    const chosen = picks.play;
    const dead = barred(d);
    const cover = coverOf(d);
    const img = cover ? pic(cover, '') : h('span', { class: 'blank' }, d.name.slice(-1) === '）' ? d.name[0] : d.name.split(' ').at(-1).slice(0, 6), h('small', null, '还没有封面'));
    if (cover && d.at) img.style.objectPosition = d.at;
    let soon;
    const clip = (on) => { clearTimeout(soon); if (on) soon = setTimeout(() => (img.src = `/a/${d.clip}`), 250); else img.src = `/p/${cover}`; };
    const moving = cover && d.clip && matchMedia('(hover:hover)').matches && !still.matches;
    return h('div', { class: `poster${chosen.has(d.id) ? ' chosen' : ''}${dead ? ' dead' : ''}` },
        h('a', { href: dead ? undefined : link('play', d.id), 'aria-label': dead ? `${d.name}，${dead}` : `玩 ${d.name}`, 'aria-disabled': dead ? 'true' : undefined, onpointerenter: moving && (() => clip(true)), onpointerleave: moving && (() => clip(false)) }, img, dead ? h('span', { class: 'shut' }, d.making || dead) : h('span', { class: 'go' }, '▶ 玩')),
        !d.making && h('label', { class: 'pickme' }, h('input', { type: 'checkbox', checked: chosen.has(d.id), disabled: !!dead, 'aria-label': `并排：${d.name}`, onchange: (e) => (e.target.checked ? chosen.add(d.id) : chosen.delete(d.id), chosen.size > 2 && chosen.delete([...chosen][0]), draw(true)) }), h('span', { 'aria-hidden': 'true' }, chosen.has(d.id) ? '✓ 已选' : '＋ 并排')));
}
function hero(d, lines) {
    const dead = alive[d.id] === false;
    const cover = coverOf(d);
    const on = dead ? newestBeside(d) : d;
    const quiet = d.quiet && new RegExp(d.quiet);
    const news = (boot.now.news?.[d.repo] || (boot.now.commits || []).filter((c) => c.repo === d.repo)).filter((c) => !quiet?.test(c.text)).slice(0, lines);
    const before = news[0] && Date.now() - Date.parse(news[0].when) > 12 * 36e5;
    return h('section', { class: 'hero', 'data-anchor': `试玩/${d.name}` }, cover && h('img', { class: 'glow', src: `/p/${cover}`, alt: '' }), poster(d),
        h('div', { class: 'tell' }, h('span', { class: `state ${dead ? 'bad' : 'live'}` }, dead ? '现在打不开' : '实时'), h('h2', null, d.name.replace(/（实时）$/, '')), h('p', null, d.about),
            news.length > 0 && h('div', { class: 'news' }, h('small', null, before ? `画面最近没改，上一次是 ${ago(news[0].when)}` : `画面最近改了 · ${ago(news[0].when)}`), h('ul', null, news.map((c) => h('li', { title: c.text }, c.text.split(/[；;]/)[0])))),
            on && h('div', { class: 'row' }, h('a', { class: 'button main', href: link('play', on.id) }, dead ? '▶ 玩最近存的一版' : '▶ 开始玩'), panelLink(on)), on && h('small', { class: 'panel-reach' }, reach(on))));
}

const documents = {};
function docPage(id, name) {
    if (documents[id] === undefined) {
        documents[id] = null;
        fetch(`/a/${id}`).then((r) => (r.ok ? r.text() : `${NONE}：文件不见了`)).then((t) => ((documents[id] = t), draw(true)));
    }
    return [h('button', { onclick: () => history.back() }, '‹ 返回'), h('article', { class: 'box prose doc', 'data-anchor': `文档/${name || id}` }, documents[id] === null ? '正在读…' : /\.md$/.test(id) ? linked(h('div', null, md(documents[id])), boot.overview?.refs) : h('pre', null, documents[id]))];
}

// Put down only when the workbench has said so. When nobody answers, or something in front of it answers for it, the page says at once that it is not open.
const decide = async (t, choice) => {
    try {
        return await api('/api/decide', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ thing: t.id, choice, mark: t.ask.mark }) });
    } catch (err) {
        if (!unheard(err)) throw err;
        setTimeout(() => offline(true));
        throw new Error('没存上：工作台没开着。开了以后再点一次。');
    }
};
// ---- 总览: drawn once, then changed thing by thing ----
let over;
let pendingShow = null; // a thing to go to on it (#/overview/<id>); the address is the page's own again at once
function overviewPage(id) {
    if (id) (pendingShow = id), (route.args = []), history.replaceState(history.state, '', link('overview'));
    const box = h('div', { class: 'overview' });
    over = mount(box, {
        folds: came?.folds,
        known: (id) => !!theReports.find(id),
        link: (t) => t.open && `#/${t.open}`,
        decide, off: () => !!health.off, mine: myNotes()
    });
    over.notes(boot.notes);
    over.update(boot.overview);
    // The page opens with what waits for the reader. How far each line has come stands behind all of that, and only where
    // there is no page 「现在」, which draws every one of these bars itself.
    return [box, !entries().includes('now') && bars(), partsAt('overview').map((p) => p.box)];
}

// ---- the project's own components: named in its settings, each in a box of its own ----
// what the overview knows of a card: the thing itself, what the reader has to settle about it, the steps of its track
const aboutCard = (id) => {
    const v = boot.overview;
    if (!v) return null;
    const thing = v.things.find((t) => t.id === id);
    return { thing, asks: v.things.filter((t) => t.ask && (t.id === id || t.about?.includes(id))).map((t) => ({ ...t, title: nameOf(t, v.refs) })), named: v.things.flatMap((t) => (t.id === id || t.about?.includes(id) ? [] : (t.mentions || []).filter((m) => m.id === id).map((m) => ({ id: t.id, title: nameOf(t, v.refs), said: m.said })))), steps: v.tracks?.[thing?.track]?.steps, to: v.to, doubt: v.doubt, closed: v.closed, known: boot.cards.find((c) => c.id === id)?.known || [] };
};
// notes and choices nobody has started on yet
const keptNow = () => (boot.overview?.things || []).filter((t) => t.answer && !t.answer.taken && !t.answer.result).length + boot.notes.filter((n) => n.state !== 'done' && !n.who && !n.report).length;
// one thing to settle, the same record and the same code as on the overview; drawn again in its own place
function settle(id, { skip, both } = {}) {
    const box = h('div', { class: 'settle-here' });
    const show = () => {
        const t = boot.overview?.things.find((x) => x.id === id);
        if (!t?.ask) return box.replaceChildren(h('p', { class: 'dim' }, '这件事已经不用定了。'));
        box.replaceChildren(askView(t, { decide, off: !!health.off, closed: boot.overview.closed, now: Date.now(), to: boot.overview.to, refs: boot.overview.refs, skip, both, write: () => window.__annotate?.note(box.closest('[data-anchor]') || box), again: () => {
            show();
            drawn = content();
            for (const p of drawnParts.values()) if (p.box.contains(box)) p.sign = p.signNow();
            (box.querySelector('[data-key=undo]') || box.querySelector('.choices button'))?.focus({ preventScroll: true });
            document.querySelectorAll('.say-when').forEach((line) => line.replaceWith(saying()));
            window.__annotate?.repaint();
        } }));
    };
    show();
    return box;
}
const saying = () => sayLine({ to: boot.overview?.to, n: keptNow(), mine: myNotes() && { href: myNotes(), n: boot.notes.length } });
const myNotes = () => (entries().includes('now') ? undefined : '#/notes');
// a picture as a card keeps it: { name, img, crop }. crop [left, top, width, height] in percent of the whole: the small one
// shows that piece only, never larger than it is, a tap opens all of it. Left out, or impossible, the whole picture is shown.
function picture({ name = '', img, crop }) {
    const s = size(img);
    if (!img || s.missing) return h('figure', null, pic(img, name), h('figcaption', null, name));
    const [x, y, w, t] = Array.isArray(crop) ? crop : [];
    const cut = s.w && s.h && crop?.length === 4 && crop.every((n) => Number.isFinite(n) && n >= 0) && w > 0 && t > 0 && x + w <= 100 && y + t <= 100;
    const small = cut ? h('span', { class: 'crop', style: `aspect-ratio:${(s.w * w) / (s.h * t)};max-width:${Math.round((s.w * w) / 100)}px` }, h('img', { src: `/a/${img}`, alt: name, loading: 'lazy', style: `width:${1e4 / w}%;left:${(-x / w) * 100}%;top:${(-y / t) * 100}%` })) : pic(img, name);
    const big = () => {
        const d = h('dialog', { class: 'big', 'aria-label': name, onclick: () => d.close(), onclose: () => d.remove() }, h('button', { 'aria-label': '关闭大图' }, h('img', { src: `/a/${img}`, alt: name })));
        document.body.append(d);
        d.showModal();
    };
    return h('figure', null, h('button', { onclick: big, 'aria-label': `放大：${name}` }, small), h('figcaption', null, name, cut && '，只露出有变化的一块，点开看整张'));
}
const reportLink = (id) => (theReports.find(id) ? `/report/${id}` : boot.demos.some((d) => d.id === id) ? link('play', id) : '');
const drawnParts = new Map();
// all: only those that draw the whole card.   Returns [{ box, broken }]
function partsAt(at, c, all = false) {
    return (boot.parts || []).filter((p) => p.at === at && (!all || p.whole) && (!p.when || c?.[p.when])).map((p) => {
        const data = at === 'card' ? c : p.data;
        const key = `${p.id}/${c?.id || ''}`;
        const known = at === 'card' ? aboutCard(c.id) : null;
        const signNow = () => JSON.stringify([at === 'card' ? cards[c.id]?.card : data, at === 'card' && [aboutCard(c.id), !!health.off, boot.cards.map((x) => x.id)]]);
        const sign = signNow();
        const had = drawnParts.get(key);
        if (had?.sign === sign) return had; // what did not change is not drawn again
        had?.stop?.abort();
        const box = h('section', { class: 'part-box' });
        const now = { sign, signNow, box, whole: p.whole };
        drawnParts.set(key, now);
        const about = known && { ...known, sibling: boot.cards.filter((x) => x.repo === (c.repo || boot.cards[0]?.repo)).map(({ id, name }) => ({ id, name })) };
        now.ready = put(box, { file: `/parts/${p.file}`, title: p.id, data }, {
            card: c, about, image: (id, alt) => h('img', { src: `/p/${id}`, alt, loading: 'lazy' }), link: (to) => `#/${to}`, decide,
            settle, picture, report: reportLink, say: saying, steps: () => known?.thing && known.steps && stepLine(known.thing, known.steps), whole: (text) => whole(text, boot.overview?.refs), linked: (el) => linked(el, boot.overview?.refs),
            // the usual page stands in for it
            broken: () => { if (p.whole && !now.broken) (now.broken = true), route.page === 'card' && route.args[0] === c.id && !route.args[1] && draw(true); }
        }).then((stop) => ((now.stop = stop), marks(), window.__annotate?.repaint()));
        return now;
    });
}
// a place as the reader sees it: without the number of the card and of the component it is in
const nameOfPlace = (loc) => plainly((boot.parts || []).reduce((s, p) => (s.startsWith(`${s.split('/')[0]}/${p.id}/`) ? s.split('/').slice(2).join('/') : s), String(loc || '')));

// notes a report's page kept in this browser at its old address, from before: brought by a page from there, in a frame or
// the one that opened this one. The reader says yes before anything is written, and is asked once.
let asking;
function bring(d) {
    if (!d || asking === d.id) return;
    asking = d.id;
    const home = `http://${d.id}.localhost:${boot.port}`;
    const seenKey = `workbench-brought:${d.id}`;
    const seen = () => { try { return JSON.parse(localStorage.getItem(seenKey)) || []; } catch { return []; } };
    const old = window.opener ? null : h('iframe', { src: home, hidden: true, title: '以前的批注' });
    const got = (e) => {
        if (e.origin !== home || e.source !== (old ? old.contentWindow : window.opener) || e.data?.what !== 'notes-brought' || !Array.isArray(e.data.list)) return;
        removeEventListener('message', got);
        old?.remove();
        const left = theReports.bring(d.id, e.data.drafts);
        if (left) main.before(h('div', { class: 'box brought', role: 'status' }, h('p', null, `你以前在这份报告里没写完的字，有 ${left} 段没能带过来：这个浏览器存不下了。原来的还在，把写到一半的存掉几段，再打开这份报告就会接着带。`)));
        const done = new Set([...seen(), ...boot.notes.map((n) => n.id)]);
        const list = e.data.list.filter((n) => n && noteId(n.id) && !done.has(n.id)).slice(0, 200);
        if (!list.length) return;
        const end = () => (localStorage.setItem(seenKey, JSON.stringify([...seen(), ...list.map((n) => n.id)])), box.remove());
        const box = h('div', { class: 'box brought', role: 'alert' }, h('p', null, `你以前在这份报告上写过 ${list.length} 条批注，只存在这个浏览器里。收进工作台吗？`), h('ul', { class: 'dim' }, list.slice(0, 3).map((n) => h('li', null, String(n.note || '').slice(0, 60)))), h('div', { class: 'row' }, h('button', { class: 'main', onclick: async () => {
            // written before there was a limit: in as many notes as it takes, nothing cut off
            const size = NOTE - 20; // room for the words that say it goes on
            const parts = list.flatMap((n) => (tooLong(n.note) ? Array.from({ length: Math.ceil(n.note.length / size) }, (_, i) => ({ ...n, id: i ? `${n.id.slice(0, 36)}-${i + 1}` : n.id, note: (i ? '（接上一条）' : '') + n.note.slice(i * size, (i + 1) * size) })) : n));
            for (const n of parts) await api(`/api/notes/${n.id}?report=${d.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...n, report: d.id, on: 1, addr: `报告/${d.id}/${n.loc || '整份'}`, view: link('play', d.id) }) }).catch((err) => { if (!err.gone) throw err; }); // taken away since: it stays away
            end();
            await afterWrite();
        } }, '收进来'), h('button', { onclick: end }, '不用')));
        main.before(box);
    };
    addEventListener('message', got);
    old ? document.body.append(old) : window.opener.postMessage('workbench-wants-notes', home);
}

// ---- which view ----
// the way back: what is kept of a page that is left for a report, and how it is put as it was
let came = null; // what was left here, while this page is drawn again
const pageKey = (r = route) => (ALONE && r.page === 'report' ? `/report/${ALONE}` : link(r.page, ...r.args));
const folded = () => [...main.querySelectorAll('details')];
function step(href) {
    const name = pageName(route.page) || cards[route.args[0]]?.card.name || '刚才那一页';
    const plain = Object.fromEntries(Object.entries(picks).filter(([, v]) => /^(string|number|boolean)$/.test(typeof v)));
    leave({ key: pageKey(), url: `/${pageKey()}`, name, y: scrollY, from: href, picks: plain, folds: route.page === 'overview' ? over.folds() : undefined, open: route.page === 'overview' ? undefined : folded().flatMap((d, i) => (d.open ? [i] : [])) });
}
function backTo({ y, open, from }) {
    if (route.page === 'report' && route.args[0]) return; // its own page puts itself back
    if (open) folded().forEach((d, i) => (d.open = open.includes(i)));
    scrollTo({ top: y, behavior: 'instant' });
    [...main.querySelectorAll('a')].find((a) => a.getAttribute('href') === from)?.focus({ preventScroll: true });
}
addEventListener('click', (e) => {
    const a = !e.defaultPrevented && e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) && e.target.closest?.('a[href]');
    if (!a || !route) return;
    if (top.contains(a)) return forget(); // somewhere else altogether
    if (main.contains(a) && a.getAttribute('href').startsWith('/report/') && !(route.page === 'report' && route.args[0])) step(a.getAttribute('href'));
});
const PAGES = { overview: overviewPage, now: nowPage, assets: assetsPage, rounds: roundsPage, report: (id) => (id ? theReports.one(id, came) : theReports.list()), play: playPage, makers: makersPage, notes: () => [h('h1', null, L().names.notes), notesList()] };
// the entries at the top, as the project has them; no overview without its settings
const entries = () => L().pages.filter((p) => p !== 'overview' || boot.overview);
const pageName = (p) => L().names[p];
// a report has a page of its own, /report/<id>: there the only thing a frame may show is that report
const ALONE = /^\/report\/([a-z0-9-]+)$/.exec(location.pathname)?.[1];
const read = () => {
    if (ALONE && !location.hash) return { page: 'report', args: [ALONE] };
    const [page = entries()[0], ...args] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
    return { page, args };
};
// whether this browser still takes what is written: with the workbench stopped there is no other place for it
const roomHere = () => {
    try {
        localStorage.setItem('workbench-room', '字'.repeat(4000));
        return true;
    } catch {
        return false;
    } finally {
        try { localStorage.removeItem('workbench-room'); } catch { /* nothing was put there */ }
    }
};
const header = () => {
    const at = boot.now.at;
    const here = { card: 'assets', doc: '', draft: 'now' }[route.page] ?? route.page;
    // it reads by itself all the time: said only when somebody asked for it, or what is on the page is getting old
    const reading = health.asked || (health.refreshing && Date.now() - new Date(at || 0) > 2 * 60e3);
    top.replaceChildren(h('a', { class: 'brand', href: link(entries()[0]) }, boot.title), h('nav', { 'aria-label': '几个入口' }, entries().map((k) => h('a', { href: link(k), 'aria-current': k === here ? 'page' : undefined }, pageName(k)))),
        h('span', { class: 'health', role: 'status' }, health.off ? h('b', { class: 'state bad' }, roomHere() ? '服务没开着。写的字先留在这个浏览器里' : '服务没开着，这个浏览器也存不下字。写着的先别关') : health.unread ? h('b', { class: 'state bad' }, '批注的文件坏了，读不出来，也存不了。跟 agent 说一声，让它从备份找回来') : health.other ? h('button', { class: 'main', onclick: () => location.reload() }, '工作台换了版本，点一下换上') : health.failed ? h('b', { class: 'state bad', title: health.failed }, '上次没读成，页面上是之前的。跟 agent 说一声') : health.newer && h('small', { title: '重启工作台以后生效' }, '有新版，重启后生效'), boot.now.room && !health.off && h('a', { class: 'state bad', href: link('now'), title: boot.now.room }, '素材快放不下了')),
        h('button', { class: 'fresh', title: '现在重新读一遍项目', disabled: health.asked || health.off, onclick: async () => { health.asked = true; header(); await api('/api/refresh', { method: 'POST' }).catch(() => {}); health.asked = false; await reload().catch(() => {}); header(); } }, reading ? '正在重新读…' : at ? `更新于${ago(at).replace(/^(?=\d)/, ' ')}` : '还没读过项目'));
};
// how high the top is, for what has to fill the rest of the window; in a narrower window it takes two lines
new ResizeObserver(() => document.body.style.setProperty('--top', `${top.offsetHeight}px`)).observe(top);
// what the current view is made of: when that has not changed, a refresh leaves the page alone
const content = () => JSON.stringify([route, route.page === 'card' ? [cards[route.args[0]], boot.parts?.length && [aboutCard(route.args[0]), !!health.off]] : { ...boot, rev: 0, refreshing: 0, now: /^(now|draft)$/.test(route.page) ? { ...boot.now, at: 0, looked: 0 } : 0 }]);
let pendingJump = null;
let pendingNote = null;
let pendingSay = false; // sent here from a report nothing can be written on: the box for a note about nothing in particular is opened
// what was folded open stays open when the page is drawn again
const foldName = (d) => `${d.closest('[data-anchor]')?.dataset.anchor || ''}|${(d.querySelector('summary')?.textContent || '').replace(/\d+/g, '')}`;
const partsReady = (f, at = route) => Promise.all([...drawnParts.values()].filter((p) => main.contains(p.box)).map((p) => p.ready)).then(() => at === route && f());
function draw(keepScroll) {
    stopAll();
    const y = scrollY;
    const opened = new Set(keepScroll ? folded().filter((d) => d.open).map(foldName) : []);
    const build = (route.page !== 'overview' || boot.overview) && PAGES[route.page] || { card: cardPage, doc: docPage, draft: draftPage }[route.page];
    assets = { ...boot.assets, ...(route.page === 'card' && cards[route.args[0]]?.assets) };
    main.className = route.page;
    document.body.classList.toggle('playing', /^(play|report)$/.test(route.page) && !!route.args[0]);
    main.replaceChildren(...[build ? build(...route.args) : empty('没有这一页')].flat(Infinity).filter((x) => x));
    release();
    if (opened.size) for (const d of folded()) if (!d.open && opened.has(foldName(d))) d.open = true;
    drawn = content();
    scrollTo(0, keepScroll ? y : 0);
    header();
    marks();
    const back = came;
    if (back) backTo(back);
    came = null;
    // the project's components come a moment later: where the page was left, and a note on them, are found again then
    const y0 = scrollY;
    if (back && boot.parts?.length) partsReady(() => scrollY === y0 && backTo(back));
    showBack();
    window.__annotate?.repaint();
    if (pendingShow) {
        const id = pendingShow;
        pendingShow = null;
        partsReady(() => setTimeout(() => over?.show(id), 60));
    }
    follow();
}
// What one was sent here for: to a note, or to write one. The layer notes are written with may come after the page.
function follow() {
    if (pendingJump && window.__annotate) {
        const id = pendingJump;
        pendingJump = null;
        partsReady(() => setTimeout(() => window.__annotate.jump(id), 60));
    }
    if (pendingNote && window.__annotate) {
        const place = pendingNote;
        pendingNote = null;
        partsReady(() => setTimeout(() => window.__annotate.note(spot(place)), 60));
    }
    if (pendingSay && window.__annotate) {
        pendingSay = false;
        partsReady(() => setTimeout(() => window.__annotate.note(), 60));
    }
}
async function open() {
    const old = route;
    const next = read();
    const report = /^(play|report)$/.test(next.page) && next.args.length === 1 && theReports.find(next.args[0]);
    if (ALONE ? location.hash : report) {
        if (pendingJump) sessionStorage.setItem('workbench-jump', pendingJump);
        return location.replace(report ? `/report/${report.id}` : `/${location.hash}`);
    }
    route = next;
    came = arrive(pageKey());
    if (came?.picks) Object.assign(picks, came.picks);
    const id = route.args[0];
    if (route.page === 'card' && !cards[id]) {
        try {
            cards[id] = await api(`/api/card/${encodeURIComponent(id)}`);
        } catch (err) {
            main.replaceChildren(empty(err.message));
            return;
        }
    }
    doors();
    draw(old && old.page === route.page && (old.args[0] === route.args[0] || route.page === 'now'));
    // on a phone what was just picked is below the fold
    if (old && route.args[1] === 'model' && route.args[2]?.split('@')[0] && old.args[2] !== route.args[2] && innerWidth <= 760) main.querySelector('.part')?.scrollIntoView({ block: 'start' });
    if (old && route.args[1] === 'layers' && route.args[3] && old.args[3] !== route.args[3] && innerWidth <= 760) main.querySelector('.panel')?.scrollIntoView({ block: 'start' });
}
async function reload() {
    boot = await api('/api/boot');
    past = makers = null;
    for (const id of Object.keys(cards)) if (id !== route.args[0]) delete cards[id];
    if (route.page === 'card') cards[route.args[0]] = await api(`/api/card/${encodeURIComponent(route.args[0])}`).catch(() => cards[route.args[0]]);
    listeners.forEach((f) => f());
    if (route.page === 'overview' && over) return over.notes(boot.notes), over.update(boot.overview), header(), marks();
    if (route.page === 'report' && route.args[0]) return theReports.look(), header();
    if (!catchUp()) header(), marks(), ageing();
}
// the page as it is now, unless something plays, or somebody writes on it; then at the next look
const writing = () => composing('.ann-composer, .ann-item .ann-ta');
const catchUp = () => content() !== drawn && !isPlaying() && !(route.page === 'play' && route.args[0]) && !writing() && (draw(true), true);
// how the workbench itself is: being read again, stopped, or another version than the one this page came from
const look = async () => {
    if (document.hidden) return;
    try {
        const now = await api('/api/rev');
        const back = health.off;
        offline(false);
        if (back) window.__annotate?.flush(), theReports.flush(); // what was written meanwhile goes in now
        Object.assign(health, { refreshing: now.refreshing, failed: now.failed, newer: now.newer, other: now.shell !== health.shell });
        shut(now.unread);
        if (now.rev !== boot.rev && !health.other && !now.unread) await reload(); // another version may answer in other words: not into this page
        else if (route.page === 'overview' || (route.page === 'report' && route.args[0])) header(), route.page === 'overview' && over?.tick();
        else if (!catchUp()) header(), ageing(); // what had to wait the last time is taken in now
        doors();
    } catch {
        offline(true);
    }
    soon();
};
// while it is being read again, once a second: what comes in is wanted at once
let hurry;
const soon = () => { clearTimeout(hurry); if (health.refreshing) hurry = setTimeout(look, 1e3); };
setInterval(look, 15e3);
document.addEventListener('visibilitychange', look);

// ---- notes: the annotation layer's own store, kept in the project instead of an artifact ----
const listeners = new Set();
const placeOf = (path) => {
    let el = null;
    try {
        el = document.querySelector(path);
    } catch {}
    return el?.closest('[data-anchor]')?.dataset.anchor || (path ? pageName(route.page) || cards[route.args[0]]?.card.name || '页面' : '');
};
// the pictures somebody is writing on: what is pointed at, or else what stands in the same place
const picturesAt = (path) => {
    let el = null;
    try {
        el = path && document.querySelector(path);
    } catch {}
    const on = (box) => (box ? [box, ...box.querySelectorAll('img, video')].flatMap((e) => /^\/[ap]\/([0-9a-f]{16}\.\w+)$/.exec(e.getAttribute('src') || '')?.[1] || []) : []);
    const found = on(el).length ? on(el) : on(el?.closest('[data-anchor]'));
    return found.length ? [...new Set(found)].slice(0, 12) : undefined;
};
const afterWrite = async () => {
    boot.notes = await api('/api/notes');
    boot.rev = 0; // the next look takes everything in again
    listeners.forEach((f) => f());
    marks();
    if (route.page === 'overview') over?.notes(boot.notes);
    if (route.page === 'notes' || (route.page === 'now' && route.args[0] === 'notes')) draw(true);
};
const theReports = reports({ boot: () => boot, api, link, stamp, listeners, afterWrite });
const notes = {
    onSnapshot(cb) {
        const tell = () => cb({ docs: boot.notes.filter((n) => n.state !== 'done' && !n.report).map((n) => ({ id: n.id, data: () => n })), metadata: { fromCache: false } });
        listeners.add(tell);
        tell();
        return () => listeners.delete(tell);
    },
    doc: (id) => {
        // it is written once the workbench says so: the page catching up after that is another matter
        const caught = (got) => afterWrite().then(() => got, () => got);
        const ask = (method, value) => api(`/api/notes/${id}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) }).then(caught);
        const at = (n) => (n.path ? n.loc || (!n.view || same(viewOf(n)) ? placeOf(n.path) : '页面') : '');
        return { set: (n, more) => ask('PUT', { ...n, ...more, addr: at(n), view: n.view || pinned(true), pics: n.pics || picturesAt(n.path) }), update: (n) => ask('PUT', n), delete: (more) => ask('DELETE', more || {}) };
    }
};
window.claude = {
    use: async (name) => name === 'db' ? { collection: () => notes } : name === 'assets' ? { upload: (blob, { type } = {}) => api('/api/image', { method: 'POST', headers: { 'content-type': type || blob.type }, body: blob }), delete: async () => {} } : null
};
// the address of the view on screen with its version spelled out: 「the latest」 is another one after the next version
// timed: with the moment a clip stands at
// At the bare address, with nothing after the #, that is the first page of all, by its name
const pinned = (timed) => {
    const [id, slot, a, b] = route.args;
    const card = route.page === 'card' && cards[id]?.card;
    if (card && slot === 'model') return link('card', id, slot, (a || '').includes('@') ? a : `${a || ''}@${card.model.versions.length}`);
    if (card && slot === 'versions') return link('card', id, slot, a || card.versions.length);
    if (card && (slot === 'motions' || slot === 'effects')) {
        const at = timed && moment();
        return link('card', id, slot, (a || card[slot][0].name).split('@')[0] + (at ? `@${at.s.toFixed(2)}` : ''));
    }
    const layer = card && slot === 'layers' && b && !b.includes('@') && card.layers.sets[a]?.find((l) => l.name === b);
    if (route.page === 'now') return link('now', id || 'made');
    return layer ? link('card', id, slot, a, `${b}@${layer.versions.length}`) : location.hash.length > 2 ? location.hash : link(route.page, ...route.args);
};
// Before that was so, what was written there was put down under 「现在」, whichever page the first one was. A thing tells
// that it was the overview, and so does a place there. A message about the page as a whole has neither: it goes to the first
// page, where nearly all of them were written. What is written on 「现在」 today has the list it shows in its address
const viewOf = (n) => {
    const all = entries();
    const bar = n.view === '#/overview' && n.loc?.startsWith('进度/') && all.includes('now'); // they stood on both pages
    if (n.view !== '#/now' && !bar) return n.view;
    const at = bar ? 'now' : n.thing ? 'overview' : !n.path || !all.includes('now') ? all[0] : boot.overview && n.loc !== L().names.now && placeNow(n.path) ? 'overview' : 'now';
    return at === 'now' ? link('now', 'made') : link(at);
};
const clipOf = (view) => /\/(?:motions|effects)\/[^@]*@([\d.]+)$/.exec(view)?.[1];
const same = (view) => {
    const v = decodeURIComponent(view);
    return (clipOf(v) ? v.replace(/@[\d.]+$/, '') : v) === decodeURIComponent(pinned());
};
// what a note on `el` says about its place: the full address, the moment when a clip stands still, and that frame
const about = (el, words) => {
    const whole = route.page === 'overview' && over?.about(el);
    if (whole) return { ...whole, ...(words || !whole.thing ? {} : { quote: '' }) };
    const box = el.closest('[data-anchor]');
    if (!box) return {};
    const at = box.closest('.slot') && moment();
    const out = { loc: box.dataset.anchor + (at ? `，${at.s.toFixed(2)} 秒，第 ${at.frame} 帧` : '') };
    if (!words && (el === box || !el.innerText?.trim())) out.quote = '';
    if (box.closest('.slot') && route.args[1] === 'model' && current()) out.shot = current().shot();
    if (at) out.shot = new Promise((ok) => at.canvas.toBlob(ok, 'image/webp', 0.9));
    return out;
};
// how far down the window the bars reach that stay on top: the page's own, and on the overview the line under it once it is up there
const covered = (el) => {
    const say = document.querySelector('.say-when');
    if (top.contains(el) || say?.contains(el)) return 0;
    const [bar, line] = [top, say].map((x) => x?.getBoundingClientRect());
    return line?.height && line.top <= bar.bottom + 1 ? line.bottom : bar.bottom;
};
// a tap on the stacked picture: which of the layers under the finger is meant?
// in the note box: what is already known about this place, and whether it is for this round or the next. A thing still
// being worked on is changed now; one that is final waits, unless the reader says otherwise.
const extra = (t) => {
    if (t.thing) return { el: h('span'), read: () => ({ thing: t.thing, was: t.was }) };
    const card = route.page === 'card' && boot.cards.find((c) => c.id === route.args[0]);
    const at = `${subject(t.loc || '')}/`;
    const list = card ? card.known.filter((k) => !k.part || at.includes(`/${k.part}/`) || at.split('/').length < 4) : [];
    const mine = card ? boot.notes.filter((n) => n.state !== 'done' && n.tag !== '留着' && n.addr && at === `${subject(n.addr)}/`) : [];
    const final = card && new RegExp(L().final).test(L().states.find((s) => s.name === card.state)?.id || card.state);
    const choice = (value, name) => h('label', null, h('input', { type: 'radio', name: 'plan', value, checked: (value === 'next') === !!final }), name);
    const el = h('div', { class: 'extra' },
        card && h('div', { class: 'told' }, h('b', null, list.length + mine.length ? `已经知道 ${list.length + mine.length} 个问题，不用再提` : '这里还没有已知的问题'), (list.length > 0 || mine.length > 0) && h('ul', null, list.map(issue), mine.map((n) => h('li', null, h('span', { class: 'state' }, n.who ? `${n.who} 在改` : '你提过'), h('span', null, n.note.slice(0, 60)))))),
        h('div', { class: 'plan', role: 'radiogroup', 'aria-label': '什么时候改' }, choice('now', W().now), choice('next', W().next)));
    return { el, read: () => ({ plan: el.querySelector('input:checked')?.value }) };
};
const pickLayer = (e) => {
    if (e.target.closest?.('.model') && current()) {
        const name = current().at(e.clientX, e.clientY);
        const card = cards[route.args[0]].card;
        const now = route.args[2] || '';
        const k = +now.split('@')[1] || card.model.versions.length;
        if (!name) return window.__annotate.note(current().box), true;
        if (now.split('@')[0] !== name) (pendingNote = `${card.name}/模型/${name}/第 ${k} 版`), (picks.model[card.id].tab = 'parts'), go('card', card.id, 'model', `${name}@${k}`);
        else window.__annotate.note(spot(`${card.name}/模型/${name}/第 ${k} 版`));
        return true;
    }
    const box = e.target.closest?.('.stack');
    if (!box) return false;
    const r = box.getBoundingClientRect();
    const c = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    const hit = [...box.querySelectorAll('img:not(.off)')].reverse().filter((i) => {
        c.clearRect(0, 0, 1, 1);
        c.drawImage(i, -Math.floor(((e.clientX - r.left) / r.width) * i.naturalWidth), -Math.floor(((e.clientY - r.top) / r.height) * i.naturalHeight));
        return c.getImageData(0, 0, 1, 1).data[3] > 24;
    }).map((i) => i.dataset.layer);
    const [id, , , b] = route.args;
    const L = cards[id].card.layers;
    const set = [...document.querySelectorAll('.layers a')][0].hash.split('/')[4];
    const now = b?.split('@')[0];
    const base = box.dataset.anchor.replace(/\/整张$/, '');
    const close = () => (ask.remove(), removeEventListener('pointerdown', away, true), removeEventListener('keydown', esc, true));
    const away = (x) => !ask.contains(x.target) && close();
    const esc = (x) => x.key === 'Escape' && (x.stopPropagation(), close());
    const choose = (name) => {
        close();
        if (!name) return window.__annotate.note(box);
        const l = L.sets[decodeURIComponent(set)].find((x) => x.name === name);
        const n = name === now && b.split('@')[1] || l.versions.length;
        const at = `${base}/${name}/第 ${n} 版`;
        if (name === now) return window.__annotate.note(spot(at));
        pendingNote = at;
        go('card', id, 'layers', decodeURIComponent(set), name);
    };
    const names = [...new Set([now, ...hit].filter(Boolean))];
    const ask = h('div', { class: 'which', role: 'dialog', 'aria-label': '说的是哪一层' }, h('b', null, '说的是哪一层？'), names.map((n) => h('button', { onclick: () => choose(n) }, n, n === now && h('small', null, ' 正在看'))), h('button', { onclick: () => choose() }, '整张'));
    document.body.append(ask);
    ask.style.left = `${Math.max(8, Math.min(e.clientX, innerWidth - ask.offsetWidth - 8))}px`;
    ask.style.top = `${Math.max(8, Math.min(e.clientY, innerHeight - ask.offsetHeight - 8))}px`;
    ask.querySelector('button').focus({ preventScroll: true });
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', esc, true);
    return true;
};

window.__annotateMax = NOTE;
window.__annotateHome = '工作台'; // where a note is kept, in the words of the note layer
boot = await api('/api/boot').catch(async (err) => {
    const unread = async () => (await api('/api/rev').catch(() => ({ unread: true }))).unread;
    if (!(await unread())) return main.replaceChildren(empty(`打不开：${err.message}`)), Promise.reject(err);
    // not opened, or it would look as if there were no notes; opens by itself when they can be read again
    main.replaceChildren(h('div', { class: 'box', role: 'alert' }, h('h1', null, '批注的文件坏了，读不出来'), h('p', null, '工作台先不打开，免得看着像没有批注。跟 agent 说一声，让它从备份找回来。'), h('p', { class: 'dim' }, '你没写完的草稿还在这个浏览器里。找回来以后，这一页会自己打开。')));
    while (await unread()) await new Promise((ok) => setTimeout(ok, 4e3));
    return location.reload(), new Promise(() => {});
});
document.title = boot.title;
addEventListener('hashchange', open);
Object.assign(health, { refreshing: boot.refreshing, failed: boot.failed, newer: boot.newer, shell: boot.shell });
addEventListener('pageshow', (e) => e.persisted && ((came = arrive(pageKey())), (came = null), showBack())); // kept whole by the browser: nothing to put back
pendingJump = sessionStorage.getItem('workbench-jump');
sessionStorage.removeItem('workbench-jump');
pendingSay = !!sessionStorage.getItem('workbench-say') && !/^\/report\//.test(location.pathname);
if (pendingSay) sessionStorage.removeItem('workbench-say');
await open();
soon();
if (!route) await new Promise(() => {}); // on the way to another page
if (ALONE) bring(boot.demos.find((d) => d.id === ALONE && d.kind === 'report') || (window.opener && theReports.find(ALONE)));
const script = h('script', { src: '/annotate.js', 'data-annotate': '', 'data-source': 'workbench', 'data-once': '1', 'data-list': '我的批注', 'data-saved': '存下来了，还没有人看', 'data-title': boot.title });
script.onload = () => {
    Object.assign(window.__annotate, { label: nameOfPlace, about, pick: pickLayer, extra, under: covered });
    // the numbers of notes pass under the bar at the top, not over it
    const under = () => document.querySelectorAll('.ann-pin').forEach((p) => (p.style.visibility = p.getBoundingClientRect().top < top.offsetHeight ? 'hidden' : ''));
    addEventListener('scroll', under, { passive: true });
    window.__annotate.view = () => pinned(true);
    // the number a thing has now: two of them were found to be one, or it was given another
    window.__annotate.today = (id) => { const to = boot.overview?.moved || {}; for (let i = 0; to[id] && i < 9; i++) id = to[id]; return id; };
    window.__annotate.here = (n) => !n.view || same(viewOf(n));
    window.__annotate.place = (n) => (route.page === 'overview' ? over?.place(n) : undefined);
    window.__annotate.find = (n) => {
        if (!n.view || same(viewOf(n))) {
            const s = n.view && clipOf(decodeURIComponent(n.view));
            if (s) seekTo(+s);
            return false;
        }
        pendingJump = n.id;
        location.hash = viewOf(n);
        return true;
    };
    window.__annotate.repaint();
    follow();
};
document.body.append(script);
