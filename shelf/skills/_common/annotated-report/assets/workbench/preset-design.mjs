// preset-design.mjs — for a project that draws and tries out screens: what it calls things. See presets.mjs.
import game from './preset-game.mjs';

const { model, layers, ...slots } = game.slots;
export default {
    pages: ['overview', 'assets', 'rounds', 'play', 'report'],
    names: { ...game.names, assets: '设计稿', play: '能点的稿', rounds: '评测会议' },
    words: { find: '找名字、状态或 A-3', findIn: '找设计稿', group: '哪一类', now: '这一期就改', next: '记到下一期', put: '放到下一期', into: '做进产品', whether: '做没做进产品' },
    slots: { ...slots, model, layers, concept: '说明' },
    approve: true,
    states: [{ id: 'drawing', name: '在画', tone: 'live' }, { id: 'choosing', name: '等你选', tone: 'you' }, { id: 'settled', name: '定稿了', tone: 'ok' }, { id: 'built', name: '做出来了', tone: 'ok' }, { id: 'chosen', name: '选中了', tone: 'ok' }, { id: 'passed', name: '没选中' }, { id: 'again', name: '下一期重做' }],
    byHand: ['chosen', 'passed', 'drawing', 'settled', 'built', 'again'],
    over: ['passed', 'again'],
    byHandWhy: '等不等用户选，看最后一次比稿选了没有',
    tones: [['^(验过|你认可)', 'ok'], ['^(在|做进|自测|比稿)', 'live'], ['^没写清$', 'bad']],
    final: '^(settled|built|passed|again)$',
    stateOf(card, { issues, there, approved }) {
        if (!approved && this.over.includes(card.state)) return card.state;
        if (issues.some((k) => k.when === 'now')) return 'drawing';
        const pitch = card.pitches?.at(-1);
        if (pitch && !pitch.options?.some((o) => o.won)) return 'choosing';
        if (there || card.state === 'built') return 'built';
        if (approved || card.state === 'settled') return 'settled';
        return card.state === 'chosen' ? 'chosen' : pitch ? 'settled' : 'drawing';
    },
    steps: [['验过', 100], ['自测过', 80], ['做进产品了', 60], ['定稿了', 40], ['比稿中', 20], ['没开始', 0]],
    says: [[/自测过|^做完/, '自测过'], [/接好|接进|做进|已合/, '做进产品了'], [/定稿|终稿/, '定稿了'], [/比稿/, '比稿中']],
    cap: '做进产品了',
    tips: { 验过: '没参与做的人验过', 自测过: '做的人自己测过，还没别人验', 做进产品了: '做进去了，还没测全或还差一截', 定稿了: '样子定了，还没做进产品', 比稿中: '几稿在比，还没定', 没开始: '还没动手', 没写清: '负责的人没写做到哪一步' }
};
