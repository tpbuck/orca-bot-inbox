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

/** The page as its frame gets it: the policy is read before anything of the page, which can add to it, never lift it. */
export const sealedPage = (page: string) =>
  `<!doctype html><meta http-equiv="Content-Security-Policy" content="${POLICY}"><script>${LINKS}</script>${page}`
