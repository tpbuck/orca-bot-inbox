// For tests of the keyboard on the rows of the list, as wide as it can be with cards that open in them: five made-up items, where the keyboard is, and keys as the page
// hears them.
import type { BotItem } from '../protocol'
import type { MountedNode } from './mounted'
import { ask, BOT, inEnglish, panel, sent, type Panel, type World } from './whole-panel'

export const HOUR = 3_600_000
/** The time to take an answer back, and for which its row says that it was sent. */
export const LEAVES = 4_500
export const SAID = 6_000
/** Longer than a key waits after the keyboard was moved. */
export const A_MOMENT = 1_000

export const working: Partial<BotItem> = { status: 'in_progress', question: null, questionId: null, quickReply: null }
export const five = () => [1, 2, 3, 4, 5].map((number) => ask(number))
/** The same items, some of them changed. */
export const but = (items: BotItem[], changed: Record<number, Partial<BotItem>>) =>
  items.map((one) => ({ ...one, ...changed[one.number] }))

export const focused = () => document.activeElement as unknown as MountedNode
/** The item whose row or card the keyboard is in, null for none. */
export const on = () => {
  const row = focused()?.closest('li')
  const id =
    focused()?.closest('.open-item')?.attributes['data-key'] ??
    row?.attributes.id ??
    row?.parentNode?.closest('li')?.attributes.id
  return id ? Number(id.split('#')[1]) : null
}
export const rows = ({ root }: Panel) =>
  root.all('.pile-rows button.item').map((one) => Number(one.attributes['data-key']!.split('#')[1]))
export const rowOf = ({ root }: Panel, number: number) =>
  root.querySelector(`button.item[data-key="${BOT}#${number}"]`)!
/** The keyboard goes there by a key, as the page hears it. */
export const goTo = async (here: Panel, number: number) => {
  await here.fire('window keydown', { key: 'Tab', target: here.root })
  rowOf(here, number).focus()
  await here.fire('document focusin', {})
  await here.settle(A_MOMENT)
}
/** J or K, and that the keyboard left where it was, which a browser tells the page. */
export const go = async (here: Panel, key: string) => {
  await here.key(key)
  await here.fire('document focusout', {})
}
/** Gives the row's own reply with the keyboard, as Enter on its button does. */
export const reply = async (here: Panel, number: number) => {
  const button = rowOf(here, number).parentNode!.all('.line-acts .send')[0]!
  button.focus()
  await here.fire('window keydown', { key: 'Enter', target: button })
  button.send('click', { detail: 0 })
  await here.settle(200)
}
export const answered = ({ asked }: Panel) => sent(asked).map((one) => (one as { number: number }).number)
export const inList = (check: (here: Panel) => Promise<void>, items = five(), world: World = {}) =>
  inEnglish(() => panel(items, [], check, {}, {}, { width: 999, ...world }))
