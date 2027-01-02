// A card whose bot asks "Merge this pull request?", and writes nothing under "Your decision": it leaves the
// question out, and shows it as soon as that button is not there. Every word the bot does write there is shown. What
// changes by itself moves no button from under the pointer.
import { assert, test } from 'orca/testing'
import { toItemDetail } from '../detail'
import { readyLines } from '../ready-lines'
import type { BotItem, ItemDetail, PrQuality } from '../protocol'
import {
  ask,
  BOT,
  inEnglish,
  mouse,
  panel,
  pin,
  repliesSent,
  scrollerAt,
  toMerge,
  words,
  type Panel,
  type World
} from './whole-panel'
import { asksOnlyToMerge } from './merge-view'
import { MountedNode } from './mounted'

/** The one sentence a bot uses for it. */
const ASK = 'Merge this pull request?'
const LINE = 'Ready to merge: https://github.com/example/garden-app/pull/42'
/** The comment as a bot writes it, with this under "Your decision". */
const comment = (decision: string) => `## Your decision
${decision}

## Risk
**Low**
- If you say yes: damp trays.
- If you say no: dry trays.

## The situation
Seeds dry out.

## Evidence and links
- The tray log.`
const ONLY = `Scope: Garden planner\n${LINE}`
const REPLIES = ['I merged it', 'Not yet: I write why'].map((label, at) => ({ label, recommended: at === 0 }))
const PLAN = { id: 'f1', name: 'plan.html', type: 'text/html' as const, size: 900 }
const KEY = `${BOT}#1`
const READY = toMerge(1).quality[KEY]![0]!
const READING: PrQuality = { repo: READY.repo, number: READY.number, state: 'reading' }

type Given = {
  decision?: string
  questions?: string[]
  item?: Partial<BotItem>
  detail?: Partial<ItemDetail>
  quality?: PrQuality
  world?: World
  pinned?: boolean
  /** What comes of a merge. */
  merged?: Record<string, unknown>
}
/** What is read of an item whose bot asks those questions, with this under "Your decision". */
const readOf = (decision: string, questions: string[]) => {
  const decisions = questions.map((question) => ({ question, replies: REPLIES }))
  return toItemDetail({ item: { question: { eventId: 'q1', text: comment(decision), decisions } } })
}
type Check = (on: Panel, reads: (quality: PrQuality, item?: Partial<BotItem>) => Promise<void>) => Promise<void>
/** The open card of an item asked with that comment; `reads` is what GitHub, and the board, say of it from then on. */
const card = (given: Given, check: Check): Promise<void> => {
  const { decision = ONLY, questions = [ASK] } = given
  const saidReady = readyLines(comment(decision)).map(({ repo, number }) => `${repo}#${number}`)
  const named = { question: questions[0]!, title: 'Garden planner: seeds dry out', saidReady }
  const one = toMerge(1, { ...named, ...given.item }).item
  const quality: Record<string, PrQuality[]> = { [KEY]: [given.quality ?? READY] }
  const read = readOf(decision, questions)
  return panel(
    [one],
    given.pinned ? [pin(1)] : [],
    (on) =>
      check(on, async (now, changed = {}) => {
        quality[KEY] = [now]
        await on.change([{ ...one, ...changed }])
      }),
    quality,
    given.merged,
    {
      opened: 1,
      details: () => ({ ...read, files: { attached: [PLAN], names: [], on: null }, ...given.detail }),
      ...given.world
    }
  )
}
const isHidden = (node: MountedNode) => node.matches('.visually-hidden')
/** The question and the text of "Your decision", as far as they are seen. */
const opening = ({ root }: Panel) => [
  ...root
    .all('.detail .q, .detail .aq')
    .filter((node) => !isHidden(node))
    .map((node) => node.text.trim()),
  ...words(root, '.detail .why')
]
const sees = (on: Panel, seen: string[], message?: string) => assert.deepEqual(opening(on), seen, message)
const merges = ({ root }: Panel) => root.all('.merge-button').length

