import { assert, test } from 'orca/testing'
import { PAGE_SANDBOX, sealedPage } from './sealed-page'

test('a page runs its scripts and nothing more: no origin of its own, no window, form or navigation of the panel', () => {
  assert.equal(PAGE_SANDBOX, 'allow-scripts')
})

test('the policy stands before anything of the page, which can only add to it', () => {
  const page = '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *">'
  const sealed = sealedPage(page)
  const [, policy] = /^<!doctype html><meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(sealed)!
  assert.ok(sealed.endsWith(page))
  const allowed = Object.fromEntries(policy!.split('; ').map((rule) => [rule.split(' ')[0], rule.split(' ').slice(1)]))
  assert.deepEqual(allowed['default-src'], ["'none'"])
  // what is in the page itself shows and runs; no rule names an address, a scheme that reaches one, or the panel
  const sources = new Set(Object.values(allowed).flat())
  assert.deepEqual([...sources].sort(), ["'none'", "'unsafe-inline'", 'blob:', 'data:'])
  assert.ok(!('connect-src' in allowed) && !('frame-src' in allowed))
})

/** An element of the page, inside the one that holds it. */
class Part {
  constructor(
    readonly name: string,
    readonly href: string | null = null,
    readonly inside: Part | null = null
  ) {}
  getAttribute = () => this.href
  closest(match: string): Part | null {
    const picks = match.split(', ').includes(`${this.name}[href]`) && this.href !== null
    return picks ? this : (this.inside?.closest(match) ?? null)
  }
}

/** Runs the script a sealed page starts with, presses the element, and tells where the page went and what the browser does. */
function pressed(target: unknown, { handled = false } = {}) {
  const [, script] = /<script>([^]*?)<\/script>/.exec(sealedPage('<h1>Beds</h1>'))!
  let hear: ((event: object) => void) | undefined
  const location = { hash: '' }
  new Function('addEventListener', 'Element', 'location', script!)(
    (type: string, listener: typeof hear) => type === 'click' && (hear = listener),
    Part,
    location
  )
  let followed = true
  hear!({ target, defaultPrevented: handled, preventDefault: () => (followed = false) })
  return { hash: location.hash, followed }
}

test('a link to a place in the page goes there, and the browser follows no link itself', () => {
  assert.deepEqual(pressed(new Part('a', '#bed-2')), { hash: '#bed-2', followed: false })
  // the press lands on what the link holds
  assert.deepEqual(pressed(new Part('b', null, new Part('a', '#bed-2'))), { hash: '#bed-2', followed: false })
  for (const href of ['https://example.com/#bed-2', 'pages.html#bed-2', 'file:///etc/hosts', 'javascript:alert(1)', ''])
    for (const name of ['a', 'area'])
      assert.deepEqual(pressed(new Part(name, href)), { hash: '', followed: false }, `${name} ${href}`)
})

test('a press on anything but a link, or one the page handled itself, is left to the page', () => {
  assert.deepEqual(pressed(new Part('button')), { hash: '', followed: true })
  assert.deepEqual(pressed(new Part('a')), { hash: '', followed: true })
  assert.deepEqual(pressed('no element'), { hash: '', followed: true })
  assert.deepEqual(pressed(new Part('a', '#bed-2'), { handled: true }), { hash: '', followed: true })
})
