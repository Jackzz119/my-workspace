// states.mjs — how far each thing is, worked out from what the project already writes down, so nobody has to keep it.
// The six states of a card, from the least settled to the most:
export const STATES = ['在比稿', '在画', '在改', '定稿了，还没进游戏', '终稿，在游戏里', '你认可了'];
// The steps an item of a round, or a part of a line of work, goes through, and what each is worth out of a hundred.
// Only a check by somebody who did not make it is worth all of it.
export const STEPS = [['验过', 100], ['自测过', 80], ['接进游戏了', 60], ['定稿了', 40], ['比稿中', 20], ['没开始', 0]];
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
const NAMES = STEPS.map(([name]) => name);
const worth = (state) => STEPS.find(([name]) => name === state)?.[1] ?? 0;
// What a line of the project's own table says was done last. A clause that says something is not done says nothing here.
const SAYS = [[/自测过|^做完/, '自测过'], [/接好|接进|已合/, '接进游戏了'], [/定稿|终稿/, '定稿了'], [/比稿/, '比稿中']];
function said(now) {
    if (empty(now) || /^(还)?没(开始|做|动手)/.test(now)) return '没开始';
    const done = now.replace(/(还|都)?没[^，。；、：]*/g, '');
    return SAYS.find(([test]) => test.test(done))?.[1] || UNCLEAR;
}
// item.check is the newest verdict on it; now and waits come from the project's own table. What failed its check, still
// waits for one of the round's big pieces, or has a bit left undone is worth no more than being in the game.
export function step(item, holds = []) {
    if (item.check?.pass || /(^|[，。；])算过/.test(item.now || '')) return '验过';
    const state = said(item.now);
    const short = item.check || holds.some((w) => (item.waits || '').includes(w)) || /还没|没做|没重做|占位|还是旧/.test(item.now || '');
    return short && worth(state) > worth('接进游戏了') ? '接进游戏了' : state;
}
// rounded down, so that it says 100 only when everything is checked
const sum = (states) => ({
    of: states.length,
    percent: Math.floor(states.reduce((n, s) => n + worth(s), 0) / (states.length || 1)),
    checked: states.filter((s) => s === '验过').length,
    counts: [...STEPS, [UNCLEAR, 0]].map(([name, score]) => [name, states.filter((s) => s === name).length, score])
});
export function progress(r, items) {
    const failed = items.filter((i) => i.check && !i.check.pass);
    const open = items.filter((i) => i.state !== '验过');
    const holds = (r.holds || []).filter((w) => open.some((i) => (i.waits || '').includes(w)));
    const held = open.filter((i) => holds.some((w) => (i.waits || '').includes(w)));
    return {
        unit: '条', ...sum(items.map((i) => i.state)),
        stuck: [held.length && `${held.length} 条在等${holds.join('、')}`, failed.length && `${failed.map((i) => i.id).join('、')} 上次没过验收，等复验`].filter(Boolean).join('；')
    };
}
// A line of work told in a few big parts. rows: the table its own people keep, one part a row: name, step, one sentence.
export function parts(t, rows, problems) {
    const plain = (s) => (s || '').replace(/\*\*|`/g, '').trim();
    const found = new Map(rows.map(([name, state, say]) => [plain(name), { state: plain(state), say: say || '' }]));
    const list = t.parts.map((name) => {
        const row = found.get(name);
        if (row && NAMES.includes(row.state)) return { name, ...row };
        problems.push(`「${t.name}」的${name}没写清做到哪：${row ? `不认识「${row.state}」，只能写 ${NAMES.join('、')}` : `「${t.heading}」那张表里没有这一行`}`);
        return { name, state: UNCLEAR, say: row?.say || '' };
    });
    for (const name of [...found.keys()].slice(1)) if (!t.parts.includes(name)) problems.push(`「${t.name}」的表里多了一行「${name}」，没算进进度：要算就加进 workbench.json 的 parts`);
    return { name: t.name, about: t.about, unit: '块', ...sum(list.map((p) => p.state)), stuck: '', parts: list };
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
// files: is what the card says it ends up as (card.game) in the project's branch? true, false, or null when it does not say
export function stateOf(card, issues, inGame, approved) {
    if (approved) return '你认可了';
    if (issues.some((k) => k.when === 'now')) return '在改';
    if (inGame) return '终稿，在游戏里';
    const pitch = card.pitches?.at(-1);
    if (pitch && !pitch.options?.some((o) => o.won)) return '在比稿';
    if (STATES.slice(0, 4).includes(card.state)) return card.state;
    return inGame === false && pitch ? '定稿了，还没进游戏' : '在画';
}
// what an approval was given to; when the card has moved on, it no longer counts
export const markOf = (card) => {
    const v = card.versions?.at(-1);
    return v ? [v.name, v.img].join('|') : '';
};