test(
  'a card whose bot only asks for the merge leaves the question out',
  inEnglish(async () => {
    for (const decision of [ONLY, LINE, `**Scope:** Garden planner\n\n**${LINE}**\n`])
      await card({ decision }, async (on) => {
        assert.equal(merges(on), 1)
        sees(on, [], decision)
        assert.deepEqual(words(on.root, '.scope'), decision === LINE ? [] : ['Scope: Garden planner'])
        const text = on.root.all('.ask-block')[0]!.text
        for (const part of ['plan.html', 'Seeds dry out.', 'damp trays.', 'Not yet'])
          assert.ok(text.includes(part), part)
      })
    for (const question of ['merge this pull request?', '  MERGE this Pull Request? '])
      await card({ questions: [question] }, async (on) => sees(on, [], question))
  })
)

test(
  'whatever else stands under "Your decision" is shown, every word of it, with the question',
  inEnglish(async () => {
    for (const said of [
      'Press Merge on this card.',
      'I do not recommend merging.',
      'I recommend yes.',
      'Two tests fail.',
      'Ich rate davon ab.',
      'Needed.',
      'Scope: the shed too',
      'Ready to merge: 43'
    ])
      await card({ decision: `${ONLY}\n\n${said}` }, async (on) => {
        assert.equal(merges(on), 1)
        sees(on, [ASK, said])
      })
    await card({ decision: `I advise against it.\n${ONLY}` }, async (on) => sees(on, [ASK, 'I advise against it.']))
    await card({ decision: `${ONLY} because it is late` }, async (on) => {
      assert.equal(merges(on), 0, 'such a line counts for nothing')
      sees(on, [ASK, `${LINE} because it is late`])
    })
  })
)

test(
  'the question or a reply said again there is something too: the card shows the question, once',
  inEnglish(async () => {
    for (const said of [ASK, '- I merged it'])
      await card({ decision: `${ONLY}\n\n${said}` }, async (on) => sees(on, [ASK], said))
  })
)

test(
  'every question but that one sentence is shown, whatever it starts with',
  inEnglish(async () => {
    for (const question of [
      'Merge the trays and empty the shed for good?',
      'Merge pull request 43?',
      'Merge with which colours?',
      'Merge without the review?',
      'Merge 12 or 14?',
      'Merge, then deploy tonight?',
      'Merge although two tests fail?',
      'Merge the trays? It deletes all old photos.',
      'Merge both pull requests?',
      'Merge conflict: keep mine or yours?',
      'Merge this pull request? It deletes all old photos.',
      'Merge this pull request and the next?',
      'Merge this pull request',
      'Merge pull request 42?',
      'Merge it?',
      'Merge',
      'Merge the repair of the seed trays (Garden planner 1.4.2)?',
      'Shall I merge this pull request?',
      'Merger les bacs?',
      'Merge jetzt?',
      '병합할까요?'
    ])
      await card({ questions: [question] }, async (on) => {
        assert.equal(merges(on), 1)
        sees(on, [question])
        assert.equal(on.root.all('.replies')[0]!.attributes.title, undefined)
      })
  })
)

test(
  'that sentence shows when the merge does not answer it, by the rule the worker goes by',
  inEnglish(async () => {
    const replies = (...labels: string[]) => labels.map((label, at) => ({ label, recommended: at === 0 }))
    for (const [decision, seen] of [
      [{ replies: replies('Yes', 'No') }, [ASK]],
      [{ replies: replies('Green', 'Red') }, [ASK]],
      [{ replies: replies('I merged it', 'Merge it') }, [ASK]],
      [{ replies: REPLIES, several: true as const }, [ASK]],
      [{ replies: replies('Merge it', 'Not yet') }, []]
    ] as const)
      await card({ detail: { decisions: [{ question: ASK, ...decision }] as ItemDetail['decisions'] } }, async (on) => {
        assert.equal(merges(on), 1)
        sees(on, [...seen], JSON.stringify(decision))
      })
    // another pull request of the item is left to merge, or one that is over
    const other = { repo: READY.repo, number: 43, url: 'https://github.com/example/garden-app/pull/43', title: null }
    const [own] = toMerge(1).item.prs
    for (const [state, seen] of [
      ['open', [ASK]],
      [null, [ASK]],
      ['merged', []],
      ['closed', []]
    ] as const)
      await card({ item: { prs: [own!, { ...other, state, checks: null }] } }, async (on) => {
        assert.equal(merges(on), 1)
        sees(on, [...seen], `${state}`)
      })
    // merged from this panel, Orca not knowing yet
    const merged = ['example/garden-app#43']
    await card({ item: { prs: [own!, { ...other, state: 'open', checks: null }], merged } }, async (on) => sees(on, []))
  })
)

