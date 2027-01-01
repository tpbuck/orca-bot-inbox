import { assert, test } from 'orca/testing'
import { plainText, proseOf, toItemDetail } from './detail'
import { inLanguage } from './test-fixtures'

const context = 'La panne du 25/11 a été vue avec 1 h 44 de retard.\nJe propose un service extérieur.'
const questionText = `${context}\n\n1. Je prépare cette surveillance ?\n   - Oui (recommended)\n   - Non\n\n2. Vers quelle heure as-tu su ?`

const raw = {
  item: {
    description: '**Le problème.** Rien ne surveillait.\n\n- API : 504\n- CRM : 502',
    question: {
      eventId: 'ask-1',
      text: questionText,
      decisions: [
        {
          question: 'Je prépare cette surveillance ?',
          replies: [
            { label: 'Oui', recommended: true },
            { label: 'Non', recommended: false }
          ]
        },
        { question: 'Vers quelle heure as-tu su ?', replies: [] }
      ]
    }
  },
  events: [
    { kind: 'made', at: 1, actor: { kind: 'bot' }, data: {} },
    { kind: 'commented', at: 2, actor: { kind: 'bot' }, data: { text: 'Première analyse.\nDétail long.' } },
    { kind: 'status', at: 3, actor: { kind: 'bot' }, data: { from: 'needs_you', to: 'needs_you' } },
    { kind: 'commented', at: 4, actor: { kind: 'owner' }, data: { text: 'Oui, vas-y' } },
    {
      kind: 'status',
      at: 4,
      actor: { kind: 'owner' },
      data: { from: 'needs_you', to: 'in_progress', cause: 'answer' }
    },
    { kind: 'commented', at: 5, actor: { kind: 'bot' }, data: { text: questionText } },
    { kind: 'linked', at: 6, actor: { kind: 'bot' }, data: {} }
  ]
}

test('the decision comes first: every question with its replies, the recommended one marked', () => {
  const detail = toItemDetail(raw)
  assert.deepEqual(detail.decisions, [
    {
      question: 'Je prépare cette surveillance ?',
      replies: [
        { label: 'Oui', recommended: true },
        { label: 'Non', recommended: false }
      ]
    },
    { question: 'Vers quelle heure as-tu su ?', replies: [] }
  ])
  assert.equal(detail.moreDecisions, 0)
  assert.equal(detail.questionId, 'ask-1')
  assert.equal(detail.explanation, context)
  assert.equal(detail.description, raw.item.description)
})

test('the history skips what is already shown above and status changes that change nothing', () => {
  assert.deepEqual(toItemDetail(raw).history, [
    { at: 4, who: 'owner', text: 'Oui, vas-y' },
    { at: 4, who: 'owner', text: 'Passée en En cours après ta réponse' },
    { at: 2, who: 'bot', text: 'Première analyse.' },
    { at: 1, who: 'bot', text: 'Carte créée' }
  ])
})

test('the history speaks English on an English machine', async () => {
  await inLanguage('en', () => {
    assert.deepEqual(
      toItemDetail(raw).history.map((event) => event.text),
      ['Oui, vas-y', 'Moved to In progress after your answer', 'Première analyse.', 'Item created']
    )
    const edited = toItemDetail({
      events: [{ kind: 'edited', at: 1, actor: { kind: 'bot' }, data: { fields: ['title', 'doneMeans'] } }]
    })
    assert.equal(edited.history[0]!.text, 'Edited: title, done criteria')
  })
})

test("without a question, the bot's latest comment explains the item and leaves the history", () => {
  const detail = toItemDetail({
    item: { description: null, question: null },
    events: [
      { kind: 'commented', at: 1, actor: { kind: 'bot' }, data: { text: 'Ancien' } },
      { kind: 'commented', at: 2, actor: { kind: 'bot' }, data: { text: 'Dernier mot, avec un [lien](http://x).' } }
    ]
  })
  assert.deepEqual(detail.decisions, [])
  assert.equal(detail.explanation, 'Dernier mot, avec un [lien](http://x).')
  assert.deepEqual(detail.history, [{ at: 1, who: 'bot', text: 'Ancien' }])
})

test('more than five questions keep five and count the rest; a question with no decision is the ask', () => {
  const decisions = Array.from({ length: 7 }, (_, at) => ({ question: `Q${at + 1} ?`, replies: [] }))
  const many = toItemDetail({ item: { question: { text: 'Contexte', decisions } } })
  assert.deepEqual([many.decisions.length, many.moreDecisions], [5, 2])
  const lone = toItemDetail({ item: { question: { text: 'Première liste, 9 lignes.' } } })
  assert.deepEqual(lone.decisions, [{ question: 'Première liste, 9 lignes.', replies: [] }])
  assert.equal(lone.explanation, null)
  assert.deepEqual(toItemDetail({}), {
    questionId: null,
    decisions: [],
    moreDecisions: 0,
    explanation: null,
    description: null,
    history: [],
    brief: null,
    parts: null,
    pictures: [],
    files: { attached: [], names: [], on: null },
    uncounted: []
  })
})

