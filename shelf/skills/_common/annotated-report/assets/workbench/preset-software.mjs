// preset-software.mjs — for a project of code and tickets: a card is a ticket. How far it is comes from the overview, where
// the project's own sources say it (the code, the environments, the tracker); nobody writes it by hand. See presets.mjs.
export default {
    pages: ['overview', 'assets', 'report'],
    names: { overview: '总览', now: '现在', assets: '单子', rounds: '评测会议', report: '报告', play: '能点的版本', makers: '谁做的', notes: '我的批注' },
    words: { find: '找单号、名字或状态', findIn: '找单子', group: '哪一类', now: '这次就改', next: '以后再改', put: '以后再改', into: '合进主线', whether: '合没合进主线' },
    slots: { concept: '说明', versions: '每次改了什么', model: '模型', layers: '图层', prompts: '提示词', motions: '录屏', effects: '特效', pitches: '几种做法', records: '记录' },
    approve: false,
    made: false, // a ticket need not say how the thing was made
    // `step`: where on its track the thing on the overview has to be, at least, counted from 0
    states: [{ id: 'doing', name: '在做', tone: 'live' }, { id: 'waiting', name: '等你定', tone: 'you' }, { id: 'held', name: '在等' }, { id: 'queued', name: '排队' }, { id: 'done', name: '最近做完', tone: 'ok' }, { id: 'lost', name: '走到哪不知道' }, { id: 'dev0', name: '在开发', tone: 'live', step: 0 }, { id: 'check', name: '在验收', tone: 'live', step: 1 }, { id: 'merged', name: '合并了', tone: 'live', step: 2 }, { id: 'dev', name: '在 dev', tone: 'live', step: 3 }, { id: 'uat', name: '在 UAT', tone: 'live', step: 4 }, { id: 'qa', name: '已交给 QA', tone: 'ok', step: 5 }, { id: 'bad', name: '出问题', tone: 'bad' }],
    byHand: ['bad'],
    byHandWhy: '其余的看总览里这张单走到哪，不用写',
    tones: [['^验过$', 'ok'], ['^(在|合并|自测)', 'live'], ['^没写清$', 'bad']],
    final: '^(uat|qa)$',
    stateOf(card, { issues, things, states }) {
        const mine = things.filter((t) => t.id === card.id);
        if (card.state === 'bad' || issues.some((k) => k.when === 'now') || mine.some((t) => t.lane === 'bad' || t.bad)) return 'bad';
        if (things.some((t) => t.lane === 'you' && !t.answer && (t.id === card.id || t.about?.includes(card.id)))) return 'waiting';
        const at = Math.max(-1, ...mine.map((t) => t.at ?? -1));
        const step = states.filter((s) => s.step <= at).at(-1)?.id;
        if (at > 2) return step;
        // the rest as the overview has it, in its words. 「在做」 only when somebody has it in hand: not knowing is no such thing
        const on = (lane) => things.some((t) => t.lane === lane && (t.id === card.id || t.about?.includes(card.id)));
        if (on('doing')) return 'doing';
        if (step) return step;
        const lane = (l) => mine.some((t) => t.lane === l);
        return lane('done') ? 'done' : on('hold') || mine.some((t) => t.stuck) ? 'held' : lane('queue') ? 'queued' : mine.length ? 'lost' : undefined;
    },
    steps: [['验过', 100], ['自测过', 80], ['合并了', 60], ['写完了', 40], ['在写', 20], ['没开始', 0]],
    says: [[/自测过/, '自测过'], [/合并|已合|合进/, '合并了'], [/写完|^做完/, '写完了'], [/在写|在做/, '在写']],
    cap: '合并了',
    tips: { 验过: '没参与做的人验过', 自测过: '做的人自己测过，还没别人验', 合并了: '代码进了主线，还没测全或还差一截', 写完了: '写完了，还没合并', 在写: '正在写', 没开始: '还没动手', 没写清: '负责的人没写做到哪一步' }
};
