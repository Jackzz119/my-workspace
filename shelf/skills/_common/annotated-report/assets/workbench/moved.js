// moved.js — all that is left at a report's old address, <id>.localhost. What was written there is in this browser, under
// this address, and only a page from here can read it: it hands the notes to the workbench, which asks its reader first.
const home = 'http://localhost:__PORT__';
const list = [];
const drafts = {}; // typed there and never saved, on the same place under two titles as well
const add = (all) => {
    for (const [key, d] of Object.entries(all || {})) {
        let to = key;
        for (let i = 2; to in drafts && drafts[to]?.text !== d?.text; i++) to = `${key}~${i}`;
        drafts[to] = d;
    }
};
for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key.startsWith('annotate2:') || /:(probe|gone|del)$/.test(key)) continue;
    if (/:drafts$/.test(key)) { try { add(JSON.parse(localStorage.getItem(key))); } catch { /* not drafts */ } continue; }
    try { list.push(...JSON.parse(localStorage.getItem(key))); } catch { /* not a list of notes */ }
}
const to = window.top === window ? null : parent;
if (to) to.postMessage({ what: 'notes-brought', list, drafts }, home);
else if (!list.length && !Object.keys(drafts).length) location.replace(`${home}/#/play/__ID__`);
else {
    const a = Object.assign(document.createElement('a'), { href: `${home}/#/play/__ID__`, textContent: '打开并带过去' });
    document.body.append(`这份报告挪到工作台里了。你以前在这里${[list.length && `写过 ${list.length} 条批注`, Object.keys(drafts).length && `有 ${Object.keys(drafts).length} 段没写完的留言`].filter(Boolean).join('，')}。`, a);
    a.onclick = (e) => {
        e.preventDefault();
        const w = window.open(a.href);
        addEventListener('message', (m) => m.source === w && m.origin === home && m.data === 'workbench-wants-notes' && w.postMessage({ what: 'notes-brought', list, drafts }, home));
    };
}
