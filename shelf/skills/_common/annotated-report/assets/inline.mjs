// inline.mjs — inlines the annotation layer (annotate.js) into an HTML page as one <script data-annotate> tag, before
// </body> when the page has one, else at the end. Idempotent: a copy inlined earlier is replaced, not duplicated.
//   import { inlineAnnotate } from '<skill dir>/assets/inline.mjs';  html = inlineAnnotate(html, { source: 'docs/report.md' });
//   node <skill dir>/assets/inline.mjs <in.html> <out.html> [--source <text>] [--label <text>]
//        [--page <path> --page-name <text> --home <url> --title <report title>]
// A page published as one of a report's files (a clickable draft) gets the report's source and title, its own path
// in the artifact (page), a name for the list (page-name) and the way back to the report (home, relative to it):
// its notes then go with the report's, and it carries a 回到报告 link.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// a script tag carrying the bare data-annotate attribute (not data-annotate-ui), through its closing tag
const INLINED = /<script\b[^>]*\sdata-annotate(?=[\s=>])[^>]*>[\s\S]*?<\/script\s*>\n?/gi;
const attribute = (value) =>
    String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The layer as it goes into pages: whole-line comments and indentation dropped (annotate.js keeps its multi-line
// strings free of both), and `</script` written as `<\/script`, which means the same to JavaScript but cannot end
// the tag early.
export function layerCode() {
    return fs
        .readFileSync(path.join(here, 'annotate.js'), 'utf8')
        .split('\n')
        .filter((line) => !/^\s*\/\//.test(line))
        .map((line) => line.trim())
        .join('\n')
        .replace(/<\/(script)/gi, '<\\/$1');
}

// `source` is the page's source file in the repo (the copied list names it); `label` renames the 批注 button;
// page, pageName, home and title make it one of a report's pages (above).
export function inlineAnnotate(html, { source, label, page, pageName, home, title } = {}) {
    const named = { 'data-source': source, 'data-label': label, 'data-page': page, 'data-page-name': pageName };
    const attrs = Object.entries({ ...named, 'data-home': home, 'data-title': title })
        .filter(([, value]) => value != null && value !== '')
        .map(([name, value]) => ` ${name}="${attribute(value)}"`)
        .join('');
    const tag = `<script data-annotate${attrs}>\n${layerCode().trim()}\n</script>\n`;
    const doc = html.replace(INLINED, '');
    const end = doc.toLowerCase().lastIndexOf('</body');
    return end < 0 ? `${doc.trimEnd()}\n${tag}` : doc.slice(0, end) + tag + doc.slice(end);
}

// A comment as a browser reads it: `<!-->` and `<!--->` are whole ones, and `--!>` ends one too.
const COMMENT = '<!--(?:-?>|[\\s\\S]*?(?:--!?>|$))';
// one attribute, its name and its value; a quote in the middle of a value must not hide where the tag ends
const ATTRIBUTE = /[\t\n\f\r /]*(=?[^\t\n\f\r />=]*)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r >]*)))?/y;
// what is in these is text for the browser, up to their own end tag
const TEXT = /^(?:script|style|textarea|title|xmp|iframe|noembed|noframes|noscript)$/;
const endOfText = (html, from, name) => {
    const at = html.slice(from).search(new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'i'));
    return at < 0 ? -1 : from + at;
};
// a script in a drawing is read like any other tag there
const endOfDrawn = (html, from) => {
    const mark = new RegExp(`${COMMENT}|<!\\[CDATA\\[[\\s\\S]*?\\]\\]>|(</script)(?=[\\t\\n\\f\\r />])`, 'gi');
    mark.lastIndex = from;
    for (let m; (m = mark.exec(html)); ) if (m[1]) return m.index;
    return -1;
};
// a script that opens a comment, and in it another script, goes on past the end tag of that one
const endOfScript = (html, from) => {
    const mark = /<!--|-->|<(\/?)script(?=[\t\n\f\r />])/gi;
    mark.lastIndex = from;
    let deep = 0; // 1: in a comment, 2: in a script in it
    for (let m; (m = mark.exec(html)); ) {
        if (m[0] === '-->') deep = 0;
        else if (m[0] === '<!--') (deep ||= 1), (mark.lastIndex -= 2); // `<!-->` ends at once
        else if (m[1] && deep < 2) return m.index;
        else if (deep) deep = m[1] ? 1 : 2;
    }
    return -1;
};
// Inside a drawing (<svg>, <math>) the rules are others: `<title/>` is closed by itself there and nowhere else, and what is in
// a <style> or a <title> is tags again. HTML starts anew in some of its boxes, and one of these tags ends the drawing.
const BOXES = { svg: /^(?:foreignobject|desc|title)$/, math: /^m(?:i|o|n|s|text)$/ };
const ENDS = /^(?:b|big|blockquote|body|br|center|code|dd|div|dl|dt|em|embed|h[1-6]|head|hr|i|img|li|listing|menu|meta|nobr|ol|p|pre|ruby|s|small|span|strong|strike|sub|sup|table|tt|u|ul|var)$/;
// Every script a browser would run or skip in this page, read tag by tag as a browser does: { attrs, from, to } with the
// place of its words. The same words in a comment, in an attribute or in a box of text are none.
export function scriptsOf(html) {
    const out = [];
    const open = new RegExp(`${COMMENT}|<(/?)([a-z][^\\t\\n\\f\\r />]*)|<[!?/][^>]*>`, 'gi');
    const within = []; // what we are in that changes the rules, the innermost last: { name, as: 'svg', 'math' or 'html' }
    let text = false;
    const as = () => within.at(-1)?.as || 'html';
    for (let m; (m = open.exec(html)); ) {
        if (!m[2]) {
            const cdata = as() !== 'html' && m[0].startsWith('<![CDATA[') ? html.indexOf(']]>', m.index) : -1;
            if (cdata >= 0) open.lastIndex = cdata + 3;
            continue;
        }
        const [end, name, attrs] = [m[1], m[2].toLowerCase(), {}];
        let bare;
        ATTRIBUTE.lastIndex = open.lastIndex;
        while (ATTRIBUTE.lastIndex < html.length && html[ATTRIBUTE.lastIndex] !== '>') {
            const [all, key, ...value] = ATTRIBUTE.exec(html);
            if (!all) break;
            bare = value[2] !== undefined && ATTRIBUTE.lastIndex; // here ends a value without quotes: a slash is part of it
            if (key && !(key.toLowerCase() in attrs)) attrs[key.toLowerCase()] = value.find((v) => v !== undefined) ?? '';
        }
        if (html[ATTRIBUTE.lastIndex] !== '>') break; // a tag that never ends is not there
        const from = (open.lastIndex = ATTRIBUTE.lastIndex + 1);
        const drawn = as() !== 'html';
        if (drawn && (end ? /^(?:br|p)$/.test(name) : ENDS.test(name) || (name === 'font' && ['color', 'face', 'size'].some((x) => x in attrs)))) while (as() !== 'html') within.pop();
        const now = as();
        if (end) {
            if (text && !(text = false)) continue; // the end of a box of text, which was none of these
            const at = within.findLastIndex((x) => x.name === name || x.name === 'template');
            if (at >= 0 && within[at].name === name) within.length = at;
            continue;
        }
        const closed = (now !== 'html' || name === 'svg' || name === 'math') && html[from - 2] === '/' && bare !== from - 1;
        if (!closed) {
            if (now === 'html' ? name === 'svg' || name === 'math' : name === now) within.push({ name, as: name });
            else if (now === 'html' && name === 'template') within.push({ name, as: 'html' });
            else if (BOXES[now]?.test(name) || (now === 'math' && name === 'annotation-xml' && /^(?:text\/html|application\/xhtml\+xml)$/i.test(attrs.encoding))) within.push({ name, as: 'html' });
            else if (now === 'math' && name === 'annotation-xml') within.push({ name, as: 'math' });
            else if (now === 'math' && name === 'svg' && within.at(-1).name === 'annotation-xml') within.push({ name, as: 'svg' });
        }
        if (closed || (now === 'html' ? !TEXT.test(name) : name !== 'script')) { if (now === 'html' && name === 'plaintext') break; continue; }
        const to = now !== 'html' ? endOfDrawn(html, from) : name === 'script' ? endOfScript(html, from) : endOfText(html, from, name);
        if (to < 0) break; // never closed: text to the end
        if (name === 'script') out.push({ attrs, from, to, inert: now === 'math' || within.some((x) => x.name === 'template') }); // there nothing runs
        [open.lastIndex, text] = now === 'html' ? [to, true] : [from, false];
    }
    return out;
}
// Where a page begins, after its doctype: what is put before that turns the page into one of the old kind, laid out
// differently. Read one piece after another and never back: whatever is not a comment before the doctype is the page already.
const LEAD = new RegExp(`\\s+|${COMMENT}|<\\?[^>]*>`, 'y');
export function topOf(html) {
    LEAD.lastIndex = 0;
    let at = 0;
    while (LEAD.test(html)) at = LEAD.lastIndex;
    const doctype = /<!doctype[^>]*>/iy;
    doctype.lastIndex = at;
    return doctype.test(html) ? doctype.lastIndex : 0;
}
// Every <template> tag written with a shadow root loses that word, and nothing else in the page is touched.
export function plainTemplates(html) {
    let [out, at] = ['', 0];
    for (const m of html.matchAll(/<template(?=[\t\n\f\r />])/gi)) {
        ATTRIBUTE.lastIndex = m.index + m[0].length;
        while (ATTRIBUTE.lastIndex < html.length && html[ATTRIBUTE.lastIndex] !== '>') {
            const from = ATTRIBUTE.lastIndex;
            const [all, name] = ATTRIBUTE.exec(html);
            if (!all) break;
            if (name.toLowerCase() !== 'shadowrootmode') continue;
            const start = from + all.indexOf(name);
            out += html.slice(at, start) + 'data-shadow';
            at = start + name.length;
        }
    }
    return out + html.slice(at);
}
// A report keeps the layer it was made with, and one from before cannot keep a word where the page around it does the
// keeping (the workbench). `withLayer` gives the page with today's layer in its place, under the same settings; what is
// on disk stays. `ours`: there was one of ours. `left`: there is a layer in it that is not ours to replace, and what is
// written on that page is not kept. `as` ({ source, title }) goes in place of what the layer's tag says.
// One marked as a layer is taken out. One that only looks like it, in all it needs to be one, is left as it is: a report's
// own script may speak of the layer, and none of its words are touched on a guess.
const RUNS = ({ attrs, inert }) => !inert && attrs.src === undefined && /^(?:|module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i.test((attrs.type ?? '').trim());
const OURS = (code) => /^\s*(?:\/\/[^\n]*\n\s*)*\(\(\) => \{\s*'use strict';\s*if \(window\.__annotate\) return;/.test(code) && /\}\)\(\);\s*$/.test(code);
const LIKE = (code) => /window\.__annotate\s*=(?!=)/.test(code) && /localStorage/.test(code) && /annotate\d*:\$\{/.test(code);
const retold = (text, { source, title }) => {
    const at = text.toLowerCase().lastIndexOf('<script');
    const tag = text.slice(at, -1).replace(/\sdata-(?:source|title)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `${text.slice(0, at)}${tag} data-source="${attribute(source)}" data-title="${attribute(title)}">`;
};
export function withLayer(html, as) {
    const scripts = scriptsOf(html).map((x) => ({ ...x, code: html.slice(x.from, x.to) }));
    const ours = scripts.filter((x) => RUNS(x) && OURS(x.code));
    // one that would have come from a file is not there either: nothing outside the page is fetched
    const named = scripts.filter((x) => !ours.includes(x) && !x.inert && 'data-annotate' in x.attrs && (RUNS(x) || x.attrs.src !== undefined));
    const code = ours.length ? layerCode().trim() : '';
    let [out, at] = ['', 0];
    for (const x of scripts) {
        if (!ours.includes(x) && !named.includes(x)) continue;
        const before = html.slice(at, x.from);
        out += ours.includes(x) ? `${as ? retold(before, as) : before}\n${code}\n` : before;
        at = x.to;
    }
    return { html: out + html.slice(at), ours: ours.length > 0, left: !ours.length && (named.length > 0 || scripts.some((x) => RUNS(x) && LIKE(x.code))) };
}

// Run as a command, also through a symlinked skills folder: Node loads this module from its real path, while
// argv[1] keeps the link's path, so both sides are compared resolved.
const real = (file) => fs.realpathSync(path.resolve(file));
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
    const [files, options] = [[], {}];
    for (let i = 2; i < process.argv.length; i++) {
        const arg = process.argv[i];
        const name = { '--page-name': 'pageName' }[arg] || arg.slice(2);
        if (/^--(source|label|page|page-name|home|title)$/.test(arg) && i + 1 < process.argv.length)
            options[name] = process.argv[++i];
        else files.push(arg);
    }
    if (files.length !== 2) {
        process.stderr.write(
            'usage: node inline.mjs <in.html> <out.html> [--source <text>] [--label <text>] [--page <path> --page-name <text> --home <url> --title <text>]\n'
        );
        process.exit(1);
    }
    fs.writeFileSync(files[1], inlineAnnotate(fs.readFileSync(files[0], 'utf8'), options));
    process.stdout.write(`${files[1]}\n`);
}
