// Whether all an item asks is the merge its card has a button for. Its question and the text of "Your decision" then
// repeat the title and that button, and the card leaves them out. The rule is strict on purpose: words it does not
// know, or a language other than English, count as saying more, and both are shown.
import { LIST_ITEM } from './brief.ts'
import { LINK, plainText } from './detail.ts'
import { markdownLines } from './markdown-lines.ts'
import { mergeAnswer, onlyAbout } from './merge.ts'
import type { BotItem, ItemDetail, LinkedPr } from './protocol'
import { prAt } from './ready-lines.ts'
import { prKey } from './quality.ts'

/** How a question that asks for a merge starts. */
const ASKS_MERGE =
  /^(?:please\s+|(?:will|can|could|would|should|may|shall)\s+(?:you|i|we)\s+(?:please\s+)?|do you want (?:me )?to\s+)?merge(?=[\s?.]|$)/i
/** Words that join something to the merge, or make it depend on something. */
const SAYS_MORE = new Set(
  (
    'and or but then also plus if when once after before until unless while because since although though even despite ' +
    'with without instead so as not no never only except first both'
  ).split(' ')
)
/** What the brackets at the end of a question may hold beside the name of what is merged: its version. */
const OF_A_VERSION = ['version', 'v', 'release', 'pull', 'request', 'pr']

/** The one press a text may ask for. */
const PRESS = /^(?:please )?press merge(?: on this card)?(?:,? or ["“]?squash and merge["”]? on github)?[\s.:]*$/i
/** A sentence, or what follows a colon, that starts like this tells the person to do something, or when to. */
const TELLS =
  /^["“(]*(?:first|second|then|next|finally|before|after|afterwards|once|when|if|unless|as soon as|also|note|but|only|run|open|type|enter|install|restart|delete|remove|set|check|click|go|copy|use|log|sign|turn|start|stop|close|update|choose|pick|press|merge|tell|ask|wait|read|look|try|test|change|back up|save|move|create|make|add|do|don['’]t|never|keep|let|see|send|write|answer|reply)(?![\p{L}'’])/iu
/** The same anywhere in it: a step, a warning, or what the person has to do. */
const ALSO_TELLS =
  /\bthen\b|\bsteps?\b|\bplease\b|\b(?:warning|careful|caution|important|make sure|remember|deadline)\b|\byou(?:['’]ll)?(?: (?:will|would|also|then|still|first))* (?:must|need|should|have to|can|may|could|might)\b/i
const RECOMMENDS = /\brecommend(?! (?:yes|merging|to merge|that you merge|you merge)\b)/i

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** Whether the question asks for the merge and nothing else. `titles`: what the card says beside it. */
function asksForMerge(question: string, titles: readonly string[]): boolean {
  if (/[`\n]|:\/\//.test(question) || LINK.test(question)) return false
  const asked = plainText(question)
    .replace(/\*\*|__/g, '')
    .trim()
  if (!ASKS_MERGE.test(asked)) return false
  const what = asked
    .replace(ASKS_MERGE, '')
    .replace(/[?.]$/, '')
    // neither the full stop in a version nor the signs in `owner/repo#12` end or join anything
    .replace(/(\d)\.(?=\d)/g, '$1')
    .replace(/[\w.-]+\/[\w.-]+(?=#\d)/g, '')
  const known = new Set([...titles.flatMap(wordsOf), ...OF_A_VERSION])
  const plain = what.replace(/\(([^()]*)\)/g, (whole, inside: string) => {
    const words = wordsOf(inside)
    const isVersion = /^v?\d+$/.test(words.at(-1) ?? '') && words.slice(0, -1).every((word) => known.has(word))
    return isVersion ? ' ' : whole
  })
  if (/[^\p{L}\p{M}\p{N}\s'’"“”#-]|\s-+\s/u.test(plain)) return false
  const words = wordsOf(plain)
  const said = titles.map((title) => ` ${wordsOf(title).join(' ')} `)
  // a title that joins the same words says so itself: "trays and labels"
  return words.every(
    (word, at) =>
      !SAYS_MORE.has(word) ||
      (at > 0 &&
        at < words.length - 1 &&
        said.some((title) => title.includes(` ${words.slice(at - 1, at + 2).join(' ')} `)))
  )
}

/** Whether the text holds nothing to do, to open or to answer but the merge of this pull request. */
function onlyExplains(text: string, pr: LinkedPr, titles: readonly string[]): boolean {
  if (markdownLines(text).some(({ line, kind }) => kind !== 'text' || LIST_ITEM.test(line) || /^\s*[#•]/.test(line)))
    return false
  let isOther = false
  const without = (address: string) => {
    const linked = prAt(address)
    if (!linked || prKey(linked) !== prKey(pr)) isOther = true
    return ''
  }
  const rest = text
    .replace(new RegExp(LINK, 'g'), (_, words: string, address: string) => `${words}${without(address)}`)
    .replace(/<?\b(?:https?:\/\/|www\.)[^\s<>()]*[^\s<>().,:;!?*_]>?/gi, (address) =>
      without(address.replace(/[<>]/g, ''))
    )
  if (isOther || /[`|<]/.test(rest) || !onlyAbout(rest, [pr])) return false
  return rest
    .replace(/\*\*|__/g, '')
    .split(/(?<=[.!?:;]["”'’)]?)\s+|\n+/)
    .map((sentence) => sentence.trim())
    .every((sentence) =>
      sentence.endsWith('?')
        ? asksForMerge(sentence, titles)
        : PRESS.test(sentence) || !(TELLS.test(sentence) || ALSO_TELLS.test(sentence) || RECOMMENDS.test(sentence))
    )
}

/**
 * Whether the item's one question, and what its brief says under "Your decision", ask for the merge of its one pull
 * request and say nothing else. The question must also be one that a merge answers (`mergeAnswer`).
 */
export function asksOnlyToMerge(
  { title, prs }: Pick<BotItem, 'title' | 'prs'>,
  {
    decisions,
    moreDecisions,
    brief,
    uncounted
  }: Pick<ItemDetail, 'decisions' | 'moreDecisions' | 'brief' | 'uncounted'>
): boolean {
  const [ask] = decisions
  const [pr] = prs
  if (!ask || !pr || !brief || decisions.length > 1 || prs.length > 1 || moreDecisions || uncounted.length) return false
  const asks = [
    {
      question: plainText(ask.question),
      replies: ask.replies.map(({ label }) => plainText(label)),
      several: ask.several
    }
  ]
  const titles = [title, pr.title ?? '', pr.repo]
  return (
    mergeAnswer(asks, [{ ...pr, state: 'merged' }]) !== null &&
    asksForMerge(ask.question, titles) &&
    onlyExplains(brief.decision, pr, titles)
  )
}
