// out.js — a page outside, opened for a report. The report itself can open no window; it says which address, and may say
// anything. A browser tells a page that somebody did something there lately, not what or where: a turn of the wheel counts in
// some, and so does a click beside the report. So that alone opens only what is written as a link in the report's own file,
// one at a time; every other address is first shown to the reader, all of it, by the page around the report.
import { h } from './text.js';

const XLINK = 'http://www.w3.org/1999/xlink';
const MAY = /^(https?|mailto|tel):$/;
const LONG = 20e3; // no address anybody wrote, and too much to read before saying yes
const later = (ms) => new Promise((ok) => setTimeout(ok, ms));

// The addresses of the links in a page as it was made. A <base> counts for nothing, as in the frame (`base-uri 'none'`).
// What is in a comment, a <template>, a box of text or a script is no link to the parser either
export const linksOf = (doc, at) => {
    const out = new Set();
    for (const a of doc?.querySelectorAll('a,area') || []) try { out.add(new URL(a.getAttribute('href') ?? a.getAttributeNS(XLINK, 'href') ?? '#', at).href); } catch { /* no address */ }
    return out;
};

// `show`: ask(url, strange) puts the address before the reader, `strange` when it is known not to be in the report's file; cannot() says that this one does not open here; blocked(url) says the
// browser let no page open, with the address to copy. Gives back { want, open }: what the report asks for, and what the
// reader said yes to
export function opener(win, show) {
    // Held: what the browser calls "somebody did something" may be a click beside the report, or was good for a page
    // already. Then nothing opens unasked until the browser has said "nobody did" at least once
    let held = false, least = 0, look;
    const live = () => win.navigator.userActivation?.isActive === true;
    const ease = () => { if (!live() && Date.now() >= least) (held = false), clearInterval(look); };
    const hold = (ms = 0) => {
        held = true;
        least = Math.max(least, Date.now() + ms);
        clearInterval(look);
        look = setInterval(ease, 50);
    };
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'touchstart', 'touchend', 'keydown', 'keyup', 'wheel']) win.addEventListener(type, () => hold(), { capture: true, passive: true });
    win.addEventListener('visibilitychange', ease, true);

    let last = '', when = 0;
    const open = (url) => {
        hold(1e3); // one click, one page
        [last, when] = [url, Date.now()];
        if (/^(mailto|tel):/.test(url)) return void (win.location.href = url); // for another program: a page for it would stay empty
        // With `noopener` nobody is told whether a page came. So it is cut off right here, before anything is loaded in it; no
        // referrer goes along, this page is served with that rule
        const page = win.open(url, '_blank');
        if (page) page.opener = null;
        else show.blocked(url);
    };
    // `links`: a promise of the Set of addresses in the report's file. `still`: whether it is still that report on screen
    async function want(url, links, still = () => true) {
        let to;
        try { to = typeof url === 'string' && new URL(url); } catch { /* no address */ }
        if (!to) return;
        for (let i = 0; i < 6 && !live(); i++) await later(50); // word of the click may come after the click
        const own = (await Promise.race([links, later(300)]))?.has(to.href); // undefined: the file could not be read, or not yet
        if (!live() || !still()) return;
        if (to.href === last && Date.now() - when < 1e3) return; // a double click
        if (!MAY.test(to.protocol) || to.href.length > LONG) return show.cannot();
        if (own && !held) open(to.href);
        else show.ask(to.href, own === false);
    }
    return { want, open };
}

// The strip above the report. One address at a time, and it stays the one it is until it is answered. The button wakes
// after a while without a press on it: it may have come up under a finger. A key does not press it
export function strip(open) {
    const box = h('div', { class: 'reader-ask', role: 'alert', hidden: true });
    let quiet = 0, wake;
    const end = (ms = 0) => {
        clearTimeout(wake);
        quiet = Math.max(quiet, Date.now() + ms); // 「不开」 holds, also when the report loads itself again
        box.hidden = true;
        box.replaceChildren();
    };
    const put = (...kids) => {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); // the report may have taken the whole screen
        box.replaceChildren(...kids.filter(Boolean));
        delete box.dataset.said;
        box.hidden = false;
    };
    const address = (url) => [h('code', { tabindex: 0 }, url), h('small', null, `共 ${[...url].length} 个字`)];
    function ask(url, strange) {
        if ((!box.hidden && !box.dataset.said) || Date.now() < quiet) return;
        const yes = h('button', { disabled: true, tabindex: -1, onclick: (e) => e.isTrusted && e.detail > 0 && (end(1e3), open(url)) }, '打开');
        const rest = () => { yes.disabled = true; clearTimeout(wake); wake = setTimeout(() => (yes.disabled = false), 900); };
        box.onpointerdown = () => yes.disabled && rest();
        const to = new URL(url);
        put(h('p', null, '报告想打开 ', h('b', null, to.host || to.protocol)), h('div', { class: 'row' }, yes, h('button', { onclick: () => end(10e3) }, '不开')), strange && h('p', { class: 'why' }, '这个地址不在报告原文里，可能带着你写的字。'), ...address(url));
        rest();
    }
    // said in passing: what stands there for an answer stays
    const say = (words, ...more) => {
        const what = words + (more[0]?.textContent || '');
        if (!box.hidden && (!box.dataset.said || box.dataset.said === what)) return;
        clearTimeout(wake);
        put(h('p', null, words), h('div', { class: 'row' }, more.length > 0 && h('button', { onclick: copy }, '复制地址'), h('button', { onclick: () => end(1e3) }, '知道了')), ...more);
        box.dataset.said = what;
    };
    const copy = async (e) => {
        const code = box.querySelector('code');
        getSelection().selectAllChildren(code);
        await navigator.clipboard.writeText(code.textContent).then(() => (e.target.textContent = '已复制'), () => (e.target.textContent = '已选中，请手动复制'));
    };
    const anew = () => { end(); quiet = 0; }; // another report has asked nothing yet
    const cannot = () => Date.now() >= quiet && say('这个链接在工作台里打不开。');
    const blocked = (url) => say('浏览器拦住了新窗口。可以复制地址，自己打开：', ...address(url));
    return { box, ask, end, anew, cannot, blocked };
}
