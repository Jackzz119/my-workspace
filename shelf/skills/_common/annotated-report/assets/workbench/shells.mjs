// shells.mjs — which version of the workbench a project runs. A version is the files of one copy of this folder, named by
// what is in them. `shell` in workbench.json holds a project to one; its files are kept with the project's library, so the
// skill may change underneath and nothing the project runs does. Moving to another is `wb upgrade`, and nothing else.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const OUTER = ['annotate.js', 'inline.mjs', 'build-report.mjs', 'report-template.html'];
const list = (assets) => [...OUTER, ...fs.readdirSync(path.join(assets, 'workbench'), { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => `workbench/${e.name}`).sort()].filter((f) => fs.existsSync(path.join(assets, f)));
// line ends do not count: git may hand out the same files with other ones on Windows
export const shellId = (assets) => {
    const sum = crypto.createHash('sha256');
    for (const f of list(assets)) sum.update(`${f}\0`).update(fs.readFileSync(path.join(assets, f), 'latin1').replace(/\r\n/g, '\n'), 'latin1').update('\0');
    return sum.digest('hex').slice(0, 12);
};
export const shellsIn = (library) => path.join(library, 'shells');
export const shellDir = (library, id) => path.join(shellsIn(library), id);
export const keptShells = (library) => (fs.existsSync(shellsIn(library)) ? fs.readdirSync(shellsIn(library)).filter((d) => /^[0-9a-f]{12}$/.test(d)) : []);
// Put a copy of this version beside the project's library. Built next to its place and moved in, so half a copy is never used.
export function keepShell(library, assets) {
    const id = shellId(assets);
    const to = shellDir(library, id);
    if (fs.existsSync(to) && shellId(to) === id) return id;
    const temp = `${to}.${process.pid}.tmp`;
    fs.rmSync(temp, { recursive: true, force: true });
    for (const f of list(assets)) {
        fs.mkdirSync(path.dirname(path.join(temp, f)), { recursive: true });
        fs.copyFileSync(path.join(assets, f), path.join(temp, f));
    }
    fs.rmSync(to, { recursive: true, force: true });
    fs.renameSync(temp, to);
    return id;
}
