//! 老虎机调试面板的外壳，每个游戏同一份，来自 slot-forge 技能的 assets/debug-panel/panel.ts。别在游戏里改它，要改就改技能里那份再拷。
// 整个文件拷进游戏就能用：不引用别的文件，也不认识任何一个游戏，游戏自己的东西全从 openPanel() 填进来。能跑的例子是同目录的 index.html 和 example.ts。
//
//   const at = address('debug')                       // 地址带 ?debug 或 ?debug=1 才算开；?debug=0、没写都算没开
//   if (at.enabled) openPanel({ full: { triggers, phase, spin }, groups: [{ title: '下一转', keys: [...] }] })
//
// openPanel() 要在游戏读存档之前调：大键「从头来」会重新载入页面，得赶在游戏接着走旧的那一场之前清掉它。
// 所以填进来的函数可能在游戏还没建好时就被问到，别在里面假定东西都在。
//
// 面板上固定有的：
//   顶上的「点了就收起」和「收起」   滚到哪儿都点得到。收起以后留一颗小小的展开键，再展开还停在原来的位置
//   最上面那颗大键                 转一次，进免费游戏，打完整场，回主盘面（下面的 Full）
// 「点了就收起」默认开着，改过的记在这台设备上。开着时，点了要看演出的键，面板自己让开。哪些键算：
// 写了 show: true 的；没写 show 的，点完 playing() 从假变真的也算；写 show: false 的一定不算。

export type Key = {
  label: string | (() => string)
  run(): void
  on?(): boolean           // 亮着没有
  show?: boolean           // 点了要看演出
  fresh?: boolean          // 要从主盘面起跳的键（「直接跳到」那一组）：不在主盘面时点，外壳先回到主盘面再按它，正忙着就重新载入页面
  look?: 'main' | 'chip'   // main 占一整行的大键 · chip 窄一点的小选择，几个挤得进一行
}
export type Group = { title: string, keys: Key[] }

// 大键要游戏填的。它只换种子、按开转、替人点一下，赢多少全由规则引擎算，钱照常入账。
export type Full = {
  // 用这个种子，规则引擎的第一转进不进免费游戏。只算，不碰画面、余额和游戏正在用的随机数。
  triggers(seed: number): boolean
  // 游戏走到哪了，走一整场时每帧问一次：
  //   'wait'   还接不了开转：没建好、没载完、停在开始页、刚收完钱的那一下
  //   'ready'  停在主盘面，按开转键马上会转
  //   'busy'   一转没走完：从转起来，到免费游戏打完、钱收好、回到主盘面，中间不能断。
  //            自动旋转还没停（两转之间的空当也是）、存档里有没打完的一场（还没读进来的也是），都算
  phase(): 'wait' | 'ready' | 'busy'
  // 把游戏的随机数换成这个种子，清掉别的键留下的限定，再走真的开转键那条路。余额不够先补上。没转起来的话，下一帧会再调一次。
  spin(seed: number): void
  // 停在要人点一下才往下走的页上（开始、选择、收钱）时，返回「点那颗真的键」的函数；别的时候不返回。露面满一秒才替人点，好让人看清。
  // 会自己倒数的页不用管。pick 是大键下面选中的那一项。
  waiting?(pick: string): (() => void) | undefined
  // 进免费游戏要选一样的，列在大键下面，[id, 显示的字]，第一项是默认。
  // 想留「我自己选」就加一条 ['', '我自己选']：选择页会自己倒数的可以放第一项，不会倒数的放后面，不然没人点就停在那儿了。
  picks?: [id: string, label: string][]
  clear?(): void                    // 删掉存档里没打完的那一场，余额和设置别动，已经扣的下注不退。会存档的游戏必填
  keep?(): string                   // 从头来以后要照旧的设置（下注、加速），拼成一串。存档里本来就记着的不用管
  restore?(kept: string): void      // 把它们设回去。第一次 'ready' 时调一次
  name?: string                     // 免费游戏在这个游戏里叫什么，默认「免费游戏」
  seed?: number                     // 从哪个种子找起，默认 1。挑一个最后一列才凑齐、一路有赢的，看着才像样
}
export type List = {
  full: Full
  groups: Group[] | (() => Group[])   // 给函数的，render() 时重新要一遍
  title?: string
  note?: string          // 键的上面一句提醒
  readout?(): string     // 键的下面几行读数，半秒刷一次
  playing?(): boolean    // 正在演没有。不填就看 full.phase() 是不是 'busy'
  tab?: string           // 展开键放哪，写 css，挑一处不挡东西的空地。默认右上角
  id?: string            // 元素的 id，页面和脚本拿它找这块面板
}

