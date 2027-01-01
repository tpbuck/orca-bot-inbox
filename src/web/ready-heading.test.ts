// The heading of what is ready to merge, in the whole panel: it gives the number as every other place does.
import { assert, test } from 'orca/testing'
import type { PrQuality } from '../protocol'
import { ask, BOT, inEnglish, panel, words } from './whole-panel'

const repo = 'example/garden-app'
const merging = (number: number) =>
  ask(number, {
    prs: [{ repo, number, url: `https://github.com/${repo}/pull/${number}`, title: null, state: 'open', checks: null }],
    saidReady: [`${repo}#${number}`]
  })
const merge = { base: 'main', head: 'a1', mergeable: 'MERGEABLE' as const, changesRequested: false }
const read = (number: number): PrQuality => ({ repo, number, state: 'none', checks: [], merge })

test(
  'the heading says in words what is not known yet beside the number',
  inEnglish(async () => {
    const quality: Record<string, PrQuality[]> = {
      [`${BOT}#1`]: [read(1)],
      [`${BOT}#2`]: [{ repo, number: 2, state: 'reading' }],
      [`${BOT}#3`]: [{ repo, number: 3, state: 'failed', reason: 'offline' }]
    }
    const items = [merging(1), merging(2), merging(3)]
    await panel(
      items,
      [],
      async ({ root, change }) => {
        const heading = () => words(root, '.pile-rows .part')[0]
        assert.equal(heading(), "Ready to merge 1, checking 1 more, couldn't check 1")
        quality[`${BOT}#2`] = [read(2)]
        quality[`${BOT}#3`] = [read(3)]
        await change(items)
        assert.equal(heading(), 'Ready to merge 3')
      },
      quality
    )
  })
)
