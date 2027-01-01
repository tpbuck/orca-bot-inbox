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
    const isWithin = (other) => {
      const { width, left, top, right, bottom } = other.getBoundingClientRect()
      return width && left >= x - 4 && top >= y - 4 && right <= x + w + 4 && bottom <= y + h + 4
    }
    const holdsMost = (other) => {
      const { left, top, right, bottom } = other.getBoundingClientRect()
      const [wide, high] = [Math.min(right, x + w) - Math.max(left, x), Math.min(bottom, y + h) - Math.max(top, y)]
      return wide > 0 && high > 0 && wide * high >= 0.7 * w * h
    }
    if (!w || !one) return one
    if (isWithin(one)) while (one.parentElement && isWithin(one.parentElement)) one = one.parentElement
    else while (one.parentElement && !holdsMost(one)) one = one.parentElement
    return one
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
  const tell = () => line && line.postMessage({ scroll: [scrollX, scrollY], room: [root.clientWidth, root.clientHeight] })
  const asked = ({ data }) => {
    if (data.turn) {
      const [x, y, left, top] = data.turn
      return turn(x, y, { left, top, behavior: 'instant' })
    }
    if (data.by) return scrollBy({ left: data.by[0], top: data.by[1], behavior: 'instant' })
    if (data.to) return scrollTo({ left: data.to[0], top: data.to[1], behavior: 'instant' })
    const one = at(...data.at)
    line.postMessage({ id: data.id, tag: one ? one.localName : '', text: one ? wordsOf(one).slice(0, 300) : '', path: one ? pathTo(one) : '' })
  }
  addEventListener('message', (event) => {
    if (event.source !== parent || !event.ports[0]) return
    event.stopImmediatePropagation()
    line = event.ports[0]
    line.onmessage = asked
    tell()
  }, true)
  addEventListener('scroll', tell, { passive: true })
  addEventListener('resize', tell)
})()`

/** The page as its frame gets it: the policy is read before anything of the page, which can add to it, never lift it. */
export const sealedPage = (page: string) =>
  `<!doctype html><meta http-equiv="Content-Security-Policy" content="${POLICY}"><script>${LINKS}</script><script>${TELLER}</script>${page}`
