// Orca's own sidebar look (its theme tokens, 12 px text, 11 and 10 px metadata) with an inbox's
// rows: unread dot, the full title and its age, the ask in grey, then its bot, where the work
// stands and its topic. Fallbacks only show before Orca's tokens arrive.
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
  --progress: #eab308;
  --waiting: #8b93a7;
  --success: #22c55e;
  --fresh: #60a5fa;
  --danger-ink: #ff9b9f;
  --success-ink: #7fe0a3;
  /* an answer sent: it also sits on a chosen reply, the darkest tint of a card */
  --sent-ink: #7fe0a3;
  --moving-ink: #a9b7ff;
  --waiting-ink: #ffc861;
  /* bot and topic names: light inks on a dark theme, dark inks on a light one, each at least 4.5:1 on its own tint;
     grey is Orca's muted grey, one shade darker on a light theme to keep that contrast */
  --hue-blue: #93c5fd; --hue-green: #86efac; --hue-pink: #f9a8d4; --hue-purple: #c4b5fd; --hue-orange: #fdba74; --hue-teal: #5eead4; --hue-yellow: #fde047; --hue-red: #fca5a5; --hue-grey: #a1a1a1;
  /* stage fills, each at least 4.5:1 under white text on either theme */
  --on-fill: #ffffff; --fill-danger: #b91c1c; --fill-success: #15803d; --fill-moving: #1d4ed8; --fill-page: #0f766e; --fill-waiting: #b45309; --fill-merged: #6d28d9; --fill-idle: #525252;
  --hover-solid: color-mix(in srgb, var(--orca-accent, #404040) 55%, var(--surface));
  color-scheme: dark;
}
:root.light { --needs: #d97706; --progress: #ca8a04; --waiting: #6b7280; --success: #16a34a; --fresh: #2563eb; --danger-ink: #b91c1c; --success-ink: #15803d; --sent-ink: #166534; --moving-ink: #1d4ed8; --waiting-ink: #92400e; --hue-blue: #1e40af; --hue-green: #166534; --hue-pink: #9d174d; --hue-purple: #5b21b6; --hue-orange: #9a3412; --hue-teal: #115e59; --hue-yellow: #854d0e; --hue-red: #991b1b; --hue-grey: #525252; color-scheme: light; }
* { box-sizing: border-box; }
::-webkit-scrollbar { width: 10px; }
::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--muted-fg) 30%, transparent); border: 3px solid transparent; border-radius: 999px; background-clip: padding-box; }
/* the scrollbar has its room, shown or not: the page is as wide when a list makes it longer */
html { scrollbar-gutter: stable; }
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
/* the header: the Inbox and Requests switch, then the All work switch and the buttons, wrapping in a narrow sidebar */
.header { align-items: center; justify-content: space-between; }
.header-tools { display: flex; align-items: center; gap: 2px; }
.views { display: inline-flex; padding: 2px; border-radius: 999px; background: var(--muted); }
.view { display: inline-flex; align-items: center; gap: 5px; min-height: 22px; padding: 2px 11px; border: 0; border-radius: 999px; background: transparent; font-size: 12px; font-weight: 600; cursor: pointer; }
.view:hover { background: var(--hover); }
.view[aria-selected="true"] { background: var(--fg); color: var(--surface); }
.view .n { font-size: 11px; font-weight: 500; opacity: .65; }
.view:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
/* with threads pinned, the status line is words in the header, and the panel takes the width it is given */
.header .status-line { flex: 0 1 auto; width: auto; min-width: 0; margin: 0 0 0 auto; border: 0; border-radius: 6px; font-size: 12px; }
.header:has(> .status-line) { flex-wrap: nowrap; }
.since { margin: -6px 6px 0; font-size: 11px; color: var(--muted-fg); overflow-wrap: anywhere; }
.since a { color: var(--fg); text-decoration: underline; text-decoration-color: var(--muted-fg); }
.icon-button { flex: none; display: grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: var(--muted-fg); cursor: pointer; }
.icon-button:hover { background: var(--hover); color: var(--fg); }
.icon-button:disabled { opacity: .5; cursor: default; }
.icon-button:focus-visible, .topic:focus-visible, .switch:focus-visible, .item:focus-visible, .snoozed-head:focus-visible, .more:focus-visible, select:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }

