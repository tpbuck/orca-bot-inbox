import { assert, test } from 'orca/testing'
import { readyLines, withoutReadyLines } from './ready-lines'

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
  for (const part of ['Ready to merge: ', '**', '- ', 'Ready to merge: [', ' ']) {
    const started = performance.now()
    readyLines(part.repeat(20_000))
    withoutReadyLines(`${part.repeat(20_000)}\nReady to merge: ${URL}`)
    assert.ok(performance.now() - started < 500, `${part}: ${Math.round(performance.now() - started)} ms`)
  }
})
