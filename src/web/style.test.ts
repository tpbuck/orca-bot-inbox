import { assert, test } from 'orca/testing'
import { t } from '../i18n'
import { HUES } from '../topic'
import { STYLES } from './style'

/** A `#rrggbb` colour as its three channels, 0 to 255. */
const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
/** `ink` laid over `surface` at `percent`, as color-mix(in srgb, ink percent, transparent) draws it there. */
const tint = (ink: number[], surface: number[], percent: number) =>
  ink.map((value, index) => value * (percent / 100) + surface[index]! * (1 - percent / 100))

const block = (selector: string) => {
  const at = STYLES.indexOf(`\n${selector} {`)
  return STYLES.slice(at, STYLES.indexOf('}', at))
}
const hueIn = (css: string, hue: string) => new RegExp(`--hue-${hue}: ([^;]+);`).exec(css)?.[1]
const namePercent = Number(/color-mix\(in srgb, var\(--hue\) (\d+)%, transparent\)/.exec(block('.name'))?.[1])

test('every palette colour has a class for name pills', () => {
  for (const hue of HUES) assert.ok(STYLES.includes(`.name.hue-${hue} { --hue: var(--hue-${hue}); }`), hue)
})

test('every palette ink reaches 4.5:1 on its own tint, on a dark theme and a light one', () => {
  assert.ok(namePercent > 0, 'name pills are tinted')
  const themes = [
    { css: block(':root'), surface: channels('#171717') },
    { css: block(':root.light'), surface: channels('#ffffff') }
  ]
  for (const { css, surface } of themes)
    for (const hue of HUES) {
      const ink = hueIn(css, hue)
      assert.ok(ink && /^#[0-9a-f]{6}$/.test(ink), `${hue} has an ink`)
      const ratio = contrast(channels(ink), tint(channels(ink), surface, namePercent))
      assert.ok(ratio >= 4.5, `${hue} ${ink}: ${ratio.toFixed(2)}:1`)
    }
})

test('grey names are a neutral grey, like the Not started badge', () => {
  for (const css of [block(':root'), block(':root.light')]) {
    const [r, g, b] = channels(hueIn(css, 'grey') ?? '')
    assert.ok(r === g && g === b, `grey ${hueIn(css, 'grey')}`)
  }
})

/** A colour as a theme's block writes it, with its `var(--x)` looked up in that block, then in the dark one. */
const resolve = (value: string, css: string): string => {
  const name = /^var\((--[\w-]+)\)$/.exec(value.trim())?.[1]
  if (!name) return value.trim()
  const found =
    new RegExp(`${name}: ([^;]+);`).exec(css)?.[1] ?? new RegExp(`${name}: ([^;]+);`).exec(block(':root'))?.[1]
  return found ? resolve(found, css) : value
}
test('a name pill and the badge of the work are quiet: normal weight, no fill of their own', () => {
  const name = block('.name')
  assert.ok(/font-weight: 400/.test(name), 'names are in normal weight')
  assert.ok(!/box-shadow|border:/.test(name), 'names have no outline')
  assert.ok(/border-radius: [34]px/.test(name), 'names have square corners')
  assert.ok(!/background|font-weight/.test(block('.work')), 'how far the work is never looks like what waits on you')
})

test('only what waits on the person has a filled label, and its room is as wide as it is', () => {
  const filled = STYLES.split('\n').filter((line) => /\.whose/.test(line) && /background: (?!none)/.test(line))
  assert.deepEqual(
    filled.map((line) => line.slice(0, line.indexOf(' {'))),
    ['.whose.you .whose-said']
  )
  for (const rule of ['.whose.you .whose-said', '.whose .room::after'])
    assert.match(block(rule), /padding: 0 9px;.*font-weight: 600/, rule)
})

test('a link looks the same wherever it is drawn, not only inside Markdown', () => {
  assert.match(block('a'), /color: var\(--fresh\); text-decoration: underline;/)
  assert.ok(!STYLES.includes('.md a {'))
})

test('Merge is a filled button, on a card and in its confirm, its words at 4.5:1 or more in both themes', () => {
  const rule = block('.merge-button')
  const of = (property: string) => new RegExp(`[;{ ]${property}: ([^;]+);`).exec(rule)?.[1] ?? ''
  for (const css of [block(':root'), block(':root.light')]) {
    const [fill, text] = [resolve(of('background'), css), resolve(of('color'), css)]
    assert.ok(/^#[0-9a-f]{6}$/.test(fill), `filled solid: ${fill}`)
    const ratio = contrast(channels(fill), channels(text))
    assert.ok(ratio >= 4.5, `${text} on ${fill}: ${ratio.toFixed(2)}:1`)
  }
  assert.ok(!STYLES.includes('.merge-confirm .merge-button'), 'the confirm keeps the same fill')
})

test('the amber label of what is yours and the green suggested reply read at 4.5:1 or more in both themes', () => {
  for (const selector of ['.whose.you .whose-said', '.reply.recommended', '.reply.recommended:hover']) {
    const of = (property: string) =>
      new RegExp(`[;{ ]${property}: ([^;]+);`).exec(block(selector))?.[1] ??
      new RegExp(`[;{ ]${property}: ([^;]+);`).exec(block(selector.replace(':hover', '')))![1]!
    for (const css of [block(':root'), block(':root.light')]) {
      const [, mixed, percent] = /^color-mix\(in srgb, (var\([^)]+\)) (\d+)%, #000\)$/.exec(of('background')) ?? []
      const fill = channels(resolve(mixed ?? of('background'), css))
      const back = mixed ? tint(fill, [0, 0, 0], Number(percent)) : fill
      const ratio = contrast(back, channels(resolve(of('color'), css)))
      assert.ok(ratio >= 4.5, `${selector}: ${ratio.toFixed(2)}:1`)
    }
  }
})

test('Undo is filled in every state, its words at 4.5:1 or more in both themes, and only its colours are its own', () => {
  const states = ['', ':hover', ':active'].map((state) => block(`.take-back:is(.small-button, .answer)${state}`))
  const of = (rule: string, property: string) => new RegExp(`[;{ ]${property}: ([^;]+);`).exec(rule)?.[1]
  for (const css of [block(':root'), block(':root.light')]) {
    const ink = resolve(of(states[0]!, 'color')!, css)
    const fills = states.map((rule) => {
      const value = of(rule, 'background')!
      const [, mixed, percent] = /^color-mix\(in srgb, (var\([^)]+\)) (\d+)%, #000\)$/.exec(value) ?? []
      const fill = channels(resolve(mixed ?? value, css))
      return mixed ? tint(fill, [0, 0, 0], Number(percent)) : fill
    })
    for (const [at, fill] of fills.entries()) {
      const ratio = contrast(fill, channels(ink))
      assert.ok(ratio >= 4.5, `${ink} on state ${at}: ${ratio.toFixed(2)}:1`)
    }
    assert.equal(new Set(fills.map(String)).size, 3, 'each state is told from the others')
    for (const other of ['--needs', '--fill-success'])
      assert.notEqual(String(fills[0]), String(channels(resolve(`var(${other})`, css))))
  }
  const rules = STYLES.split('\n').filter((line) => line.startsWith('.take-back'))
  const set = rules.flatMap((rule) => [...rule.matchAll(/[{;] ([\w-]+):/g)].map(([, property]) => property!))
  assert.deepEqual([...new Set(set)].sort(), ['background', 'border-color', 'color', 'opacity', 'outline-color'])
})

test('what says an answer was sent reads at 4.5:1 or more, on the darkest tint it sits on in both themes', () => {
  // the tints a sent reply sits on, outermost first: the unfolded item, the replies' card, the reply itself
  const themes = [
    { css: block(':root'), surface: '#171717', muted: '#262626', fg: '#f0f0f0' },
    { css: block(':root.light'), surface: '#ffffff', muted: '#f4f4f5', fg: '#18181b' }
  ]
  for (const { css, surface, muted, fg } of themes) {
    const item = tint(channels(muted), channels(surface), 55)
    const reply = tint(channels(fg), tint(channels(fg), item, 4), 8)
    for (const [selector, under] of [
      ['.sent-at', reply],
      ['.sent', item],
      ['.announce', channels(surface)]
    ] as const) {
      const ink = resolve(/[;{ ]color: ([^;]+);/.exec(block(selector))?.[1] ?? '', css)
      const ratio = contrast(channels(ink), under)
      assert.ok(ratio >= 4.5, `${selector} ${ink}: ${ratio.toFixed(2)}:1`)
    }
  }
})

test('the column a card stands in is as wide whatever is open, so nothing on it wraps anew when an item opens', () => {
  const columns = STYLES.split('\n').filter((line) => /\.turns\b.*grid-template-columns/.test(line))
  // one rule from 1,000 px: none for a panel with an item open
  assert.deepEqual(
    columns.map((line) => /^\s*([^{]+?) \{.*columns: ([^;]+);/.exec(line)!.slice(1)),
    [['.wide .turns', 'clamp(360px, 30%, 560px) minmax(0, 1fr)']]
  )
  assert.match(block('html'), /scrollbar-gutter: stable;/, 'the scrollbar has its room, shown or not')
  assert.match(block('html'), /overflow-y: scroll;/, 'also where the system lays its scrollbars over the page')
})

test('from 1,000 px the page stands still, and the list and the open item each scroll by themselves', () => {
  // by the class alone, without the width: the left side keeps its place until the panel is drawn for the other width
  assert.match(block('main.wide'), / height: 100vh;[^}]*overflow: clip;/)
  for (const own of ['.wide .left-side', '.wide .ev-body']) {
    assert.match(block(own), /flex: 1; min-height: 0;[^}]*overflow: hidden scroll; overscroll-behavior: contain;/, own)
    assert.match(block(`${own}::-webkit-scrollbar-thumb`), /background: /, 'its scroll bar can be seen')
  }
  assert.match(block('.wide .left-side'), /display: block;/, 'a box of its own, unlike under 1,000 px')
  assert.match(block('.wide .left-pane'), /display: flex; flex-direction: column;/)
  // over the list, and never so many that it has no room: the rest of them scrolls
  const standing = block('.wide .standing')
  assert.match(standing, /flex: none;[^}]*max-height: 50%; overflow: hidden auto;[^}]*overscroll-behavior: contain;/)
  assert.match(standing, /scrollbar-gutter: stable;/, 'its rows end where those of the list do, with a bar or without')
  assert.ok(!/scrollbar-width/.test(STYLES), 'it would give the bar to the system, which hides it')
  assert.match(
    block('.wide .above'),
    /max-height: 45%; overflow-y: auto;/,
    'nor does what stands over both push them out'
  )
  assert.ok(!/overflow|height/.test(block('.list-body')))
})

// A word for screen readers alone is placed absolutely. In something that scrolls without a place of its own it would
// belong to the page, which would then be as long as all that scrolls there. Only a browser can show that itself.
test('what scrolls by itself holds what is placed in it, and the page of a wide panel is never longer than the panel', () => {
  const rules = [...STYLES.matchAll(/^ *([^{}@\n]+) \{([^}]*)\}/gm)].map(([, of, rule]) => ({ of: of!, rule: rule! }))
  const isPlaced = (of: string) =>
    rules.some((one) => one.of === of && /position: (?:relative|absolute|sticky|fixed);/.test(one.rule))
  const scrolling = rules
    .filter(({ rule }) => /overflow(?:-[xy])?: [^;]*(?:auto|scroll)/.test(rule))
    .map(({ of }) => of)
  assert.ok(scrolling.includes('.wide .left-side') && scrolling.includes('.wide .ev-body'))
  assert.deepEqual(
    [...scrolling, 'main.wide'].filter((of) => of !== 'html' && !isPlaced(of)),
    []
  )
})

test('that a filter is on stays in sight, at the top of what scrolls', () => {
  assert.match(block('.filter-on'), /position: sticky; top: var\(--head\);/)
  assert.match(block('.wide .left-side'), /--head: 0px;/)
  assert.match(
    block('.wide .filtered > :not(.filter-on) :is(button, a, select, summary, textarea, [tabindex])'),
    /scroll-margin-top: \d\dpx;/,
    'what the keyboard goes to never stays under it'
  )
})

test('under 1,000 px what the sides are made of is not there for the page', () => {
  assert.match(block('.left-pane, .left-side, .above'), /display: contents;/)
})

test('a small picture has one size, read or not', () => {
  assert.match(block('.small-pictures button'), /width: 72px; height: 42px;/)
})

test('the bar of a filter is in the opposite colour of the panel', () => {
  assert.match(block('.filter-bar'), /background: var\(--fg\); color: var\(--surface\);/)
})

test('what comes and goes as an answer leaves takes no room, so nothing on screen moves for it', () => {
  assert.match(block('.status-place'), /position: relative;[^}]* min-height: 28px;/)
  assert.match(
    block('.announce'),
    /position: absolute; top: 0; bottom: 0;/,
    'over the status line, however long what it says'
  )
  assert.match(block('.line-acts'), /opacity: 0; pointer-events: none;/)
  const hides = STYLES.split('\n').filter((line) => /\.when\b.*visibility: hidden/.test(line))
  assert.ok(hides.length === 1 && hides[0]!.startsWith('main:not(.wide) '), 'a wide row has none, and says all it says')
  assert.match(STYLES, /\.line-acts, [^{]*\.row-undo \{ position: absolute;/)
})

test('no rule meant for something else reaches a question box by the name of its state', () => {
  const states = [...new Set([...STYLES.matchAll(/\.qb\.([\w-]+)/g)].map((found) => found[1]!))]
  assert.ok(states.length >= 3, states.join())
  for (const state of states) assert.ok(!new RegExp(`(^|[,}]) *\\.${state} *[,{]`, 'm').test(STYLES), `.${state}`)
})

test('the label in the head of an open thread has a room that does not go by its words, so that the name over the card never wraps anew', () => {
  assert.match(block('.head-end'), /flex: 0 0 \d+%;/)
  assert.ok(STYLES.includes('.thread-head h3, .thread-head > .head-end { flex: 1 0 100%; }'), 'or a line of its own')
})

test('a title keeps a width to read it in beside a label of any length, which gives way', () => {
  // in an open thread each row divides its own width: in a column they share, the longest label takes the room of every title
  for (const list of ['.thread-items ul', '.thread-items ul.bots-named'])
    assert.match(
      block(list),
      /grid-template-columns: auto (fit-content\(150px\) )?minmax\((0|316px), 1fr\) auto;/,
      list
    )
  assert.match(block('.entry > :is(.item-link, .item-name)'), /flex: 1 1 0; min-width: 1[4-9]\dpx/)
  assert.match(block('.entry > :is(.turn, .row-end)'), /flex: 0 1 auto/)
  assert.match(
    block('.thread .line-main, .thread .item > .line-name'),
    /min-width: 1[4-9]\dpx/,
    'its row and its open item'
  )
  assert.match(block('.thread .name'), /flex: 0 1 auto/, "and a bot's long name gives way there too")
  // at the left of a wide panel a title has the first line to itself, beside the age alone, and under it the bot and the
  // label leave room for the question
  assert.match(
    block('.wide .pile-rows .item'),
    /grid-template-columns: auto fit-content\(92px\) minmax\(0, 1fr\) fit-content\(170px\) auto;/
  )
  assert.match(block('.wide .pile-rows .item .title'), /grid-area: 1 \/ 2 \/ 2 \/ 5;/)
  assert.match(block('.wide .pile-rows .whose'), /grid-area: 2 \/ 4 \/ 3 \/ 6;/)
  assert.match(block('.wide .thread .line-main'), /min-width: 1[2-9]\dpx/, 'a pinned thread in its one line')
})

test('a label gives way before the name of the bot, down to where it still says who has to act', () => {
  const shrink = (rule: string) =>
    Number(/flex: 0 (\d+) auto|flex-shrink: (\d+)/.exec(block(rule))?.slice(1).find(Boolean))
  const label = '.thread .item > .whose, .thread > .line > .whose'
  // a part of a pixel off a name already costs it a letter
  assert.ok(shrink(label) >= 10_000 * shrink('.thread .name'), 'the label first, whoever it names')
  assert.ok(!/\.whose:not\(\.else\)/.test(STYLES), 'no label is kept whole at the cost of a name')
  // `À toi : …` and `내 차례: …` in their filled label, and the longest of the quiet ones, take that much
  assert.match(block('.whose'), /min-width: 78px/)
  assert.match(block('.whose.unknown'), /min-width: 110px/)
  assert.match(block('.whose[data-short]'), /min-width: max-content/)
  assert.match(block('.ev-title'), /flex: 1 1 0; min-width: 0;/, 'the title of the open item wraps beside them')
  const editing = STYLES.slice(STYLES.indexOf('\n  .edit-thread .thread-items ul.bots-named {'))
  assert.match(
    editing,
    /^\n[^\n]*fit-content\(150px\) minmax\(160px, 1fr\) auto; \}\n  \.edit-thread \.bots-named \.entry \{ flex-wrap: wrap; \}\n[^\n]*order: 1; flex: 1 0 100%; \}/,
    'a title has its own line while its thread is edited, where a button to take it out stands beside it'
  )
  // what holds a label is never less wide than it and the button beside it
  assert.match(STYLES, /\n@container part \(max-width: 619px\) \{\n  \.edit-thread /)
  for (const rule of ['.row-end', '.pile-rows .when']) assert.ok(!/min-width: 0/.test(block(rule)), rule)
  assert.match(block('.whose'), /grid-template-columns: minmax\(0, max-content\)/)
})

test('the title of an open card never sticks out under its buttons: they take the next line', () => {
  assert.match(block('.thread.open .rows > li > .item'), /min-width: 160px/)
})

test("a bot's name gives way too, and never stands under the words beside it or past the card", () => {
  assert.match(block('.thread-items .name'), /max-width: 100%/)
  assert.match(block('.thread-facts .name'), /max-width: 100%/)
})

test('under 600 px a list in an open thread has two lines for an item: a title and a label have no room in one', () => {
  const narrow = STYLES.slice(STYLES.indexOf('@media (max-width: 599px)'))
  assert.match(narrow, /\.thread-items ul:not\(\.bots-named\) :is\(\.item-link, \.item-name\) \{ grid-area: 2 \/ /)
})

test('the frame of the keyboard goes round the head of a card, clear of its words', () => {
  assert.match(block('.thread.open .item:focus-visible'), /outline-offset: [3-5]px/)
})

test('the arrows under a picture stand in its centre, whatever the notes beside them say, and these end before them', () => {
  const foot = block('.large-foot:has(> .large-step)')
  assert.match(foot, /display: grid; grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\);/)
  // also where no notes are before them
  assert.match(block('.large-foot > .large-step'), /grid-column: 2;/)
  assert.ok(!/\.notes-bar \+ \.large-step/.test(STYLES), 'notes do not push them aside')
  // where there is room for little more than the button, its words wrap: it never reaches the arrows
  assert.match(
    block('.large-foot:has(> .large-step) .notes-bar-in .small-button'),
    /flex-shrink: 1; white-space: normal;/
  )
})

test('which picture of how many it is stands right after its name, marked or not, and a long name gives way to it', () => {
  assert.match(block('.large-name:has(+ .tabular)'), /max-width: max-content;/)
  assert.match(block('.large-name + .tabular'), /flex: none; margin-right: auto;/)
  // the line over the picture, which comes with the marking, asks the same of a name that stood there without it
  assert.match(
    STYLES,
    /\n {2}\.large-head:has\(\.large-says\) \.large-name, \.large-name:has\(\+ \.tabular\) \{ flex: 0 1 auto; max-width: 30%; \}/
  )
})
