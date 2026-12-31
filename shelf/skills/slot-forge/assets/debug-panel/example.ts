// 一台最小的假老虎机，接上调试面板。规则和画面只为说明接法，不是模板；要看的是最下面「接面板」那一段。
import { address, openPanel } from './panel'

const at = address('debug')

// ── 规则引擎：同一个种子、同一个选择，结果永远一样。金额是整数，单位是分。
const faces = ['🍒', '🍋', '🍇', '🔔', '💎'], pays = [1, 1, 2, 3, 5]
const modes = { many: { spins: 8, times: 1 }, big: { spins: 4, times: 2 } }
type Mode = keyof typeof modes
type Turn = { cells: string[], win: number }

function stream(seed: number) {   // mulberry32
  return () => {
    let t = seed = seed + 0x6D2B79F5 | 0
    t = Math.imul(t ^ t >>> 15, t | 1)
    t ^= t + Math.imul(t ^ t >>> 7, t | 61)
    return ((t ^ t >>> 14) >>> 0) / 2 ** 32
  }
}
function turn(random: () => number, bet: number, gifts: number, times: number): Turn {
  const cells = Array.from({ length: 15 }, () => random() < gifts ? '🎁' : faces[Math.floor(random() * faces.length)])
  const win = faces.reduce((sum, face, i) => sum + Math.max(0, cells.filter(c => c === face).length - 4) * pays[i] * bet / 5 * times, 0)
  return { cells, win }
}
// 一转，连它触发的免费游戏一次算完。没给 mode 就只有主游戏那一转。
function round(seed: number, bet: number, mode?: Mode) {
  const random = stream(seed), base = turn(random, bet, .06, 1), feature = base.cells.filter(c => c === '🎁').length >= 3
  const free = feature && mode ? Array.from({ length: modes[mode].spins }, () => turn(random, bet, 0, modes[mode].times)) : []
  return { base, feature, free, total: base.win + free.reduce((sum, t) => sum + t.win, 0) }
}

// ── 游戏：只播引擎给的结果。免费游戏打到一半会存档，刷新接着打。
type Saved = { seed: number, bet: number, mode?: Mode, done: number }
const game = {
  page: 'start' as 'start' | 'main' | 'pick' | 'free' | 'settle',
  balance: 100000, bet: 100, won: 0, spinning: false, speed: 1,
  seed: Number(at.param('seed') ?? Date.now()),   // 调试用的地址参数也从 at 读，没带 debug 就当没写
  last: undefined as { seed: number, bet: number, mode?: Mode, paid: number } | undefined,
}
const $ = (css: string) => document.querySelector<HTMLElement>(css)!
const wait = (ms: number) => new Promise(done => setTimeout(done, ms / game.speed))
const click = (css: string) => new Promise<HTMLElement>(done => document.querySelectorAll<HTMLElement>(css).forEach(key => { key.onclick = () => done(key) }))
function draw(cells?: string[], say = '　') {
  document.body.dataset.at = game.page
  $('#balance').textContent = (game.balance / 100).toFixed(2)
  $('#won').textContent = (game.won / 100).toFixed(2)
  $('#say').textContent = say
  if (cells) $('#grid').replaceChildren(...cells.map(cell => Object.assign(document.createElement('span'), { textContent: cell })))
}
async function play(saved?: Saved) {
  if (game.spinning || !saved && (game.page !== 'main' || game.balance < game.bet)) return
  game.spinning = true
  const { seed, bet } = saved ?? game, before = game.balance + (saved ? bet : 0), { base, feature } = round(seed, bet)
  if (!saved) { game.balance -= bet; game.seed++ }
  game.page = 'main'
  game.won = base.win
  draw(base.cells)
  await wait(700)
  let mode = saved?.mode
  if (feature) {
    const save = (done: number) => localStorage.setItem('example-unfinished', JSON.stringify({ seed, bet, mode, done } satisfies Saved))
    save(0)
    if (!mode) {
      game.page = 'pick'
      draw()
      mode = (await click('[data-mode]')).dataset.mode as Mode
      save(0)
    }
    game.page = 'free'
    for (const [i, { cells, win }] of round(seed, bet, mode).free.entries()) {
      game.won += win
      if (i < (saved?.done ?? 0)) continue
      draw(cells, `免费游戏 ${i + 1} / ${modes[mode].spins}`)
      await wait(700)
      save(i + 1)
    }
    game.page = 'settle'
    draw()
    await click('#collect')
    localStorage.removeItem('example-unfinished')
  }
  game.balance += game.won
  game.last = { seed, bet, mode, paid: game.balance - before + bet }
  game.page = 'main'
  draw()
  await wait(300)
  game.spinning = false
}
async function boot() {
  draw(round(0, game.bet).base.cells)
  await click('#start')
  const saved = localStorage.getItem('example-unfinished')
  game.page = 'main'
  draw()
  $('#spin').onclick = () => play()
  if (saved) play(JSON.parse(saved))
}

