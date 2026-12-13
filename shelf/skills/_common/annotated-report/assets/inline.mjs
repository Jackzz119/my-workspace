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
