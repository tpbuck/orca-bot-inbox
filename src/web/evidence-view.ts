// The evidence of a question: what is read before deciding, always in full, then what can wait (pictures, pull
// requests, how to undo it, history). On a wide panel it stands beside the question, else in the card itself.
import { html, useState } from '../vendor/preact.mjs'
import type { BotItem, FocusRequest, ItemDetail, LinkedPr, PrQuality } from '../protocol'
import { briefParts } from '../brief'
import { language, t } from '../i18n'
import { descriptionOpensFirst } from './details'
import { BriefFirst, BriefLater, BriefScope, BriefWhy } from './brief-view'
import { HistoryEvent } from './history-view'
import { Icon } from './icon'
import { Markdown } from './markdown-view'
import { FactoryChecks } from './meta-view'
import { QuestionPictures, type PictureLayout } from './pictures-view'
import { prSummary } from './view'

/** The events of the history shown before the older ones. */
const HISTORY_SHOWN = 5

/** A fold with its label and a count, as the groups have: closed until the person opens it. */
function Fold({
  label,
  note,
  open,
  onToggle,
  children
}: {
  label: string
  note?: string
  open: boolean
  onToggle: () => void
  children: unknown
}) {
  return html`<section class="fold">
    <button class="fold-head" aria-expanded=${open} onClick=${onToggle}>
      <span class="chevron"><${Icon} name="chevron" size=${11} /></span>
      <span class="fold-label">${label}</span>
      ${note ? html`<span class="muted tabular">${note}</span>` : null}
    </button>
    ${open ? html`<div class="fold-body">${children}</div>` : null}
  </section>`
}

/** The pull requests a card lists before folding the rest behind a count. */
const PRS_SHOWN = 5
const PR_ICONS = { open: 'pr', draft: 'prDraft', merged: 'prMerged', closed: 'prClosed' } as const

/**
 * The pull requests linked to the item, as Orca lists an item's links: a state glyph, the title or
 * "PR #n", the repository named once when they share one, CI only where it can still change. What
 * needs a look comes first; past five, the rest folds behind a count. Each opens on GitHub.
 */
function PullRequests({ prs }: { prs: LinkedPr[] }) {
  const [all, setAll] = useState(false)
  if (!prs.length) return null
  const strings = t().panel
  const repos = new Set(prs.map((pr) => pr.repo))
  const oneRepo = repos.size === 1 ? prs[0]!.repo.split('/').pop()! : null
  const sorted = [...prs].sort((a, b) => prSummary(a).rank - prSummary(b).rank || a.number - b.number)
  const shown = all ? sorted : sorted.slice(0, PRS_SHOWN)
  return html`<section class="prs" aria-label=${strings.linkedPrs}>
    <p class="prs-head">${oneRepo ? strings.prsIn(oneRepo) : strings.prsHead}</p>
    ${shown.map((pr) => {
      const summary = prSummary(pr)
      const where = `${oneRepo ? '' : pr.repo}#${pr.number}`
      const stateLabel = pr.state ? t().pr[pr.state] : strings.prNotRead
      const ci = (pr.state === 'open' || pr.state === 'draft') && (pr.checks === 'success' || pr.checks === 'failure')
      return html`<button
        class="pr"
        title=${[stateLabel, pr.checks ? summary.label : null, pr.repo].filter(Boolean).join(' · ')}
        aria-label=${strings.openPr(`${pr.repo}#${pr.number}`, pr.state ? summary.label : null)}
        onClick=${() => void orca.shell?.openExternal(pr.url)}
      >
        <span class=${`pr-state ${pr.state ?? 'unread'}`}
          ><${Icon} name=${PR_ICONS[pr.state ?? 'open']} size=${14}
        /></span>
        <span class=${`pr-title clamp1${pr.title ? '' : ' muted'}`}>${pr.title ?? strings.prNumber(pr.number)}</span>
        <span class="muted tabular">${pr.title ? where : oneRepo ? '' : pr.repo}</span>
        ${ci ? html`<span class=${`pr-ci ${pr.checks}`}><${Icon} name=${pr.checks === 'success' ? 'check' : 'cross'} size=${12} /></span>` : html`<span></span>`}
      </button>`
    })}
    ${
      sorted.length > PRS_SHOWN
        ? html`<button class="link prs-more" aria-expanded=${all} onClick=${() => setAll(!all)}>
            ${all ? strings.showLess : strings.morePrs(sorted.length - PRS_SHOWN)}
          </button>`
        : null
    }
  </section>`
}

/**
 * What explains the question, in full: the brief's risk, yes and no, and situation; without a brief, all its bot
 * wrote. Nothing here folds. `newer`: the bot asks something else than the card still shows.
 */
export function Why({ detail, newer = false }: { detail: ItemDetail; newer?: boolean }) {
  const { brief, explanation, decisions, files } = detail
  const elsewhere = files.names.map(
    (name) => html`<p key=${name} class="muted small file-why">${t().panel.fileElsewhere(name, files.on)}</p>`
  )
  const about = newer ? html`<p class="muted small">${t().turn.aboutNew}</p>` : null
  if (brief)
    return html`${about}
      <div class="why-first">
        ${newer ? html`<${BriefWhy} brief=${brief} />` : null}
        <${BriefScope} brief=${brief} />
        <${BriefFirst} brief=${brief} />
        ${elsewhere}
      </div>`
  return explanation
    ? html`${about}
        <div class=${`explanation${decisions.length ? '' : ' news'}`}><${Markdown} source=${explanation} /></div>
        ${elsewhere}`
    : elsewhere
}