test('what explains an ask is its text without the decisions, or nothing when it says only them', () => {
  const explained = (text: string, question: string, replies: string[] = []) =>
    toItemDetail({
      item: { question: { text, decisions: [{ question, replies: replies.map((label) => ({ label })) }] } }
    }).explanation
  assert.equal(explained("Pourquoi.\n\nJ'envoie ?\n - Oui", "J'envoie ?", ['Oui']), 'Pourquoi.')
  assert.equal(explained("J'envoie ?", "J'envoie ?"), null)
  assert.equal(
    explained('Pourquoi.\n\nOn y va ?\n   - Oui (recommended)\n   - Non', 'Autre libellé ?', ['Oui', 'Non']),
    'Pourquoi.\n\nOn y va ?'
  )
  assert.equal(plainText('[a](b) **c** `d`'), 'a c d')
  assert.equal(plainText('[a](https://example.com/b_(c)), then [d](e)'), 'a, then d')
})

test('an ask written as a decision brief comes with its sections; other asks have none', () => {
  const brief = `## Your decision\nScope: Garden platform\n\nRotate the garden API key? The old one leaks in logs.\n\n## Risk\nLow.\n- If you say yes: a minute of downtime.\n- If you say no: the key stays exposed.\n- How we'd notice: sign-ins fail.\n- Undo: put the old key back.\n\n## The situation\nThe key shows in logs.\n\n## Evidence and links\n- https://example.com/log`
  const detail = toItemDetail({
    item: {
      question: {
        text: `${brief}\n\nRotate the garden API key?\n   - Rotate it (recommended)\n   - Not now`,
        decisions: [
          {
            question: 'Rotate the garden API key?',
            replies: [
              { label: 'Rotate it', recommended: true },
              { label: 'Not now', recommended: false }
            ]
          }
        ]
      }
    }
  })
  assert.equal(detail.explanation, brief)
  assert.equal(detail.brief?.scope, 'Garden platform')
  assert.equal(detail.brief?.decision, 'Rotate the garden API key? The old one leaks in logs.')
  assert.equal(detail.brief?.risk.rating, 'low')
  assert.equal(detail.brief?.evidence, '- https://example.com/log')
  assert.equal(toItemDetail(raw).brief, null)
})

test('a brief that restates the ask word for word is still read whole, without the ask Orca appends', () => {
  const brief = `**Your decision**\n\nRotate the garden API key?\n\n- **Rotate it** (recommended)\n- **Not now**\n\nThe old key leaks in logs.\n\n**Risk**\n\n**Low.**\n\n- *If you say yes:* a minute of downtime.\n- *If you say no:* the key stays exposed.\n- *How we'd notice:* sign-ins fail.\n- *Undo:* put the old key back.\n\n**The situation**\n\nThe key shows in logs.\n\n**Evidence and links**\n\n- https://example.com/log`
  const detail = toItemDetail({
    item: {
      question: {
        text: `${brief}\n\nRotate the garden API key?\n   - Rotate it (recommended)\n   - Not now`,
        decisions: [
          {
            question: 'Rotate the garden API key?',
            replies: [
              { label: 'Rotate it', recommended: true },
              { label: 'Not now', recommended: false }
            ]
          }
        ]
      }
    }
  })
  assert.equal(detail.brief?.decision, 'The old key leaks in logs.')
  assert.equal(detail.brief?.risk.rating, 'low')
  assert.equal(detail.brief?.evidence, '- https://example.com/log')
})

test('the prose without the decisions Orca appends at its end', () => {
  const decisions = ['Je prépare cette surveillance ?', 'Vers quelle heure as-tu su ?']
  assert.equal(proseOf(questionText, decisions, ['Oui', 'Non']), context)
  assert.equal(
    proseOf('Pourquoi.\n\nOn y va ?\n - Oui\n\nEt après.', ['On y va ?'], ['Oui']),
    'Pourquoi.\n\nOn y va ?\n - Oui\n\nEt après.'
  )
})

test('text that is no whole brief is kept to its end, even past a place that repeats the replies', () => {
  const text = [
    '## Your decision\nWater the beds?\n\n- Yes\n- No',
    '## Risk\n**Low.**\n- If you say yes: wet soil.',
    '## The situation\nThe beds are dry.'
  ].join('\n\n')
  const detail = toItemDetail({
    item: {
      question: {
        text: `${text}\n\n1. Water the beds?\n   - Yes\n   - No`,
        decisions: [{ question: 'Water the beds?', replies: [{ label: 'Yes' }, { label: 'No' }] }]
      }
    }
  })
  assert.equal(detail.brief, null, 'it has no evidence')
  assert.equal(detail.explanation, text)
})