/* Show all work: a small switch in the header, amber when on */
.switch { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; font-size: 11.5px; white-space: nowrap; cursor: pointer; }
.switch:hover { background: var(--hover); }
.switch .track { position: relative; width: 26px; height: 15px; border-radius: 999px; background: var(--input); }
.switch .thumb { position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: var(--fg); transition: left .12s; }
.switch[aria-checked="true"] .track { background: var(--needs); }
.switch[aria-checked="true"] .thumb { left: 13px; background: var(--surface); }
@media (prefers-reduced-motion: reduce) { .switch .thumb { transition: none; } }

/* the filters: topic chips that wrap onto more lines, the bot menu the last of them */
.filters { display: flex; flex-direction: column; gap: 6px; padding: 0 4px; }
.topics { display: flex; flex-wrap: wrap; gap: 5px; }
.topic { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-height: 22px; padding: 2px 9px; border: 1px solid var(--border); border-radius: 999px; background: transparent; font-size: 11.5px; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.topic:hover { background: var(--hover); }
.topic .n { color: var(--muted-fg); font-size: 11px; }
.topic[aria-pressed="true"], .bot-chip.on { background: var(--fg); border-color: var(--fg); color: var(--surface); font-weight: 600; }
.topic[aria-pressed="true"] .n { color: color-mix(in srgb, var(--surface) 70%, transparent); }
/* the bot menu: a dashed chip whose native menu lies over it, invisible, so a press opens the list */
.bot-chip { position: relative; border-style: dashed; color: var(--muted-fg); }
.bot-chip .caret { font-size: 10px; }
.bot-chip select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.bot-chip select option, .bot-chip select optgroup { background: var(--surface); color: var(--fg); }
.bot-chip:focus-within { outline: 2px solid var(--ring); outline-offset: 1px; }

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

/* a section: Needs you, Stalled or Other work, then its rows under Today, Yesterday and Earlier */
.group { display: flex; flex-direction: column; }
.section-head { display: flex; align-items: center; gap: 7px; margin: 0; padding: 8px 6px 4px; border-top: 1px solid var(--border); }
.group:first-of-type .section-head { border-top: 0; padding-top: 0; }
.group-label { font-size: 12px; font-weight: 600; }
.group-count { color: var(--muted-fg); font-size: 11px; font-weight: 400; }
.legend { margin: 0 6px 2px; font-size: 11px; color: var(--muted-fg); line-height: 1.45; }
.legend b { color: var(--fg); font-weight: 500; }
.day { margin: 6px 6px 1px; font-size: 10.5px; font-weight: 600; color: var(--muted-fg); }
.rows { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }

/* a row: unread dot, the full title (it wraps, never cut) and its age; the ask on two lines; then bot, stage and topic */
.item { display: grid; grid-template-columns: 7px auto minmax(0, 1fr) auto; gap: 2px 8px; width: 100%; padding: 8px 6px; border: 0; border-radius: 7px; background: transparent; text-align: left; cursor: pointer; }
.item:hover { background: var(--hover); }
.item .unread { width: 7px; height: 7px; margin-top: 5px; border-radius: 50%; }
.item .unread.on { background: var(--fresh); }
.item .title { margin: 0; font-size: 12.5px; font-weight: 500; line-height: 1.35; overflow-wrap: anywhere; }
.item .age { padding-top: 1px; font-size: 11px; color: var(--muted-fg); white-space: nowrap; }
.item .ask { grid-column: 3 / 5; margin: 1px 0 0; font-size: 11.5px; color: var(--muted-fg); line-height: 1.4; }
.item .meta { grid-column: 3 / 5; display: flex; flex-wrap: wrap; align-items: center; gap: 3px 6px; margin-top: 3px; font-size: 11px; color: var(--muted-fg); }
.item .meta > span { overflow-wrap: anywhere; }
.has-pictures { display: inline-flex; vertical-align: -2px; color: var(--fg); }
:is(.ask, .under) > .has-pictures { margin-right: 5px; }
/* the row's one factory marker: a check failed or a count got worse */
.factory-marker { color: var(--waiting-ink); font-weight: 500; }
.item .more-asks { grid-column: 3 / 5; font-size: 11px; color: color-mix(in srgb, var(--muted-fg) 75%, transparent); }
/* where the work stands, as a solid fill under white text: red broke, green can merge, blue moves, teal has a page,
   amber waits outside, purple is merged, grey nothing for you yet; name labels stay soft tints beside them */
.stage { display: inline-block; max-width: 100%; padding: 0 6px; border-radius: 4px; background: var(--fill-idle); color: var(--on-fill); font-size: 10.5px; font-weight: 600; line-height: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stage.merged { background: var(--fill-merged); }
.stage.fix_needed { background: var(--fill-danger); }
.stage.ready_to_merge { background: var(--fill-success); }
.stage.checks_running, .stage.being_built { background: var(--fill-moving); }
.stage.mockup_ready { background: var(--fill-page); }
.stage.waiting { background: var(--fill-waiting); }
/* the flag on your answer in an unfolded card while the bot has not replied: amber, as what waits does */
.stage.no_reply { background: var(--fill-waiting); }
/* a bot or topic name: a plain tint in its own colour, square like a stage but in normal weight, so a stage's bolder badge stands apart */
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
.more { margin: 2px 0 0 15px; font-weight: 500; padding: 4px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--muted-fg); font-size: 11px; text-align: left; cursor: pointer; align-self: flex-start; }
.more:hover { background: var(--hover); color: var(--fg); }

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
.who { margin: 0; display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--muted-fg); }
.dot { width: 6px; height: 6px; border-radius: 50%; background: var(--waiting); flex: none; }
.dot.needs_you { background: var(--needs); }
.dot.in_progress { background: var(--progress); }
.ask-block { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.q-at { margin: 0 0 -4px; font-size: 12px; color: var(--muted-fg); }
.q-at:empty { display: none; }
.q { margin: 0; max-width: 62ch; font-size: 14px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.q.waits { font-size: 13px; font-weight: 500; }
.q .md { font-weight: 400; }
.q-n { color: var(--muted-fg); font-weight: 500; margin-right: 5px; }
/* the question's pictures: one large with the others in a strip, or all of them large where there is room */
.pictures { display: grid; gap: 8px; min-width: 0; }
.pictures.all.many { grid-template-columns: 1fr 1fr; }
.picture { display: flex; flex-direction: column; gap: 4px; width: 100%; min-width: 0; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--muted-fg); font-size: 12px; text-align: left; cursor: zoom-in; }
.picture:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.picture img { display: block; max-width: 100%; max-height: 300px; margin: 0 auto 0 0; border: 1px solid var(--input); border-radius: 7px; object-fit: contain; }
.many .picture img { max-height: 300px; }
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
.picture-why .link { padding: 0; }
/* a picture opened large: over the whole panel, fitted, or at its own size and scrolled */
.large { width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 8px; border: 0; background: var(--surface); color: var(--fg); }
.large[open] { display: flex; flex-direction: column; gap: 8px; }
.large-head, .large-step { flex: none; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 11.5px; }
.large-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.large-button { flex: none; min-height: 24px; padding: 0 10px; border: 1px solid var(--border); border-radius: 5px; background: transparent; color: var(--fg); font-size: 11.5px; cursor: pointer; }
.large-button:hover { background: var(--hover); }
.large-button:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.large-stage { flex: 1; min-height: 0; display: flex; overflow: auto; }
.large-stage img { max-width: 100%; max-height: 100%; margin: auto; object-fit: contain; }
.large-stage.actual img { max-width: none; max-height: none; }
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
.wide .evidence-link { padding: 0 6px; margin: 0 -6px; }
.wide .evidence-link.on { background: var(--muted); }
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
.free { margin: 0; font-size: 11px; }
.small { margin: 0; font-size: 11px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 2px; }
.answer { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; border: 0; border-radius: 6px; background: var(--orca-primary, #ededed); color: var(--orca-primary-foreground, #171717); font-size: 12px; font-weight: 600; cursor: pointer; }
.answer:hover { opacity: .9; }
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
.clamp3 { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.clamp3 .md > * { display: inline; margin: 0; }
.clamp3 .md > * + *::before { content: " "; }
.clamp3 .md-table * { display: inline; min-width: 0; padding: 0; border: 0; background: none; }
.clamp3 .md-table :is(th, td)::after { content: " · "; }
.link { align-self: flex-start; padding: 4px 0; border: 0; background: none; color: var(--muted-fg); font-size: 11px; font-weight: 500; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.link:hover { color: var(--fg); }

/* Markdown at a reading measure: short lines, real lists, code set apart */
.md { max-width: 62ch; font-size: 12px; line-height: 1.55; color: var(--fg); overflow-wrap: anywhere; }
.explanation .md { color: var(--muted-fg); }
.explanation.news .md { color: var(--fg); }
li.expanded .item:focus-visible { outline-offset: -2px; border-radius: 8px 8px 0 0; }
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
.md-table { max-width: 100%; overflow-x: auto; }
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
.skeleton.small { height: 34px; margin: 0; }
.rows > li { position: relative; }
li.triage { border-radius: 8px; }
/* hover actions sit over the end of the row, as in Gmail or Linear: the row never changes height */
/* hover actions take the trailing column's place, never the title's: the title always stops before it (Primer's trailing actions) */
.item .age { margin-right: var(--acts, 0px); }
li.triage .age { min-width: 54px; text-align: right; }
li.triage:has(.quickbar > .has-pictures) .age { min-width: 62px; }
/* snoozed items stay out of the list, behind one line under it */
.snoozed { display: flex; flex-direction: column; border-top: 1px solid var(--border); padding-top: 6px; }
.snoozed-head { display: flex; align-items: center; gap: 6px; align-self: flex-start; padding: 4px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--muted-fg); font-size: 11.5px; cursor: pointer; }
.snoozed-head:hover { background: var(--hover); color: var(--fg); }
.snoozed-head .chevron { transition: transform .12s; }
.snoozed-head[aria-expanded="true"] .chevron { transform: rotate(90deg); }
.icon-button.on { color: var(--fg); }
.icon-button.static { cursor: default; }
.menu.end { left: auto; right: 0; }
.menu button span { white-space: nowrap; }
.quickbar { position: absolute; top: 6px; right: calc(6px + var(--acts, 0px)); min-width: 62px; display: flex; justify-content: flex-end; align-items: center; gap: 2px; background: var(--hover-solid); opacity: 0; pointer-events: none; }
li.triage:hover .quickbar, li.triage:focus-within .quickbar, li.triage.selected .quickbar, .quickbar.active { opacity: 1; pointer-events: auto; }
li.triage:hover .item, li.triage:focus-within .item, li.triage.selected .item { background: var(--hover-solid); }
li.selected { box-shadow: inset 2px 0 0 var(--fresh); }
.icon-button.small { width: 26px; height: 24px; }
.icon-button.send { position: relative; color: var(--fg); }
/* the reply the check sends, said before the press: shown at once, unlike the browser's own tooltip */
.icon-button.send::after { content: attr(data-tip); position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 6; max-width: 260px; padding: 4px 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--muted); color: var(--fg); font-size: 11.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 4px 14px rgba(0,0,0,.3); opacity: 0; pointer-events: none; transition: opacity .08s; }
.icon-button.send:hover::after, .icon-button.send:focus-visible::after, li.selected .icon-button.send::after { opacity: 1; }
.icon-button.undo { width: auto; padding: 0 6px; font-size: 11px; color: var(--fg); }
.quickbar .quick-note { padding: 0 6px; }
.announce { margin: -6px 0 0; padding: 0 4px; min-height: 0; font-size: 11px; color: var(--sent-ink); }
.announce:empty { display: none; }
@media (prefers-reduced-motion: reduce) { .quickbar { transition-duration: 0s; } }
kbd { font: 10px ui-monospace, SFMono-Regular, Menlo, monospace; padding: 0 4px; border: 1px solid var(--border); border-radius: 3px; color: inherit; opacity: .6; }
.quick-note { display: inline-flex; align-items: center; gap: 5px; padding: 0 4px; font-size: 11.5px; color: var(--muted-fg); }
.quick-note.sent { color: var(--sent-ink); }
.quick-note.error { color: var(--destructive); }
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
/* an item of a request names it under its ask, small and muted */
.item .part-of { grid-column: 3 / 5; margin-top: 1px; font-size: 11px; color: var(--muted-fg); overflow-wrap: anywhere; }
.item .part-of .not-found { font-style: italic; }
/* Focus: yours, the bots' threads and what is not pinned, one under the other; side by side where there is room */
.focus-hint { display: flex; align-items: flex-start; gap: 7px; margin: -2px 6px; font-size: 11.5px; color: var(--muted-fg); }
.focus-hint .icon { margin-top: 2px; }
.need { color: var(--waiting-ink); }
.go { display: inline-flex; align-items: center; gap: 5px; color: var(--sent-ink); }
.turns { display: flex; flex-direction: column; gap: 16px; padding: 2px 4px 0; }
.turn-head { display: flex; align-items: center; justify-content: space-between; min-height: 22px; margin: 0 0 8px; font-size: 12px; font-weight: 400; color: var(--muted-fg); }
.turn-head.need > span { padding: 1px 10px; border-radius: 999px; background: var(--needs); color: #18181b; font-weight: 600; }
.turn-none { margin: 0; font-size: 14px; }
.threads { list-style: none; display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; }
.turn-next { margin: 12px 0 2px; font-size: 12px; color: var(--muted-fg); }
.thread { min-width: 0; border-radius: 9px; background: var(--muted); }
.thread.yours { box-shadow: inset 4px 0 0 var(--needs); }
.thread.open { padding: 12px 14px 12px; border: 1px solid var(--input); background: transparent; }
.thread.yours.open { border-color: color-mix(in srgb, var(--needs) 55%, transparent); border-left: 4px solid var(--needs); box-shadow: none; background: color-mix(in srgb, var(--needs) 3%, transparent); }
.thread .rows { margin: 0; }
/* a line: the bot, the thread's name, where it stands; the same head once open, with what changes the thread beside it */
.thread .rows > li, .thread > .line { display: flex; flex-wrap: wrap; align-items: center; gap: 0 14px; min-width: 0; }
.thread .item, .thread > .line { padding: 9px 12px; }
.thread .item { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 4px 10px; border-radius: 9px; }
.thread .rows > li > .small-button, .thread > .line .act { margin-right: 10px; }
.thread .rows > li > :not(.item, .act, .small-button) { flex: 1 0 100%; min-width: 0; }
.thread li.expanded { background: none; border-radius: 0; }
.thread.open .item { padding: 0; }
.thread.open .rows > li > .act { margin: 0; }
.thread .name { flex: none; max-width: 45%; font-size: 12px; line-height: 19px; }
.line-name { flex: 1 1 150px; min-width: 0; font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
.thread.open .line-name { font-weight: 600; }
.thread.closed .line-name { color: var(--muted-fg); }
/* under the name rather than in its place when both do not fit */
.thread:not(.open) .item, .thread > .line { flex-wrap: wrap; }
.line-state { margin-left: auto; display: inline-flex; flex-wrap: wrap; justify-content: flex-end; gap: 0 10px; font-size: 12px; color: var(--muted-fg); }
.line-state .need { color: var(--waiting-ink); }
.thread .detail { max-width: none; margin-top: 12px; padding: 0; }
.thread .stallbar { margin: 8px 0 0; padding: 0; font-size: 12px; }
.thread-note { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 6px; }
.from { margin: 0; font-size: 12px; color: var(--muted-fg); overflow-wrap: anywhere; }
.turn { display: inline-flex; align-items: baseline; gap: 6px; min-width: 0; font-size: 12px; color: var(--muted-fg); overflow-wrap: anywhere; }
.turn-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--waiting); }
.turn.is-you, .turn.is-stalled { color: var(--waiting-ink); }
.turn.is-you .turn-dot, .turn.is-stalled .turn-dot { background: var(--needs); }
.turn.is-working .turn-dot { background: var(--fresh); }
.turn.is-merge, .turn.is-sent, .turn.is-closed { color: var(--sent-ink); }
.turn.is-merge .turn-dot, .turn.is-sent .turn-dot, .turn.is-closed .turn-dot { background: var(--success); }
.plan { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; }
/* an open thread of several items, or of a name of its own: its head and its list on the ground of the lines, the open item a sheet on it */
.thread.open.parts { --muted-fg: color-mix(in srgb, var(--fg) 68%, var(--muted)); padding: 12px 12px 10px; border: 0; background: var(--muted); }
.thread.yours.open.parts { padding-left: 16px; box-shadow: inset 4px 0 0 var(--needs); }
.thread-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; }
.thread-head h3 { flex: 1 1 0; min-width: 0; margin: 0; }
.thread-name { padding: 0; border: 0; border-radius: 3px; background: none; font-size: 17px; font-weight: 600; line-height: 1.35; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.thread-name:focus-visible, .older:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.thread-facts { flex: 1 0 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; font-size: 12px; color: var(--muted-fg); }
.thread-bots { display: inline-flex; flex-wrap: wrap; gap: 6px; }
.thread-facts .name { max-width: none; }
/* on the paper of a sheet, to read as well as there */
.thread-facts .name, .thread-items .name { background: color-mix(in srgb, var(--hue) 16%, var(--surface)); }
.thread-done { display: inline-flex; align-items: center; gap: 7px; }
.bar { display: inline-block; width: 64px; height: 5px; border-radius: 3px; background: color-mix(in srgb, var(--fg) 20%, transparent); overflow: hidden; }
.bar > span { display: block; height: 100%; background: var(--success); }
.parts .rows > li { margin-top: 12px; padding: 14px; border: 1px solid var(--input); border-radius: 9px; background: var(--surface); }
.parts .thread-head > .edit-thread { margin: 6px 0 0; background: var(--surface); }
.thread .item .stage { flex: none; margin-left: auto; }
/* over the end of the card, or of what can be seen of it: it comes and goes, and nothing moves for it */
.still-leaving p { display: flex; align-items: center; gap: 8px; margin: 0; padding: 6px 10px; font-size: 12px; }
.still-leaving .small-button { margin-left: auto; }
.thread.open > .still-leaving { position: sticky; bottom: 8px; z-index: 4; height: 0; }
.thread.open > .still-leaving p { transform: translateY(-100%); border: 1px solid var(--input); border-radius: 9px; background: var(--surface); }
/* every item of the thread in one line, or in two on a narrow panel */
.thread-items { margin-top: 14px; font-size: 13px; }
.thread-items h4, .thread-items .part { margin: 0; font-size: 12px; font-weight: 600; }
.thread-items h4 span, .thread-items .part span { margin-left: 3px; font-weight: 400; color: var(--muted-fg); }
.thread-items ul { list-style: none; margin: 6px -8px 0; padding: 0; display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; column-gap: 9px; }
.thread-items ul.bots-named { grid-template-columns: auto auto minmax(0, 1fr) auto auto; }
.thread-items li { position: relative; display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: baseline; padding: 6px 8px; border-radius: 7px; line-height: 1.4; }
.thread-items li:has(> .item-link):hover { background: var(--hover); }
.thread-items .name { justify-self: start; max-width: 150px; font-size: 11px; line-height: 18px; }
.thread-items .item-name { min-width: 0; overflow-wrap: anywhere; }
.thread-items .item-link { min-width: 0; text-decoration: none; font-size: 13px; }
/* the whole line is the press, less its number, there to copy, and the way out */
.thread-items .item-link::after { content: ''; position: absolute; inset: 0; border-radius: 7px; }
.thread-items .item-link:focus-visible { outline: none; }
.thread-items .item-link:focus-visible::after { outline: 2px solid var(--ring); outline-offset: -2px; }
.thread-items .number, .thread-items li > .link:not(.item-link) { position: relative; z-index: 1; }
.thread-items li > .link:not(.item-link) { padding: 0; font-size: 12px; }
.thread-items .turn { justify-self: end; text-align: right; }
.thread-items .row-arrow { align-self: center; min-width: 12px; color: var(--muted-fg); }
.thread-items .here { background: color-mix(in srgb, var(--fg) 8%, transparent); }
.thread-items .here .item-name { font-weight: 600; }
.thread-items .here .turn { color: var(--fg); }
.thread-items .over > .item-name, .thread-items .over .turn { color: var(--muted-fg); }
.thread-items .over .turn-dot { display: none; }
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
.stray-item .turn { display: flex; margin-top: 2px; }
.stray-actions { display: flex; gap: 6px; }
.nudge.plain { border-color: transparent; color: var(--muted-fg); }
.edit-thread { flex: 1 0 100%; box-sizing: border-box; min-width: 0; display: flex; flex-direction: column; gap: 10px; margin: 12px 0; padding: 12px; border-radius: 9px; background: var(--muted); }
.thread:not(.open) > .edit-thread { margin: 0; }
.edit-name { display: flex; flex-direction: column; gap: 4px; }
.edit-name .own { background: var(--surface); }
.edit-thread .thread-items { margin: 0; }
.edit-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.edit-actions .link { align-self: center; padding: 0; font-size: 12px; }
.bots-line { display: flex; align-items: center; gap: 10px; min-height: 22px; margin: 0 0 8px; font-size: 12px; color: var(--muted-fg); }
.bots-line .link { margin-left: auto; padding: 0; font-size: 12px; }
.rest { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
/* what is not pinned: a line that counts it, a button for each pile of it, and the list one opens */
.np-head { display: flex; align-items: baseline; gap: 4px 12px; padding-top: 14px; border-top: 1px solid var(--border); font-size: 12px; color: var(--muted-fg); }
.np-head p { margin: 0; }
.np-head b { font-weight: 600; color: var(--fg); }
.np-all { flex: none; display: inline-flex; align-items: center; gap: 4px; min-height: 24px; margin: -4px 0 -4px auto; padding: 0; border: 0; border-radius: 3px; background: none; color: var(--muted-fg); font-size: 12px; white-space: nowrap; cursor: pointer; }
.np-all:hover, .np-all[aria-expanded="true"] { color: var(--fg); }
.piles { display: flex; flex-wrap: wrap; gap: 6px; }
.pile { display: inline-flex; align-items: center; gap: 5px; min-height: 32px; padding: 4px 6px 4px 8px; border: 1px solid var(--input); border-radius: 8px; background: none; color: var(--fg); font-size: 12.5px; white-space: nowrap; cursor: pointer; }
.pile:hover { background: var(--hover); }
.pile b { font-weight: 600; }
.pile .icon { color: var(--sent-ink); }
.pile .chevron .icon { color: var(--muted-fg); }
.pile[aria-expanded="true"] { background: var(--muted); border-color: var(--muted-fg); }
.np-list { min-width: 0; border: 1px solid var(--input); border-radius: 10px; }
.np-list:focus { outline: none; }
.np-list > .ev-head { border-radius: 10px 10px 0 0; }
.np-list > .ev-head b { font-size: 13px; }
.np-list > .ev-head .muted { font-size: 12px; }
.np-list.under { margin-top: 10px; }
.np-list.under > .ev-head { position: static; }
.np-list.beside { position: sticky; top: 12px; max-height: var(--beside); overflow-y: auto; scrollbar-width: thin; }
.np-body { display: flex; flex-direction: column; gap: 12px; padding: 8px 8px 10px; }
/* a row of a pile: its bot, its title, when; the bots in one column where there is room */
.pile-rows { list-style: none; margin: 0; padding: 0; }
.pile-rows > li { position: relative; }
.pile-rows > .part { padding: 8px 8px 2px; font-size: 11px; font-weight: 600; color: var(--muted-fg); }
.pile-rows > .part:first-child { padding-top: 2px; }
.pile-rows .item { display: grid; grid-template-columns: 7px auto minmax(0, 1fr) auto 12px; gap: 1px 9px; align-items: baseline; padding: 7px 8px; }
.pile-rows .unread { align-self: start; margin-top: 6px; }
.pile-rows .name { grid-column: 3; justify-self: start; max-width: 150px; font-size: 11px; line-height: 18px; }
.pile-rows .when { grid-area: 1 / 4; justify-self: end; font-size: 12px; color: var(--muted-fg); white-space: nowrap; }
.pile-rows .row-arrow { grid-area: 1 / 5; align-self: start; display: inline-flex; align-items: center; justify-content: center; height: 18px; color: var(--muted-fg); transition: transform .12s; }
.pile-rows .under.need { color: var(--waiting-ink); }
.pile-rows .item .title { grid-column: 2 / 6; min-width: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 13px; font-weight: 400; line-height: 1.4; }
.pile-rows .under { grid-column: 2 / 6; min-width: 0; font-size: 12px; color: var(--muted-fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pile-rows .under.need { white-space: normal; }
.pile-rows li.expanded { background: none; }
.pile-rows li.expanded .title { display: block; font-weight: 600; }
.pile-rows .detail { max-width: none; padding: 4px 8px 12px 24px; }
.pile-rows li > .small-button { margin: 0 8px 6px 24px; }
.pile-rows .stallbar { margin: 0 8px 8px 24px; padding: 0; }
.pile-rows .chooser { flex: 1 0 100%; margin: 0; }
.np-all:focus-visible, .pile:focus-visible, .row-act:focus-visible, .chooser-thread:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.row-act:hover, .chooser-thread:hover { background: var(--hover); color: var(--fg); }
/* the evidence beside its question, with a scroll of its own */
.evidence { position: sticky; top: 12px; max-height: var(--beside); overflow-y: auto; scrollbar-width: thin; border: 1px solid var(--input); border-radius: 10px; font-size: 12px; }
.ev-head { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 10px; padding: 9px 14px; border-bottom: 1px solid var(--border); background: var(--surface); }
.ev-head .link { margin-left: auto; padding: 0; font-size: 12px; }
.ev-body, .ev-text { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ev-body { padding: 12px 14px 14px; }
.ev-body.split { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 24px; align-items: start; }
.ev-pictures { min-width: 0; }
.ev-pictures .brief-h { margin-bottom: 6px; }
.ev-hint { font-weight: 400; }
@media (min-width: 1000px) {
  main.wide { width: 100%; max-width: 2276px; margin: 0 auto; padding: 12px 16px 20px; }
  /* the questions' part is as wide whatever stands beside it: nothing on a card moves when that opens or closes */
  .turns { display: grid; grid-template-columns: min(720px, 54%) minmax(0, 1fr); grid-template-rows: auto 1fr; gap: 26px 32px; }
  /* what stands beside, 30px down, ends with the panel, and the page is as long without it: else the page, scrolled to its end, drops once a list closes */
  .turns { --beside: calc(100vh - 102px); min-height: calc(var(--beside) + 30px); }
  .yours { grid-area: 1 / 1; min-width: 0; }
  .rest { grid-area: 2 / 1; }
  .side { grid-area: 1 / 2 / 3 / 3; min-width: 0; }
  .pile-rows { display: grid; grid-template-columns: 12px auto auto minmax(0, 1fr) auto 12px; column-gap: 9px; }
  .pile-rows > .part { grid-column: 1 / -1; }
  .pile-rows > li:not(.part), .pile-rows .item { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; }
  .pile-rows .item .title, .pile-rows .under { grid-column: 4; }
  .pile-rows .when { grid-column: 5; }
  .pile-rows .row-arrow { grid-column: 6; }
  .pile-rows .detail, .pile-rows .stallbar { grid-column: 4 / -1; margin: 0; padding: 4px 8px 12px 0; }
  .pile-rows li > .small-button { grid-column: 4; justify-self: start; margin: 0 0 6px; }
  .bots { max-width: 500px; }
}
@media (min-width: 2300px) {
  .wide .turns { grid-template-columns: 720px 1040px 420px; column-gap: 32px; }
  .wide .side { display: contents; }
  .wide .bots { grid-area: 1 / 3 / 3 / 4; }
  .wide .evidence, .wide .np-list { grid-area: 1 / 2 / 3 / 3; align-self: start; margin-top: 30px; }
  /* the question on the line of its item: every title starts and ends at the same place */
  .pile-rows { grid-template-columns: 12px auto auto fit-content(480px) minmax(0, 1fr) auto 12px; column-gap: 12px; }
  .pile-rows .under { grid-area: 1 / 5; }
  .pile-rows .when { grid-column: 6; }
  .pile-rows .row-arrow { grid-column: 7; }
}
@media (max-width: 999px) {
  .thread.open.parts, .thread.yours.open.parts { padding: 10px 0 8px; }
  .thread.yours.open.parts { padding-left: 4px; }
  .thread-head, .parts > .stray, .thread-items { margin-inline: 10px; }
  .parts .rows > li { padding: 12px 10px; border-width: 1px 0; border-radius: 0; }
  /* nothing under the sheet: it ends the card */
  .thread.open.parts:has(> .rows:last-child) { padding-bottom: 0; }
  .parts > .rows:last-child > li { border-bottom: 0; border-radius: 0 0 9px 9px; }
  .parts .thread-facts .line-state { margin-left: auto; }
  .parts .bar { display: none; }
  .parts .item { flex-wrap: wrap; }
  .parts .item .line-name { order: 1; flex: 1 0 100%; white-space: normal; }
  .thread-items ul.bots-named li { grid-template-columns: auto auto minmax(0, 1fr) auto; column-gap: 8px; }
  .thread-items ul.bots-named { display: block; }
  .bots-named .turn { grid-area: 1 / 3; }
  .bots-named .row-arrow, .bots-named li > .link:not(.item-link) { grid-area: 1 / 4; }
  .bots-named .item-link, .bots-named .item-name { grid-area: 2 / 2 / 3 / 5; }
  .pile { flex: 1 1 auto; justify-content: center; padding: 4px 9px; }
  .pile .chevron { display: none; }
  .thread .number { margin-right: -4px; }
  .thread .line-name { flex-basis: 76px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .thread.open .line-name { white-space: normal; }
}
@media (max-width: 460px) {
  .pile { padding: 4px 7px; font-size: 12px; }
  .pile .icon { display: none; }
  .thread.open { padding: 10px 10px; }
  .thread.open .item { flex-wrap: wrap; }
  .thread.open .name { max-width: 100%; }
  .thread.open .line-name { flex: 1 0 100%; }
  .thread .rows > li { align-items: flex-start; }
  .merge-button { width: 100%; justify-content: center; }
}
/* a listed row's plus and pin keep the end of its first line; its age and its hover actions stop before them */
.row-acts { position: absolute; top: 5px; right: 2px; display: flex; }
.row-act { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--muted-fg); cursor: pointer; }
.row-act.on { background: var(--hover); color: var(--fg); }
li:has(> .row-acts) { --acts: 24px; }
li:has(> .row-acts > .row-act + .row-act) { --acts: 48px; }
.chooser { display: flex; flex-direction: column; gap: 2px; margin: 4px 6px 8px 21px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--muted); font-size: 12px; }
.chooser:focus { outline: none; }
.chooser p { margin: 0 0 4px; }
.chooser-thread { display: flex; align-items: flex-start; gap: 8px; padding: 5px 4px; border: 0; border-radius: 5px; background: transparent; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
/* Orca's light grey is under 4.5:1 on a tint: a shade darker there */
:root.light :is(.thread, .edit-thread, .chooser, .menu, li:has(> .chooser)) { --muted-fg: #5f5f66; }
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
