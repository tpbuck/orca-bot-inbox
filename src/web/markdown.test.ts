import { assert, test } from 'orca/testing'
import { parseInline, parseMarkdown } from './markdown'

test('blocks: headings, paragraphs joined across lines, lists, code, rules and quotes', () => {
  const blocks = parseMarkdown(
    '### Détail\n\nPremière ligne\nsuite.\n\n- un\n- deux\n  suite de deux\n1. a\n2. b\n\n```\nx = 1\n```\n---\n> note'
  )
  assert.deepEqual(
    blocks.map((block) => block.kind),
    ['heading', 'paragraph', 'list', 'list', 'code', 'rule', 'quote']
  )
  assert.deepEqual(blocks[1], { kind: 'paragraph', inline: [{ kind: 'text', text: 'Première ligne suite.' }] })
  assert.deepEqual(blocks[2], {
    kind: 'list',
    ordered: false,
    items: [
      [{ kind: 'text', text: 'un' }],
      [
        { kind: 'text', text: 'deux' },
        { kind: 'text', text: ' suite de deux' }
      ]
    ]
  })
  assert.equal(blocks[3].kind === 'list' && blocks[3].ordered, true)
  assert.deepEqual(blocks[4], { kind: 'code', text: 'x = 1' })
})

test('inline: bold, italics and code, links reduced to their text, no markup passed through', () => {
  assert.deepEqual(parseInline('**Le problème.** voir `cmd` et [PR 140](https://x) *vite* <b>'), [
    { kind: 'strong', text: 'Le problème.' },
    { kind: 'text', text: ' voir ' },
    { kind: 'code', text: 'cmd' },
    { kind: 'text', text: ' et ' },
    { kind: 'text', text: 'PR 140' },
    { kind: 'text', text: ' ' },
    { kind: 'em', text: 'vite' },
    { kind: 'text', text: ' <b>' }
  ])
})

test('a French question mark stays on the line of its word, and code keeps its spaces', () => {
  assert.deepEqual(parseInline('Tu crées le jeton ? `a ? b` « oui »'), [
    { kind: 'text', text: 'Tu crées le jeton\u00a0? ' },
    { kind: 'code', text: 'a ? b' },
    { kind: 'text', text: ' «\u00a0oui\u00a0»' }
  ])
})

test('with links on, http and https links and bare URLs become links; anything else stays text', () => {
  assert.deepEqual(
    parseInline(
      'See [PR 12](https://github.com/example/garden/pull/12), [notes](file:///tmp/x) and `https://in.code`',
      {
        links: true
      }
    ),
    [
      { kind: 'text', text: 'See ' },
      { kind: 'link', text: 'PR 12', href: 'https://github.com/example/garden/pull/12' },
      { kind: 'text', text: ', ' },
      { kind: 'text', text: 'notes' },
      { kind: 'text', text: ' and ' },
      { kind: 'code', text: 'https://in.code' }
    ]
  )
  assert.deepEqual(parseInline('Merge it (http://example.com/a?b=1)? Then javascript:alert(1).', { links: true }), [
    { kind: 'text', text: 'Merge it (' },
    { kind: 'link', text: 'http://example.com/a?b=1', href: 'http://example.com/a?b=1' },
    { kind: 'text', text: ')? Then javascript:alert(1).' }
  ])
  assert.deepEqual(parseInline('Open https://example.com/x.', { links: true }), [
    { kind: 'text', text: 'Open ' },
    { kind: 'link', text: 'https://example.com/x', href: 'https://example.com/x' },
    { kind: 'text', text: '.' }
  ])
})

test('links stay text unless asked for, and blocks pass the choice down', () => {
  assert.deepEqual(parseInline('https://example.com'), [{ kind: 'text', text: 'https://example.com' }])
  assert.deepEqual(parseMarkdown('- https://example.com/a', { links: true }), [
    {
      kind: 'list',
      ordered: false,
      items: [[{ kind: 'link', text: 'https://example.com/a', href: 'https://example.com/a' }]]
    }
  ])
})

test('a URL followed by a long run of punctuation is read in linear time', () => {
  const started = performance.now()
  parseInline(`https://example.com/${'.'.repeat(50_000)}x ${'?'.repeat(50_000)}`, { links: true })
  assert.ok(performance.now() - started < 1000)
})
