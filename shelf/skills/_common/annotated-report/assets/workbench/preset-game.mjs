// preset-game.mjs — what a game calls things, and how far a piece of it can get. A project whose settings name no preset
// gets this one. Page addresses, the places notes are kept under and the names of the fields are the same in all presets.
// What each entry is for is said in presets.mjs.
const SETTLED = '定稿了，还没进游戏';
const IN = '终稿，在游戏里';
const [CHOSEN, PASSED, AGAIN] = ['选中了', '没选中', '下一期重做'];
export default {
    pages: ['overview', 'now', 'assets', 'rounds', 'report', 'play', 'makers'],
    names: { overview: '总览', now: '现在', assets: '资产', rounds: '迭代', report: '报告', play: '试玩', makers: '谁做的', notes: '我的批注' },
    words: { find: '找名字、状态或 A-3', findIn: '找资产', group: '哪一类', now: '这一期就改', next: '记到下一期', put: '放到下一期', into: '进了游戏', whether: '进没进游戏' },
    slots: { concept: '概念', versions: '版本', model: '模型', layers: '图层', prompts: '提示词', motions: '动作', effects: '特效与粒子', pitches: '比稿', records: '记录' },
    approve: true,
    // ---- a card ----
    states: [{ name: '在比稿' }, { name: '在画' }, { name: '在改' }, { name: SETTLED }, { name: IN }, { name: '你认可了' }, { name: CHOSEN, tone: 'ok' }, { name: PASSED }, { name: AGAIN }],
    byHand: ['在比稿', CHOSEN, PASSED, '在画', '在改', SETTLED, AGAIN],
    over: [PASSED, AGAIN],
    byHandWhy: '进没进游戏看 --game 写的文件，认可只有用户能点',
    tones: [['^(验过|终稿|你认可|定稿了，)', 'ok'], ['^(在|接进|自测|比稿)', 'live'], ['^没写清$', 'bad']],
    final: '^(定稿|终稿|你认可|没选中|下一期重做)',
    stateOf(card, { issues, there, approved }) {
        if (approved) return '你认可了';
        if (this.over.includes(card.state)) return card.state;
        if (issues.some((k) => k.when === 'now')) return '在改';
        if (there) return IN;
        const pitch = card.pitches?.at(-1);
        if (pitch && !pitch.options?.some((o) => o.won)) return '在比稿';
        if (pitch && card.state === '在比稿') return CHOSEN; // written while it was open, and it has been decided since
        if (this.byHand.includes(card.state)) return card.state;
        return there === false && pitch ? SETTLED : '在画';
    },
    // ---- an item of a round, a part of a line of work ----
    steps: [['验过', 100], ['自测过', 80], ['接进游戏了', 60], ['定稿了', 40], ['比稿中', 20], ['没开始', 0]],
    // What a line of the project's own table says was done last
    says: [[/自测过|^做完/, '自测过'], [/接好|接进|已合/, '接进游戏了'], [/定稿|终稿/, '定稿了'], [/比稿/, '比稿中']],
    cap: '接进游戏了',
    tips: { 验过: '没参与做的人验过', 自测过: '做的人自己测过，还没别人验', 接进游戏了: '接进去了，还没测全或还差一截', 定稿了: '样子定了，还没接完', 比稿中: '几稿在比，还没定', 没开始: '还没动手', 没写清: '负责的人没写做到哪一步' }
};
