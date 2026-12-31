import { assert, test } from 'orca/testing'
import { readyLines, uncountedLines, withoutReadyLines } from './ready-lines'

const URL = 'https://github.com/example/garden-app/pull/42'
const GARDEN_42 = [{ repo: 'example/garden-app', number: 42 }]

test('a line of its own names a pull request that can be merged now, however it is marked up', () => {
  for (const line of [
    `Ready to merge: ${URL}`,
    `ready to merge: ${URL}`,
    `READY TO MERGE: ${URL}`,
    `Ready to merge : ${URL}`,
    `  Ready to merge: ${URL}  `,
    `- Ready to merge: ${URL}`,
    `* Ready to merge: ${URL}`,
    `+ Ready to merge: ${URL}`,
    `**Ready to merge:** ${URL}`,
    `**Ready to merge**: ${URL}`,
    `**Ready to merge: ${URL}**`,
    `- **Ready to merge:** ${URL}`,
    `_Ready to merge:_ ${URL}`,
    `Ready to merge: <${URL}>`,
    `Ready to merge: [the bed map](${URL})`,
    `Ready to merge: [#42: the bed map](${URL})`,
    `Ready to merge: ${URL}.`,
    `Ready to merge: ${URL}/files`,
    `Ready to merge: ${URL}#issuecomment-1`
  ])
    assert.deepEqual(readyLines(`Beds are drawn.\n\n${line}\n\nMerge it?`), GARDEN_42, line)
  assert.deepEqual(readyLines(`Beds.\r\nReady to merge: ${URL}\r\nMerge it?`), GARDEN_42)
})

test('anything else on the line, or no full address, names none: nothing is guessed', () => {
  for (const line of [
    'The bed map is ready to merge.',
    `Ready to merge ${URL}`,
    `Not ready to merge: ${URL}`,
    `Is it ready to merge: ${URL}`,
    `Ready to merge: ${URL} once #41 is in`,
    `Ready to merge: ${URL} (after #41)`,
    `Ready to merge: ${URL}, ${URL.replace('42', '43')}`,
    `Ready to merge: ${URL} ${URL.replace('42', '43')}`,
    `Ready to merge: ~~${URL}~~`,
    `~~Ready to merge: ${URL}~~`,
    'Ready to merge: #42',
    'Ready to merge: example/garden-app#42',
    'Ready to merge: github.com/example/garden-app/pull/42',
    'Ready to merge: https://github.com/example/garden-app/issues/42',
    'Ready to merge: https://github.com/example/garden-app/pull/',
    'Ready to merge: https://example.com/example/garden-app/pull/42',
    'Ready to merge: none',
    'Ready to merge:',
    `> Ready to merge: ${URL}`,
    `1. Ready to merge: ${URL}`,
    `\`Ready to merge: ${URL}\``,
    `| Ready to merge: ${URL} |`,
    `Ready to merge:\n${URL}`,
    `\`\`\`\nReady to merge: ${URL}\n\`\`\``,
    `~~~\nReady to merge: ${URL}\n~~~`
  ]) {
    assert.deepEqual(readyLines(line), [], line)
    assert.equal(withoutReadyLines(line), line, 'and it stays to be read')
  }
  assert.deepEqual(readyLines(null), [])
})

const READY = `Ready to merge: ${URL}`
/** Texts with the line where a reader of the comment does not see it as a line of its own. */
const ASIDE: Record<string, string> = {
  'a ~~~ block holding a ``` block': `~~~\n\`\`\`\n${READY}\n\`\`\`\n~~~`,
  'a block of four backticks holding one of three': `\`\`\`\`\n\`\`\`\n${READY}\n\`\`\`\n\`\`\`\``,
  'a ``` block holding a ~~~ block': `\`\`\`\n~~~\n${READY}\n~~~\n\`\`\``,
  'a block with a word after its marks inside': `\`\`\`\n\`\`\`md\n${READY}\n\`\`\``,
  'a block that starts on a list item': `- \`\`\`\n  ${READY}\n  \`\`\``,
  'a block that starts on a numbered item': `1. \`\`\`\n   ${READY}\n   \`\`\``,
  'a block with no end': `\`\`\`\nnpm test\n\n${READY}`,
  'code by four spaces': `Example:\n\n    ${READY}`,
  'code by a tab': `Example:\n\n\t${READY}`,
  'code by spaces in a list item': `-      ${READY}`,
  'an HTML comment': `<!--\n${READY}\n-->`,
  'an HTML comment after words': `Beds. <!-- not yet\n\n${READY}\n-->`,
  'an HTML comment with no end': `<!--\n${READY}`,
  'a <pre> block': `<pre>\n${READY}\n</pre>`,
  'a quote': `> ${READY}`,
  'a quote it goes on': `> The earlier comment said:\n${READY}`,
  'a quote it goes on, two lines down': `> The earlier comment said:\nas follows\n${READY}`,
  'code in the text, over some lines': `Write \`the line\n${READY}\nhere\` for it.`,
  'a table': `| ${READY} |`
}

