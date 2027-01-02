// Orca's own sidebar look (its theme tokens, 12 px text, 11 and 10 px metadata) with an inbox's
// rows: unread dot, number, bot and title, and its age, with the ask in grey under them. Fallbacks only show before Orca's tokens arrive.
export const STYLES = `
:root {
  --surface: var(--orca-card, #171717);
  --fg: var(--orca-card-foreground, var(--orca-foreground, #f0f0f0));
  --muted-fg: var(--orca-muted-foreground, #acacac);
  --muted: var(--orca-muted, #262626);
  --hover: color-mix(in srgb, var(--orca-accent, #404040) 55%, transparent);
  --border: var(--orca-border, #ffffff12);
  --input: var(--orca-input, #ffffff26);
  --ring: var(--orca-ring, #a1a1a1);
  --destructive: var(--orca-destructive, #ff6568);
  --needs: #f59e0b;
  --waiting: #8b93a7;
  --success: #22c55e;
  --fresh: #60a5fa;
  --danger-ink: #ff9b9f;
  --success-ink: #7fe0a3;
  /* an answer sent: it also sits on a chosen reply, the darkest tint of a card */
  --sent-ink: #7fe0a3;
  --waiting-ink: #ffc861;
  /* bot and topic names: light inks on a dark theme, dark inks on a light one, each at least 4.5:1 on its own tint;
     grey is Orca's muted grey, one shade darker on a light theme to keep that contrast */
  --hue-blue: #93c5fd; --hue-green: #86efac; --hue-pink: #f9a8d4; --hue-purple: #c4b5fd; --hue-orange: #fdba74; --hue-teal: #5eead4; --hue-yellow: #fde047; --hue-red: #fca5a5; --hue-grey: #a1a1a1;
  /* stage fills, each at least 4.5:1 under white text on either theme */
  --on-fill: #ffffff; --fill-success: #15803d; --fill-undo: #2563eb;
  --hover-solid: color-mix(in srgb, var(--orca-accent, #404040) 55%, var(--surface));
  color-scheme: dark;
}
:root.light { --needs: #d97706; --waiting: #6b7280; --success: #16a34a; --fresh: #2563eb; --danger-ink: #b91c1c; --success-ink: #15803d; --sent-ink: #166534; --waiting-ink: #92400e; --hue-blue: #1e40af; --hue-green: #166534; --hue-pink: #9d174d; --hue-purple: #5b21b6; --hue-orange: #9a3412; --hue-teal: #115e59; --hue-yellow: #854d0e; --hue-red: #991b1b; --hue-grey: #525252; color-scheme: light; }
* { box-sizing: border-box; }
::-webkit-scrollbar { width: 10px; }
::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--muted-fg) 30%, transparent); border: 3px solid transparent; border-radius: 999px; background-clip: padding-box; }
/* the scrollbar has its room, shown or not: the page is as wide when a list makes it longer. The gutter alone keeps
   none where the system lays its scrollbars over the page, though the one drawn here takes room there too */
html { scrollbar-gutter: stable; overflow-y: scroll; }
html, body { margin: 0; background: var(--surface); color: var(--fg); }
body { font: 12px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
button, select { font: inherit; color: inherit; }
.icon { flex: none; display: block; }
.muted { color: var(--muted-fg); }
.tabular { font-variant-numeric: tabular-nums; }
/* an item's number: small and quiet, as wide as the longest one, and there to select */
.number { flex: none; display: inline-block; box-sizing: content-box; min-width: var(--number, 0); font-size: 11px; font-weight: 400; text-align: right; color: var(--muted-fg); user-select: text; cursor: text; }
.number .visually-hidden { user-select: none; }
.clamp1, .clamp2 { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.clamp1 { -webkit-line-clamp: 1; }
.clamp2 { -webkit-line-clamp: 2; }

main { padding: 10px 8px 16px; display: flex; flex-direction: column; gap: 12px; }
.header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: flex-end; gap: 4px 8px; padding: 0 4px; }
/* the header: the Inbox and Requests switch, the status line in words, then the buttons */
.header { align-items: center; justify-content: space-between; }
.header-tools { display: flex; align-items: center; gap: 2px; }
.views { display: inline-flex; padding: 2px; border-radius: 999px; background: var(--muted); }
.view { display: inline-flex; align-items: center; gap: 5px; min-height: 22px; padding: 2px 11px; border: 0; border-radius: 999px; background: transparent; font-size: 12px; font-weight: 600; cursor: pointer; }
.view:hover { background: var(--hover); }
.view[aria-selected="true"] { background: var(--fg); color: var(--surface); }
.view .n { font-size: 11px; font-weight: 500; opacity: .65; }
.view:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.header .status-line { flex: 0 1 auto; width: auto; min-width: 0; margin: 0 0 0 auto; border: 0; border-radius: 6px; font-size: 12px; }
/* it stays in sight as the page scrolls, with the place of what was just done in it: a bar of its own would lie over a row */
html { --head: 50px; scroll-padding-top: var(--head); }
.header:has(> .status-place) { position: sticky; top: 0; z-index: 7; flex-wrap: nowrap; margin: -10px 0 -4px; padding-block: 10px 4px; background: var(--surface); }
/* a press on it brings the row it names into view, and the card that is open stays open */
.asks-away { flex: none; box-sizing: border-box; max-width: 75%; min-height: 24px; padding: 0 6px; border: 0; border-radius: 6px; background: none; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--waiting-ink); }
.status-place { position: relative; flex: 1 1 0; display: flex; align-items: center; min-width: 0; min-height: 28px; }
.icon-button { flex: none; display: grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: var(--muted-fg); cursor: pointer; }
.icon-button:hover { background: var(--hover); color: var(--fg); }
.icon-button:disabled { opacity: .5; cursor: default; }
.icon-button:focus-visible, .chip:focus-visible, .item:focus-visible, .snoozed-head:focus-visible, select:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }



/* the status line: one quiet line while every check is fine, amber or red words once one is not */
.status-line { display: flex; align-items: center; gap: 6px; width: calc(100% - 8px); margin: -4px 4px 0; padding: 4px 6px; border: 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); background: transparent; color: var(--muted-fg); font-size: 11px; text-align: left; cursor: pointer; }
.status-line:hover { background: var(--hover); }
.status-line:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.status-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-dot { flex: none; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--success); }
.warn > .status-dot { background: var(--needs); }
.bad > .status-dot { background: var(--destructive); }
.neutral > .status-dot { background: var(--muted-fg); }
.status-line.warn { color: var(--waiting-ink); }
.status-line.bad { color: var(--danger-ink); }
.status-panel { margin: -6px 4px 0; padding: 8px 10px; border-radius: 6px; background: var(--muted); display: flex; flex-direction: column; gap: 8px; font-size: 11.5px; }
.status-checks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
.status-check, .project-head { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; overflow-wrap: anywhere; }
.status-check b, .project-head b { font-weight: 500; }
.status-check.warn .muted, .project-head.warn .muted { color: var(--waiting-ink); }
.status-check.bad .muted, .project-head.bad .muted { color: var(--danger-ink); }
.status-note { flex-basis: 100%; margin: 0 0 0 13px; color: var(--waiting-ink); }
.status-items { flex-basis: 100%; list-style: none; margin: 1px 0 0 13px; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.status-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 6px; overflow-wrap: anywhere; }
.status-item .link { padding: 0; color: var(--fg); font-size: inherit; text-align: left; }
.status-project { display: flex; flex-direction: column; gap: 3px; }
.counts { list-style: none; margin: 0; padding: 0 0 0 13px; display: flex; flex-direction: column; gap: 2px; }
.count.warn > span { color: var(--waiting-ink); font-weight: 500; }
.count .rise { padding-left: 10px; color: var(--muted-fg); overflow-wrap: anywhere; }
.count .rise a, .factory-ref a, .request-factory-pr a { color: var(--fg); }
.counts-more { margin: 0 0 0 13px; color: var(--muted-fg); }
.status-hint { margin: 0; color: var(--muted-fg); }

.notice { margin: 0 4px; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--muted); font-size: 11px; }
.notice.danger { border-color: color-mix(in srgb, var(--destructive) 45%, transparent); }
.notice strong { display: block; margin-bottom: 2px; }

.rows { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }

/* a row, in a thread or in the list */
.item { display: grid; grid-template-columns: 7px auto minmax(0, 1fr) auto; gap: 2px 8px; width: 100%; padding: 8px 6px; border: 0; border-radius: 7px; background: transparent; text-align: left; cursor: pointer; }
.item:hover { background: var(--hover); }
.item .unread { width: 7px; height: 7px; margin-top: 5px; border-radius: 50%; }
.item .unread.on { background: var(--fresh); }
.item .title { margin: 0; font-size: 12.5px; font-weight: 500; line-height: 1.35; overflow-wrap: anywhere; }
.has-pictures { display: inline-flex; vertical-align: -2px; color: var(--fg); }
.under > .has-pictures { margin-right: 5px; }
/* how far the work is, in a quiet outline: only what waits on the person is filled */
.work { flex: none; padding: 0 6px; border: 1px solid var(--input); border-radius: 4px; font-size: 10.5px; line-height: 16px; color: var(--muted-fg); white-space: nowrap; }
/* who has to act, at the end of a row: a filled label waits on the person, plain words do not */
/* it gives way down to a width that still says who in every language, and what it stands in counts on no more than that */
.whose { flex: 0 1 auto; display: inline-grid; grid-template-columns: minmax(0, max-content); align-items: center; gap: 6px; min-width: 78px; max-width: 100%; font-size: 12px; line-height: 20px; color: var(--muted-fg); }
.whose.unknown { min-width: 110px; }
.whose[data-short] { min-width: max-content; }
.whose:has(> .has-pictures) { grid-template-columns: auto minmax(0, max-content); min-width: 98px; }
/* one line of whole parts: one without room wraps to a line that is not shown */
.whose-said { display: flex; flex-wrap: wrap; min-width: 0; max-width: 100%; height: 20px; overflow: hidden; }
.whose-part { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: pre; }
.whose-part[data-left-out] { display: none; }
.whose-more[data-more]::after { content: '…'; padding-left: 4px; }
.whose-said[data-tight] { flex-wrap: nowrap; }
.whose-said[data-tight] > .whose-part { text-overflow: clip; }
.whose-said[data-tight] > .whose-more { flex: none; }
.whose.you .whose-said { padding: 0 9px; border-radius: 999px; background: var(--needs); color: #18181b; font-weight: 600; }
.whose .room { min-width: 0; grid-template-columns: minmax(0, max-content); justify-items: end; }
.whose .room::after { padding: 0 9px; font-weight: 600; }
.also { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--muted-fg); }
/* a bot or topic name: a plain tint in its own colour, square and in normal weight */
.name { display: inline-block; max-width: 100%; padding: 0 6px; border-radius: 3px; background: color-mix(in srgb, var(--hue) 16%, transparent); color: var(--hue); font-size: 10.5px; font-weight: 400; line-height: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.name.hue-blue { --hue: var(--hue-blue); }
.name.hue-green { --hue: var(--hue-green); }
.name.hue-pink { --hue: var(--hue-pink); }
.name.hue-purple { --hue: var(--hue-purple); }
.name.hue-orange { --hue: var(--hue-orange); }
.name.hue-teal { --hue: var(--hue-teal); }
.name.hue-yellow { --hue: var(--hue-yellow); }
.name.hue-red { --hue: var(--hue-red); }
.name.hue-grey { --hue: var(--hue-grey); }

/* a stuck agent a watchdog reports, under the Stalled group's items: its kind, repo and age; its sentence unfolds */
.machine-stall { padding: 5px 6px 5px 21px; border-radius: 7px; font-size: 11.5px; }
.machine-stall summary { cursor: pointer; list-style: none; display: flex; flex-wrap: wrap; gap: 2px 6px; }
.machine-stall summary::-webkit-details-marker { display: none; }
.machine-stall summary:hover { color: var(--fg); }
.machine-stall .stall-why { overflow-wrap: anywhere; }
.machine-stall p { margin: 3px 0 0; color: var(--muted-fg); line-height: 1.4; overflow-wrap: anywhere; }

/* under a stalled row, in line with its title: the rule that caught it in amber, then Nudge or when it was nudged */
.stallbar { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 8px; margin: -5px 0 3px; padding: 0 6px 0 21px; font-size: 11px; }
.stall-why { color: var(--waiting-ink); font-weight: 500; }
.stall-nudged { color: var(--muted-fg); }
.stall-error { color: var(--danger-ink); }
.nudge { height: 20px; padding: 0 8px; border: 1px solid var(--border); border-radius: 5px; background: transparent; color: var(--fg); font-size: 11px; font-weight: 500; cursor: pointer; }
.nudge:hover { background: var(--hover); }
.nudge:disabled { opacity: .5; cursor: default; }
.merged-reply { align-self: flex-start; }
.nudge:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }

.empty { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 36px 16px; text-align: center; }
.empty strong { font-size: 13px; }
.skeleton { height: 46px; margin: 0 4px; border-radius: 7px; background: linear-gradient(90deg, var(--muted), color-mix(in srgb, var(--muted) 60%, transparent), var(--muted)); background-size: 200% 100%; animation: shimmer 1.4s linear infinite; }
@keyframes shimmer { to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .skeleton { animation: none; } }
/* an unfolded item: what is asked first, then why, then the folded description and history */
li.expanded { border-radius: 8px; background: color-mix(in srgb, var(--muted) 55%, transparent); }
li.expanded .item:hover { background: transparent; }
li.expanded .item .title { font-size: 13px; font-weight: 600; }
/* the unfolded item lines up under its title, past the unread dot */
.detail { display: flex; flex-direction: column; gap: 12px; max-width: 720px; padding: 0 10px 12px 21px; }
.decision { display: flex; flex-direction: column; gap: 10px; }
.ask-block { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.q-at { margin: 0 0 -4px; font-size: 12px; color: var(--muted-fg); }
.q-at:empty { display: none; }
.q { margin: 0; max-width: 62ch; font-size: 14px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.q.waits { font-size: 13px; font-weight: 500; }
.q .md { font-weight: 400; }
.q-n { color: var(--muted-fg); font-weight: 500; margin-right: 5px; }
/* the question's pictures, small above its replies: one size kept from the start, so the card never grows as they are read */
.small-pictures { display: flex; flex-wrap: wrap; gap: 8px; }
.small-pictures button { flex: none; display: grid; place-items: center; width: 72px; height: 42px; padding: 0; border: 1px solid var(--input); border-radius: 6px; background: var(--muted); color: var(--muted-fg); overflow: hidden; cursor: pointer; }
.small-pictures img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; }
.small-pictures button[aria-pressed="true"] { outline: 2px solid var(--fg); outline-offset: 1px; }
.small-pictures button:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
/* one of them large among the evidence, with the others in a strip */
.pictures { display: grid; gap: 8px; min-width: 0; }
.picture { display: flex; flex-direction: column; gap: 4px; width: 100%; min-width: 0; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--muted-fg); font-size: 12px; text-align: left; cursor: zoom-in; }
.picture:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.picture img { display: block; max-width: 100%; max-height: 300px; margin: 0 auto 0 0; border: 1px solid var(--input); border-radius: 7px; object-fit: contain; }
.picture-line { display: flex; gap: 10px; min-width: 0; }
.picture-name { min-width: 0; color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.picture-line .muted { flex: none; }
.picture-reading { width: 100%; height: 150px; border-radius: 7px; background: var(--muted); }
.picture-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.picture-strip button { min-width: 0; padding: 0; border: 0; border-radius: 6px; background: none; cursor: pointer; opacity: .75; }
.picture-strip button:hover, .picture-strip button[aria-pressed="true"] { opacity: 1; }
.picture-strip button[aria-pressed="true"] img { outline: 2px solid var(--fg); outline-offset: 1px; }
.picture-strip img, .picture-strip .picture-reading { display: block; border-radius: 6px; width: 100%; height: 72px; object-fit: cover; object-position: top; }
.picture-why { grid-column: 1 / -1; margin: 0; font-size: 12px; overflow-wrap: anywhere; }
:is(.picture-why, .file-why, .file-open) .link { padding: 0; }
.file-open { margin: 0; }
.file-open .link { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; font-size: inherit; color: var(--fg); text-align: left; overflow-wrap: anywhere; }
/* a picture opened large: over the whole panel, fitted, or at its own size and scrolled */
.large { width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 8px; border: 0; background: var(--surface); color: var(--fg); }
.large:focus { outline: none; }
.large[open] { display: flex; flex-direction: column; gap: 8px; }
.large-head, .large-step { flex: none; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 11.5px; }
.large-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
/* which picture of how many it is: right after the name, whatever comes into the head, and a long name gives way to it */
.large-name:has(+ .tabular) { max-width: max-content; }
.large-name + .tabular { flex: none; margin-right: auto; }
.large-button { flex: none; min-height: 24px; padding: 0 10px; border: 1px solid var(--border); border-radius: 5px; background: transparent; color: var(--fg); font-size: 11.5px; cursor: pointer; }
.large-button:hover { background: var(--hover); }
.large-button:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.large-stage { flex: 1; min-height: 0; display: flex; overflow: auto; }
.large-stage img { max-width: 100%; max-height: 100%; margin: auto; object-fit: contain; }
.large-stage.actual img { max-width: none; max-height: none; }
/* a picture scrolls both ways: the bar under it is as thin as the one beside it, and nothing is drawn where they meet */
.large-stage::-webkit-scrollbar { height: 10px; }
.large-stage::-webkit-scrollbar-corner { background: transparent; }
/* an opened file: a text in a column wide enough to read, a page in all the room there is */
.large-text { box-sizing: border-box; width: 100%; max-width: 820px; height: max-content; margin: 0 auto; padding: 4px 8px 24px; }
pre.large-text { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; line-height: 1.5; }
.large-page { flex: 1; min-height: 0; width: 100%; border: 1px solid var(--border); background: #fff; color-scheme: light; }
.large-stage { position: relative; }
/* a page and the layer over it: what is scrolled away of the marks is not drawn, and nothing scrolls but the page */
.mark-frame { flex: 1; position: relative; display: flex; min-height: 0; border: 1px solid var(--border); }
.mark-frame .large-page { border: 0; }
.mark-frame .mark-layer { overflow: clip; }
/* the card behind grows with its notes: a scroll bar that comes with that would take room from the picture */
html:has(dialog.large[open]) { overflow: hidden; }
.large-why { margin: auto; padding: 24px 12px; font-size: 12.5px; text-align: center; }
/* marks on a picture have one colour in both themes, with a white edge: they stand on the picture, not on the panel */
.mark-layer { position: absolute; pointer-events: none; }
.mark-layer.on { pointer-events: auto; cursor: crosshair; touch-action: none; box-shadow: 0 0 0 2px #e0356f; }
.mark-layer:focus { outline: none; }
.mark-layer.on:focus-visible { outline: 2px solid var(--ring); outline-offset: 3px; }
.note-pin { position: absolute; scroll-margin: 16px; padding: 0; border: 0; background: none; color: #fff; cursor: pointer; pointer-events: auto; }
.note-pin b, .mark-n { flex: none; display: inline-grid; place-items: center; box-sizing: border-box; min-width: 22px; height: 22px; padding: 0 3px; border: 2px solid #fff; border-radius: 11px; background: #c81e5b; color: #fff; font-size: 11.5px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }
.note-pin b { position: absolute; left: var(--left, -11px); top: var(--top, -11px); box-shadow: 0 1px 4px rgb(0 0 0 / .45); pointer-events: auto; }
.note-pin.box { box-sizing: border-box; border: 2px solid #c81e5b; border-radius: 3px; background: rgb(200 30 91 / .08); box-shadow: 0 0 0 1px #fff; pointer-events: none; }
.note-pin.open b, .note-pin:focus-visible b { outline: 3px solid rgb(200 30 91 / .5); }
.note-pin:focus-visible { outline: none; }
.note-pin.gone b, .mark-n.gone { background: #6b6b73; }
.note-pin.gone.box { border-color: #6b6b73; }
.note-pin.elsewhere.box { border-style: dashed; }
.note-pin.elsewhere b { border-style: dashed; border-color: #18181b; }
/* the page shows something else there now: a press on the place is for that, so the number stands out of it */
.note-pin.changed b { border-style: dashed; border-color: #18181b; }
.note-pin.changed.box { border-style: dashed; background: none; }
.note-pin.changed:not(.box)::before { content: ''; position: absolute; left: -6px; top: -6px; width: 12px; height: 12px; box-sizing: border-box; border: 2px dashed #c81e5b; border-radius: 50%; box-shadow: 0 0 0 1px #fff; pointer-events: none; }
.mark-cross { position: absolute; width: 0; height: 0; scroll-margin: 16px; pointer-events: none; }
.mark-cross::before, .mark-cross::after { content: ''; position: absolute; background: #c81e5b; box-shadow: 0 0 0 1px #fff; }
.mark-cross::before { left: -12px; top: -1px; width: 24px; height: 2px; }
.mark-cross::after { left: -1px; top: -12px; width: 2px; height: 24px; }
.note-box { position: absolute; z-index: 3; box-sizing: border-box; padding: 9px 10px; border: 1px solid var(--input); border-radius: 8px; background: var(--surface); color: var(--fg); box-shadow: 0 8px 24px rgb(0 0 0 / .4); cursor: default; pointer-events: auto; }
.note-box p { margin: 0; display: flex; align-items: center; gap: 8px; font-size: 12px; }
.note-at span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.note-box .note-claim { display: block; margin-top: 3px; overflow-wrap: anywhere; }
.note-claim span { display: block; }
.note-claim span:not(.muted)::first-letter { text-transform: uppercase; }
.note-box .note-other { display: block; margin-top: 3px; font-weight: 600; }
.note-claim .muted { font-size: 11px; }
.note-box .note-said { position: relative; display: block; max-height: 140px; margin: 7px 0; overflow: auto; overflow-wrap: anywhere; white-space: pre-wrap; }
.note-box textarea { box-sizing: border-box; width: 100%; max-height: 140px; margin: 7px 0; padding: 6px 8px; border: 1px solid var(--input); border-radius: 6px; background: transparent; color: var(--fg); font: inherit; font-size: 12.5px; resize: none; field-sizing: content; }
.note-box textarea:focus { outline: 2px solid var(--ring); outline-offset: 0; }
.mark-toggle.on, .mark-toggle.on:hover { background: #c81e5b; border-color: #c81e5b; color: #fff; }
.mark-toggle:disabled { opacity: .55; cursor: default; }
.mark-hint { display: flex; align-items: center; gap: 8px; width: 100%; margin: 0; font-size: 11.5px; line-height: 16px; overflow-wrap: anywhere; }
.mark-hint > span { min-width: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
/* what is said over and under a picture or page that is marked keeps its room, or lies over the edge: it never moves under a press */
.large-says { flex: none; display: flex; align-items: center; height: 32px; }
@media (max-width: 999px) { .mark-keys { display: none; } .large-says { height: 48px; } .mark-hint > span { -webkit-line-clamp: 3; } }
/* a picture has all the height: what is said over it stands in its head, under that on a narrow panel, and the notes beside its steps */
@media (max-width: 999px) { .large-head:has(.large-says) { flex-wrap: wrap; } .large-head .large-says { order: 1; flex: 0 0 100%; height: 32px; } .large-head .mark-hint > span { -webkit-line-clamp: 2; } }
@media (min-width: 1000px) {
  .large-head:has(.large-says) .large-name, .large-name:has(+ .tabular) { flex: 0 1 auto; max-width: 30%; }
  .large-head .large-says { flex: 1; min-width: 0; height: 24px; }
  .large-head .mark-hint > span { -webkit-line-clamp: 1; }
}
.large-foot { flex: none; display: flex; align-items: center; gap: 8px; }
/* the arrows are in the centre, with notes beside them or none: those have the room before them, and grow over the picture */
.large-foot:has(> .large-step) { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); }
.large-foot > .large-step { grid-column: 2; }
.large-foot > .notes-bar { flex: 1; min-width: 0; }
.large:not(:has(.mark-layer.on)) .large-foot:not(:has(.large-step)):has(.notes-bar-in:empty) { display: none; }
.notes-bar { flex: none; position: relative; z-index: 2; height: 28px; font-size: 12px; }
.notes-bar-in { position: absolute; left: 0; right: 0; bottom: 0; max-height: 40vh; overflow: auto; padding: 2px; background: var(--surface); }
/* before the arrows there may be room for no more than the button: its words take a second line, in the room around the bar */
.large-foot:has(> .large-step) .notes-bar-in { bottom: -8px; box-sizing: border-box; min-height: 44px; display: grid; align-content: center; padding-block: 0; }
.large-foot:has(> .large-step) .notes-bar-in :is(.notes-bar-part, .notes-go) { row-gap: 0; min-width: 0; }
.large-foot:has(> .large-step) .notes-bar-in .small-button { flex-shrink: 1; white-space: normal; text-align: left; }
.notes-bar p { margin: 0 0 4px; }
.notes-bar-part:focus, .notes:focus { outline: none; }
.notes-bar-part:focus-visible, .notes:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.notes .act:focus-visible { outline-offset: -2px; }
.notes .removed .note-text { text-decoration: line-through; color: var(--muted-fg); -webkit-line-clamp: 1; }
.notes-bar-part { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.notes-bar-part + .notes-bar-part { margin-top: 6px; }
.notes { margin: 8px 0; padding: 7px 10px; border: 1px solid var(--border); border-left: 3px solid #c81e5b; border-radius: 6px; font-size: 12.5px; }
.notes.old { border-left-color: #6b6b73; }
.notes p { margin: 0; }
.notes p.error { margin-bottom: 6px; }
.notes .error, .notes-bar .error, .mark-hint.error { color: var(--danger-ink); }
.notes ol { position: relative; list-style: none; display: grid; gap: 7px; max-height: 300px; margin: 7px 0; padding: 0; overflow: auto; }
.notes li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 1px 8px; }
.notes li > .mark-n { grid-row: 1 / 3; align-self: start; }
.notes li > .note-text, .notes li > .own { grid-column: 2 / 4; }
.note-where { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.note-text { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; overflow-wrap: anywhere; }
.note-row-acts { grid-area: 1 / 3; flex: none; display: flex; gap: 12px; }
.notes-go { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-height: 24px; }
.notes-go.steady { flex-wrap: nowrap; }
.notes-on { min-width: 0; overflow-wrap: anywhere; }
.small-button.over { visibility: hidden; }
.small-button.notes-now { background: #c81e5b; border-color: #c81e5b; color: #fff; font-weight: 600; }
.small-button.notes-now:hover { background: #a8164a; }
.closed-notes { margin: 0 4px; font-size: 12px; }
.closed-notes-head { display: flex; align-items: center; gap: 6px; width: 100%; padding: 3px 4px; border: 0; border-radius: 5px; background: transparent; color: var(--muted-fg); font: inherit; text-align: left; cursor: pointer; }
.closed-notes-head:hover { background: var(--hover); color: var(--fg); }
.closed-notes-head .chevron { transition: transform .12s; }
.closed-notes-head[aria-expanded="true"] .chevron { transform: rotate(90deg); }
.closed-notes-head:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.closed-notes-item { margin: 6px 4px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.large-note { max-width: 60%; text-align: right; }
/* the replies in one frame under the question: the recommended one filled green under white words, unless a merge is the press to make */
.replies { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; border: 1px solid var(--input); border-radius: 9px; overflow: hidden; background: var(--surface); }
.replies li { display: flex; align-items: center; padding: 0; }
.replies li + li { border-top: 1px solid var(--border); }
.reply { display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; min-height: 36px; margin: 0; padding: 7px 12px; border: 0; background: none; color: var(--fg); text-align: left; font-size: 14px; line-height: 1.4; font-weight: inherit; cursor: pointer; }
.reply.static { cursor: default; }
.reply:not(.static):hover { background: var(--hover); }
.reply .label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.reply .mark { flex: none; display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 400; }
.reply.recommended { background: var(--fill-success); color: var(--on-fill); font-weight: 600; }
.reply.recommended:hover { background: color-mix(in srgb, var(--fill-success) 88%, #000); }
.reply.chosen { background: var(--muted); font-weight: 600; }
.replies.plain .reply { min-height: 32px; font-size: 13px; }
.reply:disabled, .small-button:disabled, .act:disabled { opacity: .5; cursor: default; pointer-events: none; }
.reply:focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
.reply.recommended:focus-visible { outline-color: var(--on-fill); outline-offset: -4px; }
.own:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.muted.pick-hint { margin: 0 0 6px; }
.reply.picked { background: var(--muted); font-weight: 600; }
.reply input { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--fill-success); cursor: pointer; }
.reply:has(input:focus-visible) { outline: 2px solid var(--ring); outline-offset: -2px; }
.reply input:focus-visible { outline: none; }
.other .reply { cursor: text; }
.other .reply:focus-within { box-shadow: inset 0 0 0 2px var(--ring); border-radius: 0 0 8px 8px; }
.other .small-button { margin-right: 8px; }
/* several questions: each complete in a box of its own, folded to its question and answer once it has one */
.several { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.shared { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.shared:empty { display: none; }
.one-note, .missing { margin: 0; }
.no-longer { margin: 0; color: var(--muted-fg); font-size: 12px; }
.qb { display: flex; flex-direction: column; gap: 11px; min-width: 0; padding: 12px 12px 10px 13px; border: 1px solid var(--input); border-left: 4px solid var(--needs); border-radius: 10px; background: color-mix(in srgb, var(--muted) 30%, transparent); }
.qb.picked { border-left-color: var(--fg); }
.qb.has-sent { border-left-color: var(--input); }
.qb-top { display: flex; align-items: flex-start; gap: 9px; cursor: pointer; }
.qb-top .q { flex: 1; min-width: 0; max-width: none; padding-top: 1px; }
.qb-state { flex: none; font-size: 12px; line-height: 22px; white-space: nowrap; color: var(--waiting-ink); }
.qb.picked .qb-state { color: var(--fg); font-weight: 600; }
.qb.has-sent .qb-state { color: var(--muted-fg); }
.q-dot { flex: none; display: inline-grid; place-items: center; box-sizing: border-box; width: 22px; height: 22px; border: 1.5px solid var(--needs); border-radius: 50%; color: var(--waiting-ink); font-size: 12px; font-weight: 700; line-height: 1; }
.q-dot.done { border-color: var(--fg); background: var(--fg); color: var(--surface); }
.fold-q { flex: none; display: grid; place-items: center; width: 26px; height: 22px; padding: 0; border: 0; border-radius: 5px; background: none; color: var(--muted-fg); cursor: pointer; }
.fold-q:hover { background: var(--hover); color: var(--fg); }
.fold-q:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.fold-q[aria-expanded="true"] svg { transform: rotate(90deg); }
.qb.shut { gap: 4px; padding-bottom: 11px; cursor: pointer; }
.qb-short { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 8px; margin: 0 0 0 31px; font-size: 12.5px; overflow-wrap: anywhere; }
.risk-short { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.rec { display: inline-flex; flex: none; align-items: center; gap: 5px; color: var(--success-ink); }
.pick-mark { flex: none; display: grid; place-items: center; box-sizing: border-box; width: 16px; height: 16px; border: 1.5px solid var(--muted-fg); border-radius: 50%; }
.pick-mark.box { border-radius: 4px; }
.pick-mark.none { visibility: hidden; }
.chosen > .pick-mark { border-color: var(--fg); background: var(--fg); color: var(--surface); }
.qb .reply.chosen { background: color-mix(in srgb, var(--fg) 13%, transparent); }
.qb .pick-hint { margin: 0 0 5px; }
.qb-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; }
.act.more { align-self: flex-start; }
.send-bar { position: sticky; bottom: 8px; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; min-height: 58px; box-sizing: border-box; padding: 10px 13px; border: 1px solid var(--input); border-radius: 10px; background: var(--muted); font-size: 13px; }
.send-bar.stale { border-color: color-mix(in srgb, var(--needs) 60%, transparent); }
.send-bar p { flex: 1 1 200px; margin: 0; overflow-wrap: anywhere; }
.send-bar b { font-weight: 600; }
.send-bar p > span { display: block; color: var(--muted-fg); font-size: 12px; }
.send-bar .answer { height: 34px; padding: 0 16px; font-size: 13px; }
.send-bar .undo { height: 28px; margin-left: 10px; padding: 0 12px; font-size: 12px; }
/* the details beside the card, question by question under the same numbers */
.of-question { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
.of-question + .of-question { padding-top: 14px; border-top: 1px solid var(--border); }
.of-question:focus-visible { outline: 2px solid var(--ring); outline-offset: 4px; border-radius: 4px; }
.of-question-h { display: flex; align-items: flex-start; gap: 9px; margin: 0; font-size: 13px; font-weight: 600; line-height: 22px; }
.of-question-body { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding-left: 31px; font-size: 12px; }
.whole > .fold:first-of-type { border-top: 0; padding-top: 0; }
@media (max-width: 560px) {
  .qb-top { flex-wrap: wrap; }
  .qb-top .q { flex-basis: calc(100% - 75px); }
  .qb-top .fold-q { order: 2; }
  .qb-state { order: 3; flex-basis: 100%; margin: -6px 0 0 31px; line-height: 1.3; }
}
.own-line { display: flex; align-items: center; gap: 8px; }
.k { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 18px; height: 18px; padding: 0 4px; border: 1px solid transparent; border-radius: 4px; color: var(--muted-fg); font-size: 11px; line-height: 1; }
.k.key { border-color: var(--border); }
/* an answered question: its words in grey, the answer under them, and the press that opens it again */
.answered { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 8px; align-items: center; margin: 0; padding: 6px 0; border-top: 1px solid var(--border); font-size: 12px; }
.answered:has(> .q-n) { grid-template-columns: 16px minmax(0, 1fr) auto; }
.answered + .answered { margin-top: -10px; }
.answered .q-n { align-self: start; margin: 0; font-weight: 400; }
.aq { min-width: 0; color: var(--muted-fg); overflow-wrap: anywhere; }
.answered .q-n + .aq, .answered .q-n ~ .ar { grid-column: 2; }
.ar { grid-row: 2; min-width: 0; color: var(--fg); overflow-wrap: anywhere; }
.answered .small-button { grid-row: 1 / 3; grid-column: -2; }
.keep { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 2px 0 0; font-size: 12px; }
.replaced { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 9px 12px; border: 1px solid color-mix(in srgb, var(--needs) 60%, transparent); border-radius: 9px; font-size: 12px; }
.replaced p { flex: 1 1 220px; margin: 0; }
.small-button { flex: none; display: inline-flex; align-items: center; gap: 5px; min-height: 24px; padding: 2px 9px; border: 1px solid var(--input); border-radius: 6px; background: transparent; color: var(--fg); font-size: 12px; white-space: nowrap; cursor: pointer; }
.small-button:hover { background: var(--hover); }
/* what else can be done with a card, in a quiet line of words under it */
.acts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 20px; }
.act { display: inline-flex; align-items: center; gap: 6px; min-height: 24px; padding: 0; border: 0; border-radius: 5px; background: none; color: var(--muted-fg); font-size: 12px; text-align: left; cursor: pointer; }
.act:hover, .act.on, .act[aria-expanded="true"] { color: var(--fg); }
.act.static { cursor: default; }
.act:focus-visible, .small-button:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.evidence-link { color: var(--fg); }
.evidence-link .chevron { transition: transform .12s; }
.evidence-link.on .chevron { transform: rotate(90deg); }
.chevron.up { transform: rotate(-90deg); }
.pending { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 0; font-size: 14px; }
.own { width: 100%; height: 30px; padding: 0 9px; border: 1px solid var(--input); border-radius: 6px; background: transparent; color: var(--fg); font: inherit; font-size: 14px; }
textarea.own { height: auto; min-height: 30px; max-height: 180px; padding: 4px 9px; line-height: 1.4; resize: none; field-sizing: content; }
textarea.own.inline { flex: 1; min-width: 0; min-height: 20px; padding: 0; border: 0; border-radius: 0; outline: none; }
.own::placeholder { color: var(--muted-fg); }
/* your answer from this panel, kept here since only bots write on items: who said what, replies in full */
.you-said { margin: 0; padding-left: 10px; border-left: 2px solid var(--border); font-size: 12.5px; color: var(--muted-fg); overflow-wrap: anywhere; }
.you-said .said { color: var(--fg); font-weight: 500; }
.you-said .said-to, .you-said .said-to + .said { display: block; }
/* a question answered here, not read yet: your reply marked with when it left, the others dimmed, a press away from a change */
.reply.dim { color: var(--muted-fg); }
.reply.mine { background: color-mix(in srgb, var(--fg) 8%, transparent); font-weight: 600; }
.reply.mine .label { padding: 7px 0; white-space: normal; overflow-wrap: anywhere; }
.sent-at { flex: none; font-size: 11.5px; font-weight: 500; color: var(--sent-ink); }
.sent-at::before { content: '✓ '; }
.sent { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; color: var(--sent-ink); }

.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.small { margin: 0; font-size: 11px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 2px; }
.answer { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; border: 0; border-radius: 6px; background: var(--orca-primary, #ededed); color: var(--orca-primary-foreground, #171717); font-size: 12px; font-weight: 600; cursor: pointer; }
.answer:hover { opacity: .9; }
/* Undo, the same wherever it is a button. In the row of a removed note it is a word among words, without room for a fill. It sets colours only: the guards against a second press go by where things stand. */
.take-back:is(.small-button, .answer) { background: var(--fill-undo); border-color: transparent; color: var(--on-fill); }
.take-back:is(.small-button, .answer):hover { background: color-mix(in srgb, var(--fill-undo) 86%, #000); opacity: 1; }
.take-back:is(.small-button, .answer):active { background: color-mix(in srgb, var(--fill-undo) 70%, #000); }
/* the dashed line of a refused press lies on the fill */
.take-back[data-refused]:not(:focus-visible), .take-back[data-aimed][data-refused]:hover:not([data-at-hand]) { outline-color: var(--on-fill); }
.answer:disabled { background: none; box-shadow: inset 0 0 0 1px var(--input); color: var(--muted-fg); opacity: 1; cursor: default; }
.quiet { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 8px; border: 0; border-radius: 6px; background: none; color: var(--muted-fg); font-size: 11.5px; cursor: pointer; }
.quiet:hover { background: var(--hover); color: var(--fg); }
.quiet.static { cursor: default; }
.quiet.static:hover { background: none; color: var(--muted-fg); }
.menu-anchor { position: relative; display: inline-flex; }
.menu-head { padding: 4px 8px 6px; font-size: 12px; color: var(--muted-fg); }
.menu { position: absolute; z-index: 5; bottom: 28px; left: 0; display: flex; flex-direction: column; min-width: 210px; padding: 4px; border: 1px solid var(--border); border-radius: 8px; background: var(--muted); box-shadow: 0 8px 24px rgba(0,0,0,.35); }
.menu button { display: flex; justify-content: space-between; gap: 12px; padding: 6px 8px; border: 0; border-radius: 5px; background: none; text-align: left; font-size: 12px; cursor: pointer; }
.menu button:hover, .menu button:focus-visible { background: var(--hover); outline: none; }
.answer:focus-visible, .quiet:focus-visible, .link:focus-visible, .fold-head:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.explanation { display: flex; flex-direction: column; gap: 3px; }
.link { align-self: flex-start; padding: 4px 0; border: 0; background: none; color: var(--muted-fg); font-size: 11px; font-weight: 500; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.link:hover { color: var(--fg); }

/* Markdown at a reading measure: short lines, real lists, code set apart */
.md { max-width: 62ch; font-size: 12px; line-height: 1.55; color: var(--fg); overflow-wrap: anywhere; }
.explanation .md { color: var(--muted-fg); }
.explanation.news .md { color: var(--fg); }
li.expanded .item:focus-visible { outline-offset: -2px; border-radius: 8px 8px 0 0; }
/* the head of a card in a thread has no room of its own round its words: the frame stands in that of the card */
.thread.open .item:focus-visible { outline-offset: 4px; border-radius: 4px; }
.md > * { margin: 0 0 7px; }
.md > *:last-child { margin-bottom: 0; }
.md-h { font-weight: 600; margin-top: 10px; }
.md-h1, .md-h2 { font-size: 12.5px; }
.md-h3 { font-size: 12px; color: var(--muted-fg); text-transform: none; }
.md ul, .md ol { padding-left: 18px; }
.md li { margin: 2px 0; }
.md li::marker { color: var(--muted-fg); }
/* a checklist the bot keeps: a read-only box per step, the ticked ones muted */
.md ul.tasks { list-style: none; padding-left: 0; }
.md li.task { display: flex; align-items: baseline; gap: 6px; }
.md li.task input { appearance: none; flex: none; position: relative; top: 1px; width: 12px; height: 12px; margin: 0; border: 1px solid var(--muted-fg); border-radius: 3px; background: transparent; }
.md li.task input:checked { border-color: var(--success); background: var(--success); }
.md li.task input:checked::after { content: ""; position: absolute; left: 3px; top: 0; width: 3px; height: 7px; border: solid #fff; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
.md li.task.doing input { border-color: var(--needs); }
.md li.task.doing input::after { content: ""; position: absolute; inset: 2px 50% 2px 2px; border-radius: 1px; background: var(--needs); }
.md .doing-note { color: var(--waiting-ink); font-size: 11px; white-space: nowrap; }
.md li.task.done { color: var(--muted-fg); }
.md code { padding: 0 4px; border-radius: 4px; background: var(--muted); font: 11px "SF Mono", SFMono-Regular, ui-monospace, Menlo, monospace; }
.md pre { margin: 0 0 7px; padding: 8px 10px; border-radius: 6px; background: var(--muted); white-space: pre-wrap; overflow-wrap: anywhere; }
.md pre code { padding: 0; background: none; }
/* a table at its text's width, a long cell's column kept readable: past the card's width it scrolls in its own box, never the panel */
.md-table { position: relative; max-width: 100%; overflow-x: auto; }
.md table { border-collapse: collapse; font-size: 11.5px; line-height: 1.45; overflow-wrap: break-word; }
.md th, .md td { padding: 4px 8px; border: 1px solid var(--border); text-align: left; vertical-align: top; }
.md th { background: var(--muted); font-weight: 600; }
.md .long { min-width: 13em; }
.md hr { border: 0; border-top: 1px solid var(--border); margin: 10px 0; }
.md blockquote { margin-left: 0; padding-left: 10px; border-left: 2px solid var(--border); color: var(--muted-fg); }

/* what is read before deciding, between the question and its replies or beside them */
.why-first, .later { display: flex; flex-direction: column; gap: 10px; min-width: 0; font-size: 12px; }
.later { padding-top: 10px; border-top: 1px solid var(--border); }
.later > .fold:first-child { border-top: 0; padding-top: 0; }
.to-replies { position: sticky; bottom: 0; z-index: 4; display: flex; align-items: center; gap: 10px; margin: 0 -10px; padding: 8px 10px; border-top: 1px solid var(--input); background: var(--surface); font-size: 12px; }
.scope { margin: 0; font-size: 12px; font-weight: 600; color: var(--fg); overflow-wrap: anywhere; }
.scope-label { color: var(--waiting-ink); }
/* Factory checks, under the pull requests: each one's checks and what it does to the code health counts; failures and worse counts amber */
.factory { display: flex; flex-direction: column; gap: 4px; max-width: calc(62ch + 12px); }
.factory-head { margin: 0; font-size: 11px; font-weight: 600; color: var(--muted-fg); }
.factory-pr { display: flex; flex-direction: column; gap: 1px; }
.factory-ref { margin: 0; font-size: 11.5px; overflow-wrap: anywhere; }
.factory-checks { margin: 0; font-size: 11px; line-height: 1.4; color: var(--muted-fg); overflow-wrap: anywhere; }
.factory-checks .part { display: inline-block; max-width: 100%; }
.factory-checks .warn { color: var(--waiting-ink); font-weight: 500; }
.quality { margin: 0; font-size: 11px; line-height: 1.4; color: var(--muted-fg); overflow-wrap: anywhere; }
.quality .part { display: inline-block; max-width: 100%; }
.quality .warn { color: var(--waiting-ink); }
/* Merge, in the decision box: one button per pull request ready to merge, filled in the green of the Ready to merge badge, apart from
   the grey and amber replies; a one-line confirm, then merged in green or gh's error in red */
.merge { display: flex; flex-direction: column; gap: 6px; }
/* its button, then what it changes and its checks beside it, under it on a narrow panel */
.merge-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin: 0; font-size: 12px; overflow-wrap: anywhere; }
.merge-button { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; min-height: 36px; padding: 7px 14px; border: 0; border-radius: 8px; background: var(--fill-success); color: var(--on-fill); font-size: 14px; font-weight: 600; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.merge-button:hover { background: color-mix(in srgb, var(--fill-success) 88%, #000); }
.merge-button:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.merge-facts { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.merge-title { font-size: 14px; }
.merge-facts .muted { display: flex; align-items: center; gap: 5px; }
.merge-confirm { padding: 10px 12px; border: 1px solid var(--fill-success); border-radius: 9px; font-size: 14px; }
.merge-confirm > span { flex: 1 1 240px; }
.merge-what { display: block; font-size: 12px; font-weight: 400; color: var(--muted-fg); }
.not-ready { list-style: none; display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; font-size: 12px; color: var(--muted-fg); }
.not-ready li { display: flex; align-items: flex-start; gap: 7px; overflow-wrap: anywhere; }
.not-ready .icon { margin-top: 2px; }
.merge-confirm > span { font-weight: 600; }
.merge-confirm .link { align-self: center; padding: 0; }
.merge-done { color: var(--success-ink); font-weight: 500; }
.merge-note, .merge-error { color: var(--danger-ink); font-weight: 400; }
.merge-error { flex-basis: 100%; margin: 0; }
.why .md { color: var(--fg); }
.brief-section { display: flex; flex-direction: column; gap: 4px; max-width: 62ch; }
.brief-h { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 12.5px; font-weight: 600; }
.badge { padding: 1px 7px; border-radius: 4px; font-size: 11px; font-weight: 600; line-height: 16px; }
.badge.low { background: var(--success); color: #032411; }
.badge.medium { background: var(--needs); color: #1c1200; }
.badge.high { background: var(--destructive); color: #fff; }
.risk-note { margin: 0; font-size: 11.5px; color: var(--muted-fg); overflow-wrap: anywhere; }
/* the four risk lines as a labelled list: label beside its text, stacked when the sidebar is narrow */
.risk-lines { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 5px 10px; margin: 0; font-size: 12px; line-height: 1.5; }
.risk-lines dt { font-weight: 600; }
.risk-lines dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 440px) { .risk-lines { grid-template-columns: minmax(0, 1fr); gap: 0; } .risk-lines dd { margin-bottom: 6px; } }
/* a web link anywhere in a card, in a bot text, a history line or your answer: it opens in the browser */
a { color: var(--fresh); text-decoration: underline; text-underline-offset: 2px; overflow-wrap: anywhere; cursor: pointer; }
a:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; border-radius: 2px; }

.fold { border-top: 1px solid var(--border); padding-top: 6px; }
.fold-head { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 28px; padding: 4px 6px; margin: 0 -6px; border-radius: 6px; border: 0; background: none; text-align: left; cursor: pointer; font-size: 11.5px; }
.fold-head:hover { background: var(--hover); }
.fold-head .chevron { color: var(--muted-fg); transition: transform .12s; }
.fold-head[aria-expanded="true"] .chevron { transform: rotate(90deg); }
.fold-label { font-weight: 600; }
.fold-body { display: flex; flex-direction: column; gap: 6px; padding: 6px 0 2px 17px; }
.events { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; }
.events li { display: grid; grid-template-columns: 46px minmax(0, 1fr); gap: 6px; }
.note { margin: 0; font-size: 11px; }
.note.error { color: var(--danger-ink); }
.chat-note { flex: 1 0 100%; color: var(--muted-fg); font-size: 12px; overflow-wrap: anywhere; }
.skeleton.small { height: 34px; margin: 0; }
.rows > li { position: relative; }
.snoozed-head { display: flex; align-items: center; gap: 6px; align-self: flex-start; padding: 4px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--muted-fg); font-size: 11.5px; cursor: pointer; }
.snoozed-head:hover { background: var(--hover); color: var(--fg); }
.snoozed-head .chevron { transition: transform .12s; }
.snoozed-head[aria-expanded="true"] .chevron { transform: rotate(90deg); }
.icon-button.on { color: var(--fg); }
.icon-button.static { cursor: default; }
.menu.end { left: auto; right: 0; }
.menu button span { white-space: nowrap; }
.icon-button.small { width: 26px; height: 24px; }
/* what was just done lies over the status line and takes no room, so nothing moves for it; it holds the presses on its
   place for as long as it is there */
.announce { position: absolute; top: 0; bottom: 0; box-sizing: border-box; display: flex; align-items: center; gap: 8px; margin: 0; padding: 0 8px 0 3px; overflow: hidden; border: 1px solid var(--input); border-radius: 8px; background: var(--surface); font-size: 12px; color: var(--sent-ink); }
.announce .small-button { order: -1; flex: none; height: 20px; }
.announce .number { min-width: 0; font-weight: 600; color: inherit; }
.announce:not(:has(button)) { padding-left: 9px; }
.said { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* why a key did nothing ends in what helps: where one line is short of it, it has two */
.announce.kept .said { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; font-size: 11px; line-height: 13px; white-space: normal; overflow-wrap: anywhere; }
kbd { font: 10px ui-monospace, SFMono-Regular, Menlo, monospace; padding: 0 4px; border: 1px solid var(--border); border-radius: 3px; color: inherit; opacity: .6; }
.keys { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: -4px 4px 0; padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--muted); font-size: 11.5px; }
.keys dt { white-space: nowrap; }
.keys dd { margin: 0; color: var(--muted-fg); }
.prs { display: flex; flex-direction: column; gap: 2px; max-width: calc(62ch + 12px); margin: 0 -6px; font-size: 12px; }
.pr { display: grid; grid-template-columns: auto minmax(0, 1fr) auto 12px; align-items: center; gap: 8px; width: 100%; padding: 5px 6px; border: 0; border-radius: 6px; background: none; color: var(--fg); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.pr:hover { background: var(--muted); }
.pr:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.pr .muted { font-size: 11px; }
.pr-title.muted { font-size: 12px; }
.prs-head { margin: 0 0 2px; padding: 0 6px; font-size: 11px; font-weight: 600; color: var(--muted-fg); }
/* a state glyph in GitHub's colors: open green, merged purple, closed red, draft and unread grey */
.pr-state { display: inline-flex; color: var(--muted-fg); }
.pr-state.open { color: var(--success); }
.pr-state.merged { color: #a371f7; }
.pr-state.closed { color: var(--destructive); }
:root.light .pr-state.merged { color: #8250df; }
.pr-ci { display: inline-flex; }
.pr-ci.success { color: var(--success); }
.pr-ci.failure { color: var(--destructive); }
.prs-more { align-self: flex-start; margin: 2px 6px 0; }
/* the pinned threads with the list under them, and the open item beside them where there is room */
.focus-hint { display: flex; align-items: flex-start; gap: 7px; margin: -2px 6px; font-size: 11.5px; color: var(--muted-fg); }
.focus-hint .icon { margin-top: 2px; }
.need { color: var(--waiting-ink); }
.go { display: inline-flex; align-items: center; gap: 5px; color: var(--sent-ink); }
.turns { display: flex; flex-direction: column; gap: 22px; padding: 2px 4px 0; }
.pinned, .left { display: flex; flex-direction: column; gap: 22px; min-width: 0; }
.threads { list-style: none; display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; }
.thread { min-width: 0; border-radius: 9px; background: var(--muted); }
.thread.yours { box-shadow: inset 4px 0 0 var(--needs); }
.thread.open { padding: 12px 14px 12px; border: 1px solid var(--input); background: transparent; }
.thread.yours.open { border-color: color-mix(in srgb, var(--needs) 55%, transparent); border-left: 4px solid var(--needs); box-shadow: none; background: color-mix(in srgb, var(--needs) 3%, transparent); }
.thread .rows { margin: 0; }
/* a line: the bot, the thread's name, who has to act; the same head once open, with what changes the thread beside it */
.thread .rows > li, .thread > .line { display: flex; flex-wrap: wrap; align-items: center; gap: 0 14px; min-width: 0; }
.thread .item, .thread > .line { padding: 9px 12px; }
.thread .item { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 4px 10px; border-radius: 9px; }
.thread .rows > li > :is(.small-button, .nudge), .thread > .line .act { margin-right: 10px; }
.thread .rows > li > :not(.item, .act, .small-button, .nudge) { flex: 1 0 100%; min-width: 0; }
.thread li.expanded { background: none; border-radius: 0; }
.thread.open .item { padding: 0; }
/* as wide as its title at least: where that leaves the buttons no room beside it, they take the next line */
.thread.open .rows > li > .item { min-width: 160px; }
.thread.open .rows > li > .act { margin: 0; }
/* beside a long label a bot's name gives way last, and the thread's never */
.thread .name { flex: 0 1 auto; max-width: 45%; font-size: 12px; line-height: 19px; }
.line-main { flex: 1 1 150px; display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.thread .line-main, .thread .item > .line-name { min-width: 160px; }
.line-main .also { margin-left: auto; }
.line-name { flex: 1 1 150px; min-width: 0; font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
.thread.open .line-name { font-weight: 600; }
.thread.closed .line-name { color: var(--muted-fg); }
/* the title beside it wraps first, then the label gives way, long before the name of the bot */
.thread .item > .whose, .thread > .line > .whose { flex-shrink: 10000; max-width: 52%; }
.thread .detail { max-width: none; margin-top: 12px; padding: 0; }
.thread .stallbar { margin: 8px 0 0; padding: 0; font-size: 12px; }
.from { margin: 0; font-size: 12px; color: var(--muted-fg); overflow-wrap: anywhere; }
.turn { display: inline-flex; align-items: baseline; gap: 6px; min-width: 0; font-size: 12px; color: var(--muted-fg); overflow-wrap: anywhere; }
/* an open thread of several items, or of a name of its own: its head and its list on the ground of the lines, the open item a sheet on it */
.thread.open.parts { --muted-fg: color-mix(in srgb, var(--fg) 68%, var(--muted)); padding: 12px 12px 10px; border: 0; background: var(--muted); }
.thread.yours.open.parts { padding-left: 16px; box-shadow: inset 4px 0 0 var(--needs); }
.thread-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; }
.thread-head h3 { flex: 1 1 0; min-width: 0; margin: 0; }
.thread-name { padding: 0; border: 0; border-radius: 3px; background: none; font-size: 17px; font-weight: 600; line-height: 1.35; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.thread-name:focus-visible, .older:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
/* a room of its own, as wide whatever the label says: the name beside it never wraps anew, which would move the card under it */
.head-end { flex: 0 0 56%; display: inline-flex; align-items: center; justify-content: flex-end; gap: 14px; box-sizing: border-box; min-width: 0; }
.thread-facts { flex: 1 0 100%; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; font-size: 12px; color: var(--muted-fg); }
.thread-bots { display: inline-flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.thread-facts .name { max-width: 100%; }
/* on the paper of a sheet, to read as well as there */
.thread-facts .name, .thread-items .name { background: color-mix(in srgb, var(--hue) 16%, var(--surface)); }
.bar { display: inline-block; width: 64px; height: 5px; border-radius: 3px; background: color-mix(in srgb, var(--fg) 20%, transparent); overflow: hidden; }
.bar > span { display: block; height: 100%; background: var(--success); }
.parts .rows > li { margin-top: 12px; padding: 14px; border: 1px solid var(--input); border-radius: 9px; background: var(--surface); }
.parts .thread-head > .edit-thread { margin: 6px 0 0; background: var(--surface); }
/* over the end of the card, or of what can be seen of it: it comes and goes, and nothing moves for it */
/* every item of the thread in one line, or in two on a narrow panel. They share the columns of the numbers and the bots; each divides the rest between its own title and label, so that a long label takes nothing from the other lines */
.thread-items { margin-top: 14px; font-size: 13px; }
.thread-items h4, .thread-items .part { margin: 0; font-size: 12px; font-weight: 600; }
.thread-items h4 span, .thread-items .part span { margin-left: 3px; font-weight: 400; color: var(--muted-fg); }
.thread-items ul { list-style: none; margin: 6px -8px 0; padding: 0; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; column-gap: 9px; }
.thread-items ul.bots-named { grid-template-columns: auto fit-content(150px) minmax(316px, 1fr) auto; column-gap: 8px; }
.thread-items li { position: relative; display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: baseline; padding: 6px 8px; border-radius: 7px; line-height: 1.4; }
.entry { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.entry > :is(.item-link, .item-name) { flex: 1 1 0; min-width: 160px; }
.entry > :is(.turn, .row-end) { flex: 0 1 auto; max-width: 60%; }
.thread-items li:has(.item-link):hover { background: var(--hover); }
.thread-items .name { justify-self: start; max-width: 100%; font-size: 11px; line-height: 18px; }
.thread-items .item-name { overflow-wrap: anywhere; }
.thread-items .item-link { text-decoration: none; font-size: 13px; }
/* the whole line is the press, less its number, there to copy, and the way out */
.thread-items .item-link::after { content: ''; position: absolute; inset: 0; border-radius: 7px; }
.thread-items .item-link:focus-visible { outline: none; }
.thread-items .item-link:focus-visible::after { outline: 2px solid var(--ring); outline-offset: -2px; }
.thread-items .number, .thread-items li > .link:not(.item-link) { position: relative; z-index: 1; }
.thread-items li > .link:not(.item-link) { padding: 0; font-size: 12px; }
.thread-items :is(.turn, .row-end) { justify-self: end; text-align: right; }
.row-end { display: inline-flex; align-items: center; gap: 8px; }
.row-end .nudge { position: relative; z-index: 1; flex: none; }
.thread-items .row-arrow { align-self: center; min-width: 12px; color: var(--muted-fg); }
.thread-items .here { background: color-mix(in srgb, var(--fg) 8%, transparent); }
.thread-items .here .item-name { font-weight: 600; }
.thread-items .here .turn { color: var(--fg); }
.thread-items .over .item-name, .thread-items .over .turn { color: var(--muted-fg); }
.thread-items .part { display: block; padding: 10px 8px 3px; color: var(--muted-fg); }
.older { display: inline-flex; align-items: center; gap: 5px; min-height: 24px; margin-top: 4px; padding: 0; border: 0; border-radius: 3px; background: none; font-size: 12px; color: var(--muted-fg); cursor: pointer; }
.older:hover { color: var(--fg); }
.older[aria-expanded="true"] .chevron { transform: rotate(90deg); }
.item-link { padding: 0; color: var(--fg); font-size: inherit; text-align: left; text-decoration-color: var(--muted-fg); overflow-wrap: anywhere; }
.stray { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; padding: 9px 12px; border: 1px solid var(--input); border-radius: 9px; font-size: 12px; }
.thread:not(.open) > .stray { margin: 0 10px 10px; }
.stray p { margin: 0; }
.stray b { font-weight: 600; }
.stray-item { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.stray-item p { flex: 1 1 210px; overflow-wrap: anywhere; }
.stray-item .item-link { display: inline; }
.stray-item .whose { display: flex; margin-top: 2px; }
.stray-actions { display: flex; gap: 6px; }
.nudge.plain { border-color: transparent; color: var(--muted-fg); }
.edit-thread { flex: 1 0 100%; box-sizing: border-box; min-width: 0; display: flex; flex-direction: column; gap: 10px; margin: 12px 0; padding: 12px; border-radius: 9px; background: var(--muted); }
.thread:not(.open) > .edit-thread { margin: 0; }
.edit-name { display: flex; flex-direction: column; gap: 4px; }
.edit-name .own { background: var(--surface); }
.edit-thread .thread-items { margin: 0; }
.edit-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.edit-actions .link { align-self: center; padding: 0; font-size: 12px; }
/* the list of what is not pinned: its head, which turns into a solid bar while a filter is on, the filters, then its rows */
.items-list { min-width: 0; display: flex; flex-direction: column; border: 1px solid var(--input); border-radius: 10px; }
.items-list:focus { outline: none; }
.items-list.filtered { border-color: var(--fg); }
.list-head { display: flex; align-items: baseline; gap: 2px 8px; padding: 11px 14px 0; font-size: 12px; }
.list-head b { flex: none; font-size: 13px; }
.list-pinned { flex: 0 1 auto; min-width: 0; margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* it takes the room of the longest it may come to say, line by line in data-room: nothing beside it moves as it changes */
.room { display: inline-grid; white-space: pre; }
.room::after { content: attr(data-room); height: 0; overflow: hidden; visibility: hidden; }
/* what the line leaves, never less than the widest of its words: those that do not fit beside the first wrap out of sight, whole */
.to-merge { flex: 1 0 min-content; height: 18px; overflow: hidden; line-height: 18px; font-size: 12px; font-weight: 400; color: var(--muted-fg); }
/* an empty line has a line's baseline too, so that the head keeps its height once the words go */
.to-merge::before { content: '\\200b'; }
.to-merge > span { display: inline-block; white-space: nowrap; }
.to-merge > span + span { margin-left: 8px; }
/* the list goes with the page: that a filter is on, and what it hides, stay in sight */
.filter-on { position: sticky; top: var(--head); z-index: 3; padding-bottom: 7px; background: var(--surface); border-radius: 9px 9px 0 0; }
.filter-on + .filters { padding-top: 2px; }
.filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 7px 8px 7px 14px; border-radius: 9px 9px 0 0; background: var(--fg); color: var(--surface); font-size: 13px; overflow-wrap: anywhere; }
.filter-bar > span { flex: 1 1 0; min-width: 90px; }
.filter-bar button { flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 26px; padding: 2px 11px; border: 1px solid color-mix(in srgb, var(--surface) 50%, transparent); border-radius: 7px; background: none; color: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
.filter-bar button:hover { background: color-mix(in srgb, var(--surface) 14%, transparent); }
.filter-bar button:focus-visible { outline: 2px solid var(--surface); outline-offset: -4px; }
.filter-hides { display: flex; align-items: baseline; gap: 0 8px; margin: 0; padding: 7px 14px 0; font-size: 12px; color: var(--muted-fg); }
.filter-hides.need { color: var(--waiting-ink); }
.filters { display: flex; flex-wrap: wrap; gap: 6px; padding: 9px 12px; }
.chip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-height: 24px; padding: 2px 9px; border: 1px solid var(--input); border-radius: 999px; background: none; color: var(--fg); font-size: 12px; text-align: left; cursor: pointer; }
.chip:hover { background: var(--hover); }
.chip .n { color: var(--muted-fg); }
.chip.none { border-color: var(--border); color: var(--muted-fg); }
.chip[aria-pressed="true"], .chip.on { background: var(--fg); border-color: var(--fg); color: var(--surface); font-weight: 600; }
.chip[aria-pressed="true"] .n { color: inherit; font-weight: 400; }
/* a filter with many choices: its native menu lies over it, invisible, so a press opens the choices */
.menu-chip { position: relative; border-radius: 7px; }
.menu-chip:not(.on) { color: var(--muted-fg); }
.chip-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.menu-chip .caret { font-size: 10px; }
.menu-chip select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.menu-chip option, .menu-chip optgroup { background: var(--surface); color: var(--fg); }
.menu-chip:focus-within { outline: 2px solid var(--ring); outline-offset: 1px; }
.list-body { min-width: 0; padding: 6px 8px 10px; border-top: 1px solid var(--border); }
.list-body > .muted.small { padding: 10px 8px 4px; font-size: 12px; }
/* a row: its number, its bot, its title, when; the bots in one column where there is room */
.pile-rows { list-style: none; margin: 0; padding: 0; }
.pile-rows > li { position: relative; }
.pile-rows > .part { padding: 14px 8px 2px; font-size: 11px; font-weight: 600; color: var(--muted-fg); }
.pile-rows > .part span { margin-left: 3px; font-weight: 400; }
.pile-rows > .part:not(:has(button)) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pile-rows > .part:first-child { padding-top: 4px; }
.pile-rows .snoozed-head { margin-left: -6px; font-weight: 400; }
.pile-rows .item { display: grid; grid-template-columns: 7px auto minmax(0, 1fr) auto 12px; gap: 1px 9px; align-items: baseline; padding: 7px 8px; }
.pile-rows .unread { align-self: start; margin-top: 6px; }
.pile-rows .name { grid-column: 3; justify-self: start; max-width: 150px; font-size: 11px; line-height: 18px; }
.pile-rows .top { display: contents; }
.pile-rows .when { grid-area: 1 / 4; justify-self: end; display: inline-flex; align-items: baseline; gap: 9px; max-width: 100%; font-size: 12px; color: var(--muted-fg); white-space: nowrap; }
.pile-rows .age { flex: none; min-width: 24px; text-align: right; }
.pile-rows .row-arrow { grid-area: 1 / 5; align-self: start; display: inline-flex; align-items: center; justify-content: center; height: 18px; color: var(--muted-fg); transition: transform .12s; }
.pile-rows .under.need { color: var(--waiting-ink); }
.pile-rows .item .title { grid-column: 2 / 6; min-width: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 13px; font-weight: 400; line-height: 1.4; }
.pile-rows .under { grid-column: 2 / 6; min-width: 0; font-size: 12px; color: var(--muted-fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pile-rows .under.need { white-space: normal; }
.pile-rows li.expanded { background: var(--muted); border-radius: 8px; }
.pile-rows li.expanded .title { display: block; font-weight: 600; }
.pile-rows .detail { max-width: none; padding: 4px 8px 12px 24px; }
/* what a folded row does in one press lies over the end of its question, or over its age where there is none: never
   over its number or its title, and nothing moves for it */
.line-acts, .pile-rows li:not(.expanded) > .row-undo { position: absolute; right: 6px; top: 4px; z-index: 1; }
.pile-rows li:has(.under) > :is(.line-acts, .row-undo) { top: auto; bottom: 4px; }
.line-acts { display: flex; gap: 2px; padding-left: 4px; border-radius: 6px; background: var(--hover-solid); opacity: 0; pointer-events: none; }
main:not(.wide) .pile-rows li:not(.expanded):not(:has(.under)):is(:hover, :focus-within) :is(.when, .row-arrow) { visibility: hidden; }
.pile-rows li:is(:hover, :focus-within) > .line-acts { opacity: 1; pointer-events: auto; }
/* a nudge that is the person's to send stays in sight; what else the row does comes with the pointer, as on any row */
.line-acts:has(.nudge) { align-items: center; opacity: 1; pointer-events: auto; }
.pile-rows li:not(:hover, :focus-within) > .line-acts:has(.nudge) { background: none; }
.pile-rows li:not(:hover, :focus-within) > .line-acts:has(.nudge) > .icon-button { opacity: 0; }
.pile-rows li:has(> .line-acts > .nudge) .under { padding-right: 64px; }
/* a mouse shows them before it presses them; just after a row slid under it they are not shown yet, and the press must not go through them to the row */
@media (hover: hover) { .line-acts { pointer-events: auto; } }
.pile-rows li:not(.expanded) > .row-undo { min-width: 64px; justify-content: center; margin: 0; }
.pile-rows li:not(.expanded) > .row-undo.gone { background: var(--surface); }
/* a row that slid under the pointer: its buttons take no press until the pointer moves (at-hand.ts) */
li:hover:not([data-at-hand]) > :is(.row-undo:not(.gone), .line-acts) { cursor: default; }
li:hover:not([data-at-hand]) :is(.line-acts, .rows > li, .row-end) > .nudge:not(:focus-visible), li:hover:not([data-at-hand]) > .line > .clear:not(:focus-visible) { opacity: .35; cursor: default; }
li:hover:not([data-at-hand]) > .row-undo:not(.gone, :focus-visible), li:hover:not([data-at-hand]) > .line-acts > .icon-button:not(:focus-visible) { opacity: .35; cursor: default; }
li:hover:not([data-at-hand]) > .line-acts > .icon-button:not(:focus-visible)::after { display: none; }
/* a button for an aimed press alone, which slid under the pointer or came to mean something else there: it takes none, and shows the one it did not take. The number of a mark just made is under the pointer anyway, and is not dimmed for it */
[data-aimed]:not(.item, .note-pin):hover:not([data-at-hand], :focus-visible, :disabled) { opacity: .35; cursor: default; }
[data-refused]:hover { outline: 2px dashed var(--ring); outline-offset: -2px; cursor: not-allowed; }
[data-aimed][data-refused]:hover:not([data-at-hand]), [data-refused=unread] { opacity: .5; }
/* "unread": words of another open panel came in just before, and nobody can have read what it would send; "again": a */
/* press too near the one that folded a card, on whatever button. A finger does not hover */
[data-refused=unread], [data-refused=again] { outline: 2px dashed var(--ring); outline-offset: -2px; cursor: not-allowed; }
/* a row stays readable under the pointer, and shows a key that came too soon for what it is about now */
.item[data-aimed][data-refused]:hover:not([data-at-hand]) { opacity: 1; }
[data-key-refused] { outline: 2px dashed var(--ring); outline-offset: -2px; }
.row-undo.gone { border-color: transparent; color: var(--sent-ink); cursor: default; }
.row-undo.gone:hover { background: var(--surface); }
.icon-button.send { position: relative; color: var(--fg); }
/* the reply the check sends, said before the press: shown at once, unlike the browser's own tooltip, and beside it, clear of the title */
.icon-button.send::after { content: attr(data-tip); position: absolute; right: calc(100% + 6px); top: 0; z-index: 6; max-width: 260px; padding: 4px 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--muted); color: var(--fg); font-size: 11.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 4px 14px rgba(0,0,0,.3); opacity: 0; pointer-events: none; transition: opacity .08s; }
.icon-button.send:is(:hover, :focus-visible)::after { opacity: 1; }
.check-failed { margin-right: 7px; color: var(--danger-ink); }
.pile-rows .stallbar { margin: 0 8px 8px 24px; padding: 0; }
.pile-rows .chooser { flex: 1 0 100%; margin: 0; }
.pile-rows .to-replies { margin: 0; background: var(--muted); }
/* the open item, with a scroll of its own; a file of it opens in its place */
.evidence { min-width: 0; border: 1px solid var(--input); border-radius: 10px; font-size: 12px; }
.ev-head { display: flex; align-items: center; gap: 10px; padding: 9px 14px; border-bottom: 1px solid var(--border); }
.ev-body { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 12px 14px 14px; }
.ev-pictures { min-width: 0; }
.ev-pictures .brief-h { margin-bottom: 6px; }
.ev-hint { font-weight: 400; }
.ev-body:focus:not(:focus-visible), .open-file:focus { outline: none; }
.ev-body:focus-visible { outline: 2px solid var(--ring); outline-offset: -3px; border-radius: 10px; }
.ev-body[hidden] { display: none; }
.open-file { flex: 1; display: flex; flex-direction: column; gap: 8px; min-width: 0; min-height: 0; padding: 10px 14px 14px; }
dialog.open-file { position: static; width: auto; max-width: none; height: auto; max-height: none; margin: 0; border: 0; background: none; color: inherit; }
.side.over, .side.over > .evidence { display: contents; }
.side-none { margin: 0; padding: 14px 16px; border: 1px dashed var(--border); border-radius: 10px; font-size: 12.5px; }
/* what the page is made of from 1,000 px, where it stands still: the pinned threads stand over the list, and the list and
   the open item each scroll by themselves. Under that the parts are not there for the page, which scrolls. It goes by the class, not by the width: the left side
   keeps its place until the panel is drawn for the other width.
   What scrolls has a position, so that what is placed absolutely in it scrolls and ends with it: else it belongs to
   the page, and makes that longer */
.left-pane, .left-side, .above { display: contents; }
main.wide { position: relative; box-sizing: border-box; width: 100%; max-width: 2276px; height: 100vh; margin: 0 auto; padding: 10px 16px 0; overflow: clip; }
.wide > .header { flex: none; }
/* notices, the checks and the list of keys: in sight whatever is scrolled, and never so much that they push both sides out */
.wide .above { position: relative; flex: none; display: flex; flex-direction: column; gap: 12px; max-height: 45%; overflow-y: auto; overscroll-behavior: contain; margin-top: -6px; padding-top: 6px; }
.wide .above:empty { display: none; }
.wide .above > * { flex: none; }
.wide .turns { flex: 1; min-height: 0; display: grid; grid-template-columns: clamp(360px, 30%, 560px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 0; margin-top: -3px; padding: 0; }
.wide .left-pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; margin-left: -6px; }
/* many pinned threads scroll in their half: the list keeps the other. The bar has its room, so that these rows end where those of the list do */
.wide .standing { position: relative; flex: none; display: flex; flex-direction: column; gap: 8px; box-sizing: border-box; max-height: 50%; overflow: hidden auto; scrollbar-gutter: stable; overscroll-behavior: contain; padding: 3px 4px 8px 6px; border-bottom: 1px solid var(--input); }
.wide .standing:empty { display: none; }
.wide .left-side { position: relative; --head: 0px; display: block; flex: 1; min-height: 0; overflow: hidden scroll; overscroll-behavior: contain; padding: 0 4px 0 6px; }
/* the line that says a filter is on lies over what is scrolled up: the keyboard goes to nothing under it */
.wide .filtered > :not(.filter-on) :is(button, a, select, summary, textarea, [tabindex]) { scroll-margin-top: 72px; }
.wide .left { padding: 0 0 20px; }
.wide .side { min-width: 0; min-height: 0; margin-right: -14px; border-left: 1px solid var(--input); }
.wide .evidence { container: item / inline-size; display: flex; flex-direction: column; height: 100%; border: 0; border-radius: 0; }
.wide .ev-head { flex: none; box-sizing: border-box; min-height: 42px; padding: 4px 6px 4px 16px; }
.ev-title { flex: 1 1 0; min-width: 0; font-size: 14px; line-height: 1.3; overflow-wrap: anywhere; }
.ev-title > .muted { font-size: 12px; }
.ev-end { flex: 0 1 auto; display: inline-flex; align-items: center; gap: 10px; min-width: 0; }
.ev-end > .whose { justify-content: end; }
.wide .ev-body { position: relative; flex: 1; min-height: 0; overflow: hidden scroll; overscroll-behavior: contain; padding: 14px 10px 24px 16px; }
/* the bar that sends the answers lies over the end of what is scrolled: the keyboard goes to nothing under it */
.wide .ev-body:has(.send-bar) { scroll-padding-bottom: 84px; }
/* 8px over the edge: it is held inside the padding there */
.wide .ev-body .send-bar { bottom: -16px; }
.wide .ev-body:focus-visible { border-radius: 0; }
.wide .side-none { margin: 14px 16px; }
.item-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; align-content: start; }
.item-card, .of-thread { container: part / inline-size; font-size: 13px; }
.item-card, .of-thread, .item-later { min-width: 0; max-width: 720px; }
.item-card { display: flex; flex-direction: column; gap: 12px; }
.item-card .detail { max-width: none; padding: 0; }
.item-card .edit-thread { flex: none; margin: 0; }
.item-later { display: flex; flex-direction: column; gap: 12px; }
.item-pictures { min-width: 0; max-width: 1100px; }
.closed-note { margin: 0; padding: 8px 12px; border: 1px solid var(--input); border-radius: 9px; color: var(--muted-fg); }
/* room for the pictures beside the questions: they stand still while the text goes by */
@container item (min-width: 800px) {
  .item-body.has-pictures { grid-template-columns: clamp(440px, 50cqw, 720px) minmax(0, 1fr); grid-template-rows: auto auto 1fr; column-gap: 22px; }
  .has-pictures > :not(.item-pictures) { grid-column: 1; }
  .has-pictures > .item-pictures { grid-area: 1 / 2 / span 3; position: sticky; top: 0; align-self: start; }
  /* one question has them all there: small in its card, they would be there twice */
  .has-pictures > .item-card:not(:has(.several)) .small-pictures { display: none; }
  .has-pictures .picture img { max-height: max(160px, calc(100vh - 330px)); }
}
/* a row of a thread being edited has no room for its bot, its label and its button beside the title */
@container part (max-width: 619px) {
  .edit-thread .thread-items ul.bots-named { grid-template-columns: auto fit-content(150px) minmax(160px, 1fr) auto; }
  .edit-thread .bots-named .entry { flex-wrap: wrap; }
  .edit-thread .bots-named .entry > :is(.item-link, .item-name) { order: 1; flex: 1 0 100%; }
  .edit-thread .bots-named .entry > :is(.turn, .row-end) { max-width: 100%; margin-left: auto; }
}
.wide .left-side::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--muted-fg) 80%, transparent); border-width: 2px; background-clip: padding-box; }
.wide .ev-body::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--muted-fg) 80%, transparent); border-width: 2px; background-clip: padding-box; }
.wide .standing::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--muted-fg) 80%, transparent); border-width: 2px; background-clip: padding-box; }
/* the row whose item is open at the right */
.wide li.here { --muted-fg: color-mix(in srgb, var(--fg) 74%, var(--surface)); }
.wide .pile-rows li.here { border-radius: 7px; background: color-mix(in srgb, var(--fg) 16%, var(--surface)); box-shadow: inset 3px 0 0 var(--fg); }
.wide .thread:has(li.here) { background: color-mix(in srgb, var(--fg) 24%, var(--surface)); }
.wide .thread:not(.yours):has(li.here) { box-shadow: inset 3px 0 0 var(--fg); }
/* a pinned thread in one line: its number, its name, who has to act. Its bot is named where there is room */
.wide .threads { gap: 3px; }
.wide .thread { border-radius: 7px; }
.wide .thread.yours { box-shadow: inset 3px 0 0 var(--needs); }
.wide .thread :is(.rows > li, .line) { flex-wrap: nowrap; gap: 0 8px; min-height: 34px; }
.wide .thread .item, .wide .thread > .line { padding: 0 8px 0 10px; gap: 0 8px; }
.wide .thread .item { min-height: 34px; }
.wide .thread .line-main { min-width: 120px; }
.wide .thread .line-name { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wide .thread .item > .whose, .wide .thread > .line > .whose { max-width: 58%; }
.wide .thread .also { display: none; }
/* an item in two lines: its number, its title, when; then its bot, its question, who has to act */
.wide .items-list { border: 0; border-radius: 0; }
.wide .list-head, .wide .filter-hides { padding-inline: 8px; }
.wide .filters { padding-inline: 6px; }
.wide .list-body { padding-inline: 0; }
.wide .pile-rows .item { grid-template-columns: auto fit-content(92px) minmax(0, 1fr) fit-content(170px) auto; gap: 2px 8px; padding: 6px 8px 7px 10px; }
.wide .pile-rows .number { grid-area: 1 / 1; }
.wide .pile-rows .unread { grid-area: 1 / 2; display: none; }
.wide .pile-rows .unread.on { display: block; }
.wide .pile-rows .item .title { grid-area: 1 / 2 / 2 / 5; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.wide .pile-rows .unread.on ~ .top .title { padding-left: 13px; }
.wide .pile-rows .when { display: contents; }
.wide .pile-rows .age { grid-area: 1 / 5; justify-self: end; font-size: 12px; color: var(--muted-fg); }
.wide .pile-rows .name { grid-area: 2 / 2; max-width: 100%; }
.wide .pile-rows .under { grid-area: 2 / 3; white-space: nowrap; }
.wide .pile-rows .whose { grid-area: 2 / 4 / 3 / 6; justify-self: end; min-width: 0; }
.wide .pile-rows .item:not(:has(.under)) .whose { grid-column-start: 3; }
.wide .pile-rows .whose.you .whose-said { padding: 0; background: none; color: var(--waiting-ink); font-weight: 500; }
/* a longer label cuts the title in its one line and moves nothing: no room is kept for it */
.wide :is(.thread, .pile-rows) .room::after { content: none; }
.wide .pile-rows .row-arrow { display: none; }
.wide .pile-rows li.here .title, .wide .thread li.here .line-name { font-weight: 700; }
/* at the end of the second line: the label ends before it */
.wide .pile-rows li > .row-undo { top: auto; bottom: 4px; }
.wide .pile-rows li:has(> .row-undo) .whose { margin-right: 68px; }
.wide .pile-rows .stallbar { margin: 0; padding: 4px 8px 12px 10px; }
@media (max-width: 1729px) {
  .wide .thread .name { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); }
}
/* too narrow for a name and a label side by side: each has a line */
@media (max-width: 999px) {
  .thread-head h3, .thread-head > .head-end { flex: 1 0 100%; }
  .thread-head .whose { margin-right: auto; }
  .thread-head .whose .room { justify-items: start; }
}
@media (max-width: 999px) {
  .thread.open.parts, .thread.yours.open.parts { padding: 10px 0 8px; }
  .thread.yours.open.parts { padding-left: 4px; }
  .thread-head, .parts > .stray, .thread-items { margin-inline: 10px; }
  .parts .rows > li { padding: 12px 10px; border-width: 1px 0; border-radius: 0; }
  /* nothing under the sheet: it ends the card */
  .thread.open.parts:has(> .rows:last-child) { padding-bottom: 0; }
  .parts > .rows:last-child > li { border-bottom: 0; border-radius: 0 0 9px 9px; }
  .parts .item { flex-wrap: wrap; }
  .parts .item .line-name { order: 1; flex: 1 0 100%; white-space: normal; }
  .thread-items ul.bots-named li { grid-template-columns: auto minmax(44px, 1fr) fit-content(60%) auto; column-gap: 8px; }
  .bots-named .name { max-width: min(150px, 100%); }
  .thread-items ul.bots-named { display: block; }
  .bots-named .entry { display: contents; }
  .bots-named .entry > * { max-width: 100%; }
  .bots-named :is(.turn, .row-end) { grid-area: 1 / 3; }
  .bots-named .row-arrow, .bots-named li > .link:not(.item-link) { grid-area: 1 / 4; }
  .bots-named .item-link, .bots-named .item-name { grid-area: 2 / 2 / 3 / 5; }
  .thread .number { margin-right: -4px; }
  .thread .line-name { flex-basis: 76px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .thread.open .line-name { white-space: normal; }
  /* two lines: the bot and who has to act, then the name */
  .thread:not(.open) .item, .thread > .line { display: grid; grid-template-columns: auto minmax(50px, 1fr) fit-content(calc(100% - 96px)); gap: 0 10px; padding-block: 6px; }
  .thread:not(.open) .item > .name, .thread > .line > .name { justify-self: start; max-width: 100%; }
  .thread:not(.open) .item > .whose, .thread > .line > .whose { grid-area: 1 / 3; justify-self: end; max-width: 100%; }
  .thread:not(.open) .item > .line-main { grid-area: 2 / 1 / 3 / -1; }
  .thread > .line > .line-main { grid-area: 2 / 1 / 3 / 3; }
  .thread > .line > button { grid-area: 2 / 3; justify-self: end; }
  .thread.open:not(.parts) .item { flex-wrap: wrap; }
  .thread.open:not(.parts) .item > .line-main { order: 1; flex: 1 0 100%; }
  .thread.open .item > .whose { max-width: 100%; }
  ul.pile-rows .name { max-width: 100%; }
  /* the first line is for who has to act: a nudge and the time stand at the end of a line under it */
  .thread:not(.open) .rows > li { position: relative; }
  .thread:not(.open) .rows > li > .nudge { position: absolute; right: 10px; bottom: 4px; height: 18px; margin: 0; }
  .thread:not(.open) .rows > li:has(> .nudge) .line-main { padding-right: 60px; }
  .list-body { padding-inline: 4px; }
  ul.pile-rows .item { grid-template-columns: 7px auto minmax(40px, 1fr) fit-content(calc(100% - 105px)) 12px; column-gap: 7px; }
  ul.pile-rows .when { display: contents; }
  ul.pile-rows .whose { grid-area: 1 / 4; justify-self: end; }
  ul.pile-rows .item .title { grid-area: 2 / 2 / 3 / 6; }
  ul.pile-rows .age { grid-area: 2 / 4 / 3 / 6; justify-self: end; font-size: 12px; line-height: 18px; color: var(--muted-fg); }
  ul.pile-rows .title:has(+ .when > .age) { padding-right: 36px; }
}
/* under what a filter hides, a line of its own for what is not known yet: beside it, there is no room for the words */
@media (max-width: 599px) {
  /* the status line has a line of its own: beside the switch there is no room for its words, nor for what was just done */
  html { --head: 82px; }
  .header:has(> .status-place) { flex-wrap: wrap; }
  .status-place { order: 1; flex: 1 0 100%; min-height: 32px; margin: 0 -4px; }
  .header .status-line { margin: 0; }
  .said { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; font-size: 11px; line-height: 14px; white-space: normal; overflow-wrap: anywhere; }
  .filter-hides { flex-wrap: wrap; }
  .filter-hides > span:first-child { flex: 1 0 100%; }
  /* the lines of a thread of one bot too: its number and who has to act, then the title */
  .thread-items ul:not(.bots-named) { display: block; }
  .thread-items .entry { display: contents; }
  .thread-items .entry > * { max-width: 100%; }
  .thread-items ul:not(.bots-named) li:not(.part) { grid-template-columns: auto minmax(0, 1fr) auto; column-gap: 8px; }
  .thread-items ul:not(.bots-named) :is(.turn, .row-end) { grid-area: 1 / 2; }
  .thread-items ul:not(.bots-named) :is(.row-arrow, li > .link:not(.item-link)) { grid-area: 1 / 3; }
  .thread-items ul:not(.bots-named) :is(.item-link, .item-name) { grid-area: 2 / 2 / 3 / 4; }
}
@media (max-width: 460px) {
  .thread.open { padding: 10px 10px; }
  .thread.open .item { flex-wrap: wrap; }
  .thread.open .name { max-width: 100%; }
  .thread .rows > li { align-items: flex-start; }
  .merge-button { width: 100%; justify-content: center; }
}
.chooser { display: flex; flex-direction: column; gap: 2px; margin: 4px 6px 8px 21px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--muted); font-size: 12px; }
.chooser:focus { outline: none; }
.chooser p { margin: 0 0 4px; }
.chooser-thread { display: flex; align-items: flex-start; gap: 8px; padding: 5px 4px; border: 0; border-radius: 5px; background: transparent; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
/* Orca's light grey is under 4.5:1 on a tint: a shade darker there */
:root.light :is(.thread, .pile-rows li.expanded, .edit-thread, .chooser, .menu, li:has(> .chooser)) { --muted-fg: #5f5f66; }
/* a request: the chevron that unfolds it and its title that opens its card, then its bot, its five-step stage strip and how many of its steps and items are done */
.requests { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
.request-head { display: grid; grid-template-columns: 12px auto minmax(0, 1fr); align-items: baseline; gap: 2px 6px; padding: 8px 6px; border-radius: 7px; cursor: pointer; }
.request-head:hover { background: var(--hover); }
.request-toggle { align-self: start; padding: 2px 0 0; border: 0; border-radius: 3px; background: transparent; color: var(--muted-fg); cursor: pointer; transition: transform .12s; }
.request-toggle:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.request-toggle[aria-expanded="true"] { transform: rotate(90deg); }
.request-title { font-size: 12.5px; font-weight: 500; line-height: 1.35; overflow-wrap: anywhere; }
.request .meta { grid-column: 3; display: flex; flex-wrap: wrap; align-items: center; gap: 3px 6px; margin-top: 3px; font-size: 11px; color: var(--muted-fg); }
.stage-strip { display: inline-flex; gap: 2px; }
.stage-strip .step { width: 14px; height: 6px; border-radius: 2px; background: var(--input); }
.stage-strip .step.done { background: var(--success); }
.stage-strip .step.current { background: var(--fresh); }
/* released is the last step: the request is through, so it fills like the steps done */
.stage-strip .step.current:last-child { background: var(--success); }
.stage-name { color: var(--fg); font-weight: 500; }
.request-waiting { margin: -4px 6px 4px 24px; font-size: 11.5px; color: var(--waiting-ink); overflow-wrap: anywhere; }
/* what a request's items' pull requests failed or made worse: amber words, then by item and pull request when unfolded */
.request-factory { margin: -4px 6px 4px 24px; font-size: 11.5px; color: var(--waiting-ink); overflow-wrap: anywhere; }
.request-factory-items { list-style: none; margin: 0 6px 6px 24px; padding: 0; display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; overflow-wrap: anywhere; }
.request-factory-pr .warn { color: var(--waiting-ink); }
.request-items { list-style: none; margin: 0 6px 6px 24px; padding: 0 0 0 8px; border-left: 1px solid var(--border); display: flex; flex-direction: column; gap: 4px; }
.request-item { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; gap: 2px 6px; font-size: 12px; }
.request-item .meta { grid-column: 2; margin: 0; }
.request-waiting .name, .request-factory-items .name { vertical-align: middle; }
.child-status { font-weight: 600; }
.child-status.needs_you { color: var(--waiting-ink); }
.child-status.done { color: var(--success-ink); }
.child-status.canceled { text-decoration: line-through; }
`
