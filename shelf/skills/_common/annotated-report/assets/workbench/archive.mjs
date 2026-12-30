// archive.mjs — at the end of a period, what was finished in it goes out of the registers (lines.mjs) into a file of its own
// beside each: 登记.md → 登记.第一期.md. Rows go word for word, so that a card still knows its row by its mark; tables of
// progress and other sections go whole. What is not finished, and what the next period needs, stays where it is.
import fs from 'node:fs';
import path from 'node:path';
import { writeText } from './lib.mjs';
import { cells, plain, register } from './lines.mjs';

const NOW = ['能玩的', '半成品', '已知问题']; // how things are at the moment: that is never of a period
const FINAL = /^是($|[，,。.（(；;：:\s])/;
const NONE = /^(没有(记录|记下的|大的)?|无)?$/;

// The sections of a register by the lines they stand on. What is in a comment counts for nothing, as when it is read.
function sections(text) {
    const lines = text.split('\n');
    const seen = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' ')).split('\n').map((l) => l.replace(/\r$/, ''));
    const starts = seen.flatMap((l, i) => (l.startsWith('## ') ? [i] : []));
    return {
        lines,
        list: starts.map((from, n) => {
            const to = starts[n + 1] ?? lines.length;
            const rows = [];
            for (let i = from + 1; i < to; i++) if (seen[i].startsWith('|')) rows.push({ i, cells: cells(seen[i]) });
            const real = rows.filter((r) => !/^:?-+:?$/.test(r.cells[0]));
            const title = plain(seen[from].slice(3));
            return { title, from, to, heading: `## ${seen[from].slice(3).trim()}`, head: real[0], sep: rows.find((r) => !real.includes(r)), rows: real.slice(1), kind: NOW.includes(title) ? 'now' : { 东西: 'done', 块: 'bar' }[real[0]?.cells[0]] || 'free' };
        })
    };
}

// opts: { round, only (names of lines), also, not (「线/东西」 or a section's title), nocard, finished (table, rows) → bool, last
// (the last step's name), same () → what must be the same afterwards, go }
export function putAway(lines, { round, only, also = [], not = [], nocard = [], finished, last, same, go }) {
    if (!round || !/^[^\\/:*?"<>|.\s][^\\/:*?"<>|.]{0,29}$/.test(round)) throw new Error('写明是哪一期：wb archive 第一期。它会写进文件名，不要带斜杠、点这类符号');
    const strange = (only || []).filter((n) => !lines.some((l) => l.name === n));
    if (strange.length) throw new Error(`没有「${strange.join('、')}」这条线。有：${lines.map((l) => l.name).join('、')}`);
    const used = new Set();
    const said = (list, ...names) => list.find((x) => names.includes(x) && used.add(x));
    const plans = lines.filter((l) => !only || only.includes(l.name)).map((l) => {
        const text = fs.readFileSync(l.file, 'utf8');
        const { lines: all, list } = sections(text);
        const out = { name: l.name, file: l.file, text, all, rows: [], parts: [], stays: [], cut: new Set(), add: [] };
        let n = 0; // the rows as they were read, one after the other
        for (const s of list) {
            const whole = `${l.name}/${s.title}`;
            const asked = said(also, s.title, whole);
            const kept = said(not, s.title, whole);
            if (s.kind === 'now') {
                if (asked) throw new Error(`「${s.title}」写的是现在的样子，不归哪一期，不能挪。不要了的，直接在登记表里改`);
                continue;
            }
            if (s.kind === 'done') {
                const goes = [];
                for (const r of s.rows.filter((x) => x.cells[0])) {
                    const d = l.done[n++];
                    const { name, at } = d || {};
                    if (name !== plain(r.cells[0])) throw new Error(`${l.file} 刚被别人改过。什么也没动，再跑一次`);
                    const none = nocard.includes(at);
                    const why = said(not, at, name) || kept ? '写明要留下' : said(also, at, name) || asked ? '' : !FINAL.test(d.final) ? `还不是终稿（${d.final || '没写'}）` : !NONE.test(d.issue) ? `已知问题那一格写着：${d.issue}` : d.stale ? '这一行后来改过，卡还没跟上' : !d.cards.length && !none ? '还没有卡' : '';
                    if (why) out.stays.push({ name, why });
                    else goes.push(r), out.rows.push({ name, bare: !d.cards.length && !none });
                }
                if (goes.length) out.add.push({ ...s, rows: goes }), goes.forEach((r) => out.cut.add(r.i));
                continue;
            }
            const over = s.kind === 'bar' && finished({ name: s.title, heading: s.heading, parts: s.rows.map((r) => plain(r.cells[0])) }, s.rows.map((r) => r.cells));
            if (kept || !(asked || over)) {
                out.stays.push({ name: `「${s.title}」这一节`, why: kept ? '写明要留下' : s.kind === 'bar' ? `还没有全部${last}` : `不是表，看不出做没做完。做完了、要一起挪的，写 --with "${s.title}"` });
                continue;
            }
            out.parts.push(s.title);
            out.add.push(s);
            for (let i = s.from; i < s.to; i++) out.cut.add(i);
        }
        return out;
    });
    const lost = [...also, ...not].filter((x) => !used.has(x));
    if (lost.length) throw new Error(`登记表里没有：${lost.join('、')}。东西写「线/东西」，一节写它的标题，和登记表里一字不差`);
    for (const p of plans) if (p.cut.size) p.to = p.file.replace(/(\.md)?$/i, () => `.${round}.md`);
    if (go) carry(plans.filter((p) => p.cut.size), round, same);
    return plans;
}

