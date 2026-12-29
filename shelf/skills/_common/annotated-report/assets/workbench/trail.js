// trail.js — the way back. From the overview into a report, from a report to the notes of a meeting: each step in leaves
// what the page was called and where it stood, for this tab only, and one button goes one step back to exactly there.
// Going back with the browser's own button counts as the same step.
import { h } from './text.js';

const KEY = 'workbench-trail';
const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { return []; } };
const write = (list) => { try { sessionStorage.setItem(KEY, JSON.stringify(list.slice(-8))); } catch {} };
// step: { name, key, url, … }; `key` says which page it is, whatever else its address carries
export const leave = (step) => write([...read().filter((s) => s.key !== step.key), step]);
export const forget = () => write([]);
// on arriving somewhere: what was left here, when this is where the last step came from
export function arrive(key) {
    const list = read();
    if (list.at(-1)?.key !== key) return null;
    write(list.slice(0, -1));
    return list.at(-1);
}
let button;
export function showBack(hidden) {
    button?.remove();
    const last = read().at(-1);
    if (!last || hidden) return;
    button = h('a', { class: 'homeward', href: last.url, 'data-annotate-ui': '' }, `回到${last.name}`);
    document.body.append(button);
}
