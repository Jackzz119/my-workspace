// shape.mjs — workbench.json is typed by hand, and nearly everything the page shows is read through it. Here each setting is
// put into the shape the rest reads it in, so that one written wrong costs that one and nothing else: a single thing where a
// list belongs is a list of one; what cannot be made to fit is left out, and said. What is not named here goes through as it is.
// What each setting means is in workbench-setup.md「配置」. A `!` after a name: without it the entry is no use.
const text = 'text';
const number = 'number';
const PERSON = {
    'who!': text, session: text, job: text, place: text, folder: text, doing: text, state: text, title: text, boss: text, by: {}, said: { text }, note: { text }, failed: [text], runs: [text],
    items: [{ 'title!': text, state: text, note: text }], jobs: [{ title: text, state: text, note: text, session: text, job: text }]
};
// A build that is kept is opened as `<its folder>.localhost`. Anything else than a plain name in front of that would lead to
// another place on this machine: it is not used, and a build that goes by no other name is shown and not opened.
const NAME = /^[a-z0-9-]+$/i;
const folder = (v, at, wrong) => (blank(v) ? undefined : NAME.test(v) ? String(v) : void wrong.push(`${at} 要是素材库 demos 下一个文件夹的名字，只有字母、数字、连字符，现在是 ${brief(v)}，没用上`));
const BUILD = { 'id!': text, name: text, about: text, group: text, url: text, making: text, query: text, from: folder, panelFrom: folder, repo: text };
const build = (v, at, wrong) => {
    const d = fit(v, BUILD, at, wrong);
    if (!d || d.url || d.making || NAME.test(d.from || d.id)) return d;
    wrong.push(`${at}的 id 只能有字母、数字、连字符，现在是 ${brief(d.id)}，这一版打不开`);
    return { ...d, making: '编号写错了' };
};
const SETTINGS = {
    title: text, about: text, project: text, library: text, preset: text, shell: text, port: number, limitMB: number, freeGB: number, everySeconds: number, quickSeconds: number, recent: number, reportImagesMB: number,
    pages: [text], states: [{ 'id!': text, name: text, tone: text }],
    repos: [{ name: text, 'path!': text, branch: text, take: number, product: [text] }],
    work: { command: text, people: [PERSON], names: { '*': [text] } },
    lines: { registers: [text], shared: { name: text, places: [text] }, drafts: { own: text, take: number, films: number, most: number }, nocard: [text] },
    crew: { read: [{ 'path!': text, folders: text, id: text, 'line!': text, 'model!': text, effort: text, at: text, title: [text], self: text, about: [text], job: text, depth: number }], names: { '*': text }, models: { '*': text }, efforts: [text], minutes: number },
    pictures: [{ name: text, 'path!': text, book: text, depth: number }],
    rounds: [{ 'id!': text, of: text, name: text, about: text, 'file!': text, repo: text, staleHours: number, holds: [text], tables: [{ 'file!': text, 'heading!': text, 'columns!': {} }], verdicts: [{ name: text, when: text, 'doc!': text, checks: [text] }] }],
    tracks: [{ 'name!': text, about: text, 'file!': text, 'heading!': text, 'parts!': [text], repo: text, staleHours: number }],
    demos: [build],
    panel: { query: text, mark: text, about: text },
    parts: [{ 'id!': text, 'file!': text, at: text, when: text, command: text }],
    overview: { sources: [{ 'id!': text, name: text, 'command!': text, seconds: number }] },
    made: (v, ...more) => (typeof v === 'boolean' ? v : fit(v, { ways: [text] }, ...more))
};

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v === null || (typeof v === 'string' && !v.trim());
const brief = (v) => ((s) => (s.length > 40 ? `${s.slice(0, 38)}…` : s))(JSON.stringify(v));
const after = (at) => (/项$/.test(at) ? '' : ' ');

function fit(value, shape, at, wrong) {
    const no = (want) => void wrong.push(`${at}${after(at)}要${want}，现在是 ${brief(value)}，没用上`);
    if (value === undefined || value === null) return undefined; // nothing was written there
    if (typeof shape === 'function') return shape(value, at, wrong);
    if (shape === text) return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : no('是一段文字');
    if (shape === number) return Number.isFinite(typeof value === 'string' && value.trim() ? +value : value) ? +value : no('是一个数');
    if (Array.isArray(shape)) {
        const list = [].concat(value);
        const good = list.map((v, i) => (blank(v) ? void wrong.push(`${at} 第 ${i + 1} 项是空的，没用上`) : fit(v, shape[0], `${at} 第 ${i + 1} 项`, wrong))).filter((v) => v !== undefined);
        return good.length || !list.length ? good : undefined; // a list of which nothing is left is one that was not written
    }
    if (!isMap(value)) return no('写成 { … }');
    const out = { ...value };
    for (const [key, inner] of shape['*'] ? Object.keys(value).map((k) => [k, shape['*']]) : Object.entries(shape)) {
        const name = key.replace(/!$/, '');
        const v = fit(value[name], inner, at ? `${at}${/项$/.test(at) ? '的 ' : '.'}${name}` : name, wrong);
        if (v !== undefined) out[name] = v;
        else if (key === name) delete out[name];
        else return void ((value[name] ?? null) === null && wrong.push(`${at}${after(at)}少了 ${name}，没用上`));
    }
    return out;
}
export const settingsIn = (value, wrong) => fit(value, SETTINGS, '', wrong);
export const peopleIn = (list, wrong) => fit(list, [PERSON], '打印出来的', wrong) || [];
