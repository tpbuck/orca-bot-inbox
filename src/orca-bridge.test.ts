// The stand-in for Orca between the panel and the worker refuses what Orca 1.4.318 refuses: without this,
// a test of the panel or the worker could pass on something Orca would not carry.
import { assert, mockHost, test } from 'orca/testing'
import { carryPost, carryStored, panelSide } from './orca-bridge'

const answering = (output: unknown) => panelSide(mockHost({ requests: { ask: () => output } }))

test('a request whose input is not plain JSON is refused before the worker sees it', async () => {
  const seen: unknown[] = []
  const orca = panelSide(mockHost({ requests: { ask: (input: unknown) => void seen.push(input) } }))
  for (const input of [{ replace: undefined }, [undefined], { at: Number.NaN }, { at: new Date(0) }])
    await assert.rejects(orca.request('ask', input), /Invalid input/)
  assert.deepEqual(seen, [])
  await orca.request('ask', { replace: null })
  await orca.request('ask')
  assert.deepEqual(seen, [{ replace: null }, undefined])
})

test('an answer that is not plain JSON is refused', async () => {
  await assert.rejects(answering({ reason: undefined }).request('ask'), /plugin\.request/)
  assert.deepEqual(await answering({ reason: null }).request('ask'), { reason: null })
})

test('what is stored is plain JSON', async () => {
  const orca = panelSide(mockHost())
  await assert.rejects(orca.call('storage.set', { key: 'seen', value: { a: undefined } }), /Invalid input/)
})

test('what outgrows a message, an answer, a post or a stored value is refused', async () => {
  const long = (kib: number) => 'x'.repeat(kib * 1024)
  await assert.rejects(answering(null).request('ask', long(64)), /over the 65536/)
  await assert.rejects(answering(long(1025)).request('ask'), /over the 1048576/)
  await assert.rejects(answering(Array.from({ length: 10_000 }, () => ({}))).request('ask'), /over the 10000/)
  assert.throws(() => carryPost('board.changed', long(257)), /over the 262144/)
  assert.throws(() => carryPost('board.changed', { run: () => undefined }), /can't carry a function/)
  carryPost('item.focus', { number: 1, bot: undefined })
  assert.throws(() => carryStored({ key: 'seen', value: long(256) }), /over the 262144/)
})
