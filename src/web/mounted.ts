// Mounts a component that keeps state, for tests in Node: Preact renders it onto the few document
// calls it makes, and the test reads the elements back and presses them. For stateless views, see drawn.ts.
import { html, render } from '../vendor/preact.mjs'

const lines: MountedNode[] = []
/** The element drawn at that height, as `document.elementFromPoint` finds it: never one that is only read aloud. */
export const elementAt = (_: number, y: number): MountedNode | null => {
  const at = lines[Math.floor(y / 10)] ?? null
  return at?.closest('.visually-hidden')?.parentNode ?? at
}

export class MountedNode {
  childNodes: MountedNode[] = []
  parentNode: MountedNode | null = null
  attributes: Record<string, string> = {}
  style: Record<string, string> = {}
  /** Preact asks an element for these to learn that a click is heard as `click`, a key, typing and a dialog's close likewise. */
  onclick = null
  onclose = null
  onkeydown = null
  oninput = null
  onchange = null
  onload = null
  onwheel = null
  onscroll = null
  onfocus = null
  onpointerdown = null
  onmousedown = null
  onpointermove = null
  onpointerup = null
  onpointercancel = null
  onpointerenter = null
  onpointerleave = null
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
  get children(): MountedNode[] {
    return this.childNodes.filter((child) => child.nodeType === 1)
  }
  get text(): string {
    return this.data + this.childNodes.map((child) => child.text).join('')
  }
  get textContent(): string {
    return this.text
  }
  insertBefore(child: MountedNode, before: MountedNode | null) {
    // what is moved loses the keyboard, as in a browser
    const on = globalThis.document as unknown as { activeElement: MountedNode | null; body: MountedNode }
    if (child.parentNode && on.activeElement?.way.includes(child)) on.activeElement = on.body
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
  getAttribute(name: string) {
    return this.attributes[name] ?? null
  }
  removeAttribute(name: string) {
    delete this.attributes[name]
  }
  private listeners: Record<string, (event: unknown) => void> = {}
  /** Those that hear an event before the elements inside do stand apart. */
  private readonly nameOf = (type: string, capture?: boolean) => (capture ? `${type} first` : type)
  addEventListener(type: string, listener: (event: unknown) => void, capture?: boolean) {
    this.listeners[this.nameOf(type, capture)] = listener
  }
  removeEventListener(type: string, _?: unknown, capture?: boolean) {
    delete this.listeners[this.nameOf(type, capture)]
  }
  /** The element, then each around it. */
  private get way(): MountedNode[] {
    return [this, ...(this.parentNode?.way ?? [])]
  }
  /** Presses the element: the click reaches it, then each element around it, as in a browser. */
  press() {
    const { way } = this
    const reach = (node: MountedNode, name: string) =>
      node.listeners[name]?.call(node, { type: 'click', target: this, currentTarget: node, composedPath: () => way })
    for (const node of [...way].reverse()) reach(node, this.nameOf('click', true))
    for (const node of way) reach(node, 'click')
  }
  /** Sends the element an event of the type, which goes up through the elements around it until one stops it; whether none did. Escape then closes the dialog it is in, as a browser does. */
  send(type: string, fields: Record<string, unknown> = {}): boolean {
    let stopped = false
    let prevented = false
    const { way } = this
    const event = {
      type,
      target: this,
      composedPath: () => way,
      preventDefault: () => (prevented = true),
      stopPropagation: () => (stopped = true),
      ...fields
    }
    const reach = (node: MountedNode, name: string) => {
      if (!stopped) node.listeners[name]?.call(node, { ...event, currentTarget: node })
    }
    for (const node of [...way].reverse()) reach(node, this.nameOf(type, true))
    for (const node of way) reach(node, type)
    if (type === 'keydown' && fields.key === 'Escape' && !prevented) this.closest('dialog')?.cancel()
    return !stopped
  }
  /** What the pointer rests on, for `:hover`. */
  static hovered: MountedNode | null = null
  /**
   * Whether a selector picks it: tags, classes, `[name="value"]`, `:hover`, one inside another or right in it (`>`), and
   * lists of these.
   */
  matches(selector: string): boolean {
    return selector.split(', ').some((one) => {
      const parts = one.split(/ (?![^[]*\])/)
      const last = [...parts.pop()!.matchAll(/^[\w-]+|\.([\w-]+)|\[([\w-]+)(?:(\^?)="([^"]*)")?\]/g)]
      const own = last.every(([whole, name, attribute, starts, value]) =>
        name
          ? (this.attributes.class ?? '').split(' ').includes(name)
          : attribute
            ? value === undefined
              ? attribute in this.attributes
              : starts
                ? !!this.attributes[attribute]?.startsWith(value)
                : this.attributes[attribute] === value
            : this.localName === whole
      )
      const isHovered = !one.endsWith(':hover') || this.contains(MountedNode.hovered)
      if (!own || !isHovered || !parts.length) return own && isHovered
      if (parts.at(-1) !== '>') return !!this.parentNode?.closest(parts.join(' '))
      return !!this.parentNode?.matches(parts.slice(0, -1).join(' '))
    })
  }
  /** Every element inside, in the order they are read, that `matches`. */
  all(match: string): MountedNode[] {
    return this.childNodes.flatMap((child) => [...(child.matches(match) ? [child] : []), ...child.all(match)])
  }
  querySelectorAll(match: string): MountedNode[] {
    return this.all(match)
  }
  get dataset() {
    return { key: this.attributes['data-key'] }
  }
  contains(node: MountedNode | null): boolean {
    return !!node && (node === this || this.contains(node.parentNode))
  }
  get isConnected(): boolean {
    return this.parentNode ? this.parentNode.isConnected : this.childNodes.some((one) => one.localName === 'body')
  }
  focus(options?: { preventScroll?: boolean }) {
    ;(globalThis.document as unknown as { activeElement: MountedNode }).activeElement = this
    this.broughtInSight = !options?.preventScroll
  }
  /** Whether the last time it was given the keyboard it was scrolled into sight for that, as a browser does unless told not to. */
  broughtInSight = false
  /** Scrolled out of sight, with all it holds. */
  away = false
  private get outOfSight(): boolean {
    return this.away || !!this.parentNode?.outOfSight
  }
  /**
   * Where the element is: a line of its own, which `elementAt` finds again, or far above the page. What is in the stage
   * of a large picture goes with its scroll.
   */
  getBoundingClientRect() {
    const stage = this.closest('.large-stage')
    const by = stage && stage !== this ? stage : { scrollLeft: 0, scrollTop: 0 }
    const top = (this.outOfSight ? -10_000 : (this.line ??= (lines.push(this) - 1) * 10)) - by.scrollTop
    const left = 0 - by.scrollLeft
    const [width, height] = this.localName === 'img' ? [this.offsetWidth, this.offsetHeight] : [100, 10]
    return { left, top, width, height, right: left + width, bottom: top + height }
  }
  private line: number | undefined
  /** Every element is drawn this large, and every picture has this many px of its own. */
  offsetLeft = 0
  offsetTop = 0
  offsetWidth = 400
  offsetHeight = 300
  clientWidth = 400
  clientHeight = 300
  scrollLeft = 0
  scrollTop = 0
  /** All it holds fits in it, unless a test says otherwise. */
  scrollWidth = 400
  scrollHeight = 300
  /** Scrolls it, no further than what it holds goes, and tells so. */
  scrollTo(x: number, y: number) {
    this.scrollLeft = Math.min(Math.max(x, 0), this.scrollWidth - this.clientWidth)
    this.scrollTop = Math.min(Math.max(y, 0), this.scrollHeight - this.clientHeight)
    this.send('scroll')
  }
  scrollBy(x: number, y: number) {
    this.scrollTo(this.scrollLeft + x, this.scrollTop + y)
  }
  naturalWidth = 800
  naturalHeight = 600
  get parentElement(): MountedNode | null {
    return this.parentNode
  }
  setPointerCapture() {}
  select() {}
  scrollIntoView() {}
  /** What a field holds, and where its cursor is: at the end unless it was put elsewhere. */
  get value(): string {
    return this.attributes.value ?? ''
  }
  set value(text: string) {
    this.attributes.value = text
  }
  selectionStart?: number
  selectionEnd?: number
  setSelectionRange(from: number, to: number) {
    Object.assign(this, { selectionStart: from, selectionEnd: to })
  }
  /** A `dialog`, open over the page with the keyboard on its first button until `close`, which tells it closed. */
  open = false
  private isModal = false
  showModal() {
    this.open = this.isModal = true
    this.all('button')[0]?.focus()
  }
  /** Escape: one that is not over the page stays. */
  private cancel() {
    if (this.isModal) this.close()
  }
  close() {
    this.open = this.isModal = false
    this.send('close')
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