for (const [where, text] of Object.entries(ASIDE))
  test(`a line in ${where} says nothing, stays to be read, and is told apart as one that does not count`, () => {
    assert.deepEqual(readyLines(text), [])
    assert.equal(withoutReadyLines(text), text)
    assert.deepEqual(uncountedLines(text), [{ number: 42, why: where === 'a table' ? 'form' : 'place' }])
  })

/** Texts with the line on its own after something that only looks like what would hide it. */
const PLAIN: Record<string, string> = {
  'a block that starts on a list item': `- \`\`\`\n  npm test\n  \`\`\`\n\n${READY}`,
  'a list item with a block under it': `- Run:\n\n  \`\`\`\n  npm test\n  \`\`\`\n\n${READY}`,
  'code of three backticks in a line': `\`\`\`npm test\`\`\` passes\n\n${READY}`,
  'a block closed by more marks': `\`\`\`\nnpm test\n\`\`\`\`\`\n${READY}`,
  'a ~~~ block with a ``` in it': `~~~\n\`\`\`\n~~~\n${READY}`,
  'a quote and a blank line': `> The earlier comment\n\n${READY}`,
  'an HTML comment of one line': `<!-- beds -->\n${READY}`,
  'an HTML comment named in code': `The \`<!--\` stays.\n${READY}`,
  'code and words': `Run \`npm test\` first.\n${READY}`,
  'one backtick in an earlier paragraph': `The \` key.\n\n${READY}`,
  'code by four spaces': `Example:\n\n    npm test\n\n${READY}`
}

for (const [what, text] of Object.entries(PLAIN))
  test(`a line of its own after ${what} counts`, () => {
    assert.deepEqual(readyLines(text), GARDEN_42)
    assert.ok(!withoutReadyLines(text).includes(READY))
    assert.deepEqual(uncountedLines(text), [])
  })

test('a line that names a pull request and does not count says which one, and whether its place or its form is why', () => {
  for (const line of [
    'Ready to merge: #42',
    'Ready to merge: example/garden-app#42',
    'Ready to merge: github.com/example/garden-app/pull/42',
    `Ready to merge: ${URL} (after the seeds)`,
    `Ready to merge ${URL}`,
    `Ready to merge:\n${URL}`,
    `1. ${READY}`,
    `\`${READY}\``
  ])
    assert.deepEqual(uncountedLines(line), [{ number: 42, why: 'form' }], line)
  // one that also stands on a line that counts has its button, and one written twice is said once
  assert.deepEqual(uncountedLines(`> ${READY}\n\n${READY}`), [])
  assert.deepEqual(uncountedLines(`> ${READY}\n> ${READY}`), [{ number: 42, why: 'place' }])
  for (const line of [
    null,
    'The bed map is ready to merge.',
    'Ready to merge: none',
    `Not ready to merge: ${URL}`,
    `Is it ready to merge: ${URL}`
  ])
    assert.deepEqual(uncountedLines(line), [], String(line))
})

test('several lines name several, each once', () => {
  const text = [
    `Ready to merge: ${URL}`,
    'Ready to merge: https://github.com/example/seed-api/pull/7',
    `- Ready to merge: ${URL.replace('garden-app', 'Garden-App')}`
  ].join('\n')
  assert.deepEqual(readyLines(text), [...GARDEN_42, { repo: 'example/seed-api', number: 7 }])
})

test('the text a person reads is without those lines, and without the gap they leave', () => {
  assert.equal(
    withoutReadyLines(`Beds are drawn.\n\nReady to merge: ${URL}\n- Ready to merge: ${URL}\n\nMerge it?`),
    'Beds are drawn.\n\nMerge it?'
  )
  assert.equal(withoutReadyLines(`Ready to merge: ${URL}\nMerge it?`), 'Merge it?')
  // blank lines elsewhere, as in a code block, are the bot's own
  assert.equal(withoutReadyLines(`a\n\n\n\nb\nReady to merge: ${URL}`), 'a\n\n\n\nb')
  // a text that says nothing else is what the bot asks
  assert.equal(withoutReadyLines(`Ready to merge: ${URL}\n`), `Ready to merge: ${URL}\n`)
})

test('a long text is read at once', () => {
  for (const part of [
    'Ready to merge: ',
    '**',
    '- ',
    'Ready to merge: [',
    ' ',
    '`',
    '``` ',
    '<!--',
    '<!-- -->',
    '1. ',
    '> '
  ]) {
    const started = performance.now()
    readyLines(part.repeat(20_000))
    uncountedLines(part.repeat(20_000))
    readyLines(`${part}\n`.repeat(20_000))
    withoutReadyLines(`${part.repeat(20_000)}\nReady to merge: ${URL}`)
    assert.ok(performance.now() - started < 500, `${part}: ${Math.round(performance.now() - started)} ms`)
  }
})
