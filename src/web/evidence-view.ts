// The evidence of a question: what is read before deciding, always in full and in the card itself, and what can wait
// (pictures, pull requests, how to undo it, history): its details, in a column of their own on a wide panel, and in the
// card by a press on a narrow one.
import { html, useState } from '../vendor/preact.mjs'
import type { BotItem, FocusRequest, ItemDetail, LinkedPr, PrQuality } from '../protocol'
import { briefParts, type Brief } from '../brief'
import { plainText } from '../detail'
import { itemKey } from '../items'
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
import { FactoryChecks, ItemNumber, NamePill } from './meta-view'
import type { NotesHere } from './notes-view'
import { QuestionPictures } from './pictures-view'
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
 * something else than the card still shows. `withoutAsk`: what "Your decision" says is left out, as the question is.
 */
export function Why({
  item,
  detail,
  newer = false,
  withoutAsk = false,
  onFile
}: {
  item: BotItem
  detail: ItemDetail
  newer?: boolean
  withoutAsk?: boolean
  onFile: FileOpener
}) {
  const { brief, explanation, decisions, files } = detail
  const attached = files.attached.length ? html`<${QuestionFiles} files=${files.attached} onFile=${onFile} />` : null
  const elsewhere = files.names.map(
    (name) => html`<p key=${name} class="muted small file-why">${t().panel.fileElsewhere(name, files.on)}</p>`
  )
  const about = newer ? html`<p class="muted small">${t().turn.aboutNew}</p>` : null
  if (brief)
    return html`${about}${attached} ${newer || withoutAsk ? null : html`<${BriefWhy} brief=${brief} />`}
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

/** The details of one of several questions, under its number: its pictures, then what can wait of its explanation. */
function QuestionDetails({
  at,
  ask,
  part,
  item,
  detail,
  onFile,
  onLarge
}: {
  at: number
  ask: string
  part: QuestionPart
  item: BotItem
  detail: ItemDetail
  onFile: FileOpener
  onLarge: NotesHere['onLarge']
}) {
  const { later } = briefParts(briefOf(part))
  const pictures = detail.pictures.filter(({ id }) => part.pictures.includes(id))
  const nothing = !pictures.length && !later.lines.length && !later.evidence
  return html`<section class="of-question" data-question=${at} tabindex="-1" aria-label=${ask}>
    <h3 class="of-question-h"><${QuestionNumber} at=${at} /><span>${ask}</span></h3>
    <div class="of-question-body">
      ${nothing ? html`<p class="muted">${t().several.noDetails}</p>` : null}
      ${
        pictures.length
          ? html`<${QuestionPictures}
              item=${item}
              pictures=${pictures}
              onLarge=${(all: ItemDetail['pictures'], id: string) => onLarge(all, id, questionOf(detail, at))}
            />`
          : null
      }
      <${PartLater} item=${item} detail=${detail} part=${part} onFile=${onFile} />
    </div>
  </section>`
}

/** The details of the open item in their own column, with a scroll of its own; a file of it opens in their place. */
export function DetailsBeside({
  item,
  room,
  state,
  file,
  notes,
  opened,
  over,
  onFileClosed,
  onLeave,
  colors,
  ...props
}: Omit<LaterProps, 'detail'> & {
  /** The group whose room it was raised in, by name. */
  room: string | null
  state: DetailState | undefined
  /** The file open in their place, and the notes of its item. */
  file: OpenFile | null
  notes: NotesHere
  /** Changes as the details are opened anew: they start at their top then, with their folds as asked. */
  opened: string
  /** There is no room beside the card: only the file is there, over the panel. */
  over: boolean
  onFileClosed: () => void
  /** Escape: the keyboard goes back to the card. */
  onLeave: () => void
  colors: Readonly<Record<string, Hue>>
}) {
  const detail = state?.status === 'ready' ? state.detail : null
  const parts = detail && detail.decisions.length > 1 ? detail.parts?.parts : undefined
  const whole = detail && wholeOf(detail)
  const body = over
    ? null
    : !detail || !whole
      ? state?.status === 'failed'
        ? null
        : html`<div class="skeleton small" role="status" aria-label=${t().panel.loadingItem}></div>`
      : parts
        ? html`${detail.decisions.map(
            (ask, at) =>
              parts[at] &&
              html`<${QuestionDetails}
                key=${`${detail.questionId} ${ask.question}`}
                at=${at}
                ask=${plainText(ask.question)}
                part=${parts[at]}
                item=${item}
                detail=${detail}
                onFile=${props.onFile}
                onLarge=${props.onLarge}
              />`
          )}
          ${
            evidenceLabel(item, whole) === null
              ? null
              : html`<section class="of-question whole">
                  <h3 class="of-question-h">${t().several.whole}</h3>
                  <${Pictures}
                    key=${`pictures ${detail.questionId}`}
                    item=${item}
                    detail=${whole}
                    onLarge=${props.onLarge}
                  /><${Rest} key=${`rest ${detail.questionId}`} item=${item} detail=${whole} ...${props} />
                </section>`
          }`
        : evidenceLabel(item, detail) === null
          ? html`<p class="muted">${t().turn.noDetails}</p>`
          : html`<${Pictures}
                key=${`pictures ${detail.questionId}`}
                item=${item}
                detail=${detail}
                onLarge=${props.onLarge}
              /><${Rest} key=${`rest ${detail.questionId}`} item=${item} detail=${detail} ...${props} />`
  return html`<section class="evidence" aria-label=${t().turn.details}>
    ${
      over
        ? null
        : html`<div class="ev-head">
            <${ItemNumber} number=${item.number} /><${NamePill}
              name=${item.bot}
              label=${room ? t().panel.inGroup(item.bot, room) : item.bot}
              colors=${colors}
            />
            <b class="clamp2">${item.title}</b>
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
            class="ev-body"
            tabindex="-1"
            hidden=${file !== null}
            onKeyDown=${(event: KeyboardEvent) => {
              if (event.key !== 'Escape') return
              event.stopPropagation()
              onLeave()
            }}
          >
            ${body}
          </div>`
    }
  </section>`
}
