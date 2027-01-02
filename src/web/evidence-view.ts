// The evidence of a question: what is read before deciding, always in full and in the card itself, and what can wait
// (pictures, pull requests, how to undo it, history): with the card at the right of a wide panel, where the open item
// stands whole, and in the card by a press on a narrow one.
import { html, useLayoutEffect, useRef, useState } from '../vendor/preact.mjs'
import type { BotItem, FocusRequest, ItemDetail, LinkedPr, PrQuality } from '../protocol'
import { briefParts, type Brief } from '../brief'
import { plainText } from '../detail'
import { itemKey, type ItemKey } from '../items'
import type { Note } from '../notes'
import { language, t } from '../i18n'
import type { QuestionPart } from '../question-parts'
import { descriptionOpensFirst, type DetailState } from './details'
import { BriefFirst, BriefLater, BriefScope, BriefWhy } from './brief-view'
import type { QuestionFile } from '../files'
import type { Hue } from '../topic'
import { FileView, QuestionFiles, TextWithFiles, withoutFileLines, type FileOpener, type OpenFile } from './files-view'
import { asked } from './drafts'
import { HistoryEvent } from './history-view'
import { Icon } from './icon'
import { Markdown } from './markdown-view'
import { FactoryChecks, ItemNumber, NamePill, Whose, WorkBadge } from './meta-view'
import type { NotesHere } from './notes-view'
import { QuestionPictures } from './pictures-view'
import type { TurnLabel } from './turn-label'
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
 * What explains the question, in full: the brief's situation, risk, yes and no; without a brief, all its bot
 * wrote. Its files come first, to stand right under the question. Nothing here folds. `newer`: the bot asks
 * something else than the card still shows.
 */
export function Why({
  item,
  detail,
  newer = false,
  onFile
}: {
  item: BotItem
  detail: ItemDetail
  newer?: boolean
  onFile: FileOpener
}) {
  const { brief, explanation, decisions, files } = detail
  const attached = files.attached.length ? html`<${QuestionFiles} files=${files.attached} onFile=${onFile} />` : null
  const elsewhere = files.names.map(
    (name) => html`<p key=${name} class="muted small file-why">${t().panel.fileElsewhere(name, files.on)}</p>`
  )
  const about = newer ? html`<p class="muted small">${t().turn.aboutNew}</p>` : null
  if (brief)
    return html`${about}${attached} ${newer ? null : html`<${BriefWhy} brief=${brief} />`}
      <div class="why-first">
        ${newer ? html`<${BriefWhy} brief=${brief} />` : null}
        <${BriefScope} brief=${brief} />
        <${BriefFirst} brief=${brief} draw=${withFiles(files.attached, onFile)} />
        ${elsewhere}
      </div>`
  const said = explanation && withoutFileLines(explanation, files.attached)
  return html`${said ? about : null}${attached}
  ${said ? html`<div class=${`explanation${decisions.length ? '' : ' news'}`}><${Markdown} source=${said} /></div>` : null}
  ${elsewhere}`
}

/** Draws a text of the brief with a button where a line only names a file the panel can open. */
export const withFiles = (files: ItemDetail['files']['attached'], onFile: FileOpener) => (source: string) =>
  html`<${TextWithFiles} source=${source} files=${files} onFile=${onFile} />`

/** What one question is explained by, as a brief of its own. */
export const briefOf = (part: QuestionPart): Brief => ({
  scope: null,
  decision: part.intro,
  risk: part.risk ?? { rating: null, note: '', lines: [] },
  situation: part.situation,
  evidence: part.evidence
})

/** The item's explanation, less what belongs to one of its questions: what is said to all, and the pictures and files no question names. */
export function wholeOf(detail: ItemDetail): ItemDetail {
  if (!detail.parts) return detail
  const { shared, brief, parts } = detail.parts
  const named = new Set(parts.flatMap((part) => (part ? [...part.pictures, ...part.files] : [])))
  return {
    ...detail,
    explanation: shared || null,
    brief,
    pictures: detail.pictures.filter((picture) => !named.has(picture.id)),
    files: { ...detail.files, attached: detail.files.attached.filter((file) => !named.has(file.id)) }
  }
}

/** What can wait of one question: how we'd notice and undo it, and its evidence. */
export const PartLater = ({
  item,
  detail,
  part,
  onFile
}: {
  item: BotItem
  detail: ItemDetail
  part: QuestionPart
  onFile: FileOpener
}) => html`<${BriefLater} brief=${briefOf(part)} draw=${withFiles(detail.files.attached, onFile)} />`

/** The number of a question, the same wherever it is spoken of; a check once it is answered. */
export const QuestionNumber = ({ at, done = false }: { at: number; done?: boolean }) =>
  html`<span class=${`q-dot${done ? ' done' : ''}`} aria-hidden="true"
    >${done ? html`<${Icon} name="check" size=${12} />` : at + 1}</span
  >`

type LaterProps = {
  item: BotItem
  detail: ItemDetail
  quality: PrQuality[]
  folds?: FocusRequest['open']
  onFile: FileOpener
  onLarge: NotesHere['onLarge']
}

