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
/** The last declaration of `property` in the rules naming `.stage.<kind>`, or in `.stage` itself. */
const stageProperty = (kind: string, property: string) => {
  const rules = STYLES.split('\n').filter((line) => new RegExp(`\\.stage\\.${kind}\\b[^{]*\\{`).test(line))
  const pick = (css: string) => new RegExp(`(?:^|[;{ ])${property}: ([^;]+);`).exec(css)?.[1]
  return (
    rules
      .map((rule) => pick(rule.slice(rule.indexOf('{'))))
      .filter(Boolean)
      .at(-1) ?? pick(block('.stage'))
  )
}

test('every stage badge, the snoozed one too, is a solid fill under light text at 4.5:1 or more in both themes', () => {
  const kinds = [...Object.keys(t().stage), 'snoozed']
  for (const css of [block(':root'), block(':root.light')])
    for (const kind of kinds) {
      const fill = resolve(stageProperty(kind, 'background') ?? '', css)
      const text = resolve(stageProperty(kind, 'color') ?? '', css)
      assert.ok(/^#[0-9a-f]{6}$/.test(fill), `${kind} is filled solid: ${fill}`)
      assert.ok(/^#[0-9a-f]{6}$/.test(text) && luminance(channels(text)) > 0.85, `${kind} has light text: ${text}`)
      const ratio = contrast(channels(fill), channels(text))
      assert.ok(ratio >= 4.5, `${kind} ${text} on ${fill}: ${ratio.toFixed(2)}:1`)
    }
})

test('a name pill reads apart from a stage badge: lighter weight and no outline', () => {
  const name = block('.name')
  assert.ok(/font-weight: 400/.test(name), 'names are in normal weight')
  assert.ok(/font-weight: 600/.test(block('.stage')), 'stages stay bold')
  assert.ok(!/box-shadow|border:/.test(name), 'names have no outline')
  assert.ok(/border-radius: [34]px/.test(name), 'names have square corners')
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

test('the amber head of what is yours and the green suggested reply read at 4.5:1 or more in both themes', () => {
  for (const selector of ['.turn-head.need > span', '.reply.recommended', '.reply.recommended:hover']) {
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

/** The rules of the wide panel, from 1,000 px. */
const wide = STYLES.slice(STYLES.indexOf('@media (min-width: 1000px)'))

test('the column a card stands in is as wide whatever is open, so nothing on it wraps anew when an item opens', () => {
  const columns = STYLES.split('\n').filter((line) => /\.turns\b.*grid-template-columns/.test(line))
  // one rule from 1,000 px and one for the widest panels: none for a panel with an item open
  assert.deepEqual(
    columns.map((line) => /^\s*([^{]+?) \{/.exec(line)![1]),
    ['.wide .turns', '.wide .turns']
  )
  assert.match(block('html'), /scrollbar-gutter: stable;/, 'the scrollbar has its room, shown or not')
})

test('the details stay in view and scroll by themselves, and the list goes with the page', () => {
  assert.match(wide, /\.wide \.side \{[^}]*position: sticky; top: 12px;/)
  assert.match(wide, /\.wide \.evidence \{[^}]*max-height: calc\(100vh - \d+px\);/)
  assert.match(wide, /\.wide \.ev-body \{[^}]*overflow-y: auto;/)
  assert.ok(!/overflow|height/.test(block('.list-body')))
  assert.match(block('.filter-on'), /position: sticky; top: 0;/, 'that a filter is on stays in sight')
})

test('a small picture has one size, read or not', () => {
  assert.match(block('.small-pictures button'), /width: 72px; height: 42px;/)
})

test('the bar of a filter is in the opposite colour of the panel', () => {
  assert.match(block('.filter-bar'), /background: var\(--fg\); color: var\(--surface\);/)
})

test('what comes and goes as an answer leaves takes no room, so nothing on screen moves for it', () => {
  assert.match(block('.told'), /position: sticky;[^}]* height: 0; margin-bottom: -12px;/, 'less the gap of the page')
  assert.match(block('.announce'), / height: 28px;/, 'one line, however long what it says')
  assert.match(block('.line-acts'), /opacity: 0; pointer-events: none;/)
  assert.match(STYLES, /\.line-acts, [^{]*\.row-undo \{ position: absolute;/)
})

test('no rule meant for something else reaches a question box by the name of its state', () => {
  const states = [...new Set([...STYLES.matchAll(/\.qb\.([\w-]+)/g)].map((found) => found[1]!))]
  assert.ok(states.length >= 3, states.join())
  for (const state of states) assert.ok(!new RegExp(`(^|[,}]) *\\.${state} *[,{]`, 'm').test(STYLES), `.${state}`)
})
