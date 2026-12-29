// ways.js — what a thing is made of, read out of the cards as they are written: for the page and for `wb check`.
// A row of made.of is [「做法 · 管哪一块」, 「效果。在 `文件`」]. Only a project that says so in its settings (made) has any of this.
export const WAYS = ['图', '网格变形', '着色器', '粒子', '代码画的', '网页动效', '3D 模型', '叠加方式'];
export const waysOf = (config) => (config.made ? [...WAYS, ...(config.made.ways || [])] : undefined);
// in backticks there are files and other names (a shader's); a file is what ends like one
const TICK = /`([^`]+)`/g;
const isFile = (s) => /[^\s./]\.[A-Za-z][A-Za-z0-9]{0,5}$/.test(s);
export const filesIn = (text) => [...String(text || '').matchAll(TICK)].map((m) => m[1]).filter(isFile);
// null: written the way it was before, and shown as it is
export function rowOf([head, tail] = []) {
    const cut = /^(.+?)\s*·\s*(.+)$/.exec(head || '');
    if (!cut || !/`[^`]+`/.test(tail || '')) return null;
    // files named at the very end stand on a line of their own; anywhere else they stay in the sentence
    const end = /^([\s\S]*?)[，。]?\s*在\s*((?:`[^`]+`[、，\s]*)+)。?$/.exec(tail);
    const files = end && filesIn(end[2]);
    return files?.length && files.length === [...end[2].matchAll(TICK)].length ? { way: cut[1], part: cut[2], does: end[1], files } : { way: cut[1], part: cut[2], does: tail, files: [] };
}
// Where a clip is from: said in the first words of its `what`. Nothing said is not the same as looked for and not found.
const FROM = /^(设计样片|游戏录屏|来源没查到|静图)。\s*/;
export const fromOf = (what) => {
    const m = FROM.exec(what || '');
    return m ? { from: m[1], rest: what.slice(m[0].length) } : { from: '', rest: what || '' };
};
// A thing that is drawn or that moves: its card has layers, a model, prompts, clips or effects, or a version made with a
// picture model. A cover or a picture beside a version says nothing: a card of words or of numbers has those too.
export const isDrawn = (c) => !!(c.layers || c.model || ['prompts', 'motions', 'effects'].some((k) => c[k]?.length) || (c.versions || []).some((v) => v.drew?.length));
// what `wb check` has to say about it
export function lacks(card, ways) {
    const of = card.made?.of || [];
    const some = (list) => `${list.slice(0, 3).map((x) => `「${x}」`).join('')}${list.length > 3 ? ` 等 ${list.length} 处` : ''}`;
    const odd = of.filter((r) => /·/.test(r[0] || '') && !ways.includes(r[0].split('·')[0].trim())).map((r) => r[0]);
    const bare = of.filter((r) => !filesIn(r[1]).length).map((r) => r[0]);
    const clips = [...(card.motions || []), ...(card.effects || [])].filter((x) => x.img && !fromOf(x.what).from).map((x) => x.name);
    return [
        isDrawn(card) && !of.length && '没写由哪些做法组合（made.of）',
        odd.length && `做法不是认识的词：${some(odd)}。认识的是 ${ways.join('、')}；要加词写在配置的 made.ways`,
        bare.length && `没写是哪个文件：${some(bare)}`,
        clips.length && `视频没标来源：${some(clips)}。what 开头写 设计样片。游戏录屏。静图。来源没查到。之一`
    ].filter(Boolean);
}