test(
  'one of several questions, or one without a brief, is shown',
  inEnglish(async () => {
    await card({ questions: [ASK, 'Merge the shed?'] }, async (on) =>
      assert.ok(!on.root.all('.q').some(isHidden) && on.root.text.includes(ASK))
    )
    const { item, quality } = toMerge(1)
    const { brief, decisions } = readOf(ONLY, [ASK, 'Merge the shed?'])
    for (const many of [1, 2]) {
      const detail = { questionId: 'q1', brief, decisions: decisions.slice(0, many) }
      assert.equal(asksOnlyToMerge(item, detail, quality[KEY]!, []), many === 1)
    }
    await card({ detail: { brief: null, explanation: 'It repairs the trays.' } }, async (on) => {
      sees(on, [ASK])
      assert.deepEqual(words(on.root, '.explanation'), ['It repairs the trays.'])
    })
  })
)

test(
  'the button must be the one of the one pull request the bot calls ready, and of the question on the card',
  inEnglish(async () => {
    const two = `${ONLY}\nReady to merge: https://github.com/example/garden-app/pull/43`
    await card({ decision: two }, async (on) => {
      assert.equal(merges(on), 1)
      sees(on, [ASK])
    })
    await card({ detail: { questionId: 'q0' } }, async (on) => sees(on, [ASK]))
  })
)

test(
  'the question left out is still in the row, read aloud at its place, on the replies and in the answer',
  inEnglish(() =>
    card({}, async (on) => {
      const [question] = on.root.all('.ask-block .q')
      assert.equal(question!.text.trim(), ASK)
      assert.ok(isHidden(question!))
      const row = on.root.querySelector(`button.item[data-key="${KEY}"]`)!
      assert.ok(row.attributes.title!.includes(ASK))
      const [replies] = on.root.all('.replies')
      assert.equal(replies!.attributes['aria-label'], ASK)
      assert.equal(replies!.attributes.title, ASK)
      await on.press('Not yet: I write why')
      // the card folded; opened again, it has the question in full beside the answer on its way
      assert.deepEqual(on.root.all('li.expanded'), [])
      await on.settle(1_000)
      await mouse(on, on.root.querySelector(`button.item[data-key="${KEY}"]`)!)
      await on.settle()
      sees(on, [ASK])
      await on.settle(6_000)
      assert.deepEqual(repliesSent(on.asked), [['Not yet: I write why']])
      const [sent] = on.asked.filter(({ name }) => name === 'item.answer')
      assert.equal((sent!.input as { answers: { question: string }[] }).answers[0]!.question, ASK)
    })
  )
)

for (const width of [380, 999])
  for (const pinned of [false, true])
    test(
      `answered, it folds, and Undo on its row opens it as it was, the question left out (${width} px${pinned ? ', pinned' : ''})`,
      inEnglish(async () => {
        for (const label of ['I merged it', 'Not yet: I write why'])
          for (const typed of ['', 'Too wet'])
            await card({ world: { width }, pinned }, async (on) => {
              const open = () => on.root.all('li.expanded')
              const replyOf = () => on.root.all('.reply').find((one) => one.text.includes(label))!
              const shown = () => open().map((one) => one.text.replace(/\s+/g, ' '))
              if (typed) await on.type(typed, on.root.all('.own')[0])
              const before = shown()
              await mouse(on, replyOf())
              assert.deepEqual(open(), [])
              const undos = on.root.all('button.row-undo')
              assert.equal(undos.length, 1)
              await on.settle(1_000)
              await mouse(on, undos[0]!)
              await on.settle(1_000)
              assert.deepEqual(shown(), before)
              sees(on, [])
              assert.equal(merges(on), 1)
              assert.equal(on.root.all('.own')[0]!.attributes.value ?? '', typed)
              assert.equal(document.activeElement, replyOf() as never)
              await on.settle(6_000)
              assert.deepEqual(repliesSent(on.asked), [])
              await mouse(on, replyOf())
              await on.settle(6_000)
              assert.deepEqual(repliesSent(on.asked).length, 1)
              assert.deepEqual(open(), [])
            })
      })
    )