type LaterProps = {
  item: BotItem
  detail: ItemDetail
  quality: PrQuality[]
  folds?: FocusRequest['open']
  layout?: PictureLayout
}

const Pictures = ({ item, detail, layout = 'one' }: Pick<LaterProps, 'item' | 'detail' | 'layout'>) =>
  detail.pictures.length
    ? html`<section class="ev-pictures">
        <h3 class="brief-h">
          ${t().turn.pictures(detail.pictures.length)}<span class="muted ev-hint">${t().turn.enlarge}</span>
        </h3>
        <${QuestionPictures} item=${item} pictures=${detail.pictures} layout=${layout} />
      </section>`
    : null

/** The pull requests and their checks, how we'd notice and undo it, the links, the description and the history. */
function Rest({ item, detail, quality, folds = [] }: LaterProps) {
  const strings = t().panel
  const [descriptionOpen, setDescriptionOpen] = useState<boolean | null>(folds.includes('detail') ? true : null)
  const [historyOpen, setHistoryOpen] = useState<boolean | null>(folds.includes('history') ? true : null)
  const [historyAll, setHistoryAll] = useState(false)
  const showDescription = descriptionOpen ?? descriptionOpensFirst(detail)
  // under a question it was asked for by opening the evidence; on a card that asks nothing it stays folded
  const showHistory = historyOpen ?? (detail.brief !== null || detail.decisions.length > 0)
  const history = historyAll ? detail.history : detail.history.slice(0, HISTORY_SHOWN)
  const now = Date.now()
  return html`<${PullRequests} prs=${item.prs} />
    <${FactoryChecks} prs=${item.prs} qualities=${quality} />
    ${detail.brief ? html`<${BriefLater} brief=${detail.brief} />` : null}
    ${
      detail.description
        ? html`<${Fold}
            label=${strings.details}
            open=${showDescription}
            onToggle=${() => setDescriptionOpen(!showDescription)}
          >
            <${Markdown} source=${detail.description} />
          <//>`
        : null
    }
    ${
      detail.history.length
        ? html`<${Fold}
            label=${strings.history}
            note=${String(detail.history.length)}
            open=${showHistory}
            onToggle=${() => setHistoryOpen(!showHistory)}
          >
            <ol class="events">
              ${history.map((event) => html`<${HistoryEvent} event=${event} now=${now} />`)}
            </ol>
            ${
              detail.history.length > HISTORY_SHOWN
                ? html`<button class="link" onClick=${() => setHistoryAll(!historyAll)}>
                    ${historyAll ? strings.showLess : strings.older(detail.history.length - HISTORY_SHOWN)}
                  </button>`
                : null
            }
          <//>`
        : null
    }`
}

/** What can wait, in the card itself: the pictures first. */
export const Later = (props: LaterProps) =>
  html`<div class="later"><${Pictures} ...${props} /><${Rest} ...${props} /></div>`

/** Whether a question has what is read before deciding, or pictures: a wide panel then opens its evidence by itself. */
export const opensByItself = (detail: ItemDetail) =>
  detail.brief !== null || detail.explanation !== null || detail.pictures.length > 0 || detail.files.names.length > 0

/**
 * What the evidence holds, by name: "4 pictures, 1 pull request, risk and history"; null when there is
 * none. `beside` counts the risk too, which a card that has it inline shows already.
 */
export function evidenceLabel(item: Pick<BotItem, 'prs'>, detail: ItemDetail, beside: boolean): string | null {
  const strings = t().turn
  const later = detail.brief && briefParts(detail.brief).later
  const parts = [
    detail.pictures.length ? strings.pictures(detail.pictures.length) : null,
    item.prs.length ? strings.pullRequests(item.prs.length) : null,
    beside && detail.brief ? strings.risk : null,
    (beside && !detail.brief && detail.explanation) || later?.lines.length || later?.evidence ? strings.links : null,
    detail.history.length || detail.description ? strings.history : null
  ].filter((part) => part !== null)
  if (!parts.length) return null
  const list = new Intl.ListFormat(language() === 'en' ? 'en-GB' : language(), { type: 'conjunction' }).format(parts)
  return list[0]!.toUpperCase() + list.slice(1)
}

/** The evidence beside its question, with its own scroll: text and pictures next to each other where there is room. */
export function EvidencePane({
  onClose,
  split,
  detail,
  newer,
  ...props
}: Omit<LaterProps, 'detail'> & {
  /** Null while it is read. */
  detail: ItemDetail | null
  newer: boolean
  /** Room for the pictures beside the text, all of them at once. */
  split: boolean
  onClose: () => void
}) {
  const strings = t().turn
  const { item } = props
  const beside = split && !!detail?.pictures.length
  const pictures = detail && html`<${Pictures} item=${item} detail=${detail} layout=${beside ? 'all' : 'one'} />`
  return html`<section class="evidence" aria-label=${strings.evidence}>
    <div class="ev-head">
      <b>${strings.evidence}</b><span class="muted">${strings.evidenceFor(item.bot)}</span
      ><button class="link" onClick=${onClose}>${strings.close}</button>
    </div>
    ${
      detail
        ? html`<div class=${`ev-body${beside ? ' split' : ''}`}>
            <div class="ev-text">
              <${Why} detail=${detail} newer=${newer} />
              ${beside ? null : pictures}<${Rest} ...${props} detail=${detail} />
            </div>
            ${beside ? pictures : null}
          </div>`
        : html`<div class="skeleton small" role="status" aria-label=${t().panel.loadingItem}></div>`
    }
  </section>`
}
