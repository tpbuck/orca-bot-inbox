// A web page a bot attached, shut in a frame of the panel. Nobody has read it, so it is untrusted: the sandbox gives it
// an origin of its own, which reaches neither the panel nor its store nor Orca's bridge, and the policy leaves it
// only what it holds itself. No policy of a page keeps its frame from going to another address, with what the page puts
// in it, or from WebRTC: there the panel relies on Orca, which lets no frame of a panel do either.

/** Scripts run, since the pages compare pictures with them. With `allow-same-origin` the page would be the panel. */
export const PAGE_SANDBOX = 'allow-scripts'

/** No address, not even the panel's own files: only what is written in the page. */
const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:'
].join('; ')

/**
 * A link to a place in the page goes there; any other would only blank the frame, so it does nothing. The panel's
 * address stands for the page's in a link, so the browser alone would take the first for one of the others.
 */
const LINKS = `addEventListener('click', (event) => {
  const link = event.target instanceof Element && event.target.closest('a[href], area[href]')
  if (!link || event.defaultPrevented) return
  event.preventDefault()
  const to = link.getAttribute('href')
  if (to.startsWith('#')) location.hash = to
})`

/**
 * Says what stands at a place when the panel asks (page-line.ts), on the line the panel hands in, scrolls the page for
 * it and says how far it is. It runs in the page's own world, where the page can change what it says: the panel takes
 * that as a claim, and nothing here writes a note. It hears the panel before the page does.
 */
