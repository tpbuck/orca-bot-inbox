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