test('questions in the same words are told apart, so that one answer is never sent for both', () => {
  const replies = [{ label: 'Yes', recommended: true }]
  const decisions = ['Go?', 'Go?', 'Then?'].map((question) => ({ question, replies }))
  assert.deepEqual(
    toItemDetail({ item: { question: { text: 'Go?', decisions } } }).decisions.map((one) => one.question),
    ['Go?', 'Go? (2)', 'Then?']
  )
})

test('a file attached to the question is named in its text and told of apart, with the computer it is on', () => {
  const path = '/home/gardener/agent-session-attachments/11111111-2222-4333-8444-555555555555'
  const said = (text: string) => ({ id: 'e1', kind: 'commented', at: 1, actor: { kind: 'bot' }, data: { text } })
  const asking = toItemDetail(
    { item: { question: { eventId: 'e1', text: `Plant it? See @${path}/plan.md` }, description: null }, events: [] },
    'NAS'
  )
  assert.equal(asking.decisions[0]!.question, 'Plant it? See plan.md')
  assert.deepEqual(asking.files, { attached: [], names: ['plan.md'], on: 'NAS' })
  const told = toItemDetail({ item: {}, events: [said(`The plan: @${path}/plan.md`)] })
  assert.equal(told.explanation, 'The plan: plan.md')
  assert.deepEqual(
    told.files,
    { attached: [{ id: 'e1-f0', name: 'plan.md', type: 'text/markdown', at: 1 }], names: [], on: null },
    'one that asks nothing keeps the file its card names'
  )
})

test('a question that takes several answers keeps the mark Orca puts on it, the others have none', () => {
  const replies = [
    { label: 'Beans', recommended: false },
    { label: 'Peas', recommended: false }
  ]
  const { decisions } = toItemDetail({
    item: {
      question: {
        eventId: 'e1',
        text: 'Which seeds?',
        decisions: [
          { question: 'Which seeds?', replies, multi: true },
          { question: 'Which bed?', replies },
          { question: 'Which path?', replies, multi: 'yes' }
        ]
      }
    }
  })
  assert.deepEqual(decisions, [
    { question: 'Which seeds?', replies, several: true },
    { question: 'Which bed?', replies },
    { question: 'Which path?', replies }
  ])
})

test("the current question's own files are to open, by an id and never a path; any other is only named", () => {
  const at = (name: string) => `@/home/gardener/agent-session-attachments/11111111-2222-4333-8444-555555555555/${name}`
  const text = `Which plan?\n\n${at('plan.md')}\n${at('beds.pdf')}`
  const detail = toItemDetail(
    {
      item: { status: 'needs_you', description: `From ${at('older.md')}`, question: { eventId: 'e1', text } },
      events: [{ id: 'e1', kind: 'commented', at: 1, actor: { kind: 'bot' }, data: { ask: {}, text } }]
    },
    'NAS'
  )
  assert.deepEqual(detail.files, {
    attached: [{ id: 'e1-f0', name: 'plan.md', type: 'text/markdown', at: 1 }],
    names: ['beds.pdf', 'older.md'],
    on: 'NAS'
  })
  assert.ok(!JSON.stringify(detail).includes('agent-session-attachments'))
})

test('the lines that say what can be merged are read, not shown: neither above the replies nor in the history', () => {
  const line = 'Ready to merge: https://github.com/example/garden-app/pull/42'
  const comment = (id: string, at: number, text: string) => ({
    id,
    kind: 'commented',
    at,
    actor: { kind: 'bot' },
    data: { text }
  })
  const text = `The beds are drawn.\n\n${line}\n\nMerge it?\n- Yes`
  const shows = (asked: string, events = [comment('e2', 2, asked)]) =>
    toItemDetail({
      item: {
        status: 'needs_you',
        question: { eventId: 'e2', text: asked, decisions: [{ question: 'Merge it?', replies: [{ label: 'Yes' }] }] }
      },
      events
    })
  const detail = shows(text)
  assert.equal(detail.explanation, 'The beds are drawn.')
  assert.deepEqual(detail.history, [])
  const brief = `## Your decision\n${line}\nMerge it?\n\n## Risk\nLow\n\n## The situation\nDry.\n\n## Evidence and links\n- Log\n${line}`
  assert.ok(!JSON.stringify(shows(brief)).includes('Ready to merge'))
  // one that says no more than the ask leaves nothing to explain
  assert.ok(!JSON.stringify(shows(`${line}\n\nMerge it?\n- Yes`)).includes('Ready to merge'))
  // written later, outside the question, it counts for nothing: it stays to be read
  const later = shows(text, [comment('e2', 2, text), comment('e3', 3, line)])
  assert.deepEqual(
    later.history.map((one) => one.text),
    [line]
  )
})
