// pasted.js — the list a reader copies where the workbench is not: on a report taken along, on a snapshot of the overview.
// `writeList` makes it, in that page. `readLists` takes what was pasted into the chat apart again, for `wb take`. Both are in
// this one file, so that they never part.
// The reader may have written anything, also lines out of such a list. So every note says how many characters its words
// have, and they are counted off one by one, whatever they look like. Where that does not come out, nothing at all is taken.
const PLACES = '下面几行给工具认位置，别删：';
const SHORT = 100; // of what a note quotes, in the part people read; cut, the whole of it is with its place
// Spaces, line ends and what nobody can see may change on the way: they are not counted
const SEEN = /[^\s\p{Cc}\p{Cf}\ufe0f]/gu;
const UNSEEN = /[\s\p{Cc}\p{Cf}\ufe0f]*/uy;
const seen = (s) => String(s || '').match(SEEN) || [];
export const inkOf = (s) => seen(s).join(''); // two that read the same have the same
const sumOf = (s) => (seen(s).reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)) | 0, 7) >>> 0).toString(36);
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ');
const picturesOf = (imgs) => (imgs?.length ? `附图 ${imgs.length} 张，在这一页那边：${imgs.join(' ')}` : '');

// from: which page it is, as HEAD reads it. How many notes there are is said in the first line: a version from before does not
// know such a line and takes nothing, where it would lose the words of a list it can only half read.
// place: what goes along with a note for the tool; people need not read it
export const writeList = (title, from, notes, place) => {
    const list = notes.map((n, i) => {
        const at = [n.pname || n.page, n.kind === 'n' ? '留言' : n.loc || '页面', n.tag].filter(Boolean).join(' · ');
        const quote = [...oneLine(n.quote)];
        const words = quote.length > SHORT ? `${quote.slice(0, SHORT - 1).join('')}…` : quote.join('');
        return [`${i + 1}. [${oneLine(at).replace(/\](?=（编号)/g, '] ')}]（编号 ${n.id}，${seen(n.note).length} 字）${words && `「${words}」`}`, n.note, picturesOf(n.imgs)].filter(Boolean).join('\n');
    });
    const places = notes.map((n) => JSON.stringify({ id: n.id, sum: sumOf(n.note), quote: [...oneLine(n.quote)].length > SHORT ? n.quote : undefined, ...place(n) }));
    return `批注｜${oneLine(title)}（${from}，共 ${notes.length} 条）\n整段存成文件，用 wb take 收进工作台，再照 wb notes 处理。\n\n${list.join('\n\n')}\n\n${PLACES}\n${places.join('\n')}\n`;
};