/** The item's row, where the keyboard is as the card was opened; or nothing. */
const rowIn = ({ root }: Panel) => root.querySelector(`button.item[data-key="${KEY}"]`)!
const repliesIn = ({ root }: Panel) => root.all('.detail .replies')[0]!
const SHOWN = 'Merge the trays and empty the shed for good?'
for (const width of [380, 1087, 1585])
  for (const question of [ASK, SHOWN])
    test(
      `the number keys answer and go to the own words, with the question ${question === ASK ? 'left out' : 'shown'} (${width} px)`,
      inEnglish(async () => {
        for (const from of ['its row', 'nothing'])
          for (const [key, reply] of [
            ['1', 'I merged it'],
            ['2', 'Not yet: I write why'],
            ['3', null],
            ['4', null]
          ] as const)
            await card({ questions: [question], world: { width } }, async (on) => {
              sees(on, question === ASK ? [] : [SHOWN])
              const target = from === 'nothing' ? on.root.all('body')[0]! : rowIn(on)
              target.focus()
              await on.key(key, target)
              const isInField = document.activeElement === (on.root.all('.own')[0] as never)
              assert.equal(isInField, key === '3', `${key} from ${from}`)
              await on.settle(6_000)
              assert.deepEqual(repliesSent(on.asked), reply === null ? [] : [[reply]], `${key} from ${from}`)
            })
      })
    )

test(
  'with the question left out a number key needs its reply in sight, and nothing else; with it shown, both',
  inEnglish(async () => {
    const sentBy = async (question: string, hide: (on: Panel) => MountedNode[]) => {
      let sent: string[][] = []
      await card({ questions: [question] }, async (on) => {
        for (const one of hide(on)) one.away = true
        rowIn(on).focus()
        await on.key('1', rowIn(on))
        await on.settle(6_000)
        sent = repliesSent(on.asked)
      })
      return sent
    }
    // all over the replies is scrolled off
    const over = ({ root }: Panel) =>
      ['.q', '.merge', '.scope', '.brief-situation', '.brief-risk'].flatMap((match) => root.all(`.detail ${match}`))
    assert.deepEqual(await sentBy(ASK, over), [['I merged it']])
    assert.deepEqual(await sentBy(SHOWN, over), [])
    for (const question of [ASK, SHOWN]) {
      assert.deepEqual(await sentBy(question, (on) => [repliesIn(on)]), [], 'all replies out of sight')
      assert.deepEqual(await sentBy(question, (on) => [repliesIn(on).childNodes[0]!]), [], 'its reply out of sight')
    }
  })
)

test(
  'the confirm names the item where the title of the pull request is not known',
  inEnglish(async () => {
    for (const title of [null, 'Repair the pump']) {
      const [own] = toMerge(1).item.prs
      await card({ item: { prs: [{ ...own!, title }] } }, async (on) => {
        const what = () => words(on.root, '.merge-what')
        assert.deepEqual(what(), [])
        on.root.all('.merge-button')[0]!.press()
        await on.settle()
        assert.deepEqual(what(), [title ?? 'Garden planner: seeds dry out'])
      })
    }
  })
)

test(
  'a merge from the card that answers its question folds it, with nothing to take back',
  inEnglish(() =>
    card({ merged: { merged: true, told: true, answered: true } }, async (on) => {
      for (let press = 0; press < 2; press++) {
        await mouse(on, on.root.all('.merge-button')[0]!)
        await on.settle(1_000)
      }
      assert.deepEqual(on.root.all('li.expanded'), [])
      assert.deepEqual(on.root.all('button.row-undo'), [])
      assert.deepEqual(repliesSent(on.asked), [])
      assert.equal(on.asked.filter(({ name }) => name === 'pr.merge').length, 1)
    })
  )
)

test(
  'without its Merge button the card shows the question',
  inEnglish(async () => {
    const merge = READY.merge!
    for (const quality of [
      READING,
      { ...READY, state: 'draft' as const },
      { ...READY, merge: { ...merge, mergeable: 'CONFLICTING' as const } },
      { ...READY, merge: { ...merge, mergeable: 'UNKNOWN' as const }, checking: true },
      { ...READY, checks: [{ name: 'test', state: 'fail' as const }] },
      { ...READY, newCommits: true },
      { repo: READY.repo, number: READY.number, state: 'failed' as const, reason: 'GitHub not reachable' }
    ] as PrQuality[])
      await card({ quality }, async (on) => {
        assert.equal(merges(on), 0)
        sees(on, [ASK], JSON.stringify(quality))
      })
    await card({ decision: 'Scope: Garden planner' }, async (on) => sees(on, [ASK]))
    await card({ item: { merged: ['example/garden-app#42'] } }, async (on) => sees(on, [ASK]))
  })
)

