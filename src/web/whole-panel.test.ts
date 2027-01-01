// What the stand-in page of the panel's tests does as a browser does, where a part of the panel builds on it.
import { assert, test } from 'orca/testing'
import { MountedNode } from './mounted'
import { ask, inEnglish, panel } from './whole-panel'

test('an event names the elements it goes through, also once the pressed one is gone, and the one that hears it', () => {
  const [page, card, button] = ['body', 'section', 'button'].map((name) => new MountedNode(name)) as [
    MountedNode,
    MountedNode,
    MountedNode
  ]
  page.appendChild(card)
  card.appendChild(button)
  type Heard = { composedPath: () => MountedNode[]; currentTarget: MountedNode }
  const ways: MountedNode[][] = []
  const heardBy: MountedNode[] = []
  button.addEventListener('click', () => card.removeChild(button))
  page.addEventListener('click', (event) => {
    ways.push((event as Heard).composedPath())
    heardBy.push((event as Heard).currentTarget)
  })
  button.press()
  card.appendChild(button)
  button.send('click')
  for (const way of ways) assert.ok(way[0] === button && way[1] === card && way[2] === page)
  assert.ok(heardBy.length === 2 && heardBy.every((one) => one === page))
})

test(
  'an element watched for its size is told of first once it is drawn, and again as the panel is resized',
  inEnglish(() =>
    panel([ask(1)], [], async ({ root, settle, widen }) => {
      let told = 0
      const watch = new ResizeObserver(() => told++)
      watch.observe(root as never)
      assert.equal(told, 0, 'not within the same step')
      await settle()
      assert.equal(told, 1)
      await widen(1087)
      assert.equal(told, 2)
      watch.disconnect()
      await widen(380)
      assert.equal(told, 2)
    })
  )
)
