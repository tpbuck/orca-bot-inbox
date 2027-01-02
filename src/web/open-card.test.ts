// The one place that finds the open card, and the row it was opened from.
import { assert, test } from 'orca/testing'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { openCard, openRow } from './keys'
import { BOT, four, inEnglish, panel, pin, pressLine, rowOf } from './whole-panel'

test(
  'the open card is found in the list and in a pinned thread, with its row, and none while none is open',
  inEnglish(() =>
    panel(four(), [pin(1)], async (on) => {
      assert.equal(openCard(), null)
      assert.equal(openRow(), null)
      await pressLine(on, 0)
      assert.equal(openCard()?.getAttribute('id'), `item-${BOT}#1`)
      assert.equal(openRow(), rowOf(on, 1) as never)
      rowOf(on, 3).press()
      await on.settle()
      assert.equal(openCard()?.getAttribute('id'), `item-${BOT}#3`)
      assert.equal(openRow(), rowOf(on, 3) as never)
    })
  )
)

test('nothing else in the panel looks for the open card by itself', () => {
  const here = join(process.cwd(), 'src/web')
  const looking = readdirSync(here).filter(
    (name) =>
      /\.ts$/.test(name) &&
      !/\.test\.ts$|^(?:whole-panel|style|keys)\.ts$/.test(name) &&
      /['"`. ]li\.expanded/.test(readFileSync(join(here, name), 'utf8'))
  )
  assert.deepEqual(looking, [])
})