// ── 接面板：在 boot() 读存档之前。
if (at.enabled) {
  const triggers = (seed: number) => round(seed, game.bet).feature
  let armed = ''
  const next = (label: string, good: (seed: number) => boolean) => ({
    label, show: true, on: () => armed === label && !game.spinning,
    run: () => { armed = label; while (!good(game.seed)) game.seed++ },   // 只往后找一个合要求的种子，结果还是引擎算的
  })
  // 直接跳：拿引擎算好的一场，从「刷新以后接着打」那条路进去，done 是当它已经打完了几次。
  const jump = (label: string, mode?: Mode) => ({ label, show: true, fresh: true, run: () => {
    let seed = game.seed
    while (!triggers(seed)) seed++
    play({ seed, bet: game.bet, mode, done: mode ? modes[mode].spins : 0 })
  } })
  openPanel({
    full: {
      triggers,
      phase: () => game.spinning || localStorage.getItem('example-unfinished') ? 'busy' : game.page === 'main' ? 'ready' : 'wait',
      spin: seed => {
        if (game.balance < game.bet) game.balance = 100000
        game.seed = seed
        $('#spin').click()
      },
      // 这台机器有三页要人点。没选（我自己选）的时候，选择页留给人。
      waiting: pick => {
        const key = game.page === 'start' ? '#start' : game.page === 'settle' ? '#collect' : game.page === 'pick' && pick ? `[data-mode=${pick}]` : ''
        return key ? () => $(key).click() : undefined
      },
      picks: [['many', '8 次'], ['big', '4 次'], ['', '我自己选']],   // 选择页不会自己倒数，「我自己选」不放第一项
      clear: () => localStorage.removeItem('example-unfinished'),
      keep: () => [game.bet, game.speed].join(),
      restore: kept => { [game.bet, game.speed] = kept.split(',').map(Number) },
    },
    groups: [
      { title: '下一转（按开转才出）', keys: [
        next('进免费游戏', triggers),
        next('什么都没中', seed => !triggers(seed) && !round(seed, game.bet).total),
        next('大赢（3 倍起）', seed => !triggers(seed) && round(seed, game.bet).total >= 3 * game.bet),
      ] },
      { title: '直接跳到（不扣下注，收钱照常入账）', keys: [jump('选择页'), jump('收钱页', 'many')] },
      { title: '演出预览（不入账）', keys: [5, 20].map(x => ({ label: x + ' 倍', run: () => draw(undefined, `大赢 ${x} 倍！`), show: true })) },
      { title: '开关', keys: [
        { label: '四倍速', on: () => game.speed === 4, run: () => { game.speed = game.speed === 4 ? 1 : 4 } },
        { label: '下注 1 / 5', on: () => game.bet === 500, run: () => { if (!game.spinning) { game.bet = game.bet === 500 ? 100 : 500 } } },
      ] },
    ],
    readout: () => {
      const { last } = game
      return `${game.page} · 下一转的种子 ${game.seed}\n` + (last ? `上一转：引擎算 ${last.mode ? round(last.seed, last.bet, last.mode).total : round(last.seed, last.bet).total} 分，入账 ${last.paid} 分` : '')
    },
  })
}
boot()