/** The question the pictures of an item are marked for where none of its questions names them: the first it asks. */
export const questionOf = (detail: ItemDetail, at = 0): Note['question'] | null =>
  detail.questionId !== null && detail.decisions[at]
    ? { id: detail.questionId, text: asked(detail.decisions[at]) }
    : null

/** It has pictures or pages, which can be marked. */
export const mayMark = ({ pictures, files }: ItemDetail): boolean =>
  pictures.length > 0 || files.attached.some(({ type }) => type === 'text/html')

/** The question a file of the item is marked for: the one that names it, else the first. */
export const questionOfFile = (detail: ItemDetail, { id }: QuestionFile): Note['question'] | null =>
  questionOf(detail, Math.max(0, detail.parts?.parts.findIndex((part) => part?.files.includes(id)) ?? 0))

const Pictures = ({ item, detail, onLarge }: Pick<LaterProps, 'item' | 'detail' | 'onLarge'>) =>
  detail.pictures.length
    ? html`<section class="ev-pictures">
        <h3 class="brief-h">
          ${t().turn.pictures(detail.pictures.length)}<span class="muted ev-hint">${t().turn.enlarge}</span>
        </h3>
        <${QuestionPictures}
          item=${item}
          pictures=${detail.pictures}
          onLarge=${(all: ItemDetail['pictures'], id: string) => onLarge(all, id, questionOf(detail))}
        />
      </section>`
    : null

