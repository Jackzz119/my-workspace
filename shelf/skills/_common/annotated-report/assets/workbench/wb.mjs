#!/usr/bin/env node
// wb.mjs — the workbench's one command. It finds the project, then hands over to the version that project is held to
// (shells.mjs), or to the one beside it. `node wb.mjs help` lists what it does; commands.mjs does it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homeOf } from './lib.mjs';
import { keepShell, shellDir, shellId } from './shells.mjs';

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [command = 'help'] = process.argv.slice(2);
// about versions, or before there is a project: always the version that was called
const OWN = new Set(['help', '--help', 'init', 'version', 'pin', 'upgrade']);
// what is the reader's, or read for the reader, is in one place for all of a project's worktrees; a card belongs to its branch
const LOCAL = new Set(['card', 'add', 'known', 'hand', 'verdict', 'demo', 'keep', 'size', 'who', 'check', 'rows', 'archive', 'home']);

const stop = (text) => {
    console.error(text);
    process.exit(1);
};
const near = () => {
    const i = process.argv.indexOf('--data');
    if (i > 0) return process.argv[i + 1];
    for (let dir = process.cwd(); ; dir = path.dirname(dir)) {
        for (const p of ['ai/workbench', 'AI/workbench']) if (fs.existsSync(path.join(dir, p, 'workbench.json'))) return path.join(dir, p);
        if (dir === path.dirname(dir)) return null;
    }
};
const target = () => {
    const here = OWN.has(command) ? null : near();
    if (!here || !fs.existsSync(path.join(here, 'workbench.json'))) return ASSETS; // the command says itself what is missing
    const root = LOCAL.has(command) ? path.resolve(here) : homeOf(path.resolve(here)) || path.resolve(here);
    const config = JSON.parse(fs.readFileSync(path.join(root, 'workbench.json'), 'utf8'));
    const library = path.resolve(root, config.project || '../..', config.library || 'library');
    const own = shellId(ASSETS);
    if (process.env.WB_HELD === own) return ASSETS; // handed over to already
    // an open workbench runs on a copy always, so that the skill can be changed while it is open
    const copied = () => ((process.env.WB_SKILL ||= ASSETS), shellDir(library, keepShell(library, ASSETS)));
    if (config.shell) {
        if (own === config.shell) return command === 'serve' ? copied() : ASSETS;
        const kept = shellDir(library, config.shell);
        if (!fs.existsSync(kept)) stop(`这个项目固定用底座 ${config.shell}，这台电脑上没有这一版（应该在 ${kept}）。什么也没做。\n从有它的电脑把这个文件夹拷过来；或者用户同意换成技能里现在这一版，跑 wb upgrade`);
        if (shellId(kept) !== config.shell) stop(`底座 ${config.shell} 的文件被改过，不敢用：${kept}。什么也没做。\n从别处重新拷一份；或者用户同意换成技能里现在这一版，跑 wb upgrade`);
        return kept;
    }
    return command === 'serve' ? copied() : ASSETS;
};
let to;
try {
    to = target();
} catch (err) {
    stop(err.message);
}
if (to === ASSETS) await import('./commands.mjs');
else {
    const file = path.join(to, 'workbench', 'wb.mjs');
    process.argv[1] = file;
    process.env.WB_HELD = path.basename(to);
    await import(pathToFileURL(file));
}
