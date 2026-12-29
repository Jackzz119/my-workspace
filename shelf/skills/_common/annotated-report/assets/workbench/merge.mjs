// merge.mjs — one list out of what several sources say. A source prints entries with ids; the same id, letter for letter,
// is the same thing, and nothing is ever matched by how it is named.
import crypto from 'node:crypto';

export const LANES = ['you', 'bad', 'doing', 'hold', 'path', 'queue', 'done'];
const FIELDS = ['title', 'line', 'who', 'stuck', 'wait', 'group', 'track', 'at', 'when', 'since', 'about', 'mentions', 'ask', 'open', 'hint', 'doubt', 'bad', 'label', 'report', 'means'];
// a snapshot is a page with no rules of its own about what may run: only what a browser fetches is a link
const web = (l) => /^https?:\/\//i.test(l?.href || '');
// what a choice is made on, besides the question itself
const GROUNDS = ['line', 'about', 'means'];
const WHAT = { title: '名字', line: '说明', stuck: '卡在哪', at: '走到哪一步' };

export const hash = (value) => {
    let h = 5381;
    for (const c of JSON.stringify(value)) h = ((h * 33) ^ c.codePointAt(0)) >>> 0;
    return h.toString(36);
};
// everything the reader saw when choosing, and nothing that changes by itself (how long it has waited, when it was read)
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
export const askMark = (t) => crypto.createHash('sha256').update(JSON.stringify(sorted([t.title, t.line, t.about && [...t.about].sort(), t.ask.question, t.ask.show, t.ask.then, t.ask.options, ...(t.ask.asked ? [t.ask.asked] : []), ...(t.means ? [{ means: t.means }] : [])]))).digest('hex').slice(0, 32);

