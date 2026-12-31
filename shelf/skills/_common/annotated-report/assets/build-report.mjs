// build-report.mjs — turns a report written in a small Markdown dialect into a finished, annotatable page in one
// step: the dialect is rendered into a page template (report-template.html beside this file, or --template) and the
// annotation layer is inlined. The default template follows the claude.ai artifact page contract, so the output can
// be published as it is.
//   node <skill dir>/assets/build-report.mjs <src.md> <out.html> --title "…" --source "<repo path>"
//        [--template <file>] [--repo-url <base>] [--attach <path in the artifact>=<file> …] [--media <folder name>]
//
// One report is one scope. Files published with the report (clickable drafts) are given with --attach, once each:
// comps/a.html=<file> writes that page beside the built one, at <out dir>/comps/a.html, with the annotation layer
// inlined as one of the report's pages: its notes go with the report's, named by the label of the link to it, and it
// carries a 回到报告 link back to the built page (which the artifact serves as index.html). A ./ link with no
// --attach, an --attach nothing links to, or a draft without doctype, charset or viewport is a warning.
//
// Dialect (blank lines separate blocks):
//   ## / ### headings with an optional {#id} (an id is made up when missing); a leading number (4.1 · 三、 · P1)
//     becomes the section's data-anchor, so notes there read [4.1]. A first line "# Title" stands in for --title.
//   paragraphs (lines join without a space between CJK text); - or 1. lists, nested by indent; | tables, the first
//     row is the head; fenced code with "lang title" after the fence: diff lines are coloured, shell blocks get a
//     copy button.
//   :::classes | anchor … ::: containers: lead (the summary, shown above the contents), card decision, callout.
//     Containers nest, and a ::: line inside fenced code is not one.
//   :::fold | what is inside … ::: a fold: details the page shows closed until the reader opens them. Its line says
//     what is inside and counts it (code, tables, list items, paragraphs), so it can be judged unopened; its anchor
//     is 4.1-d1, and what it holds keeps the section's numbering. It goes anywhere in a section, also indented into a
//     list item. A picture inside one is reported on stderr: pictures are quick to read and stay out of folds.
//   {.class …} or {caption: …} alone on a line applies to the next list or table; {.bugs .p1} adds severity chips.
//   [[anchor]] at the start of a list item makes it an item of its own, with that anchor.
//   ![caption](path) alone on a line embeds that image in the page (a local file, relative to the source, becomes a
//     data URI; images on consecutive lines sit side by side); its anchor is 4.1-f2. A .mp4 or .webm is a clip with its
//     controls, one beside another or beside an image just the same.
//     --media <folder name> writes pictures and clips as files into that folder beside the page instead: for the
//     workbench, whose reports keep them as files (wb report <id> <out.html>). One that is not there is a warning then, and
//     the page says so in its place.
//   inline: `code`, **bold**, [label](href); a repo path links under --repo-url, otherwise it shows as code; an href
//     starting with ./ is a file published with the page (the artifact's own files) and opens in the same frame.
//
// Template placeholders: {title} {source} {date} {toc} {lead} {body}.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineAnnotate } from './inline.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const HEAD = /^(#{2,4})\s+(.*?)(?:\s+\{#([^\s{}]+)\})?\s*$/;
const NUM = /^([一二三四五六七八九十百]+、|\d+(?:\.\d+)*\s|[A-Z]{1,3}-?\d+(?:\.\d+)*\s)/;
const LIST = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const ATTR = /^\{([^#].*)\}$/;
const IMG = /^!\[([^\]]*)\]\(([^)]+)\)$/;
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const CLIP = /\.(mp4|webm)$/i;
const SHELL = /^(bash|sh|shell|zsh|console|powershell|pwsh|ps1|cmd|bat)$/;
const WIDE = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/; // CJK text and full-width marks

const esc = (s) =>
    String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#x27;');
const unesc = (s) =>
    s
        .replace(/&#x27;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&gt;/g, '>')
        .replace(/&lt;/g, '<')
        .replace(/&amp;/g, '&');
const indentOf = (line) => line.length - line.trimStart().length;
// paragraph lines join with a space, except where either side is CJK
const joinLines = (lines) => {
    let text = '';
    for (const line of lines) text += !text || WIDE.test(text.at(-1)) || WIDE.test(line[0]) ? line : ` ${line}`;
    return text;
};

// the characters a reader reads in a piece of the page: its text without tags and white space
const textLength = (html) => unesc(html.replace(/<[^>]+>/g, '')).replace(/\s/g, '').length;

/**
 * Renders `source` (the dialect) to { title, toc, lead, body, stats, warnings }; `repoUrl` is the base for repo-path
 * links, `baseDir` the folder local image paths are read from; `media` the folder beside the page they are to be kept in.
 */
export function renderReport(source, { repoUrl = '', baseDir = process.cwd(), media: mediaDir = '' } = {}) {
    // the pictures and clips kept beside the page: the name each is written under → the file it is
    const beside = new Map();
    const nameFor = (file) => {
        const { name, ext } = path.parse(file);
        for (let i = 1; ; i++) {
            const as = `${name}${i > 1 ? `-${i}` : ''}${ext}`;
            if (!beside.has(as) || beside.get(as) === file) return beside.set(as, file), encodeURIComponent(as);
        }
    };
    const base = repoUrl && !repoUrl.endsWith('/') ? `${repoUrl}/` : repoUrl;
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    let title = '';
    const first = lines.findIndex((line) => line.trim());
    if (first >= 0 && /^#\s+\S/.test(lines[first])) title = lines.splice(first, 1)[0].replace(/^#\s+/, '').trim();
    const toc = [];
    // folds: the folds being rendered, outermost first, each counting what it holds
    const state = { anchor: 'top', counts: new Map(), lead: null, folds: [] };
    const stats = { sections: 0, subsections: 0, items: 0, code: 0, tables: 0, images: 0, imageBytes: 0, folds: 0 };
    Object.assign(stats, { foldedImages: 0, visibleChars: 0, foldedChars: 0 });
    const warnings = [];
    // the files published with the report that it links to (./path), each with the label of its first link
    const files = new Map();
    // what the open folds hold, for the counts on their lines
    const held = (key, n = 1) => {
        for (const box of state.folds) box[key] = (box[key] || 0) + n;
    };
    // explicit ids are reserved first, so a made-up id never takes one
    const ids = new Set(lines.map((line) => (line.match(HEAD) || [])[3]).filter(Boolean));
    let made = 0;
    const makeId = () => {
        while (ids.has(`h-${++made}`));
        ids.add(`h-${made}`);
        return `h-${made}`;
    };

    // inline markup: code spans (kept verbatim), **bold**, [label](href)
    const inline = (text) => {
        const codes = [];
        const restore = (s) => s.replace(/\x00(\d+)\x00/g, (_, k) => codes[+k]);
        const link = (label, href) => {
            const outside = /^[a-z][\w+.-]*:/i.test(href);
            if (href.startsWith('#')) return `<a href="${esc(href)}">${label}</a>`;
            // ./path: a file published with this page (the same artifact's files, e.g. a clickable draft). It opens in
            // the same frame: claude.ai opens a new-tab link outside its viewer, away from the report and its database
            if (href.startsWith('./')) {
                const file = href.slice(2).split(/[#?]/)[0];
                if (!files.has(file)) files.set(file, unesc(restore(label).replace(/<[^>]+>/g, '')).trim());
                return `<a href="${esc(href)}">${label}</a>`;
            }
            if (outside || base) {
                const url = outside ? href : base + href.replace(/^\.?\//, '');
                return `<a href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`;
            }
            // no repo URL: show the path as code, after the label when the label says more than the file name
            const name = unesc(restore(label).replace(/<[^>]+>/g, '')).trim();
            const file = href.split(/[#?]/)[0].split('/').filter(Boolean).pop() || href;
            const code = `<code>${esc(href)}</code>`;
            return [href, file, file.replace(/\.[^.]+$/, '')].includes(name) ? code : `${label} ${code}`;
        };
        let out = text.replace(/(`+)(.+?)\1/g, (_, ticks, body) => {
            codes.push(`<code>${esc(ticks.length > 1 ? body.trim() : body)}</code>`);
            return `\x00${codes.length - 1}\x00`;
        });
        out = esc(out).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
        out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => link(label, unesc(href)));
        return restore(out);
    };
    // the next anchor of a kind (c code, t table) within the current section: 4.1-c3
    const count = (kind) => {
        const key = `${state.anchor}\n${kind}`;
        state.counts.set(key, (state.counts.get(key) || 0) + 1);
        return `${state.anchor}-${kind}${state.counts.get(key)}`;
    };
    const parseAttrs = (spec) => {
        spec = spec.trim();
        if (spec.startsWith('caption:')) return { caption: spec.slice(8).trim() };
        return { class: spec.split(/\s+/).flatMap((c) => (c.startsWith('.') ? [c.slice(1)] : [])) };
    };

    const codeBlock = (info, body) => {
        const [lang = 'text', ...rest] = info.split(' ');
        const kind = lang || 'text';
        const anchor = count('c');
        stats.code++;
        held('code');
        held('lines', body.length);
        let code, pre;
        if (kind === 'diff') {
            const type = (line) =>
                line.startsWith('+')
                    ? 'add'
                    : line.startsWith('-')
                      ? 'del'
                      : line.startsWith('@@')
                        ? 'hunk'
                        : line.startsWith('# ')
                          ? 'file'
                          : 'ctx';
            code = body.map((line) => `<span class="ln ${type(line)}">${line ? esc(line) : '&#8203;'}</span>`).join('');
            pre = 'diff';
        } else [code, pre] = [esc(body.join('\n')), 'plain'];
        const button = SHELL.test(kind)
            ? `<button class="copy" type="button" id="copy-${esc(anchor)}">复制</button>`
            : '';
        const caption = `<figcaption><span class="path">${esc(rest.join(' ').trim())}</span><span class="lang">${esc(kind)}</span>${button}</figcaption>`;
        return `<figure class="code" data-lang="${esc(kind)}" data-anchor="${esc(anchor)}">${caption}<pre class="${pre}"><code>${code}</code></pre></figure>`;
    };

    // a run of image lines: each a figure with its caption, the run one grid; a local file goes in as a data URI so
    // the page carries its own pictures
    const figures = (run) => {
        const items = run.map((line) => {
            const [, alt, href] = line.trim().match(IMG);
            let src = href.trim();
            if (!/^(data:|https?:)/.test(src)) {
                const file = path.resolve(baseDir, src);
                const mime = MIME[path.extname(file).toLowerCase()];
                if (!mime) throw new Error(`not an image or clip type the page can show: ${src}`);
                if (mediaDir) {
                    if (!fs.existsSync(file)) warnings.push(`not found: ${src}; the page says so in its place`);
                    src = `${mediaDir}/${nameFor(file)}`;
                } else {
                    const bytes = fs.readFileSync(file);
                    stats.imageBytes += bytes.length;
                    if (CLIP.test(file) && bytes.length > 5e6)
                        warnings.push(`${src} is ${(bytes.length / 1e6).toFixed(0)} MB inside the page; --media <folder> keeps it as a file`);
                    src = `data:${mime};base64,${bytes.toString('base64')}`;
                }
            }
            stats.images++;
            held('images');
            // a picture is quick to read: it belongs beside the point it shows, not behind a fold's line
            if (state.folds.length) {
                stats.foldedImages++;
                const where = state.folds.at(-1).label;
                warnings.push(
                    `picture inside the fold 「${where}」: ![${alt}](${href}); put it beside its point, outside`
                );
            }
            const caption = alt ? `<figcaption>${inline(alt)}</figcaption>` : '';
            // a picture written into the page is laid out at once: loaded late, it would push the place a link jumps to
            const lazy = src.startsWith('data:') ? '' : ' loading="lazy"';
            if (CLIP.test(href) || src.startsWith('data:video/'))
                return `<figure class="img" data-anchor="${esc(count('f'))}"><video src="${esc(src)}" aria-label="${esc(alt)}" controls playsinline preload="metadata"></video>${caption}</figure>`;
            return `<figure class="img" data-anchor="${esc(count('f'))}"><img src="${esc(src)}" alt="${esc(alt)}"${lazy}>${caption}</figure>`;
        });
        return `<div class="figs">${items.join('')}</div>`;
    };

    // a row's cells; a | inside a code span or written as \| stays in its cell
    const cells = (row) => {
        const out = [''];
        const text = row.trim().replace(/^\|/, '').replace(/\|$/, '');
        for (let i = 0, ticks = 0; i < text.length; i++) {
            const c = text[i];
            if (c === '\\' && text[i + 1] === '|') out[out.length - 1] += text[++i];
            else if (c === '|' && !ticks) out.push('');
            else {
                if (c === '`') ticks = ticks ? 0 : 1;
                out[out.length - 1] += c;
            }
        }
        return out.map((cell) => cell.trim());
    };
    const table = (rows, attrs) => {
        stats.tables++;
        const ruled = rows.length > 1 && /^\|?\s*:?-{2,}/.test(rows[1].trim());
        const [head, body] = [cells(rows[0]), rows.slice(ruled ? 2 : 1).map(cells)];
        held('tables');
        held('rows', body.length);
        const caption = attrs && attrs.caption ? `<caption>${inline(attrs.caption)}</caption>` : '';
        const thead = head.map((c) => `<th scope="col">${inline(c)}</th>`).join('');
        const tbody = body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('');
        return `<div class="table-wrap" data-anchor="${esc(count('t'))}"><table>${caption}<thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table></div>`;
    };

    const parseList = (lines, i, attrs) => {
        const first = lines[i].match(LIST);
        const base = first[1].length;
        const ordered = /\d/.test(first[2]);
        const start = ordered ? parseInt(first[2], 10) : 1;
        const sameKind = (m) => m && m[1].length === base && /\d/.test(m[2]) === ordered;
        const items = [];
        while (i < lines.length) {
            const line = lines[i];
            if (!line.trim()) {
                // a blank line: the list goes on when an indented line or another item of the same list follows
                let j = i + 1;
                while (j < lines.length && !lines[j].trim()) j++;
                if (j >= lines.length) break;
                if (indentOf(lines[j]) > base && items.length) {
                    items.at(-1).rest.push('');
                    i = j;
                    continue;
                }
                if (sameKind(lines[j].match(LIST))) {
                    i = j;
                    continue;
                }
                break;
            }
            const m = line.match(LIST);
            if (sameKind(m)) {
                items.push({ text: m[3], rest: [], indent: base + m[2].length + 1 });
                i++;
                continue;
            }
            if (indentOf(line) > base && items.length) {
                items.at(-1).rest.push(line.slice(Math.min(indentOf(line), items.at(-1).indent)));
                i++;
                continue;
            }
            break;
        }
        held('items', items.length);
        const classes = (attrs && attrs.class) || [];
        const level = classes.includes('bugs') && classes.find((c) => /^p\d$/.test(c));
        const tag = ordered ? 'ol' : 'ul';
        const out = [
            `<${tag}${classes.length ? ` class="${esc(classes.join(' '))}"` : ''}${ordered && start !== 1 ? ` start="${start}"` : ''}>`
        ];
        for (const item of items) {
            let text = item.text;
            const m = text.match(/^\[\[([^\]]+)\]\]\s*/);
            const anchor = m && m[1];
            if (m) text = text.slice(m[0].length);
            const body = inline(text) + (item.rest.some((l) => l.trim()) ? parse(item.rest) : '');
            if (anchor) stats.items++;
            const attr = anchor ? ` class="item" id="${esc(anchor)}" data-anchor="${esc(anchor)}"` : '';
            if (level && anchor)
                out.push(
                    `<li${attr}><span class="sev">${level.toUpperCase()}</span><div class="bug-body">${body}</div></li>`
                );
            else out.push(`<li${attr}>${body}</li>`);
        }
        out.push(`</${tag}>`);
        return [out.join(''), i];
    };

    const startsBlock = (line) => {
        const s = line.trim();
        return HEAD.test(line) || LIST.test(line) || /^(```|\||:::)/.test(s) || ATTR.test(s) || IMG.test(s);
    };
    // a heading's anchor (its number, else its id) and inner HTML; ## and ### join the contents
    const heading = (level, raw, id) => {
        const m = raw.match(NUM);
        const num = m ? m[1].trim() : '';
        const rest = m ? raw.slice(m[0].length) : raw;
        const gap = num.endsWith('、') ? '' : ' ';
        const inner = (num ? `<span class="num">${esc(num)}</span>${gap}` : '') + inline(rest);
        let plain = rest
            .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
            .replace(/\*\*|`/g, '')
            .trim();
        if (level === 3) plain = plain.split(/[：（]/)[0].trim();
        const label = num ? num + gap + plain : plain;
        if (id) toc.push([level, id, label]);
        return [num.replace(/、$/, '') || id || '', inner];
    };
    const container = (classes, anchor, inner) => {
        const previous = state.anchor;
        if (anchor) state.anchor = anchor;
        const lead = classes.includes('lead');
        const entry = lead && [2, 'lead', anchor || '结论'];
        if (entry) toc.push(entry);
        const body = parse(inner);
        state.anchor = previous;
        const head = lead ? `<h2 id="lead" class="lead-title">${esc(anchor || '结论')}</h2>` : '';
        const html = `<div class="${esc(classes.join(' '))}"${anchor ? ` data-anchor="${esc(anchor)}"` : ''}>${head}${body}</div>`;
        if (!lead || state.lead) return html;
        // the first lead goes above the contents, and its entry to the top of them
        toc.splice(toc.indexOf(entry), 1);
        toc.unshift(entry);
        state.lead = html;
        return '';
    };
    // A fold: <details>, closed until the reader opens it. Its line says what is inside and counts it, so the reader can
    // tell whether it is worth opening without opening it.
    const fold = (label, inner) => {
        const anchor = count('d');
        const box = { label: label || '细节' };
        state.folds.push(box);
        const body = parse(inner);
        state.folds.pop();
        stats.folds++;
        if (!state.folds.length) stats.foldedChars += textLength(body);
        const parts = [
            box.code && `代码 ${box.code} 段 ${box.lines} 行`,
            box.tables && `表 ${box.tables} 张 ${box.rows} 行`,
            box.items && `列表 ${box.items} 条`,
            box.paras && `文字 ${box.paras} 段`,
            box.images && `图 ${box.images} 张`
        ].filter(Boolean);
        const meta = parts.length ? `<span class="fold-meta">${parts.join(' · ')}</span>` : '';
        const line = `<summary><span class="fold-label">${inline(box.label)}</span>${meta}</summary>`;
        return `<details class="fold" data-anchor="${esc(anchor)}">${line}<div class="fold-body">${body}</div></details>`;
    };
    // the line that closes the ::: container opened at line i, past the containers nested in it and past fenced code
    // (which may quote ::: lines); lines.length when nothing closes it
    const closing = (lines, i) => {
        let [depth, fence] = [1, ''];
        for (let j = i + 1; j < lines.length; j++) {
            const s = lines[j].trim();
            if (fence) {
                if (/^`+$/.test(s) && s.length >= fence.length) fence = '';
            } else if (s.startsWith('```')) fence = s.match(/^`+/)[0];
            else if (s === ':::') {
                if (!--depth) return j;
            } else if (s.startsWith(':::')) depth++;
        }
        return lines.length;
    };

    function parse(lines, top = false) {
        const out = [];
        let attrs = null;
        let [openSec, openSub] = [false, false];
        for (let i = 0; i < lines.length; ) {
            const line = lines[i];
            const s = line.trim();
            if (!s) {
                i++;
                continue;
            }
            const am = s.match(ATTR);
            if (am) {
                attrs = parseAttrs(am[1]);
                i++;
                continue;
            }
            if (s.startsWith('```')) {
                // a fence closes only on a line of backticks at least as long as the opening one (CommonMark), so
                // a block can quote ``` lines by opening with four or more backticks
                const fence = s.match(/^`+/)[0];
                const closes = (line) => /^`+$/.test(line.trim()) && line.trim().length >= fence.length;
                let j = i + 1;
                const body = [];
                while (j < lines.length && !closes(lines[j])) body.push(lines[j++]);
                out.push(codeBlock(s.slice(fence.length).trim(), body));
                [i, attrs] = [j + 1, null];
                continue;
            }
            if (s.startsWith(':::') && s !== ':::') {
                const spec = s.slice(3);
                const bar = spec.includes('|') ? spec.indexOf('|') : spec.length;
                const j = closing(lines, i);
                if (j === lines.length) warnings.push(`nothing closes the container "${s}"; it runs to the end`);
                const [inner, after] = [lines.slice(i + 1, j), spec.slice(bar + 1).trim()];
                const classes = spec.slice(0, bar).trim().split(/\s+/).filter(Boolean);
                out.push(classes.includes('fold') ? fold(after, inner) : container(classes, after, inner));
                i = j + 1;
                continue;
            }
            if (s === ':::') {
                // a closing line with nothing open (as a paragraph it would never be passed)
                warnings.push('a ::: line closes nothing; left out');
                i++;
                continue;
            }
            const hm = line.match(HEAD);
            if (hm) {
                const level = hm[1].length;
                const id = hm[3] || (level <= 3 ? makeId() : '');
                const [anchor, inner] = heading(level, hm[2], id);
                if (top && level === 2) {
                    if (openSub) out.push('</section>');
                    if (openSec) out.push('</section>');
                    out.push(`<section class="sec" id="${esc(id)}" data-anchor="${esc(anchor)}"><h2>${inner}</h2>`);
                    [openSec, openSub, state.anchor] = [true, false, anchor];
                    stats.sections++;
                } else if (top && level === 3) {
                    if (openSub) out.push('</section>');
                    out.push(`<section class="sub" id="${esc(id)}" data-anchor="${esc(anchor)}"><h3>${inner}</h3>`);
                    [openSub, state.anchor] = [true, anchor];
                    stats.subsections++;
                } else out.push(`<h${level}${id ? ` id="${esc(id)}"` : ''}>${inner}</h${level}>`);
                i++;
                continue;
            }
            if (IMG.test(s)) {
                let j = i;
                const run = [];
                while (j < lines.length && IMG.test(lines[j].trim())) run.push(lines[j++]);
                out.push(figures(run));
                [i, attrs] = [j, null];
                continue;
            }
            if (s.startsWith('|')) {
                let j = i;
                const rows = [];
                while (j < lines.length && lines[j].trim().startsWith('|')) rows.push(lines[j++]);
                out.push(table(rows, attrs));
                [i, attrs] = [j, null];
                continue;
            }
            if (LIST.test(line)) {
                const [block, next] = parseList(lines, i, attrs);
                out.push(block);
                [i, attrs] = [next, null];
                continue;
            }
            let j = i;
            const para = [];
            while (j < lines.length && lines[j].trim() && !startsBlock(lines[j])) para.push(lines[j++].trim());
            out.push(`<p>${inline(joinLines(para))}</p>`);
            held('paras');
            i = j;
        }
        if (openSub) out.push('</section>');
        if (openSec) out.push('</section>');
        return out.join('');
    }

    const body = parse(lines, true);
    // what shows before anything is opened: the summary and the body, less what the folds hold
    stats.visibleChars = textLength((state.lead || '') + body) - stats.foldedChars;
    return { title, toc: tocHtml(toc), entries: toc.length, lead: state.lead || '', body, stats, warnings, files, beside };
}

// the contents: ## entries, each with its ### entries nested
function tocHtml(toc) {
    const out = ['<ol>'];
    let [inChild, started] = [false, false];
    for (const [level, id, label] of toc) {
        const a = `<a href="#${esc(id)}">${esc(label)}</a>`;
        if (level === 2) {
            if (inChild) out.push('</ol>');
            if (started) out.push('</li>');
            out.push(`<li>${a}`);
            [inChild, started] = [false, true];
        } else {
            if (!inChild) out.push('<ol>');
            out.push(`<li>${a}</li>`);
            inChild = true;
        }
    }
    if (inChild) out.push('</ol>');
    if (started) out.push('</li>');
    out.push('</ol>');
    return out.join('');
}

/**
 * The finished page: `markdown` rendered into `template`, with the annotation layer inlined; `attach` lists the
 * report's own pages as [{ as: 'comps/a.html', html }], returned as `pages` ready to publish beside it.
 */
export function buildReport(markdown, { title, source = '', template, repoUrl, baseDir, media, attach = [] } = {}) {
    const report = renderReport(markdown, { repoUrl, baseDir, media });
    const shell = template ?? fs.readFileSync(path.join(here, 'report-template.html'), 'utf8');
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
        .map((n) => String(n).padStart(2, '0'))
        .join('-');
    const values = {
        title: esc(title || report.title || 'Report'),
        source: esc(source),
        date,
        toc: report.toc,
        // a template without {lead} still shows the summary, at the top of the body
        lead: report.lead,
        body: shell.includes('{lead}') ? report.body : report.lead + report.body
    };
    // one pass, so text inside the report that looks like a placeholder stays as written
    const page = shell.replace(/\{(title|source|date|toc|lead|body)\}/g, (_, key) => values[key]);
    // every page of the report names it by this title: on claude.ai the report's own <title> follows the artifact's
    // name, which may differ, so the layer is told it rather than reading it from the page
    const named = unesc(values.title);
    const pages = attachPages(attach, { report, source, title: named });
    return { html: inlineAnnotate(page, { source, title: named }), report, pages };
}

// what a page published beside the report needs to stand on its own
const PAGE_NEEDS = [
    [/^\s*<!doctype html/i, '<!doctype html>'],
    [/<meta[^>]+charset/i, 'charset meta'],
    [/<meta[^>]+name=["']?viewport/i, 'viewport meta']
];

// The report's own pages: each gets the layer as one of them (same source and title, its path and link label, the
// way home), and what would break it is a warning.
function attachPages(attach, { report, source, title }) {
    const given = new Set();
    const pages = attach.map(({ as, html }) => {
        const at = as.replace(/\\/g, '/').replace(/^\.?\//, '');
        given.add(at);
        if (!report.files.has(at)) report.warnings.push(`--attach ${at}: nothing in the report links to ./${at}`);
        for (const [need, what] of PAGE_NEEDS)
            if (!need.test(html)) report.warnings.push(`--attach ${at}: the page has no ${what}`);
        const home = path.posix.relative(path.posix.dirname(at), 'index.html');
        const pageName = report.files.get(at) || path.posix.basename(at).replace(/\.html?$/i, '');
        return { as: at, html: inlineAnnotate(html, { source, page: at, pageName, home, title }) };
    });
    for (const file of report.files.keys())
        if (/\.html?$/i.test(file) && !given.has(file))
            report.warnings.push(
                `./${file} is linked but not given with --attach: it would open without the report's notes or a way back`
            );
    return pages;
}

const real = (file) => fs.realpathSync(path.resolve(file));
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
    const [files, options] = [[], {}];
    const flags = { '--title': 'title', '--source': 'source', '--template': 'template', '--repo-url': 'repoUrl', '--media': 'media' };
    const attach = [];
    for (let i = 2; i < process.argv.length; i++) {
        const arg = process.argv[i];
        if (arg === '--attach' && i + 1 < process.argv.length) {
            const [as, ...rest] = process.argv[++i].split('=');
            attach.push({ as, file: rest.join('=') });
        } else if (flags[arg] && i + 1 < process.argv.length) options[flags[arg]] = process.argv[++i];
        else files.push(arg);
    }
    if (files.length !== 2) {
        process.stderr.write(
            'usage: node build-report.mjs <src.md> <out.html> --title "…" --source "<repo path>" [--template <file>] [--repo-url <base>] [--attach <path>=<file> …] [--media <folder name>]\n'
        );
        process.exit(1);
    }
    if (options.template) options.template = fs.readFileSync(options.template, 'utf8');
    options.baseDir = path.dirname(path.resolve(files[0]));
    options.attach = attach.map(({ as, file }) => ({ as, html: fs.readFileSync(file, 'utf8') }));
    const { html, report, pages } = buildReport(fs.readFileSync(files[0], 'utf8'), options);
    // the pages' way home is index.html, the name the artifact serves its page under
    if (pages.length && path.basename(files[1]) !== 'index.html')
        report.warnings.push(
            `the report is written as ${path.basename(files[1])}; with --attach name it index.html, which the pages link back to`
        );
    for (const warning of report.warnings) process.stderr.write(`warning: ${warning}\n`);
    // an artifact page holds at most 16 MB; past a few MB of pictures it is slow on a phone anyway
    if (report.stats.imageBytes > 8e6)
        process.stderr.write(`warning: ${(report.stats.imageBytes / 1e6).toFixed(1)} MB of images; use smaller JPEGs\n`);
    fs.mkdirSync(path.dirname(path.resolve(files[1])), { recursive: true });
    fs.writeFileSync(files[1], html);
    for (const p of pages) {
        const to = path.join(path.dirname(path.resolve(files[1])), p.as);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, p.html);
    }
    for (const [as, file] of report.beside) {
        const to = path.join(path.dirname(path.resolve(files[1])), options.media, as);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        if (fs.existsSync(file)) fs.copyFileSync(file, to);
        else if (fs.existsSync(to)) fs.unlinkSync(to); // not the one from last time either
    }
    const summary = { page: path.resolve(files[1]), bytes: Buffer.byteLength(html), contents: report.entries };
    if (pages.length) summary.attached = pages.map((p) => p.as);
    process.stdout.write(`${JSON.stringify({ ...summary, ...report.stats })}\n`);
}