// 地址参数的开关。没开的时候 flag 都是 false、param 都是 null：调试用的参数漏不到正式的地址里。
export function address(name: string, search = location.search) {
  const query = new URLSearchParams(search), enabled = ['', '1'].includes(query.get(name) ?? 'off')
  return { enabled, flag: (key: string) => enabled && query.has(key), param: (key: string) => enabled ? query.get(key) : null }
}

// 写在影子树里：页面自己的样式进不来，这里的也漏不出去，类名不怕撞。
const css = (tab: string) => `
  :host { position:fixed; inset:env(safe-area-inset-top, 0) env(safe-area-inset-right, 0) env(safe-area-inset-bottom, 0) env(safe-area-inset-left, 0); z-index:2147483647;
    pointer-events:none; color:#dfe8ff; font:12px/1.35 system-ui, sans-serif; text-align:left }
  * { box-sizing:border-box }
  .sheet { position:absolute; right:8px; top:8px; display:flex; flex-direction:column; width:206px; max-height:calc(100% - 16px);
    background:#0b1033e8; border:1px solid #4a5ba8; border-radius:10px; pointer-events:auto }
  .head { flex:none; display:flex; align-items:center; gap:6px; padding:6px 8px; border-bottom:1px solid #4a5ba8 }
  .head label { flex:1; display:flex; align-items:center; gap:4px; min-height:32px; cursor:pointer }
  .head input { flex:none; width:16px; height:16px; margin:0; accent-color:#d9a520 }
  .body { min-height:0; overflow:auto; overscroll-behavior:contain; padding:0 8px 8px }
  h4 { margin:8px 0 4px; font-size:12px; color:#9fb3ff }
  button { margin:2px; padding:4px 7px; border-radius:6px; border:1px solid #4a5ba8; background:#1b2660; color:#fff; font:inherit; cursor:pointer }
  button:hover { background:#2d3d8f }
  button.on { background:#d9a520; color:#1b1240 }
  .fold { flex:none; min-height:32px; margin:0; padding:4px 10px }
  .main { display:block; width:calc(100% - 4px); min-height:44px; border-color:#ffd76a; background:#a8480f; font-size:14px; font-weight:700 }
  .main:hover { background:#c65a18 }
  .chip { min-height:32px; margin:2px 1px; padding:4px 5px }
  .note { margin:8px 0 0; color:#ffd76a }
  pre { white-space:pre-wrap; margin:6px 0 0; font:11px/1.35 ui-monospace, monospace; color:#bfe6ff }
  .tab { position:absolute; ${tab}; display:none; margin:0; padding:0; width:32px; height:32px; background:#0b1033cc; pointer-events:auto }
  /* 收起以后原地再挡 0.4 秒：手快连点两下，第二下不会穿过去点到底下的游戏。 */
  :host(.away) .sheet { opacity:0; visibility:hidden; transition:visibility 0s .4s }
  :host(.away) .sheet * { pointer-events:none }
  :host(.away) .tab { display:block }`

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>, ...kids: (Node | string)[]) {
  const node = document.createElement(tag)
  Object.assign(node, props)
  node.append(...kids)
  return node
}

// 大键：换上种子按一次开转，替人点掉停着等人的页，直到回主盘面。
// 游戏正忙着时点（在转、在打、有没打完的一场）：重新载入页面从头来，旧的那一场作废，不会两场叠着走。
// fresh 的键借它的前半段：回到主盘面，按下那颗键，就不管了。那颗键叫「组名/键名」。
function wholeRun(full: Full, begins: () => void, hit: (key: string) => void) {
  const { name = '免费游戏', picks = [], seed: from = 1 } = full
  let pick = picks[0]?.[0] ?? '', kept: string | null = null, seed: number | undefined, last = -Infinity
  let live = false, begun = false, since = 0   // 在走没有 · 转起来了没有 · 等人点的页从什么时候起露面
  let key: string | null = null                // 到了主盘面要按的那颗键，null 就是走一整场

  // 数值改过，原来那个种子进不了，就往后找第一个进得了的。
  const find = () => {
    for (let n = from; n < from + 1e5; n++) if (full.triggers(n)) return n
    throw new Error(`[调试面板] 从 ${from} 起试了十万个种子，没有一个进${name}：triggers 多半没接对`)
  }
  function start(to: string | null) {
    key = to
    if (key === null) seed ??= find()
    begun = false
    since = performance.now()
    if (!live) requestAnimationFrame(tick)
    live = true
    if (key === null) begins()
  }
  function tick(now: number) {
    const phase = full.phase()
    if (phase === 'busy') begun = true
    else if (begun) { live = false; return }
    else if (phase === 'ready') {
      if (kept !== null) full.restore?.(kept)
      kept = null
      if (key !== null) { live = false; return hit(key) }
      full.spin(seed!)
    }
    const tap = full.waiting?.(pick)
    if (!tap) since = now
    else if (now - since >= 1000) { since = now; tap() }
    requestAnimationFrame(tick)
  }
  function go(to: string | null) {
    const now = performance.now()
    if (now - last < 1000) return   // 手快连点两下，只算一下
    last = now
    if (full.phase() !== 'busy') return start(to)
    const url = new URL(location.href)
    url.searchParams.set('full', pick)
    if (to !== null) url.searchParams.set('full-key', to)
    if (full.keep) url.searchParams.set('full-keep', full.keep())
    location.replace(url)
  }

  // 带着 ?full 打开的（上面那样重来的，或者地址里自己写的 ?debug&full=哪一项）：清掉旧的一场，接着就开始。读完从地址里拿掉，刷新不会再来一遍。
  const url = new URL(location.href), [asked, to, had] = ['full', 'full-key', 'full-keep'].map(name => {
    const value = url.searchParams.get(name)
    url.searchParams.delete(name)
    return value
  })
  if (asked !== null) {
    full.clear?.()
    kept = had
    history.replaceState(history.state, '', url)
    if (picks.some(([id]) => id === asked)) pick = asked
    start(to)
  }
  const group: Group = {
    title: `看一整场${name}（中途再点，从头来）`,
    keys: [
      { label: `转一次，进${name}，打完`, run: () => go(null), on: () => live && key === null, look: 'main', show: true },
      ...picks.map(([id, label]): Key => ({ label, run: () => { pick = id }, on: () => pick === id, look: 'chip', show: false })),
    ],
  }
  return { group, go }
}