function carry(plans, round, same) {
    const before = same();
    const back = [];
    for (const p of plans) {
        const old = fs.existsSync(p.to) ? fs.readFileSync(p.to, 'utf8') : null;
        if (old !== null && register(p.to).round !== round) throw new Error(`${p.to} 已经有了，可是里面没写「存档：${round}」，不敢往里加。什么也没挪`);
        p.next = joined(p, old, round);
        back.push([p.to, old], [p.file, p.text]);
    }
    const undo = () => { for (const [file, text] of back) text === null ? fs.rmSync(file, { force: true }) : fs.readFileSync(file, 'utf8') === text || writeText(file, text); };
    for (const p of plans) if (fs.readFileSync(p.file, 'utf8') !== p.text) throw new Error(`${p.file} 刚被别人改过。什么也没挪，再跑一次`);
    try {
        // put away first: stopped half-way, a row stands in both, and running it again takes it out of the register
        for (const p of plans) writeText(p.to, p.next), writeText(p.file, p.all.filter((_, i) => !p.cut.has(i)).join('\n'));
        const after = same();
        const gone = before.filter((x) => !after.includes(x));
        if (gone.length) throw new Error(`挪完以后有 ${gone.length} 处对不上，已经原样放回去了，什么也没变：\n${gone.slice(0, 5).join('\n')}`);
    } catch (err) {
        undo();
        throw err;
    }
}
const eol = (text) => (/\r\n/.test(text) ? '\r\n' : '\n');
// the period's file with these added: rows under the same table where there is one, whole sections after what is there
function joined(p, old, round) {
    const nl = eol(old ?? p.text);
    const line = (i) => p.all[i].replace(/\r$/, '');
    let out = old !== null ? old.replace(/\s*$/, '').split(/\r?\n/) : [`# ${p.name}`, `存档：${round}`, `从：${path.basename(p.file)}`, `存于：${new Date().toLocaleString('sv').slice(0, 16)}`, '', `<!-- ${round}做完的，从登记表里一字不差挪过来的，不再改。工作台照样读它：卡片和进度靠这些字对上。 -->`];
    for (const s of p.add) {
        if (s.kind !== 'done') {
            const block = p.all.slice(s.from, s.to).map((l) => l.replace(/\r$/, '')).join('\n').trimEnd();
            if (!`${out.join('\n')}\n`.includes(`${block}\n`)) out.push('', ...block.split('\n'));
            continue;
        }
        const rows = s.rows.map((r) => line(r.i));
        const there = sections(out.join('\n')).list.find((x) => x.title === s.title && x.head?.cells.join('|') === s.head.cells.join('|'));
        if (!there) out.push('', s.heading, '', line(s.head.i), ...(s.sep ? [line(s.sep.i)] : []), ...rows);
        else {
            const last = Math.max(there.head.i, there.sep?.i ?? 0, ...there.rows.map((r) => r.i));
            const has = new Set(out.slice(there.from, last + 1));
            out = [...out.slice(0, last + 1), ...rows.filter((r) => !has.has(r)), ...out.slice(last + 1)];
        }
    }
    return out.join(nl) + nl;
}