// what was chosen and nobody has started on, taken back, or ruled out
export const loose = (d) => !d.void && !d.taken && !d.withdrawn;
// The reader's choices, put on when the list is shown, so that one just made or just taken in shows at once. A choice holds
// for the wording it was made on. One that stopped holding stays that way, even when the wording comes back.
export const CHANGED = '点完以后内容变了';
export const holding = (decisions, t) => t.ask && decisions.filter((d) => d.thing === t.id && !d.void && d.mark === t.ask.mark).at(-1);
// Somebody started on it and has not said what came of it. Until then it is not asked again and nobody else starts, whatever
// the wording has become since: a second go could send the same thing twice.
// `links`: pairs of ids that the settings have said are one thing; what was begun under one name holds under the other.
export const family = (id, links = []) => {
    const all = new Set([id]);
    for (let n = 0; n < all.size; ) {
        n = all.size;
        for (const [a, b] of links) if (all.has(a) || all.has(b)) all.add(a).add(b);
    }
    return all;
};
export const underway = (decisions, id, links) => {
    const all = family(id, links);
    return (decisions || []).filter((d) => all.has(d.thing) && d.taken && !d.result).at(-1);
};
// The settings may put two ids together or take one apart again. Not while something about it is unsettled: that would be a
// way round 「开始了，还没有结果」. Returns the rules that do hold, with `moves` (old id → the one its notes and choices go
// to) and `links`; `before` is what held last time.
export function settle(rules = {}, before, sources, decisions = [], problems = []) {
    const was = { same: {}, apart: [], renamed: {}, moves: {}, ...before };
    const out = { ...rules, same: { ...rules.same }, apart: [...(rules.apart || [])], renamed: { ...rules.renamed } };
    const today = (id) => renamer({ ...out.renamed, ...was.moves })(id);
    const open = (id) => decisions.filter((d) => today(d.thing) === today(id) && !d.void && !d.withdrawn && !d.result).at(-1);
    const hold = (id, what) => {
        const d = open(id);
        if (d) problems.push(`总览：${what}先不算。${id} ${d.taken ? `${d.taken.who} 开始了，还没有结果` : `用户选了「${d.label}」，还没有人做`}，写了结果再改`);
        return !!d;
    };
    const idOf = (own) => own.slice(own.indexOf(':') + 1);
    // taken apart now, together until now
    out.apart = out.apart.filter((own) => was.apart.includes(own) || !hold(was.same[own] || idOf(own), `把 ${own} 拆出来`));
    // together until now, by a line in the settings that is gone or says something else
    for (const [own, to] of Object.entries(was.same)) if (out.same[own] !== to && !out.apart.includes(own) && hold(to, `不再把 ${own} 并进 ${to}`)) out.same[own] = to;
    for (const [old, to] of Object.entries(was.renamed)) if (out.renamed[old] !== to && hold(to, `${old} 不再叫 ${to}`)) out.renamed[old] = to;
    // which ids still come in under their own name
    const live = new Set(sources.flatMap((s) => (s.items || []).filter((i) => !out.same[`${s.id}:${i.id}`] && !out.apart.includes(`${s.id}:${i.id}`)).map((i) => i.id)));
    const moves = {};
    const links = Object.entries(out.renamed);
    for (const [own, to] of Object.entries(out.same)) {
        const old = idOf(own);
        if (old === to || out.apart.includes(own)) continue;
        links.push([old, to]);
        if (live.has(old)) problems.push(`总览：${own} 并进了 ${to}，但 ${old} 还有别的来源在用。${old} 上的批注和决定没有搬过去，写清楚哪个来源的算哪一件`);
        else moves[old] = to;
    }
    // apart until now, together again
    for (const own of was.apart) if (!out.apart.includes(own)) (moves[own.replace(':', '-')] = out.same[own] || idOf(own)), links.push([own.replace(':', '-'), moves[own.replace(':', '-')]]);
    for (const [old, to] of Object.entries(was.moves)) if (!moves[old] && !live.has(old) && !out.apart.some((own) => own.replace(':', '-') === old)) (moves[old] = to), links.push([old, to]);
    return { ...out, moves, links };
}
// open: the project has opened the buttons (overview.decide in its settings). Until then what is asked can only be read.
export const answered = (view, decisions, open) => view && {
    ...view, closed: open ? undefined : true, rules: undefined, links: undefined, // the settings' own, not the page's
    moved: view.rules && { ...view.rules.renamed, ...view.rules.moves }, // the number a thing had, and the one it has now
    things: view.things.map((t) => {
        if (!t.ask) {
            const d = underway(decisions, t.id, view.links) || decisions.filter((x) => x.thing === t.id && x.taken && !x.void).at(-1);
            return d ? { ...t, answer: { label: d.label, at: d.at, taken: d.taken, result: d.result } } : t;
        }
        const list = decisions.filter((x) => x.thing === t.id);
        const busy = underway(decisions, t.id, view.links);
        const d = busy || holding(list, t);
        const was = d && !d.withdrawn ? d : list.filter((x) => !x.withdrawn).at(-1);
        // it was tried and did not work out: asked again, with the reason
        if (was?.result?.failed) return { ...t, ask: { ...t.ask, failed: { label: was.label, who: was.taken.who, at: was.result.at, text: was.result.text }, ...(d?.withdrawn ? { withdrawn: d.withdrawn } : {}) } };
        if (d?.withdrawn) return { ...t, ask: { ...t.ask, withdrawn: d.withdrawn } };
        // begun on other words than are there now: what is shown is what was agreed to
        const changed = busy && busy.mark !== t.ask.mark;
        if (d) return { ...t, ...(changed ? { ask: { ...t.ask, show: d.saw?.show } } : {}), answer: { choice: d.choice, label: d.label, at: d.at, taken: d.taken, result: d.result, ...(changed ? { changed } : {}) } };
        if (was?.result) return { ...t, ask: { ...t.ask, before: { label: was.label, at: was.result.at, text: was.result.text } } };
        return was ? { ...t, ask: { ...t.ask, stale: was.label, ...(was.void?.why && was.void.why !== CHANGED ? { why: was.void.why } : {}) } } : t;
    })
};

