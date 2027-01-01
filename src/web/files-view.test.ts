import { assert, test } from 'orca/testing'
import { inLanguage } from '../test-fixtures'
import type { QuestionFile } from '../files'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { FileContent, FileButtons, loadFile, type FileState } from './files-view'
import { PAGE_SANDBOX, sealedPage } from './sealed-page'

const file = (name: string, type: QuestionFile['type']): QuestionFile => ({ id: 'e1-f0', name, type })
const PLAN = file('plan.md', 'text/markdown')
const NOTES = file('notes.txt', 'text/plain')
const PAGES = file('pages.html', 'text/html')
const item = { number: 3, bot: 'Gardener', server: 'NAS' }
const base64 = (text: string) => Buffer.from(text).toString('base64')

const content = (of: QuestionFile, state: FileState | undefined) => {
  let retried = 0
  const nodes = draw(FileContent({ file: of, state, onRetry: () => retried++ }))
  return { nodes, text: textOf(nodes).replace(/\s+/g, ' ').trim(), retried: () => retried }
}

test('each file is a button that says it opens', () =>
  inLanguage('en', () => {
    const opened: string[] = []
    const nodes = draw(
      FileButtons({ files: [PLAN, { ...NOTES, id: 'e1-f1' }], onOpen: (one) => opened.push(one.id), over: true })
    )
    const buttons = findAll(nodes, (node) => node.type === 'button')
    assert.deepEqual(
      buttons.map((one) => [textOf([one]).trim(), one.props['aria-haspopup']]),
      [
        ['Open plan.md', 'dialog'],
        ['Open notes.txt', 'dialog']
      ]
    )
    ;(buttons[1]!.props.onClick as () => void)()
    assert.deepEqual(opened, ['e1-f1'])
    // beside the card it is no dialog
    const beside = draw(FileButtons({ files: [PLAN], onOpen: () => {}, over: false }))
    assert.equal(findAll(beside, (node) => 'aria-haspopup' in node.props && !!node.props['aria-haspopup']).length, 0)
  }))

test("Markdown is drawn by the panel's own renderer, and what is HTML in it stays text", () => {
  const { nodes } = content(PLAN, {
    text: '# Beds\n\nThe **north** bed <img src=x onerror=alert(1)><script>alert(2)</script>'
  })
  assert.equal(textOf(findAll(nodes, (node) => node.type === 'strong')), 'north')
  assert.deepEqual(
    findAll(nodes, (node) => ['img', 'script', 'iframe'].includes(node.type)),
    []
  )
  assert.match(textOf(nodes), /<img src=x onerror=alert\(1\)><script>alert\(2\)<\/script>/)
  assert.equal(findAll(nodes, (node) => 'dangerouslySetInnerHTML' in node.props).length, 0)
})

test('plain text is drawn as it is, its signs and lines kept', () => {
  const { nodes } = content(NOTES, { text: '# not a title\n  <b>two</b>' })
  const [pre] = findAll(nodes, (node) => node.type === 'pre')
  assert.equal(textOf([pre!]), '# not a title\n  <b>two</b>')
})

test('plain text reads in the order it was written', () => {
  assert.equal(textOf(content(NOTES, { text: 'beds\u202egnp.exe' }).nodes), 'bedsgnp.exe')
})

test('an empty file says that it is empty, whatever its type', () =>
  inLanguage('en', () => {
    for (const one of [PLAN, NOTES, PAGES]) {
      const { nodes, text } = content(one, { text: '' })
      assert.equal(text, `${one.name}: this file is empty.`)
      assert.equal(findAll(nodes, (node) => ['iframe', 'button', 'pre'].includes(node.type)).length, 0)
    }
  }))

test('a web page is only ever drawn sealed, in a frame of its own', () => {
  const { nodes } = content(PAGES, { text: '<h1>Beds</h1>' })
  const [frame, ...more] = findAll(nodes, (node: Drawn) => node.type === 'iframe')
  assert.equal(more.length, 0)
  assert.equal(frame!.props.sandbox, PAGE_SANDBOX)
  assert.equal(frame!.props.srcdoc, sealedPage('<h1>Beds</h1>'))
  assert.equal(frame!.props.title, 'pages.html')
  assert.ok(!('src' in frame!.props) && !('allow' in frame!.props))
})

test('while it is read, and when it can’t be shown, one line says so', () =>
  inLanguage('en', () => {
    assert.equal(content(PLAN, undefined).text, 'Reading plan.md…')
    assert.match(content(PLAN, 'waiting').text, /^plan\.md: this file is not copied from the NAS yet/)
    assert.match(content(PLAN, 'unreachable').text, /the NAS can't be reached/)
    assert.match(content(PLAN, 'slow').text, /the NAS took too long to send it/)
    assert.match(content(PLAN, 'size').text, /over 1 MB/)
    assert.match(content(PAGES, 'size').text, /over 25 MB/)
    assert.match(content(PLAN, 'server').text, /on another computer/)
    for (const [state, again] of [
      ['waiting', true],
      ['unreachable', true],
      ['slow', true],
      ['failed', true],
      ['size', false],
      ['missing', false]
    ] as const) {
      const { nodes, retried } = content(PLAN, state)
      assert.equal(findAll(nodes, withClass('file-why')).length, 1)
      const buttons = findAll(nodes, (node) => node.type === 'button')
      assert.equal(buttons.length, again ? 1 : 0, state)
      ;(buttons[0]?.props.onClick as (() => void) | undefined)?.()
      assert.equal(retried(), again ? 1 : 0)
    }
  }))

test('a file is joined from its parts as the text it was, its byte order mark dropped', async () => {
  const text = 'Beds: naïve café 🌱 '.repeat(20)
  const whole = Buffer.from(`\ufeff${text}`)
  // a part may end in the middle of a character
  const parts = [whole.subarray(0, 21), whole.subarray(21, 42), whole.subarray(42)]
  const asked: unknown[] = []
  const state = await loadFile(
    async (input) => {
      asked.push(input)
      return { state: 'read', type: 'text/plain', data: parts[input.part]!.toString('base64'), parts: 3 }
    },
    item,
    'e1-f0',
    () => true
  )
  assert.deepEqual(state, { text })
  assert.deepEqual(asked[2], { ...item, id: 'e1-f0', part: 2 })
})

test('no more is read of a file that was closed, and a failed read is a state of it', async () => {
  let reads = 0
  const part = async () => (reads++, { state: 'read' as const, type: 'text/plain', data: base64('abc'), parts: 9 })
  assert.equal(await loadFile(part, item, 'x', () => reads < 2), 'failed')
  assert.equal(reads, 2)
  assert.equal(
    await loadFile(
      async () => ({ state: 'waiting' }),
      item,
      'x',
      () => true
    ),
    'waiting'
  )
  assert.equal(
    await loadFile(
      async () => ({ state: 'unshown', reason: 'size' }),
      item,
      'x',
      () => true
    ),
    'size'
  )
  assert.equal(
    await loadFile(
      () => Promise.reject(new Error('gone')),
      item,
      'x',
      () => true
    ),
    'failed'
  )
})
