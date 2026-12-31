// text.js — build elements and show the project's Markdown. Everything goes in as text, never as HTML: the documents
// come from many hands.
// the thing an address is about, whichever version, moment or part of it was on screen: what a lock holds on to
export const subject = (addr) => (addr || '').replace(/，[\d.]+ 秒，第 \d+ 帧$/, '').replace(/\/第 \d+ 版(\/.*)?$/, '');

export function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
        if (v === undefined || v === null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'class') el.className = v;
        else if (k === 'style') el.style.cssText = v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false && k !== ''));
    return el;
}

// What a thing is called. One that no source gave a name goes by its number: a ticket's, as the project writes it (refs), or
// that of its own link; with none of them it says so
export const numberOf = (t, refs = []) => (t.links || []).find((l) => l?.text && l.text.toLowerCase() === t.id)?.text || (refs.some((r) => new RegExp(`^(?:${r.find})$`).test(String(t.id).toUpperCase())) ? t.id.toUpperCase() : '');
export const nameless = (t) => !String(t.title ?? '').trim();
export const nameOf = (t, refs) => (nameless(t) ? numberOf(t, refs) || '没有名字' : String(t.title));
// The item of a meeting that a card means by its number. Two lines of work may go by the same numbers, each with a round of its
// own (`repo`): a card's own line comes first, and a round that names no line is everybody's. A card of a line without one goes by
// the round the others were made from (`of`). Of several the last one counts.
export function itemOf(rounds, id, line) {
    for (const some of [rounds.filter((r) => !r.repo || r.repo === line), rounds.filter((r) => !r.of), rounds]) {
        const round = some.filter((r) => r.items.some((i) => i.id === id)).at(-1);
        if (round) return { round, item: round.items.filter((i) => i.id === id).at(-1) };
    }
    return null;
}
// One of many that cannot be drawn says so in its own place; the others never notice
export const orSay = (t, refs, make) => {
    try {
        return make();
    } catch (err) {
        console.error(`画不出来：${t?.id}`, err);
        return [h('p', { class: 'old' }, `${numberOf(t, refs) || t.id || ''} 这一件显示不出来。`.trim())];
    }
};

const INLINE = /(`[^`]+`)|(\*\*[\s\S]+?\*\*)|!?\[([^\]]*)\]\(([^)\s]+)\)|(https?:\/\/[^\s）)，。]+)/g;
export function inline(text) {
    const out = [];
    let at = 0;
    for (const m of text.matchAll(INLINE)) {
        if (m.index > at) out.push(text.slice(at, m.index));
        const url = m[5] || m[4];
        if (m[1]) out.push(h('code', null, m[1].slice(1, -1)));
        else if (m[2]) out.push(h('strong', null, inline(m[2].slice(2, -2))));
        else if (/^https?:/.test(url)) out.push(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, m[3] || url));
        else out.push(m[0][0] === '!' ? `（图：${m[3] || url}）` : m[3]);
        at = m.index + m[0].length;
    }
    if (at < text.length) out.push(text.slice(at));
    return out;
}
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

export function md(text) {
    const lines = String(text || '').replace(/<\/?(details|summary|br|b|p|div)[^>]*>/g, '').split(/\r?\n/);
    const out = [];
    const starts = /^(#{1,6} |```|\||> ?|\s*([-*]|\d+[.、]) |(-{3,}|\*{3,})\s*$)/;
    for (let i = 0; i < lines.length; ) {
        const line = lines[i];
        const head = line.match(/^(#{1,6}) (.*)/);
        if (!line.trim()) i++;
        else if (head) out.push(h(`h${Math.min(6, head[1].length + 1)}`, null, inline(head[2]))), i++;
        else if (line.startsWith('```')) {
            const code = [];
            for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i]);
            out.push(h('pre', null, code.join('\n')));
            i++;
        } else if (line.startsWith('|')) {
            const rows = [];
            for (; i < lines.length && lines[i].startsWith('|'); i++) if (!/^\|[\s:|-]+$/.test(lines[i])) rows.push(cells(lines[i]));
            out.push(h('div', { class: 'scroll' }, h('table', null, rows.map((r, n) => h('tr', null, r.map((c) => h(n ? 'td' : 'th', null, inline(c))))))));
        } else if (line.startsWith('>')) {
            const quote = [];
            for (; i < lines.length && lines[i].startsWith('>'); i++) quote.push(lines[i].replace(/^> ?/, ''));
            out.push(h('blockquote', null, md(quote.join('\n'))));
        } else if (/^(-{3,}|\*{3,})\s*$/.test(line)) out.push(h('hr')), i++;
        else if (/^\s*([-*]|\d+[.、]) /.test(line)) {
            const items = [];
            for (; i < lines.length && lines[i].trim() && (/^\s*([-*]|\d+[.、]) /.test(lines[i]) || /^\s{2,}/.test(lines[i])); i++) {
                const m = lines[i].match(/^(\s*)([-*]|\d+[.、]) (.*)/);
                if (m) items.push([Math.floor(m[1].length / 2), m[3]]);
                else items.at(-1)[1] += ' ' + lines[i].trim();
            }
            out.push(h('ul', null, items.map(([deep, t]) => h('li', deep ? { style: `margin-left:${deep * 1.1}em` } : null, inline(t)))));
        } else {
            const para = [];
            do para.push(lines[i++]);
            while (i < lines.length && lines[i].trim() && !starts.test(lines[i]));
            out.push(h('p', null, inline(para.join(' '))));
        }
    }
    return out;
}
