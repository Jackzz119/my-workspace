// states.mjs — how far each thing is, worked out from what the project already writes down, so nobody has to keep it.
// The words for it are the preset's (P, see presets.mjs). P.steps: the steps an item of a round, or a part of a line of work,
// goes through, and what each is worth out of a hundred. Only a check by somebody who did not make it is worth all of it.
// nobody wrote a step that can be read: worth nothing, shown as such and reported, never passed off as 没开始
export const UNCLEAR = '没写清';
export const NONE = '没有记录';
// how a known problem stands: being changed, to be changed, changed and waiting for a check, put off to the next round
export const ORDER = ['now', 'plan', 'check', 'next'];
const empty = (s) => /^[—–\-\s]*$/.test(s || '');

// What a check by somebody else found, item by item: rows of any table whose first cell is an item's number and whose
// second starts with 过 / 不过. Anything else (「没法判」) says nothing.
export function verdicts(text) {
    const out = {};
    for (const line of text.split(/\r?\n/)) {
        const [id, said, why] = line.startsWith('|') ? line.split(/(?<!\\)\|/).slice(1).map((c) => c.replace(/\*\*/g, '').trim()) : [];
        const at = /^([A-Z]-\d+)(?!\S)/.exec(id || '')?.[1];
        const pass = /^过/.test(said || '') ? true : /^不过/.test(said || '') ? false : null;
        if (at && pass !== null) out[at] = { pass, why: why || '' };
    }
    return out;
}
const worth = (P, state) => P.steps.find(([name]) => name === state)?.[1] ?? 0;
// P.says: what a line of the project's own table says was done last. A clause that says something is not done says nothing here.
function said(P, now) {
    if (empty(now) || /^(还)?没(开始|做|动手)/.test(now)) return P.steps.at(-1)[0];
    const done = now.replace(/(还|都)?没[^，。；、：]*/g, '');
    return P.says.find(([test]) => test.test(done))?.[1] || UNCLEAR;
}
// item.check is the newest verdict on it; now and waits come from the project's own table. What failed its check, still
// waits for one of the round's big pieces, or has a bit left undone is worth no more than P.cap, being in the game.
export function step(P, item, holds = []) {
    if (item.check?.pass || /(^|[，。；])算过/.test(item.now || '')) return P.steps[0][0];
    const state = said(P, item.now);
    const short = item.check || holds.some((w) => (item.waits || '').includes(w)) || /还没|没做|没重做|占位|还是旧/.test(item.now || '');
    return short && worth(P, state) > worth(P, P.cap) ? P.cap : state;
}
// rounded down, so that it says 100 only when everything is checked
const sum = (P, states) => ({
    of: states.length,
    percent: Math.floor(states.reduce((n, s) => n + worth(P, s), 0) / (states.length || 1)),
    checked: states.filter((s) => s === P.steps[0][0]).length,
    counts: [...P.steps, [UNCLEAR, 0]].map(([name, score]) => [name, states.filter((s) => s === name).length, score])
});
// a few are named, so that nobody has to look a number up
const named = (items) => items.map((i) => `${i.id}${i.title ? `「${i.title.split(/[：，。；（]/)[0]}」` : ''}`).join('、');
// put off by its own row (「等」), whether or not the settings list that among what is waited for
const later = (i) => /下一?[期轮版]/.exec(i.waits || '')?.[0];
export function progress(P, r, items) {
    const failed = items.filter((i) => i.check && !i.check.pass);
    const again = failed.filter((i) => !later(i)); // the others wait for the next period, not for another check in this one
    const open = items.filter((i) => i.state !== P.steps[0][0]);
    const holds = [...new Set([...(r.holds || []), ...failed.map(later).filter(Boolean)])].filter((w) => open.some((i) => (i.waits || '').includes(w)));
    const held = open.filter((i) => holds.some((w) => (i.waits || '').includes(w)));
    return {
        unit: '条', ...sum(P, items.map((i) => i.state)),
        stuck: [held.length && `${held.length > 3 ? `${held.length} 条` : named(held)} 在等${holds.join('、')}`, again.length && `${named(again)} 上次没过验收，等复验`].filter(Boolean).join('；')
    };
}
// A line of work told in a few big parts. rows: the table its own people keep, one part a row: name, step, one sentence.
export function parts(P, t, rows, problems) {
    const names = P.steps.map(([name]) => name);
    const plain = (s) => (s || '').replace(/\*\*|`/g, '').trim();
    const found = new Map(rows.map(([name, state, say]) => [plain(name), { state: plain(state), say: say || '' }]));
    const list = t.parts.map((name) => {
        const row = found.get(name);
        if (row && names.includes(row.state)) return { name, ...row };
        problems.push(`「${t.name}」的${name}没写清做到哪：${row ? `不认识「${row.state}」，只能写 ${names.join('、')}` : `「${t.heading}」那张表里没有这一行`}`);
        return { name, state: UNCLEAR, say: row?.say || '' };
    });
    for (const name of [...found.keys()].slice(1)) if (!t.parts.includes(name)) problems.push(`「${t.name}」的表里多了一行「${name}」，没算进进度：要算就加进 workbench.json 的 parts`);
    return { name: t.name, about: t.about, unit: '块', ...sum(P, list.map((p) => p.state)), stuck: '', parts: list };
}

// What is already known to be wrong with a card: what its author wrote down (card.known), what a check found, and what
// was put off to the next round. A written line that names an item is gone once a later check passes that item.
export function known(card, rounds) {
    const items = new Map(rounds.flatMap((r) => r.items.map((i) => [i.id, { ...i, next: r.next }])));
    const mine = (card.known || []).filter((k) => {
        const check = items.get(k.note)?.check;
        return !(/^(now|check)$/.test(k.when) && check?.pass && check.when > (k.since || ''));
    });
    const told = new Set(mine.map((k) => k.note));
    const found = (card.notes || []).filter((id) => !told.has(id)).map((id) => items.get(id)).filter((i) => i && (i.next || (i.check && !i.check.pass)));
    return [...mine, ...found.map((i) => (i.next ? { text: i.title, when: 'next', note: i.id } : { text: i.check.why || i.title, who: i.who, when: 'now', note: i.id }))].sort((a, b) => ORDER.indexOf(a.when) - ORDER.indexOf(b.when));
}
// what an approval was given to; when the card has moved on, it no longer counts
export const markOf = (card) => {
    const v = card.versions?.at(-1);
    return v ? [v.name, v.img].join('|') : '';
};
