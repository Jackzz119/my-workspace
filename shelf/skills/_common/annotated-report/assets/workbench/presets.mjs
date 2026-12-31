// presets.mjs — three sets of words for three kinds of projects, and the settings laid over them. `preset` in
// workbench.json names one: game (also when nothing is written), design or software.
//   pages     which entries stand at the top, in this order; `pages` in the settings says otherwise. A page that is not
//             among them still opens by its address, so an old link goes on working
//   names     what each page is called         words, slots   what stands on buttons and over the parts of a card
//   states    how far a card can be: { id, name, tone }, id = name when there is none; `states` in the settings renames
//             them or changes their tone, by id           byHand   the ones a command may write
//   over      of those, the ones only somebody can tell, whatever the record says: they stand until written anew
//   made      false: a card may leave out how the thing was made
//   stateOf   which one a card is at           final   on these a note is for the next round unless the reader says so
//   tones     the colour of any other word: [pattern, tone], the first that fits
//   steps, says, cap, tips   how far an item of a round is, and what that is worth out of a hundred: see states.mjs
import design from './preset-design.mjs';
import game from './preset-game.mjs';
import software from './preset-software.mjs';

const PRESETS = { game, design, software };
const ALSO = { cards: 'assets', reports: 'report' }; // easier to remember than what stands in the address
export function presetOf(config = {}) {
    const P = PRESETS[config.preset || 'game'] || game;
    const own = new Map((config.states || []).map((s) => [s.id, s]));
    const states = P.states.map((s) => ({ ...s, id: s.id || s.name })).map((s) => ({ ...s, ...own.get(s.id) }));
    const pages = (config.pages || P.pages).map((p) => ALSO[p] || p);
    const wrong = [...(config.preset && !PRESETS[config.preset] ? [`preset「${config.preset}」不认识，先当游戏的用，能写：${Object.keys(PRESETS).join('、')}`] : []), ...pages.filter((p) => !P.names[p]).map((p) => `pages 里没有「${p}」这一页，能写：${Object.keys(P.names).join('、')}`), ...[...own.keys()].filter((id) => !states.some((s) => s.id === id)).map((id) => `states 里的「${id}」不认识，能写：${states.map((s) => s.id).join('、')}`)];
    const nameOf = (id) => states.find((s) => s.id === id)?.name || id;
    const byHand = P.byHand.map(nameOf);
    return {
        ...P, pages: pages.filter((p) => P.names[p]), states, wrong, byHand,
        // what may be written on a card: the name or the id; what is kept is the id
        stays: (card) => (P.over?.includes(card.state) ? nameOf(card.state) : ''),
        read: (word) => states.find((s) => P.byHand.includes(s.id) && (s.id === word || s.name === word))?.id,
        stateOf: (card, facts) => P.stateOf(card, { ...facts, states })
    };
}
// what the page is told of it
export const look = ({ pages, names, words, slots, approve, made, states, tones, final, tips }) => ({ pages, names, words, slots, approve, made, states: states.map(({ id, name, tone }) => ({ id, name, tone })), tones, final, tips });