/** The pull requests and their checks, how we'd notice and undo it, the links, the description and the history. */
function Rest({ item, detail, quality, folds = [], onFile }: LaterProps) {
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
    ${detail.brief ? html`<${BriefLater} brief=${detail.brief} draw=${withFiles(detail.files.attached, onFile)} />` : null}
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

/** What the details hold, by name: "4 pictures, 1 pull request and history"; null when there is none. */
export function evidenceLabel(item: Pick<BotItem, 'prs'>, detail: ItemDetail): string | null {
  const strings = t().turn
  const later = detail.brief && briefParts(detail.brief).later
  const parts = [
    detail.pictures.length ? strings.pictures(detail.pictures.length) : null,
    item.prs.length ? strings.pullRequests(item.prs.length) : null,
    later?.lines.length || later?.evidence ? strings.links : null,
    detail.history.length || detail.description ? strings.history : null
  ].filter((part) => part !== null)
  if (!parts.length) return null
  const list = new Intl.ListFormat(language() === 'en' ? 'en-GB' : language(), { type: 'conjunction' }).format(parts)
  return list[0]!.toUpperCase() + list.slice(1)
}

/** Whether something is left to say of a question after its replies. */
export const hasLater = (part: QuestionPart): boolean => {
  const { later } = briefParts(briefOf(part))
  return later.lines.length > 0 || !!later.evidence
}

/** What can wait of one of several questions, under its number. */
const QuestionLater = ({ at, ask, ...props }: { at: number; ask: string } & Parameters<typeof PartLater>[0]) =>
  html`<section class="of-question" data-question=${at} tabindex="-1" aria-label=${ask}>
    <h3 class="of-question-h"><${QuestionNumber} at=${at} /><span>${ask}</span></h3>
    <div class="of-question-body"><${PartLater} ...${props} /></div>
  </section>`

/** What can wait of the whole open item: of each of several questions, then the rest. */
function LaterAtRight({ detail, ...props }: Omit<LaterProps, 'onLarge'>) {
  const parts = detail.decisions.length > 1 ? detail.parts?.parts : undefined
  const ofQuestions = detail.decisions.flatMap((ask, at) => {
    const part = parts?.[at]
    return part && hasLater(part)
      ? [
          html`<${QuestionLater}
            key=${`${detail.questionId} ${ask.question}`}
            at=${at}
            ask=${plainText(ask.question)}
            part=${part}
            item=${props.item}
            detail=${detail}
            onFile=${props.onFile}
          />`
        ]
      : []
  })
  const whole = { ...(parts ? wholeOf(detail) : detail), pictures: [] }
  const rest =
    evidenceLabel(props.item, whole) === null
      ? null
      : html`<${Rest} key=${`rest ${detail.questionId}`} ...${props} detail=${whole} />`
  return html`${ofQuestions}${
    rest && ofQuestions.length
      ? html`<section class="of-question whole">
          <h3 class="of-question-h">${t().several.whole}</h3>
          ${rest}
        </section>`
      : rest
  }`
}

/** Where the question stands that names the picture; -1 for none. */
const questionAt = ({ parts }: ItemDetail, id: string): number =>
  parts?.parts.findIndex((part) => part?.pictures.includes(id)) ?? -1

/**
 * Every picture of the open item, one of them large, with the question it belongs to. Made large over the panel it goes
 * on to those of its own question alone: a note put there is for that one.
 */
const AllPictures = ({ item, detail, onLarge }: Pick<LaterProps, 'item' | 'detail' | 'onLarge'>) =>
  html`<section class="ev-pictures">
    <h3 class="brief-h">
      ${t().turn.pictures(detail.pictures.length)}<span class="muted ev-hint">${t().turn.enlarge}</span>
    </h3>
    <${QuestionPictures}
      key=${`pictures ${detail.questionId}`}
      item=${item}
      pictures=${detail.pictures}
      about=${(id: string) => {
        const at = questionAt(detail, id)
        return at < 0 || detail.decisions.length < 2 ? null : t().several.question(at + 1, detail.decisions.length)
      }}
      onLarge=${(all: ItemDetail['pictures'], id: string) => {
        const at = questionAt(detail, id)
        const beside = all.filter((one) => questionAt(detail, one.id) === at)
        onLarge(beside, id, questionOf(detail, Math.max(at, 0)))
      }}
    />
  </section>`

/**
 * The right side: the open item whole, with a scroll of its own, or a file of it in the place of that. Drawn anew for
 * each item, so that nothing of one goes on into another.
 */
export function ItemAtRight({
  item,
  room,
  state,
  label,
  closed,
  card,
  thread,
  file,
  notes,
  opened,
  scrolled,
  over,
  onFileClosed,
  onLeave,
  colors,
  ...props
}: Omit<LaterProps, 'detail'> & {
  /** The group whose room it was raised in, by name. */
  room: string | null
  state: DetailState | undefined
  /** Who has to act on it, and what for. */
  label: TurnLabel
  /** It is over, and only there to read. */
  closed: boolean
  /** What it asks and is answered with. */
  card: unknown
  /** The pinned thread it is in: its name where that is another one, what changes it, and its other items. */
  thread: { id: string; name: string | null; act: unknown; form: unknown; items: unknown } | null
  /** The file open in their place, and the notes of its item. */
  file: OpenFile | null
  notes: NotesHere
  /** Changes as the item is opened anew: with its folds as asked. */
  opened: string
  /** How far each item was scrolled when it was left. */
  scrolled: Map<ItemKey, number>
  /** There is no room for a right side: only the file is there, over the panel. */
  over: boolean
  onFileClosed: () => void
  /** Escape: the keyboard goes back to its row. */
  onLeave: () => void
  colors: Readonly<Record<string, Hue>>
}) {
  const detail = state?.status === 'ready' ? state.detail : null
  const body = useRef<HTMLDivElement | null>(null)
  const restored = useRef<string | null>(null)
  useLayoutEffect(() => {
    // until it is read there is nothing to scroll
    if (!body.current || restored.current === opened || !state || state.status === 'loading') return
    restored.current = opened
    body.current.scrollTop = scrolled.get(itemKey(item)) ?? 0
  })
  return html`<section
    class=${over ? 'evidence' : 'evidence open-item'}
    data-key=${over ? undefined : itemKey(item)}
    data-thread=${thread?.id}
    aria-label=${over ? t().turn.details : t().turn.openItem(item.number)}
  >
    ${
      over
        ? null
        : html`<div class="ev-head" data-asks=${item.questionId ?? undefined}>
            <${ItemNumber} number=${item.number} /><${NamePill}
              name=${item.bot}
              label=${room ? t().panel.inGroup(item.bot, room) : item.bot}
              colors=${colors}
            />
            <div class="ev-title">
              ${thread?.name ? html`<span class="muted clamp1">${thread.name}</span>` : null}
              <b>${item.title}</b>
            </div>
            <span class="ev-end"
              ><${WorkBadge} item=${item} quality=${props.quality} />${
                closed ? html`<span class="whose">${t().turn.closed}</span>` : html`<${Whose} label=${label} />`
              }${thread?.act}</span
            >
          </div>`
    }
    ${
      file
        ? html`<${FileView}
            key=${`file ${itemKey(item)} ${file.file.name}`}
            beside=${!over}
            item=${item}
            here=${notes}
            open=${file}
            onClosed=${onFileClosed}
          />`
        : null
    }
    ${
      over
        ? null
        : html`<div
            key=${opened}
            ref=${body}
            class="ev-body"
            tabindex="0"
            hidden=${file !== null}
            onScroll=${({ currentTarget }: Event) =>
              scrolled.set(itemKey(item), (currentTarget as HTMLElement).scrollTop)}
            onKeyDown=${(event: KeyboardEvent) => {
              if (event.key !== 'Escape' || event.isComposing) return
              event.stopPropagation()
              onLeave()
            }}
          >
            <div class=${`item-body${detail?.pictures.length ? ' has-pictures' : ''}`}>
              <div class="item-card">
                ${closed ? html`<p class="closed-note" role="status">${t().turn.closedHere}</p>` : null}${thread?.form}${card}
              </div>
              ${
                detail?.pictures.length
                  ? html`<div class="item-pictures">
                      <${AllPictures} item=${item} detail=${detail} onLarge=${props.onLarge} />
                    </div>`
                  : null
              }
              ${thread?.items ? html`<div class="of-thread">${thread.items}</div>` : null}
              ${detail ? html`<div class="item-later"><${LaterAtRight} item=${item} detail=${detail} ...${props} /></div>` : null}
            </div>
          </div>`
    }
  </section>`
}
