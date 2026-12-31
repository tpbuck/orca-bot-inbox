import { assert, test } from 'orca/testing'
import { linkUrls, parseInline, parseMarkdown } from './markdown'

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

test('inline: bold, italics, code and links, no markup passed through', () => {
  assert.deepEqual(parseInline('**Le problème.** voir `cmd` et [PR 140](https://x) *vite* <b>'), [
    { kind: 'strong', text: 'Le problème.' },
    { kind: 'text', text: ' voir ' },
    { kind: 'code', text: 'cmd' },
    { kind: 'text', text: ' et ' },
    { kind: 'link', text: 'PR 140', href: 'https://x' },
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

test('http and https links and bare URLs become links; anything else stays text', () => {
  assert.deepEqual(
    parseInline('See [PR 12](https://github.com/example/garden/pull/12), [notes](file:///tmp/x) and `https://in.code`'),
    [
      { kind: 'text', text: 'See ' },
      { kind: 'link', text: 'PR 12', href: 'https://github.com/example/garden/pull/12' },
      { kind: 'text', text: ', ' },
      { kind: 'text', text: 'notes' },
      { kind: 'text', text: ' and ' },
      { kind: 'code', text: 'https://in.code' }
    ]
  )
  assert.deepEqual(parseInline('Merge it (http://example.com/a?b=1)? Then javascript:alert(1).'), [
    { kind: 'text', text: 'Merge it (' },
    { kind: 'link', text: 'http://example.com/a?b=1', href: 'http://example.com/a?b=1' },
    { kind: 'text', text: ')? Then javascript:alert(1).' }
  ])
  assert.deepEqual(parseInline('Open https://example.com/x.'), [
    { kind: 'text', text: 'Open ' },
    { kind: 'link', text: 'https://example.com/x', href: 'https://example.com/x' },
    { kind: 'text', text: '.' }
  ])
})

test('a URL in any block becomes a link', () => {
  assert.deepEqual(parseInline('https://example.com'), [
    { kind: 'link', text: 'https://example.com', href: 'https://example.com' }
  ])
  assert.deepEqual(parseMarkdown('Mockup: https://example.com/m.')[0], {
    kind: 'paragraph',
    inline: [
      { kind: 'text', text: 'Mockup: ' },
      { kind: 'link', text: 'https://example.com/m', href: 'https://example.com/m' },
      { kind: 'text', text: '.' }
    ]
  })
  assert.deepEqual(parseMarkdown('- https://example.com/a'), [
    {
      kind: 'list',
      ordered: false,
      items: [[{ kind: 'link', text: 'https://example.com/a', href: 'https://example.com/a' }]]
    }
  ])
})

test('a URL followed by a long run of punctuation is read in linear time', () => {
  const started = performance.now()
  parseInline(`https://example.com/${'.'.repeat(50_000)}x ${'?'.repeat(50_000)}`)
  assert.ok(performance.now() - started < 1000)
})

test('plain text gets its URLs linked and nothing else read as Markdown', () => {
  assert.deepEqual(linkUrls('*Mockup* (https://example.com/m), then https://example.com/pull/7.'), [
    { kind: 'text', text: '*Mockup* (' },
    { kind: 'link', text: 'https://example.com/m', href: 'https://example.com/m' },
    { kind: 'text', text: '), then ' },
    { kind: 'link', text: 'https://example.com/pull/7', href: 'https://example.com/pull/7' },
    { kind: 'text', text: '.' }
  ])
  assert.deepEqual(linkUrls('No link here ?'), [{ kind: 'text', text: 'No link here\u00a0?' }])
})

test('task list lines are a checklist, ticked, partly done or not, nested or not; other bullets stay a list', () => {
  const blocks = parseMarkdown(
    [
      '- [x] **1. Dig the beds.** Turn the soil.',
      '- [ ] **2. Sow the peas.**',
      '  - [X] Soak the seeds',
      '    rinse them first',
      '* [~] Water',
      '- a plain bullet',
      '- [ ] Label the rows'
    ].join('\n')
  )
  assert.deepEqual(blocks, [
    {
      kind: 'tasks',
      items: [
        {
          state: 'done',
          inline: [
            { kind: 'strong', text: '1. Dig the beds.' },
            { kind: 'text', text: ' Turn the soil.' }
          ]
        },
        { state: 'todo', inline: [{ kind: 'strong', text: '2. Sow the peas.' }] },
        {
          state: 'done',
          inline: [
            { kind: 'text', text: 'Soak the seeds' },
            { kind: 'text', text: ' rinse them first' }
          ]
        },
        { state: 'doing', inline: [{ kind: 'text', text: 'Water' }] }
      ]
    },
    { kind: 'list', ordered: false, items: [[{ kind: 'text', text: 'a plain bullet' }]] },
    { kind: 'tasks', items: [{ state: 'todo', inline: [{ kind: 'text', text: 'Label the rows' }] }] }
  ])
})

test('a description with no task line has no checklist block', () => {
  assert.equal(
    parseMarkdown('- one\n- [link](https://example.com)\n\n```\n- [ ] in code\n```').some(
      (block) => block.kind === 'tasks'
    ),
    false
  )
})

const cellTexts = (cells: { text: string }[][]) => cells.map((cell) => cell.map((part) => part.text).join(''))

test('a table under a bold line, among headings and lists, is a table, and the text after it stays its own', () => {
  const blocks = parseMarkdown(
    [
      '## Evidence',
      '1. First point',
      '- a bullet',
      '',
      '**The 2 beds**',
      '',
      '| Bed | What grows | What does not |',
      '|---|---|---|',
      "| North bed | Shade plants: ferns, mint and the gardener's hostas | Tomatoes: they need sun, so South bed |",
      '| South bed | **Tomatoes**, `basil` and [beans](https://example.com/beans) | <b>Ferns</b> |',
      '',
      '**The tools**',
      '- A spade'
    ].join('\n')
  )
  assert.deepEqual(
    blocks.map((block) => block.kind),
    ['heading', 'list', 'list', 'paragraph', 'table', 'paragraph', 'list']
  )
  const table = blocks[4]!
  assert.ok(table.kind === 'table')
  assert.deepEqual(cellTexts(table.head), ['Bed', 'What grows', 'What does not'])
  assert.deepEqual(table.rows.map(cellTexts), [
    ['North bed', "Shade plants: ferns, mint and the gardener's hostas", 'Tomatoes: they need sun, so South bed'],
    ['South bed', 'Tomatoes, basil and beans', '<b>Ferns</b>']
  ])
  assert.deepEqual(table.rows[1]![1], [
    { kind: 'strong', text: 'Tomatoes' },
    { kind: 'text', text: ', ' },
    { kind: 'code', text: 'basil' },
    { kind: 'text', text: ' and ' },
    { kind: 'link', text: 'beans', href: 'https://example.com/beans' }
  ])
})

test('a table needs no outer pipes or blank lines around it, and ends at a line that is not a row', () => {
  const blocks = parseMarkdown('Beds:\nBed | Sun\n:--- | ---:\nNorth | none\nThen water.\n\na | b\n--- | ---\n- x | y')
  assert.deepEqual(
    blocks.map((block) => block.kind),
    ['paragraph', 'table', 'paragraph', 'table', 'list']
  )
  assert.ok(blocks[1]!.kind === 'table' && blocks[3]!.kind === 'table')
  assert.deepEqual(blocks[1].rows.map(cellTexts), [['North', 'none']])
  assert.deepEqual(blocks[3].rows, [])
})

test('a row short of cells is filled, one with too many keeps their text, and an escaped pipe splits nothing', () => {
  const [table] = parseMarkdown('| a | b |\n|---|---|\n| one |\n| 1 | 2 | 3 |\n| `x \\| y` | |')
  assert.ok(table!.kind === 'table')
  assert.deepEqual(table.rows.map(cellTexts), [
    ['one', ''],
    ['1', '2 | 3'],
    ['x | y', '']
  ])
})

test('a pipe with no separator line of as many columns under it stays plain text', () => {
  for (const source of ['Run a | b now', '| not a table |', 'a | b\nc | d', 'a | b\n|---|', 'a | b\n---', '|---|---|'])
    assert.equal(
      parseMarkdown(source).some((block) => block.kind === 'table'),
      false,
      source
    )
  assert.deepEqual(parseMarkdown('Run a | b now'), [
    { kind: 'paragraph', inline: [{ kind: 'text', text: 'Run a | b now' }] }
  ])
  assert.deepEqual(parseMarkdown('```\n| a | b |\n|---|---|\n```'), [{ kind: 'code', text: '| a | b |\n|---|---|' }])
})

const link = (text: string, href = text) => ({ kind: 'link', text, href })

test('a bold or italic link is a link, and the words around it keep their weight', () => {
  assert.deepEqual(parseInline('**[PR 34](https://example.com/pull/34)**'), [
    link('PR 34', 'https://example.com/pull/34')
  ])
  assert.deepEqual(parseInline('[**PR 34**](https://example.com/pull/34)'), [
    link('PR 34', 'https://example.com/pull/34')
  ])
  assert.deepEqual(parseInline('**https://example.com/a**, *https://example.com/b*'), [
    link('https://example.com/a'),
    { kind: 'text', text: ', ' },
    link('https://example.com/b')
  ])
  assert.deepEqual(parseInline('**Merge [PR 34](https://example.com/pull/34) first ?**'), [
    { kind: 'strong', text: 'Merge ' },
    link('PR 34', 'https://example.com/pull/34'),
    { kind: 'strong', text: ' first\u00a0?' }
  ])
  assert.deepEqual(parseInline('**[notes](file:///tmp/x)**'), [{ kind: 'strong', text: 'notes' }])
})

test('an address keeps the brackets it opens, and leaves out those of the sentence', () => {
  const garden = 'https://example.com/wiki/Garden_(place)'
  assert.deepEqual(linkUrls(garden), [link(garden)])
  assert.deepEqual(parseInline(`[the page](${garden}), then`), [
    link('the page', garden),
    { kind: 'text', text: ', then' }
  ])
  assert.deepEqual(parseInline(`(see ${garden}).`), [
    { kind: 'text', text: '(see ' },
    link(garden),
    { kind: 'text', text: ').' }
  ])
  assert.deepEqual(linkUrls('https://example.com/a?bed[1]=x!'), [
    link('https://example.com/a?bed[1]=x'),
    { kind: 'text', text: '!' }
  ])
  assert.deepEqual(linkUrls('https://example.com/a)b and https://example.com/a(b c)'), [
    link('https://example.com/a'),
    { kind: 'text', text: ')b and ' },
    link('https://example.com/a'),
    { kind: 'text', text: '(b c)' }
  ])
  assert.deepEqual(parseInline('[a](https://example.com/a(b) c'), [
    link('a', 'https://example.com/a(b'),
    { kind: 'text', text: ' c' }
  ])
})

test('an address whose site does not read as the one it opens stays plain text', () => {
  for (const address of [
    'https://example.com@other.example/pull/1',
    'https://name:word@other.example',
    'https://@other.example',
    'https://example.com\\@other.example',
    'https://ex\u0430mple.com/a', // a Cyrillic letter
    'https://\uff45xample.com', // a full-width letter
    'https://example\u3002com',
    'https://%65xample.com',
    'https://3232235777/a', // an IP address as one number
    'https://exam\u00adple.com', // a soft hyphen, which is not drawn
    'https://example.com/\u202egnp.a', // what follows reads backwards
    'https://example.com:99999',
    'https://'
  ]) {
    assert.deepEqual(linkUrls(`See ${address} now`), [{ kind: 'text', text: `See ${address} now` }], address)
    assert.deepEqual(parseInline(`**${address}**`), [{ kind: 'strong', text: address }], address)
    assert.deepEqual(
      parseInline(`[the page](${address})`),
      [{ kind: 'text', text: `the page (${address.replace(/[\u00ad\u202e]/g, encodeURIComponent)})` }],
      address
    )
  }
  for (const address of ['HTTPS://Example.com:8443/a@b?c=@d', 'http://localhost:3000', 'http://192.168.1.1/a'])
    assert.deepEqual(linkUrls(address), [link(address)], address)
})

test('only http and https open, whatever the case or the marks around', () => {
  for (const target of [
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,x',
    'file:///tmp/x',
    'ftp://example.com/a',
    '//example.com/a',
    'orca://pair?x',
    'java\tscript:alert(1)'
  ])
    assert.deepEqual(
      parseInline(`**[a](${target})**`).filter((part) => part.kind === 'link'),
      [],
      target
    )
})

test('a link whose words name another site stays plain text', () => {
  for (const label of [
    'https://example.com/pull/1',
    '**https://example.com**',
    'see https://example.com/pull/1 first',
    'example.com',
    'www.example.com/pull/1',
    'other.example.example.com',
    'docs.other.example.com',
    'moc.elpmaxe\u202e',
    'exam\u200bple.com',
    'the\u00ad page'
  ])
    assert.deepEqual(
      parseInline(`[${label}](https://other.example/a)`).filter((part) => part.kind === 'link'),
      [],
      label
    )
  for (const [label, href] of [
    ['https://example.com/pull/1', 'https://example.com/pull/1/files'],
    ['www.example.com', 'https://example.com/a'],
    ['Example.com', 'https://docs.example.com/a'],
    ['README.md', 'https://other.example/a'],
    ['the\tpage', 'https://other.example/a'],
    ['the\npage', 'https://other.example/a'],
    ['\u{1f469}\u200d\u{1f4bb} notes', 'https://other.example/a'], // one emoji, made of two joined
    ['example.com plugin notes', 'https://other.example/a']
  ] as const)
    assert.deepEqual(parseInline(`[${label}](${href})`), [link(label, href)], label)
})

test('a refused link keeps its address after its words, with nothing hidden in either', () => {
  for (const [source, text] of [
    ['[docs.example.com](https://example.com/docs)', 'docs.example.com (https://example.com/docs)'],
    ['[https://example.com@other.example](https://example.com@other.example)', 'https://example.com@other.example'],
    ['[the page](https://example.com/\u202egnp.a)', 'the page (https://example.com/%E2%80%AEgnp.a)'],
    ['[moc.elpmaxe\u202e](https://other.example/a)', 'moc.elpmaxe (https://other.example/a)'],
    [
      '[\u{1f469}\u200d\u{1f4bb} exam\u00adple](https://other.example/a)',
      '\u{1f469}\u200d\u{1f4bb} example (https://other.example/a)'
    ]
  ] as const) {
    assert.deepEqual(parseInline(source), [{ kind: 'text', text }], source)
    assert.deepEqual(parseInline(`**${source}**`), [{ kind: 'strong', text }], source)
  }
  // what is no web address keeps its words only, as before
  assert.deepEqual(parseInline('[notes](file:///tmp/x)'), [{ kind: 'text', text: 'notes' }])
})

test('a footnote mark after an address stays out of it, and brackets of its own stay in', () => {
  for (const [address, mark] of [
    ['https://example.com/page', '[1]'],
    ['https://example.com', '[1]'],
    ['https://example.com/page', '[1][12].'],
    ['https://example.com/page', '.[3]'],
    ['https://example.com/page', '[1]?'],
    ['https://example.com/a_(b)', '[2]']
  ] as const)
    assert.deepEqual(linkUrls(address + mark), [link(address), { kind: 'text', text: mark }], address + mark)
  for (const address of ['https://example.com/a?bed[1]', 'https://example.com/[id]', 'https://example.com/a[1]/b'])
    assert.deepEqual(linkUrls(address), [link(address)], address)
})

test('a link on a line that continues a list item is a link', () => {
  assert.deepEqual(parseMarkdown('- one\n  see https://example.com/a'), [
    {
      kind: 'list',
      ordered: false,
      items: [[{ kind: 'text', text: 'one' }, { kind: 'text', text: ' see ' }, link('https://example.com/a')]]
    }
  ])
})

test('long runs of brackets do not hold up the panel', () => {
  for (const run of ['(', ')', '()', '[a](', '(a)', '[1]', '[a](b(c'])
    for (const before of ['https://example.com/', '[a](https://example.com/']) {
      const text = before + run.repeat(Math.ceil(65_536 / run.length))
      const started = performance.now()
      parseInline(text)
      const took = performance.now() - started
      assert.ok(took < 300, `${before}${run}: ${Math.round(took)} ms`)
    }
})

test('a code block is drawn as one whatever its marks, and ends only at marks like those that opened it', () => {
  const block = (text: string) => [{ kind: 'code', text }]
  assert.deepEqual(parseMarkdown('~~~\n```\nx\n```\n~~~'), block('```\nx\n```'))
  assert.deepEqual(parseMarkdown('````md\n```\nx\n```\n````'), block('```\nx\n```'))
  assert.deepEqual(parseMarkdown('- ```\n  npm test\n  ```'), block('  npm test'))
  const [first, second] = parseMarkdown('```npm test``` passes\n\n**All** of them')
  assert.deepEqual([first!.kind, second!.kind], ['paragraph', 'paragraph'], 'the text after it is no code')
})