const TELLER = `(() => {
  const root = document.documentElement
  let line = null
  const pathTo = (element) => {
    const steps = []
    for (let one = element; one && one !== root && steps.length < 6; one = one.parentElement) {
      if (/^[\\w-]{1,40}$/.test(one.id)) {
        steps.unshift('#' + one.id)
        break
      }
      const like = one.parentElement ? [...one.parentElement.children].filter((other) => other.localName === one.localName) : []
      steps.unshift(one.localName + (like.length > 1 ? ':nth-of-type(' + (like.indexOf(one) + 1) + ')' : ''))
    }
    return steps.join(' > ')
  }
  // a box means what it is drawn around: the largest thing within it, else the smallest that holds most of it
  const at = (x, y, w, h) => {
    let one = document.elementFromPoint(x + w / 2, y + h / 2)
    const picture = one && pictureAt(x + w / 2, y + h / 2)
    if (picture && one.contains(picture)) one = picture
    const isWithin = (other) => {
      const { width, left, top, right, bottom } = other.getBoundingClientRect()
      return width && left >= x - 4 && top >= y - 4 && right <= x + w + 4 && bottom <= y + h + 4
    }
    const holdsMost = (other) => {
      const { left, top, right, bottom } = other.getBoundingClientRect()
      const [wide, high] = [Math.min(right, x + w) - Math.max(left, x), Math.min(bottom, y + h) - Math.max(top, y)]
      return wide > 0 && high > 0 && wide * high >= 0.7 * w * h
    }
    if (w && one) {
      if (isWithin(one)) while (one.parentElement && isWithin(one.parentElement)) one = one.parentElement
      else while (one.parentElement && !holdsMost(one)) one = one.parentElement
    }
    return { one, picture }
  }
  // which of several is shown, such as "4 / 15": the count around the element, else the nearest one further out
  const COUNT = /^(?:\\p{L}{1,12} )?\\d{1,4} ?(?:\\/|of|sur) ?\\d{1,4}$/u
  const countAt = (one) => {
    const texts = document.createTreeWalker(root, 4)
    const counts = []
    for (let read = 0, text; read < 20000 && (text = texts.nextNode()); read++) {
      if (text.data.length > 40 || !/\\d/.test(text.data)) continue
      for (let around = text.parentElement, up = 0; around && up < 2; around = around.parentElement, up++) {
        if (around.childNodes.length > 7) break
        if (COUNT.test(around.textContent.replace(/\\s+/g, ' ').trim()) && shows(around)) counts.push(around)
      }
    }
    for (let around = one; around; around = around.parentElement) {
      const count = counts.find((other) => around.contains(other))
      if (count) return count.textContent.replace(/\\s+/g, ' ').trim()
    }
    return ''
  }
  const say = ([x, y, w, h]) => {
    const { one, picture } = at(x, y, w, h)
    if (!one) return { tag: '' }
    const head = above(one, x + w / 2, y)
    const { left, top } = one.getBoundingClientRect()
    const behind = getComputedStyle(one).backgroundImage
    const look = picture ? picture.currentSrc || picture.src : behind === 'none' ? '' : behind
    return {
      tag: one.localName,
      // of all that is on the page its words say nothing of an empty place
      text: one === root || one === document.body ? '' : wordsOf(one).slice(0, 300),
      path: pathTo(one),
      under: head ? wordsOf(head).slice(0, 300) : '',
      spot: Math.round(x - left) + ',' + Math.round(y - top) + (look ? ',' + markOf(look) : '')
    }
  }
  const shows = (one) => {
    const { width, height } = one.getBoundingClientRect()
    return width > 0 && height > 0 && (!one.checkVisibility || one.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
  }
  // a picture may lie under a part of the page that takes the presses, or let them through: it is what is seen there
  let open = null
  const pictureAt = (x, y) => {
    const isOver = (one) => {
      const { left, top, right, bottom } = one.getBoundingClientRect()
      return left <= x && top <= y && right >= x && bottom >= y
    }
    if (![...document.images].some(isOver)) return null
    if (!open) {
      open = new CSSStyleSheet()
      open.replaceSync('*{pointer-events:auto!important}')
    }
    const sheets = [...document.adoptedStyleSheets]
    document.adoptedStyleSheets = [...sheets, open]
    const found = document.elementsFromPoint(x, y).find((one) => one.localName === 'img' && shows(one))
    document.adoptedStyleSheets = sheets
    return found
  }
  // of an address of millions of signs some are enough to tell it from another
  const markOf = (address) => {
    let mark = address.length
    const step = Math.max(1, Math.floor(address.length / 2000))
    for (let at = 0; at < address.length; at += step) mark = (Math.imul(mark, 31) + address.charCodeAt(at)) >>> 0
    return address.length.toString(36) + mark.toString(36)
  }
  const HEADS = 'h1,h2,h3,h4,h5,h6,[role=heading],legend,caption,summary'
  // the label of a field, else the last heading before the element that stands above the place, the closest around it first
  const above = (one, x, y) => {
    if (one.closest(HEADS)) return null
    const before = one.previousElementSibling
    const label = (one.labels && one.labels[0]) || (before && before.matches('label,dt') ? before : null)
    if (label && shows(label)) return label
    for (let around = one; around; around = around.parentElement) {
      const heads = [...around.querySelectorAll(HEADS)].reverse()
      const isAbove = (head) => (around === one || head.compareDocumentPosition(one) & 4) && head.getBoundingClientRect().top <= y && shows(head)
      const isOver = (head) => {
        const { left, right } = head.getBoundingClientRect()
        return left <= x && right >= x && isAbove(head)
      }
      const head = (around === one && heads.find(isOver)) || heads.find(isAbove)
      if (head) return head
    }
    return null
  }
  const wordsOf = (one) => one.getAttribute('aria-label') || one.getAttribute('alt') || one.innerText || ''
  const turn = (x, y, by) => {
    for (let one = document.elementFromPoint(x, y); one && one !== document.body && one !== root; one = one.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(one).overflowY)) continue
      const isEnd = by.top > 0 ? one.scrollTop + one.clientHeight >= one.scrollHeight - 1 : one.scrollTop <= 0
      if (!isEnd) return one.scrollBy(by)
    }
    scrollBy(by)
  }
  const tell = () => line && line.postMessage({ scroll: [scrollX, scrollY], room: [root.clientWidth, root.clientHeight], size: [root.scrollWidth, root.scrollHeight] })
  const asked = ({ data }) => {
    if (data.turn) {
      const [x, y, left, top] = data.turn
      return turn(x, y, { left, top, behavior: 'instant' })
    }
    if (data.by) return scrollBy({ left: data.by[0], top: data.by[1], behavior: 'instant' })
    if (data.to) return scrollTo({ left: data.to[0], top: data.to[1], behavior: 'instant' })
    if (data.all) return line.postMessage({ id: data.id, all: data.all.map(say) })
    const [x, y, w, h] = data.at
    const { one } = at(x, y, w, h)
    line.postMessage({ id: data.id, ...say(data.at), count: one ? countAt(one) : '' })
  }
  // another picture, a box that scrolled, a menu that opened: the panel asks again what stands at its marks
  let stirring = 0
  const stir = () => {
    stirring = stirring || setTimeout(() => {
      stirring = 0
      if (line) line.postMessage({ stirred: true })
    }, 150)
  }
  addEventListener('message', (event) => {
    if (event.source !== parent || !event.ports[0]) return
    event.stopImmediatePropagation()
    line = event.ports[0]
    line.onmessage = asked
    tell()
  }, true)
  new MutationObserver(stir).observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
  for (const type of ['scroll', 'load', 'transitionend', 'animationend']) addEventListener(type, stir, { capture: true, passive: true })
  addEventListener('scroll', tell, { passive: true })
  addEventListener('resize', tell)
})()`

/** The page as its frame gets it: the policy is read before anything of the page, which can add to it, never lift it. */
export const sealedPage = (page: string) =>
  `<!doctype html><meta http-equiv="Content-Security-Policy" content="${POLICY}"><script>${LINKS}</script><script>${TELLER}</script>${page}`