export function openPanel({ full, groups, title = '调试面板', note, readout, playing = () => full.phase() === 'busy', tab = 'right:8px; top:8px', id = 'debug' }: List) {
  const stored = id + '-panel-stay'
  let stay = false
  try { stay = !!localStorage.getItem(stored) } catch { /* 存不了的环境：每次都从默认开始 */ }
  const root = el('aside', { id, ariaLabel: title }), body = el('div', { className: 'body' }), lines = el('pre', {}), tidy = el('input', { type: 'checkbox', checked: !stay })
  // 收起只是看不见，不拿掉：滚到哪儿、开着哪几个开关都还在。
  const fold = (away: boolean) => { root.classList.toggle('away', away) }
  // 要开演了：开着「点了就收起」才收。
  const watch = () => { if (tidy.checked) fold(true) }
  tidy.onchange = () => { try { if (tidy.checked) localStorage.removeItem(stored); else localStorage.setItem(stored, '1') } catch { /* 同上 */ } }

  let drawn: { name: string, key: Key, button: HTMLButtonElement }[] = []
  function press(key: Key, name: string) {
    if (key.fresh && full.phase() !== 'ready') return whole.go(name)
    const before = playing()
    key.run()
    if (key.show ?? (!before && playing())) watch()
    refresh()
  }
  function refresh() {
    for (const { key: { label, on }, button } of drawn) {
      const text = typeof label === 'string' ? label : label()
      if (button.textContent !== text) button.textContent = text
      if (on) button.classList.toggle('on', on())
    }
    lines.textContent = readout?.() ?? ''
  }
  const whole = wholeRun(full, watch, name => { drawn.find(each => each.name === name)?.button.click() })
  function render() {
    const at = body.scrollTop
    drawn = []
    body.replaceChildren(...note ? [el('p', { className: 'note' }, note)] : [], ...[whole.group, ...typeof groups === 'function' ? groups() : groups].flatMap(({ title, keys }) => [
      el('h4', {}, title), ...keys.map(key => {
        const name = `${title}/${typeof key.label === 'string' ? key.label : key.label()}`
        const button = el('button', { type: 'button', className: key.look ?? '', onclick: () => press(key, name) })
        drawn.push({ name, key, button })
        return button
      }),
    ]), lines)
    refresh()
    body.scrollTop = at
  }

  const shadow = root.attachShadow({ mode: 'open' })
  // 焦点不留在面板上：留着的话，接着按空格开转，会把刚点的键、勾再按一遍。
  shadow.addEventListener('click', () => (shadow.activeElement as HTMLElement | null)?.blur())
  shadow.append(
    el('style', {}, css(tab)),
    el('div', { className: 'sheet' },
      el('div', { className: 'head' }, el('label', { title: '点了要看演出的键，面板自己收起' }, tidy, '点了就收起'), el('button', { type: 'button', className: 'fold', onclick: () => fold(true) }, '收起')),
      body),
    el('button', { type: 'button', className: 'tab', title: '展开' + title, ariaLabel: '展开' + title, onclick: () => fold(false) }, '调试'),
  )
  render()
  document.body.append(root)
  setInterval(refresh, 500)
  return { render, refresh, fold, watch }
}