// sources: [{ id, name, ok, at, items, facts, error }], the most trusted first.   rules: { fields, same, apart, renamed }
//   fields  { at: ['github', …] }           whose word counts for one field (lane too), when it is not the first that has one
//           { at: 'furthest' }               the greatest number anybody has: the furthest step a thing is known to have come to
// a source with `passing` lists what is going on at this moment: what it no longer lists is not being worked on any more, be it
//   finished, waiting or put back, and nothing went missing. It only ever lifts a thing to 「在做」 out of what stands still
// a source with `adds` only says more about things another one named: what it alone knows is not on the list
//   same    { 'orca:hyper-30': 'bop-352' }  two ids that are one thing        apart ['jira:bop-9']   one that is not
//   renamed { 'bop-12': 'bop-98' }          an old id and the one it has now
// was: the list from last time.   notes, decisions: the reader's.   dropped: [{ thing, why, at }], what `wb drop` put aside.   keepDays: how long something finished stays
export const renamer = (renamed = {}) => (id) => { for (let i = 0; renamed[id] && i < 9; i++) id = renamed[id]; return id; };
export function merge(sources, { rules = {}, was, notes = [], decisions = [], dropped = [], now = new Date().toISOString(), keepDays = 3, tracks, refs, doubt, to } = {}) {
    const today = renamer({ ...rules.renamed, ...rules.moves });
    const by = new Map();
    for (const s of sources) for (const item of s.items || []) {
        const own = `${s.id}:${item.id}`;
        const id = (rules.apart || []).includes(own) ? own.replace(':', '-') : today(rules.same?.[own] || item.id);
        if (!by.has(id)) by.set(id, []);
        by.get(id).push({ s, item });
    }
    const things = [...by].filter(([, list]) => list.some(({ s }) => !s.adds)).map(([id, list]) => {
        const t = { id };
        const old = {};
        const live = list.filter(({ s }) => s.ok && !s.passing);
        const asks = list.find(({ item }) => item.ask)?.s;
        const pick = (field) => {
            const wants = rules.fields?.[field];
            // whoever works on it stops listing it one day: what a choice was made on must not change with that
            const has = list.filter(({ s, item }) => item[field] !== undefined && item[field] !== '' && !(asks && s !== asks && s.passing && GROUNDS.includes(field)));
            if (wants === 'furthest') return has.reduce((a, b) => (b.item[field] > a.item[field] ? b : a), has[0]);
            return (wants && has.find(({ s }) => wants.includes(s.id))) || has[0];
        };
        for (const f of FIELDS) {
            const got = pick(f);
            if (!got) continue;
            t[f] = got.item[f];
            if (!got.s.ok && WHAT[f]) (old[got.s.id] ||= { source: got.s.name, at: got.s.at, what: [] }).what.push(WHAT[f]);
            // what is asked was read some time ago and may be over: it is shown, and cannot be answered
            if (!got.s.ok && f === 'ask') t.ask = { ...t.ask, old: { source: got.s.name, at: got.s.at } };
        }
        if (t.ask?.show) t.ask = { ...t.ask, show: t.ask.show.map((s) => (s.link && !web(s.link) ? { ...s, link: undefined } : s)) };
        const links = list.flatMap(({ item }) => [].concat(item.links || item.link || [])).filter(web).filter((l, i, all) => all.findIndex((x) => x.href === l.href) === i);
        if (links.length) t.links = links;
        // Where it belongs. What is read this time counts before what could not be read again; but 「单子走到哪」 only tells how far
        // it has come, not that it is unfinished or that nobody waits for it: when that is all there is, what the others said the
        // last time still holds, and it stays where it was.
        const laned = (some) => some.filter(({ item }) => LANES.includes(item.lane));
        const decides = (some) => rules.fields?.lane && some.find(({ s }) => rules.fields.lane.includes(s.id));
        const fresh = laned(live);
        const rest = laned(list.filter(({ s }) => !s.passing));
        const chief = decides(rest); // whose word decides, also when it could not be read
        const firm = fresh.filter(({ item }) => item.lane !== 'path');
        const say = firm.length ? (chief && !chief.s.ok ? firm : fresh) : rest.length ? rest : laned(list);
        const boss = decides(say);
        t.lane = boss ? boss.item.lane : LANES.find((l) => say.some(({ item }) => item.lane === l)) || 'queue';
        // Who has it in hand lifts it out of what stands still, also when they cannot be read just now: they had it then, and that
        // is said with the time. Against 「做完」, or the word of the source that decides when that could not be read, only a list read
        // this time counts; 「等你定」 and 「出问题」 stay where they are.
        const hand = list.filter(({ s, item }) => s.passing && item.lane === 'doing');
        const seen = hand.some(({ s }) => s.ok);
        if (hand.length && (!chief || (!chief.s.ok && seen)) && (['hold', 'path', 'queue'].includes(t.lane) || (t.lane === 'done' && seen))) t.lane = 'doing';
        // Somebody else calls it done, and the reader has still to settle something about it: that comes first. Asked the last time
        // and not read again, it is still theirs to settle, unless it is called done this time.
        const asker = t.ask && pick('ask');
        if (asker?.item.lane === 'you' && (asker.s.ok || !fresh.some(({ item }) => item.lane === 'done'))) t.lane = 'you';
        // it stands where a source put it that could not be read again: that is said too
        for (const { s, item } of say) if (!s.ok && item.lane === t.lane && !fresh.some((x) => x.item.lane === t.lane)) old[s.id] ||= { source: s.name, at: s.at, what: ['在哪一栏'] };
        // whoever has it in hand, each with how far they are; what a source said earlier is marked as that
        const crew = t.lane === 'done' ? [] : list.flatMap(({ s, item }) => (item.crew || []).map((c) => [s, c]));
        if (crew.length) t.crew = crew.map(([, c]) => c);
        for (const [s] of crew) if (!s.ok && !(old[s.id] ||= { source: s.name, at: s.at, what: [] }).what.includes('谁在做')) old[s.id].what.push('谁在做');
        // somebody is at work on it: that it waits for something is what another list still says of before
        if (t.lane === 'doing' && pick('stuck')?.item.lane === 'hold') delete t.stuck;
        t.from = list.map(({ s, item }) => `${s.id}:${item.id}`);
        if (Object.keys(old).length) t.old = Object.values(old).map((o) => ({ ...o, what: o.what.join('、') }));
        if (t.ask) (t.ask = { ...t.ask, options: t.ask.options || [] }), (t.ask.mark = askMark(t));
        return t;
    });
    const open = (id) => notes.some((n) => today(n.thing) === id && n.state === 'open');
    // A thing nobody mentions any more: every source that knew it answered and dropped it. It stays, marked, for as long as
    // finished things do. One the reader had still to settle, or somebody had started on, is a problem and not something done.
    const known = new Set(things.map((t) => t.id));
    const days = (when) => (Date.parse(now) - Date.parse(when)) / 864e5;
    for (const t of (was?.things || []).map((x) => ({ ...x, id: today(x.id) }))) if (!known.has(t.id)) {
        const theirs = sources.filter((s) => (t.from || []).some((own) => own.startsWith(`${s.id}:`)));
        // one of them cannot be read and what it said before is lost as well: nobody can tell that it is gone
        const blind = t.gone ? [] : theirs.filter((s) => !s.ok && s.known === false);
        if (blind.length) {
            const old = blind.map((s) => t.old?.find((o) => o.source === s.name) || { source: s.name, at: was.sources?.find((x) => x.id === s.id)?.at || was.at, what: '内容' });
            things.push({ ...t, old, ...(t.ask ? { ask: { ...t.ask, old: { source: old[0].source, at: old[0].at } } } : {}) });
            continue;
        }
        const passing = (t.from || []).length > 0 && t.from.every((own) => sources.some((s) => s.ok && s.passing && own.startsWith(`${s.id}:`)));
        if (passing && !open(t.id) && !underway(decisions.map((d) => ({ ...d, thing: today(d.thing) })), t.id)) continue;
        const mine = underway(decisions.map((d) => ({ ...d, thing: today(d.thing) })), t.id) || decisions.filter((d) => today(d.thing) === t.id && (!d.void || d.void.gone) && !d.withdrawn && (!t.ask || d.mark === t.ask.mark)).at(-1);
        const asked = t.lost || t.lane === 'you';
        const drop = dropped.filter((d) => today(d.thing) === t.id).at(-1);
        const loose = !drop && (mine ? (!mine.result || mine.result.failed) && (asked || !!mine.taken) : asked);
        things.push({ ...t, ...(drop && asked ? { line: drop.why, when: drop.at } : {}), gone: t.gone || was.at, lost: loose ? (mine?.result ? 'failed' : mine?.taken ? 'started' : mine ? 'chosen' : 'open') : undefined, lane: loose ? 'bad' : t.lost || t.lane === 'you' ? 'done' : t.lane, ...(passing ? { left: true, crew: undefined } : {}), ask: undefined, answer: undefined });
    }
    const kept = things.filter((t) => t.lost || open(t.id) || !((t.gone && days(t.gone) > keepDays) || (t.lane === 'done' && t.when && days(t.when) > keepDays)));
    const place = (t) => LANES.indexOf(t.lane);
    kept.sort((a, b) => place(a) - place(b) || (a.lane === 'done' ? Date.parse(b.when || 0) - Date.parse(a.when || 0) : 0)); // the rest of the order is the sources' own
    return { format: 1, at: now, ...(rules.links?.length || rules.apart?.length ? { links: rules.links, rules: { same: rules.same, apart: rules.apart, renamed: rules.renamed, moves: rules.moves } } : {}), tracks, refs, doubt, to, sources: sources.map(({ id, name, ok, at, error }) => ({ id, name, ok, at, error })), facts: sources.flatMap((s) => s.facts || []).map((f) => (f.links ? { ...f, links: f.links.filter(web) } : f)), things: kept };
}
