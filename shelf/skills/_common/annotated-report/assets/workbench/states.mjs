// states.mjs — how far each thing is, worked out from what the project already writes down, so nobody has to keep it.
// The six states of a card, from the least settled to the most:
export const STATES = ['在比稿', '在画', '在改', '定稿了，还没进游戏', '终稿，在游戏里', '你认可了'];
// The four an item of a round is in, and whether it counts as finished. What is half done counts for nothing: the last
// big pieces of a round would otherwise look nearly there.
export const STEPS = [['验过', true], ['接好了，等验收', true], ['在做', false], ['没开始', false]];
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
// item.check is the newest verdict on it; now and waits come from the project's own table
export function step(item) {
    if (item.check?.pass || /^算过/.test(item.now || '')) return '验过';
    if (item.check) return '在做';
    if (empty(item.now)) return '没开始';
    if (/^做完/.test(item.now)) return '接好了，等验收';
    return empty(item.waits) && !/没做|没重做|占位|还是旧/.test(item.now) ? '接好了，等验收' : '在做';
}
const finished = (states) => {
    const done = states.filter((s) => STEPS.some(([name, counts]) => counts && name === s)).length;
    return { done, percent: Math.round((100 * done) / (states.length || 1)) };
};
export function progress(r, items) {
    const failed = items.filter((i) => i.check && !i.check.pass);
    const holds = (r.holds || []).filter((w) => items.some((i) => i.state === '在做' && (i.waits || '').includes(w)));
    const held = items.filter((i) => i.state === '在做' && holds.some((w) => (i.waits || '').includes(w)));
    return {
        of: items.length, unit: '条', ...finished(items.map((i) => i.state)), counts: STEPS.map(([name]) => [name, items.filter((i) => i.state === name).length]),
        stuck: [held.length && `${held.length} 条在等${holds.join('、')}画完`, failed.length && `${failed.map((i) => i.id).join('、')} 没过复验，在改`].filter(Boolean).join('；')
    };
}
// a line of work told in a few big parts: each part's state is the first of its sayings the document bears out
export function parts(t, text) {
    const list = t.parts.map((p) => {
        const hit = p.when.find(([test]) => new RegExp(test, 'm').test(text)) || [];
        return { name: p.name, state: hit[1] || '没开始', say: hit[2] || '' };
    });
    return { name: t.name, about: t.about, of: list.length, unit: '块', ...finished(list.map((p) => p.state)), counts: STEPS.map(([name]) => [name, list.filter((p) => p.state === name).length]), stuck: list.filter((p) => p.state === '在做' && p.say).map((p) => `${p.name}：${p.say}`).join('；'), parts: list };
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
