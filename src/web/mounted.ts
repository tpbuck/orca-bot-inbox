// Mounts a component that keeps state, for tests in Node: Preact renders it onto the few document
// calls it makes, and the test reads the elements back and presses them. For stateless views, see drawn.ts.
import { html, render } from '../vendor/preact.mjs'

export class MountedNode {
  childNodes: MountedNode[] = []
  parentNode: MountedNode | null = null
  attributes: Record<string, string> = {}
  style: Record<string, string> = {}
  /** Preact asks an element for it to learn that a click is heard as `click`. */
  onclick = null
  constructor(
    readonly localName: string,
    /** A text node's words. */
    public data = ''
  ) {}
  get nodeType() {
    return this.localName === '#text' ? 3 : 1
  }
  get firstChild() {
    return this.childNodes[0] ?? null
  }
  get nextSibling() {
    const around = this.parentNode?.childNodes ?? []
    return around[around.indexOf(this) + 1] ?? null
  }
  get text(): string {
    return this.data + this.childNodes.map((child) => child.text).join('')
  }
  insertBefore(child: MountedNode, before: MountedNode | null) {
    child.parentNode?.removeChild(child)
    const at = before ? this.childNodes.indexOf(before) : -1
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, child)
    child.parentNode = this
    return child
  }
  appendChild(child: MountedNode) {
    return this.insertBefore(child, null)
  }
  removeChild(child: MountedNode) {
    this.childNodes = this.childNodes.filter((one) => one !== child)
    child.parentNode = null
  }
  setAttribute(name: string, value: unknown) {
    this.attributes[name] = String(value)
  }
  removeAttribute(name: string) {
    delete this.attributes[name]
  }
  private listeners: Record<string, (event: unknown) => void> = {}
  addEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners[type] = listener
  }
  removeEventListener(type: string) {
    delete this.listeners[type]
  }
  /** Presses the element: the click reaches it, then each element around it, as in a browser. */
  press() {
    for (let node: MountedNode | null = this; node; node = node.parentNode)
      node.listeners.click?.call(node, { type: 'click', target: this })
  }
  /** Whether it is of the tag, has the class, or both: `li`, `.item`, `button.item`. */
  matches(match: string): boolean {
    const [tag, name] = match.split('.')
    return (!tag || this.localName === tag) && (!name || (this.attributes.class ?? '').split(' ').includes(name))
  }
  /** Every element inside, in the order they are read, that `matches`. */
  all(match: string): MountedNode[] {
    return this.childNodes.flatMap((child) => [...(child.matches(match) ? [child] : []), ...child.all(match)])
  }
  querySelector(match: string): MountedNode | null {
    return this.all(match)[0] ?? null
  }
  closest(match: string): MountedNode | null {
    return this.matches(match) ? this : (this.parentNode?.closest(match) ?? null)
  }
}

/** Draws the component with its props, hands what it drew to `check`, then takes it down before its effects run. */
export function mounted(component: unknown, props: Record<string, unknown>, check: (root: MountedNode) => void): void {
  const root = new MountedNode('root')
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const document = {
    createElement: (name: string) => new MountedNode(name),
    createElementNS: (_: string, name: string) => new MountedNode(name),
    createTextNode: (data: string) => new MountedNode('#text', data)
  }
  Object.defineProperty(globalThis, 'document', { value: document, configurable: true })
  try {
    render(html`<${component} ...${props} />`, root as unknown as HTMLElement)
    check(root)
  } finally {
    render(null as never, root as unknown as HTMLElement)
    if (before) Object.defineProperty(globalThis, 'document', before)
    else delete (globalThis as { document?: unknown }).document
  }
}
