// away.js — a report's page where the workbench is not: on a phone, on another computer. away.mjs writes it into that page
// as a plain script in front of the page's own, together with pasted.js. It puts a line on top that says when the page is
// from, and has the copied list say where each note belongs.
import { writeList } from './pasted.js';

// `me`: { id, n, code, title }, which report, which edition, from when. `spot`: a path as the workbench's page has it
export const writeAway = (notes, me, spot = (path) => path) =>
    writeList(me.title, `工作台的报告 ${me.id} 第 ${me.n} 期 ${me.code}`, notes, ({ kind, loc, path, off, tag, page, pname, imgs, extra }) => ({ kind, loc: loc || undefined, path: path && spot(path), off, tag, page, pname, imgs, code: extra?.code === me.code ? undefined : extra?.code }));

// In the page. `me` has two more: `when`, the same time in words, and `shut`: nothing can be written on this page
export const beginAway = (me) => {
    const tag = document.currentScript;
    // This script stands first: in the page's head. Put inside the body of another page (a host may do that), all that was in
    // that head is in the body too, and a path counts the body's children: those are taken off again.
    const more = () => {
        const all = [...document.body.children];
        const at = all.indexOf(tag);
        return at < 0 ? 0 : Math.max(0, all.findIndex((e, i) => i > at && !/^(title|meta|link|style|base|script|noscript|template)$/.test(e.localName)));
    };
    const spot = (path) => path.replace(/^(body > \S+?:nth-child\()(\d+)/, (_, a, n) => a + (n - more()));
    // what leads into the workbench, or to something that runs on its computer
    document.head.append(Object.assign(document.createElement('style'), { textContent: 'a:is([href^="#/"],[href^="http://localhost"],[href^="http://127.0.0.1"],[href*=".localhost:"])::after{content:"（在电脑上看）";font-size:.85em;opacity:.7}' }));

    // A picture or a clip that does not show is said in its place, last in its box, so no other element changes its number.
    // Before that a clip written into the page gets one more try from an address: some phones play it only that way
    addEventListener('error', (e) => {
        const el = e.target.localName === 'source' ? e.target.parentElement : e.target;
        if (!/^(img|video|audio)$/.test(el?.localName) || el.closest('[data-annotate-ui]') || el.dataset.gone || (e.target !== el && e.target.nextElementSibling?.localName === 'source')) return;
        const [type, bytes] = (el.currentSrc || el.src || e.target.src || '').split(',');
        if (el.localName !== 'img' && !el.dataset.again && /^data:[^;]+;base64$/.test(type)) {
            el.dataset.again = '1';
            el.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], { type: type.slice(5, -7) }));
            return;
        }
        el.dataset.gone = '1';
        el.style.display = 'none';
        const here = /^(data|blob):|\/f\/[0-9a-f]{16}\./.test(el.currentSrc || el.src || e.target.src); // it came along
        const p = Object.assign(document.createElement('p'), { textContent: `${el.localName === 'img' ? '这张图' : '这段短片'}${here ? '在这里显示不出来，回电脑上在工作台里看' : '找不到了'}` });
        p.dataset.wb = 'gone';
        p.style.cssText = 'margin:0;padding:18px 14px;border:1px dashed currentColor;border-radius:8px;font-size:14px;opacity:.75';
        el.parentElement.append(p);
    }, true);

    addEventListener('DOMContentLoaded', () => {
        const layer = window.__annotate;
        if (layer && !me.shut) Object.assign(layer, {
            exportText: () => writeAway(layer.notes(), me, spot),
            // which of a report's pages a note was written on: this browser may still have some from an earlier one
            extra: () => ({ el: Object.assign(document.createElement('i'), { hidden: true }), read: () => ({ code: me.code }) })
        });
        // beside the body, not in it: nothing there changes its number, and no note can be on it
        const bar = document.createElement('div');
        bar.dataset.wb = 'away';
        bar.style.cssText = 'all:initial;position:absolute;top:0;left:0;right:0;box-sizing:border-box;padding:8px 14px;background:#25222a;color:#fffdf9;font:13px/1.5 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;pointer-events:none';
        bar.textContent = `${me.n > 1 ? `报告第 ${me.n} 期，` : ''}${me.when} 的内容，之后的更新这里看不到。${me.shut ? '这一页写不了批注，有意见直接在聊天里说。' : `写完点右下角「${matchMedia('(max-width:420px)').matches ? '复制' : '复制全部'}」，贴回聊天里。`}`; // what the button says there (annotate.js)
        document.documentElement.append(bar);
        new ResizeObserver(() => (document.documentElement.style.paddingTop = `${bar.offsetHeight}px`)).observe(bar);
    });
};