test(
  'it comes back as the button goes and leaves as it comes, and the words being typed stay in their field',
  inEnglish(() =>
    card({ quality: READING }, async (on, reads) => {
      sees(on, [ASK])
      const [field] = on.root.all('.own')
      field!.focus()
      await on.type('Too wet', field)
      for (const [quality, seen] of [
        [READY, []],
        [{ ...READY, newCommits: true }, [ASK]]
      ] as const) {
        await reads(quality as PrQuality)
        sees(on, [...seen])
        assert.equal(on.root.all('.own')[0], field)
        assert.equal(document.activeElement, field as never)
      }
    })
  )
)

test(
  'it stays out while the merge is confirmed, and shows once the merge is under way and made',
  inEnglish(async () => {
    let made = () => {}
    const mergeTakes = new Promise<void>((done) => (made = done))
    await card({ world: { mergeTakes } }, async (on) => {
      on.root.all('.merge-button')[0]!.press()
      await on.settle()
      assert.equal(on.root.all('.merge-confirm').length, 1)
      sees(on, [])
      on.root.all('.merge-button')[0]!.press()
      await on.settle()
      assert.equal(merges(on), 0)
      sees(on, [ASK])
      made()
      await on.settle()
      assert.equal(on.root.all('.merge-done').length, 1)
      sees(on, [ASK])
    })
  })
)

test(
  'what GitHub made of a merge: refused, the button is there to press again; changed since, it is not',
  inEnglish(async () => {
    for (const [changed, seen] of [
      [false, []],
      [true, [ASK]]
    ] as const)
      await card({ merged: { merged: false, changed, reason: 'Not now' } }, async (on) => {
        for (let press = 0; press < 2; press++) {
          on.root.all('.merge-button')[0]!.press()
          await on.settle()
        }
        assert.ok(on.root.all('.merge-error')[0]!.text.includes('Not now'))
        assert.equal(merges(on), changed ? 0 : 1)
        sees(on, [...seen])
      })
  })
)

test(
  'once the bot asks something else, the question on the card shows while words typed for it are there',
  inEnglish(() => {
    const detail: Partial<ItemDetail> = {}
    return card({ detail }, async (on, reads) => {
      sees(on, [])
      const [field] = on.root.all('.own')
      field!.focus()
      await on.type('Too wet', field)
      // both are read: the card keeps the old one for the words
      detail.questionId = 'q2'
      await reads(READY, { questionId: 'q2', question: 'Merge the pump?' })
      sees(on, [ASK])
    })
  })
)

/** A row of the list under the card, or over it, with its button; `remove` takes it away again. */
const otherRow = ({ root }: Panel) => {
  const row = root.all('.left')[0]!.appendChild(new MountedNode('li'))
  row.setAttribute('id', 'item-Seed Keeper#9')
  const button = row.appendChild(new MountedNode('button'))
  return { row, button, remove: () => row.parentNode!.removeChild(row) }
}
/** What the card scrolls in: the page, or from 1,000 px the item at the right. */
let scroller: { scrollTop: number } = { scrollTop: 0 }
/** Gives an element a place on screen that follows that scroll, and what is drawn over it. */
const standsAt = (element: MountedNode, top: () => number, height: () => number = () => 10) => {
  element.getBoundingClientRect = () => {
    const at = top() - scroller.scrollTop
    return { left: 0, top: at, width: 100, height: height(), right: 100, bottom: at + height() }
  }
}
const scrolled = () => scroller.scrollTop
type Where =
  'a reply' | 'nothing' | 'a row below' | 'a row above' | 'the head of the card' | 'a text' | 'the Merge button'
/**
 * Runs the check with that scrolled by 200 and the pointer there. The question is 90 px high, the next one 150. What is
 * drawn with it puts the card 60 px lower where the pointer is over its body, and a row there 30.
 */