const HEAD = /批注｜[^\n]*（(?:工作台的报告 ([a-z0-9-]{1,60}) 第 (\d{1,5}) 期 (\d{8}-\d{6})|总览快照 (\d{8}-\d{4}))(?:，共 (\d{1,5}) 条)?）[ \t]*(?=\n|$)/g;
const HEAD_HERE = new RegExp(HEAD.source, 'y');
// what stands between that and the first note; in a list from a snapshot from before it is the second
const LEAD = /^.*(?:整段存成文件，用 wb take|按功能 \/ 模块归类回复).*$/m;
// the first line of a note: its number in the list, where it is, its own number, how many characters it has, what it quotes
const FIRST = /(\d+)\. \[(.*?)\]（编号 ([\w-]{4,40})，(\d+) 字）(?:「(.*)」)?[ \t]*(?=\n|$)/y;
const LIKE_FIRST = /^[^\S\n]*(?=\d+\. \[.*?\]（编号 [\w-]{4,40}(，\d+ 字)?）)/gm;
// The same from a page made before notes said how long they are. On a snapshot the number may stand inside the place, after a 「]」 in it
const OLD = /^(\d+)\. \[(.*?)\]（编号 ([\w-]{4,40})）(?:((?!「).*)\])?(?:「(.*)」)?[ \t]*$/gm;
const PICTURES = /附图 \d+ 张，在这一页那边：([\w.-]+(?: [\w.-]+)*)/y;
const ONE_PLACE = /\{(?:[^"{}]|"(?:[^"\\]|\\.)*")*\}/y;
// a line of such a list that is in none: something before it was lost
const STRAY = new RegExp(`^[^\\S\\n]*(?:\\d+\\. \\[.*?\\]（编号 [\\w-]{4,40}(?:，\\d+ 字)?）|${PLACES}|\\{"id":"[\\w-]{4,40}",).*$`, 'm');
const unclear = (why) => new Error(`认不清，整份没有收：${why}`);
const AGAIN = '先和聊天里贴来的原文对一遍，存得一字不差再收';
const ONCE_MORE = '请用户再点一次「复制」，把整段重新贴一遍';
const OLDER = '这份清单是旧的页面出的，没写每条几个字';

// { lists: [{ report, n, code, notes }, or for a snapshot { code, notes }], outside: words beside the lists }
export function readLists(pasted) {
    const text = pasted.replace(/\r\n?/g, '\n');
    let at = 0;
    const see = (re) => { re.lastIndex = at; return re.exec(text); };
    const next = (re) => { const m = see(re); if (m) at = re.lastIndex; return m; };
    // are there lines for the tool further on, still in this list
    const toolsLater = () => { const [tools, head] = [text.indexOf(`\n${PLACES}\n`, at), see(HEAD)]; return tools >= 0 && !(head?.index < tools); };

    const counted = (list, of) => {
        for (let i = 1; i <= of; i++) {
            const [, no, loc, id, many, quote] = next(FIRST) || [];
            if (+no !== i) throw unclear(`第 ${i} 条的开头认不出来。${AGAIN}`);
            const from = at;
            let left = +many;
            while (left && next(SEEN)) left--;
            const end = at;
            next(UNSEEN);
            const note = text.slice(from, at).trim();
            const imgs = next(PICTURES)?.[1].split(' ');
            next(UNSEEN);
            // what has to stand here now; behind the last one there may be words that are not of the list, on a line of their own
            const over = at === text.length || see(HEAD_HERE) || text.startsWith(PLACES, at);
            if (left || !(i < of ? +see(FIRST)?.[1] === i + 1 : over || (text.slice(end, at).includes('\n') && !toolsLater()))) {
                if (!left && i < of && over) throw unclear(`写明共 ${of} 条，贴来的只到第 ${i} 条。${ONCE_MORE}`);
                const stop = new RegExp(`^(?:${i + 1}\\. \\[.*?\\]（编号 |${PLACES})|${HEAD.source}`, 'gm');
                stop.lastIndex = from;
                const here = seen(text.slice(from, stop.exec(text)?.index)).length;
                throw unclear(here === +many ? `第 ${i} 条后面接着的不是第 ${i + 1} 条。${AGAIN}` : `第 ${i} 条（编号 ${id}）写明有 ${many} 个字，贴来的是 ${here} 个。${AGAIN}；是用户贴好以后自己改过的，把这一条的「${many} 字」改成「${here} 字」再收`);
            }
            list.notes.push({ id, loc, quote, note, imgs });
        }
    };

    // Without a number to go by, every line that looks like the first one of a note is one. So they have to come out even
    const guessed = (list) => {
        const [from, head] = [at, see(HEAD)];
        const body = text.slice(at, head?.index);
        const tools = body.lastIndexOf(`\n${PLACES}\n`);
        if (head && tools < 0) throw unclear(`「${head[0].trim()}」这一行，分不清是另一份清单的开头，还是批注正文里的字：${OLDER.replace('这份', '前一份')}。是另一份，就分开存成两个文件，各收一次；是正文，就在这一行末尾加个句号再收`);
        const words = tools < 0 ? body : body.slice(0, tools);
        const firsts = [...words.matchAll(OLD)];
        const wrong = firsts.findIndex((m, i) => +m[1] !== i + 1);
        if (wrong >= 0) throw unclear(`「${firsts[wrong][0].slice(0, 40)}」像是清单里的一条，次序又不对，多半是批注正文里贴的：${OLDER}。是正文，就在这样的行前面各加一个空格再收`);
        firsts.forEach((m, i) => list.notes.push({ id: m[3], loc: m[4] === undefined ? m[2] : `${m[2]}]${m[4]}`, quote: m[5], note: words.slice(m.index + m[0].length, firsts[i + 1]?.index).trim() }));
        at = from + words.length;
    };

    // One for each note, and none for anything else. All of them gone, header and all: the words are what counts
    const placed = (list, sure) => {
        next(UNSEEN);
        const by = new Map();
        if (!text.startsWith(PLACES, at)) return by;
        for (at += PLACES.length; ; ) {
            const from = at;
            next(UNSEEN);
            let p;
            try { p = JSON.parse(next(ONE_PLACE)?.[0] ?? 'null'); } catch { /* broken on its way, or not one of them */ }
            if (typeof p?.id !== 'string') { at = from; break; }
            by.set(p.id, p);
        }
        const [more, less] = [[...by.keys()].filter((id) => !list.notes.some((x) => x.id === id)), list.notes.map((x) => x.id).filter((id) => !by.has(id))];
        if (!more.length && !less.length) return by;
        const what = `末尾给工具的几行和上面的批注对不上：${[more.length && `多了 ${more.join('、')}`, less.length && `少了 ${less.join('、')}`].filter(Boolean).join('，')}`;
        throw unclear(sure ? `${what}。${AGAIN}；对过还是这样，把「${PLACES}」和它下面的几行都删掉再收，字一个不少，只是认不出写在哪里` : `${what}，多半是批注正文里贴了别的清单：${OLDER}。是正文，就在贴进来的那些行前面各加一个空格再收`);
    };

    const [lists, outside] = [[], []];
    const aside = (words) => void (words.trim() && outside.push(words.trim()));
    for (;;) {
        const from = at;
        const head = next(HEAD);
        aside(text.slice(from, head?.index));
        if (!head) break;
        const list = { ...(head[1] ? { report: head[1], n: +head[2], code: head[3] } : { code: head[4] }), notes: [] };
        lists.push(list);
        const [start, other] = [see(LIKE_FIRST), see(HEAD)];
        const empty = !start || other?.index < start.index;
        const lead = text.slice(at, empty ? other?.index : start.index);
        const of = head[5] && +head[5];
        const sure = of !== undefined; // else it is from a page from before
        if (empty && of) throw unclear(`写明共 ${of} 条，一条也认不出来。${AGAIN}`);
        if (empty) continue;
        if (sure ? !of : start[1]) throw unclear(`第一行里的「共几条」不见了或者不对，不知道贴全了没有。${AGAIN}`);
        aside(lead.replace(LEAD, ''));
        at = start.index + start[0].length;
        sure ? counted(list, of) : guessed(list);
        const twice = list.notes.map((x) => x.id).find((id, i, all) => all.indexOf(id) !== i);
        if (twice) throw unclear(`编号 ${twice} 在清单里有两条。${sure ? AGAIN : `多半有一条是批注正文里贴的：${OLDER}。是正文，就在贴进来的那一行前面加一个空格再收`}`);
        const places = placed(list, sure);
        if (sure && !places.size && /\}$/.test(list.notes.at(-1).note)) throw unclear(`最后一条的末尾像是给工具的那几行剩下的半截，中间丢了一段。${ONCE_MORE}`);
        list.notes = list.notes.map((x) => (list.report ? onReport : onOverview)(sure ? x : unpictured(x, places.get(x.id)), places.get(x.id)));
    }
    const stray = outside.map((words) => STRAY.exec(words)).find(Boolean);
    if (stray) throw unclear(`清单外面还有像清单里的行：「${stray[0].trim().slice(0, 40)}」。${AGAIN}`);
    return { lists, outside };
}
const altered = (x, p) => (p?.sum && p.sum !== sumOf(x.note) ? { altered: true } : {});
// in a list from before, what is said of the pictures cannot be told from the words but by what the tool's line says of them
const unpictured = (x, p) => { const line = picturesOf(Array.isArray(p?.imgs) && p.imgs); return line && x.note.endsWith(line) ? { ...x, note: x.note.slice(0, -line.length).trim() } : x; };
// A note whose place did not come along is `bare`: it goes by its words
const onReport = (x, p) => (p ? { ...x, loc: '', ...p, note: x.note, quote: p.quote ?? x.quote, ...altered(x, p) } : { ...x, bare: true, ...(x.loc === '留言' ? { kind: 'n', loc: undefined } : { kind: x.quote ? 't' : 'e' }) });
// 总览/<which thing> · <what it is called> · <what was pressed>. In what it is called there may be a 「 · 」 too
const onOverview = (x, p) => {
    if (p) return { ...p, id: x.id, note: x.note, quote: p.quote ?? x.quote, imgs: x.imgs, ...altered(x, p) };
    const parts = x.loc.split(' · ');
    const tag = parts.length > 2 ? parts.pop() : undefined;
    return { id: x.id, note: x.note, quote: x.quote, imgs: x.imgs, bare: true, kind: x.loc === '留言' ? 'n' : x.quote ? 't' : 'e', loc: x.loc === '留言' ? undefined : parts.join(' · '), thing: /^总览\/([\w.-]+)/.exec(x.loc)?.[1], tag };
};
