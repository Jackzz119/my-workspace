// states.mjs — how far each thing is, worked out from what the project already writes down, so nobody has to keep it.
// The words for it are the preset's (P, see presets.mjs). P.steps: the steps an item of a round, or a part of a line of work,
// goes through, and what each is worth out of a hundred. Only a check by somebody who did not make it is worth all of it.
import { itemOf } from './text.js';

// nobody wrote a step that can be read: worth nothing, shown as such and reported, never passed off as 没开始
export const UNCLEAR = '没写清';
export const NONE = '没有记录';
// how a known problem stands: being changed, to be changed, changed and waiting for a check, put off to the next round, or
// known and left as it is
export const STANDS = { now: '正在改', plan: '打算改', check: '改好了等复验', next: '放到下一期', leave: '知道，不改' };
const ORDER = Object.keys(STANDS);
const empty = (s) => /^[—–\-\s]*$/.test(s || '');

// What a check by somebody else found, item by item: rows of any table whose first cell is an item's number and whose
// second says 过 or 没过 (不过, 未过, 没通过 say the same), whatever mark stands before it; what is struck out is not said any
// more. `odd` gets the items whose rows say neither (「没法判」), with what they do say.
const PASSED = /^(已经?|算)?通?过(?!不)/;
const FAILED = /^((没有?|不|未)能?通?过|过不)/;
export function verdicts(text, odd = {}) {
    const out = {};
    for (const line of text.split(/\r?\n/)) {
        const [id, cell = '', why] = line.startsWith('|') ? line.split(/(?<!\\)\|/).slice(1).map((c) => c.replace(/\*\*|~~.*?~~/g, '').trim()) : [];
        const at = /^([A-Z]-\d+)(?!\S)/.exec(id || '')?.[1];
        if (!at) continue;
        const said = cell.replace(/^[^\p{L}\p{N}]+/u, '');
        const pass = PASSED.test(said) ? true : FAILED.test(said) ? false : null;
        if (pass === null) odd[at] = cell;
        else out[at] = { pass, why: why || '' };
    }
    for (const id of Object.keys(out)) delete odd[id];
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
    const state = item.check && empty(item.now) ? P.cap : said(P, item.now); // it was there to be checked, whatever nobody wrote down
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
// Put off by its own row (「等」), whether or not the settings list that among what is waited for. 下一轮 and 下一版 can also be
// the next check and the next build (等下一版构建出来复验), and 以下版本 is none of these.
const PUT_OFF = /(?<![以当如余剩留之])下(一期|期(?![间限待望])|一?[轮版](?!本|构建|包|打|出|发|[^，。；]*(复验|再验|验收|测)))/;
const later = (i) => PUT_OFF.exec(i.waits || '')?.[0];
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

// What the words of a known problem say about changing it: 'leave' (留着不改, 是故意的), 'next' (这一期不改), or '' when that is not
// certain. It has to be a whole part of the sentence, or its end: 会停在那里不动 and 标题不改 tell what is wrong, 改不改等你定 and
// 这一期不改字体 decide nothing. And it has to hold for all that is told: 是故意的；按钮点不动 leaves the second open.
const LEAVE = /(^(就|就这样|那就|所以|知道|用户)?|留着|(?<!没)(定了|决定|说了?))(不(用|必|需要?|要|打算|准备|想)?|没有?必要)改(了|它)?$|(^|(?<![不像出为])是)(有意|故意|特意)(这样|这么)?(做|画|定|设计|安排|留)?的$/;
const NOT_NOW = /^(但|就|所以)?((这|本)一?(期|轮|版|次)(里|就|先|都|内)*不(再|用|打算|准备)?(改|修|做|处理|管)|(这|本)一?(期|轮|版)(里|就|都|内)*不再动|(先|暂时?)不(改|修))(了|它)?$/;
const TO_DO = /(?<!不)(正在|马上|这就|打算|准备|要|需要|应该|必须|该|[也还都就]得)(先|重新|一起)?(改|修|补|换|重做|调|压)/;
const LATER = /^(?!比|和|跟).*(?<![以从面目])前(?![面后景一])|(以后|之后|回头|到时候?|将来)|下一?(期|版)/;
export function meant(text) {
    const said = new Set();
    let open = false; // something was told, and nothing yet of what becomes of it
    for (const sentence of String(text || '').split(/[。；;！!？?\n]+/)) {
        const parts = sentence.split(/[，：、,:（）()「」“”\s]+/).filter(Boolean);
        const rest = parts.filter((p) => !LEAVE.test(p) && !NOT_NOW.test(p));
        if (rest.some((p) => TO_DO.test(p) && !LATER.test(p))) return ''; // and something is to be changed
        const later = rest.some((p) => TO_DO.test(p));
        if (rest.length === parts.length) open ||= parts.length > 0 && !(later && said.size);
        else {
            if (rest[0] !== parts[0]) open = false; // it says nothing else first: that goes for all there was before it
            said.add(later || parts.some((p) => NOT_NOW.test(p)) ? 'next' : 'leave');
        }
    }
    return !open && said.size === 1 ? [...said][0] : '';
}
// Which kind a written one is. `leave` stands beside `when`, which then says plan: a page from before there was this kind goes
// on showing it as it did. One written at that time had no place for it but its words.
export const kindOf = (k) => (k.leave ? 'leave' : /^(plan|next)$/.test(k.when) ? meant(k.text) || k.when : k.when);

// What is already known to be wrong with a card: what its author wrote down (card.known), what a check found, and what
// was put off to the next round. A written line that names an item is gone once a later check passes that item.
// `line`: which line of work the card belongs to; of two that go by the same numbers, only its own is meant (itemOf).
export function known(card, rounds, line) {
    const item = (id) => { const at = itemOf(rounds, id, line); return at && { ...at.item, next: at.round.next }; };
    const mine = (card.known || []).filter((k) => {
        const check = /^(now|check)$/.test(k.when) && item(k.note)?.check;
        return !(check?.pass && check.when > (k.since || ''));
    }).map((k) => ((kind) => (kind === 'leave' ? { ...k, leave: true } : { ...k, when: kind }))(kindOf(k)));
    const told = new Set(mine.map((k) => k.note));
    const found = (card.notes || []).filter((id) => !told.has(id)).map(item).filter((i) => i && (i.next || (i.check && !i.check.pass)));
    const at = (k) => ORDER.indexOf(k.leave ? 'leave' : k.when);
    return [...mine, ...found.map((i) => (i.next ? { text: i.title, when: 'next', note: i.id } : { text: i.check.why || i.title, who: i.who, when: later(i) ? 'next' : 'now', note: i.id }))].sort((a, b) => at(a) - at(b));
}
// what an approval was given to; when the card has moved on, it no longer counts
export const markOf = (card) => {
    const v = card.versions?.at(-1);
    return v ? [v.name, v.img].join('|') : '';
};