const resting = (
  where: Where,
  check: (on: Panel, reads: Parameters<Check>[1], row: MountedNode, detail: Partial<ItemDetail>) => Promise<void>,
  width = 380
) => {
  const detail: Partial<ItemDetail> = {}
  return card({ detail, world: { width } }, async (on, reads) => {
    const isApart = width >= 1_000
    scroller = isApart ? on.root.all('.ev-body')[0]! : scrollerAt(on.root, width)
    const { row, button, remove } = otherRow(on)
    const isOver = where === 'a row above' || where === 'the head of the card'
    const more = () => (opening(on).includes(NEXT) ? 150 : opening(on).length ? 90 : 0)
    const moved = () => (isOver && more() ? 60 : 0)
    const [listed, head, body, reply, text, merge] = [
      isApart ? '.open-item' : 'li.expanded',
      isApart ? '.ev-head' : 'li.expanded .item',
      '.detail',
      '.reply',
      '.brief-situation',
      '.merge-button'
    ].map((match) => on.root.all(match)[0]!)
    standsAt(
      listed!,
      () => (isApart ? scrolled() : 300 + moved()),
      () => 400 + more()
    )
    standsAt(head!, () => (isApart ? scrolled() : 300))
    standsAt(body!, () => 340 + moved())
    for (const one of [reply!, text!]) standsAt(one, () => 500 + moved() + more())
    // what is taken out of the page stands nowhere
    standsAt(merge!, () => (merge!.isConnected ? 450 : scrolled()))
    standsAt(row, () => (where === 'a row above' ? 250 + moved() / 2 : 720 + moved() + more()))
    MountedNode.hovered = {
      'a reply': reply!,
      nothing: null,
      'a row below': button,
      'a row above': button,
      'the head of the card': head!,
      'a text': text!,
      'the Merge button': merge!
    }[where]
    try {
      scroller.scrollTop = 200
      await check(on, reads, row, detail)
    } finally {
      MountedNode.hovered = null
      remove()
    }
  })
}
const NEXT = 'Shall I paint the trays?'
const GONE: PrQuality = { ...READY, newCommits: true }

test(
  'a button the pointer rests on stays where it is as the question comes or goes; with the pointer elsewhere, or on a button that goes, the card does',
  inEnglish(async () => {
    for (const width of [380, 1_390])
      for (const where of ['a reply', 'a row below', 'nothing', 'a text', 'the Merge button'] as const) {
        // the rows are at the other side there
        if (width > 1_000 && where === 'a row below') continue
        await resting(
          where,
          async (on, reads) => {
            await reads(GONE)
            sees(on, [ASK])
            assert.equal(scrolled(), where === 'a reply' || where === 'a row below' ? 290 : 200, `${where} ${width}`)
            await reads(READY)
            sees(on, [])
            assert.equal(scrolled(), 200, `${where} ${width}`)
            if (width > 1_000)
              for (const still of [document.documentElement, on.root.all('.left-side')[0]!])
                assert.equal(still.scrollTop, 0, 'the page and the list stand still')
          },
          width
        )
      }
  })
)

test(
  'with the pointer on a row over the card, or on its head, the card stays as it always did',
  inEnglish(async () => {
    for (const where of ['a row above', 'the head of the card'] as const)
      await resting(where, async (on, reads) => {
        await reads(GONE)
        sees(on, [ASK])
        assert.equal(scrolled(), 260, where)
      })
  })
)

test(
  'a question that is replaced does not move the page for a reply that is about to go',
  inEnglish(async () => {
    for (const where of ['a reply', 'a row below'] as const)
      await resting(where, async (on, reads, _, detail) => {
        // the board says it first, with the question on the card shown again, then the card has read it
        Object.assign(detail, { questionId: 'q2', decisions: [{ question: NEXT, replies: REPLIES }] })
        await reads(READY, { questionId: 'q2', question: NEXT })
        sees(on, [NEXT])
        assert.equal(scrolled(), 200, where)
      })
  })
)

test(
  'what a press or a key changes at once is held by the part it was in, not by the button under the pointer',
  inEnglish(() =>
    resting('a reply', async (on, reads) => {
      const pressed = on.fire('document keydown', { key: 'Shift', target: on.root.all('.detail')[0] })
      await reads(GONE)
      await pressed
      sees(on, [ASK])
      assert.equal(scrolled(), 200)
    })
  )
)

test(
  'a row the pointer rests on below the card is not followed to another place among the rows',
  inEnglish(() =>
    resting('a row below', async (on, reads, row) => {
      // what is drawn with the question puts another row before it
      const own = row.attributes.id!
      const id = () => (opening(on).length ? `${own}0` : own)
      Object.defineProperty(row.attributes, 'id', { get: id, configurable: true })
      await reads(GONE)
      sees(on, [ASK])
      assert.equal(scrolled(), 200)
    })
  )
)
