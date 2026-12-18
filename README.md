# Bot Inbox

Every item your [Orca](https://orca.dev) bots wait on you for, in one panel of the right sidebar, instead of one chat per bot. Answer a bot's question from the panel, snooze what can wait, and see the pull requests each item links to.

![Bot Inbox: four bot chats struck through down to One inbox, beside the panel showing a release question with its proposed replies](assets/cover.png)

It reads the bots of the Orca on this computer through the `orca` CLI, keeps reading them while Orca runs, and counts what needs you in the status bar.

## What you get

- **What needs you, first.** The panel opens on how many items need you, at how many bots, and the oldest of them by name with how long it has been open (Orca's item list gives no time an item moved to Needs you, so this counts from when the item was opened); a press on its title unfolds it. An item you answered from the panel keeps its place in the list, its preview reading **You answered at 8:17 PM:** and your reply, but it no longer counts as needing you, in the header, the status bar or the bot menu: a second line says how many **have your answer, not read yet**, until the bot writes on the item. The panel then lists only those items, newest activity first under **Today**, **Yesterday** and **Earlier**. The **Show all work** switch in the header adds everything else as one **Other work** list under them, with a line saying what In progress, Waiting and Planned mean; the panel remembers the switch.
- **Health lines, always on.** Under the header, a few quiet lines say how things stand even when all is well, so a check that broke never looks like "all fine": **None stalled · checked 2:30 PM** (or how many are stalled), with the time the bots were last read; then one line per machine running the factory watchdog, **Laptop watchdog · checked 2:29 PM** and **NAS watchdog · ran 3m ago · checked 2:20 PM**. A line turns amber and says **stale** when its watchdog is late (the laptop's check over 15 minutes old, the NAS's over 45, or the NAS's last run more than 15 minutes before its file was copied, or never; times in `WATCHDOG_STALE_AFTER` in `src/watchdog.ts`), **not reporting** when its status file is missing, or why it **could not be read**; the watchdog's own error is a line of its own. The agents a watchdog finds stuck are rows of the **Stalled** group, "Stopped mid-work · repo/branch · 40m", and unfold to the watchdog's sentence on them.
- **Stalled: work that stopped without a word.** Under **Needs you**, with **Show all work** off too, a **Stalled** group lists the items that look stuck, and is gone while everything moves. Three fixed rules decide it, the first that fits: your answer from the panel has had no reply for 30 minutes (the bot has written nothing on the item since, no comment, move or new question), "No reply to your 8:24 AM answer"; a Waiting item whose linked wait or automation was due more than 30 minutes ago with nothing on the item since, "Missed its 8:24 AM wake-up"; an In progress item with no linked worker running and nothing on it for 2 hours, "No activity for 3 hours, no worker running". Each row says which rule caught it, under its meta line. An item that needs you, or carries your answer its bot has not read, stays in **Needs you** with that line, and an item sits in one group only; stalled items are not counted in the header or the status bar. **Nudge** sends the bot a message on the item asking it to check where the work stands and pick it back up, or say why it is waiting; the row then shows **Nudged at** its time, and the item leaves the group as soon as the bot writes on it. The times are in `STALL_AFTER` in `src/stall.ts` (the no-reply delay is `NO_REPLY_AFTER` in `src/worker.ts`).
- **Filter by topic, then by bot.** Topic chips, with counts, are the main filter. An item's topic is its decision brief's scope line (`Scope: Garden platform` gives _Garden platform_, `Scope: Garden app: Planner` gives _Planner_), else its bot's area from the **Bot areas** setting, else the bot's own name. Under the chips, a **From any bot** menu narrows the list to one bot or one bot group, by full name.
- **One row: title, question, who and where it stands.** Each row shows a dot while you have not opened an item that needs you, the full title (it wraps, never cut), the age of its last activity, the question the bot asked or what it waits on over two lines at most, then the bot's name, a badge for where its work stands, the topic when it differs from the bot's name, and a deadline found in the item's text. The bot and topic names are square tinted labels in normal weight, each in a colour of its own that stays the same wherever the name appears (set it with **Bot colors**); the unfolded item names its bot in the same label. The stage badge is a solid fill under white text, so it reads apart from a soft name label in the same colour. The badge is worked out from what Orca records, the first that fits: **Merged** (every linked pull request merged), **Fix needed** (failed checks or changes asked for), **Ready to merge** (open, out of draft, checks passed), **Checks running** (checks not finished, or a draft), **Being built** (a linked worker running, no pull request yet), **Mockup ready** (a linked web page, no pull request or running worker), **Waiting: …** with the first words of its Waiting note, else **Not started**. With several pull requests, the one furthest behind sets it; one Orca has not checked yet is left out.
- **Answer from the panel.** An unfolded item shows the decision first: each question the bot asks over one card of proposed replies, the recommended one first and starred, then **Other…** for your own words. With one question, picking a reply (a click or its digit key) is the answer: it posts to the bot in the item's chat after four seconds to undo. With several, they come one at a time: an answered one folds to a line you can change, the last pick sends them all with the same four seconds, and **Send now** sends what is answered so far. The explanation, the linked pull requests, the description and the history follow, folded when long. Once the answer is sent the item folds and keeps its place in **Needs you**, uncounted, until the bot writes on it; a failed send keeps it open with the error. Unfolded again before the bot reads it, the decision box goes quiet and says the bot **has your answer, not read yet**: your reply is marked **Sent** with its time (your own words in the place of **Other…**), and the other replies, dimmed, are still a press away from changing it. Once the bot has written on the item, your answer moves above what it asks now as one line, **You said at 8:07 AM:** and your reply, so the card reads in the order of the conversation. In the card's corner, beside its age, the chat icon shows the bot's workspace in Orca and the clock snoozes it.
- **Links open in the browser.** Every http or https address in an unfolded item is a link: in the question, the explanation, the description, the history, a decision brief and your answer. The full stop or bracket closing a sentence stays outside the link. Orca asks before it opens a site for the plugin (**Bot Inbox wants to open example.com**, with **Open** and **Cancel**, Cancel the default); tick **Always allow** there to stop the question for that site. A folded row's two-line preview stays plain text, so a click anywhere on the row unfolds it. The replies themselves stay plain text too, since a click on one picks it.
- **Decision briefs read as a decision page.** When a bot writes its ask in four sections (**Your decision**, **Risk**, **The situation**, **Evidence and links**, as headings or bold lines), the unfolded item draws them instead of plain text: the scope line, the question, the replies with the recommended one filled and starred, and why it can't wait, in one highlighted box; then the risk rating as a green, amber or red badge over its labelled lines; then the situation and the evidence, nothing folded. Any other item shows as described above.
- **Triage from the row.** On hover or keyboard focus, a row that needs you offers the recommended reply in one press when the bot asks a single question, with four seconds to undo, and a clock that snoozes it until tomorrow.
- **Snooze.** Set an item aside until tomorrow, next Monday or a week out, each at 9 AM. It leaves the list and the count for a **N snoozed** line under the list, and comes back on its day with a notification.
- **Bots that cannot be read say why.** A bot whose items cannot be read is read once more two seconds later, then named above the list with the reason the CLI gave (its error, `timed out after 20 s`, or its exit code). When no bot of one computer can be read, as when a paired server is too busy to answer, the panel says so in one line, `Couldn't reach NAS: …`, and keeps showing that computer's items from the last read until it answers again.
- **Status bar and notifications.** A status bar item counts the items that need you, amber when there is one, and opens the panel. A desktop notification names each item that newly needs you.
- **Keyboard.** `J` and `K` move between items, `1` to `9` answer the open question, `Enter` sends the recommended reply, the arrows unfold and fold, `R` snoozes until tomorrow, `C` opens the bot's chat, `?` lists the shortcuts.
- **Bot groups.** An item a bot raised in a group's conversation says so on its row (`Release Manager in Dev Group`), and **Open chat** shows that group's conversation.
- **Linked pull requests.** The pull requests a bot linked to an item show with the state Orca last checked (checks failing, running or passed, draft, merged), each opening on GitHub.
- **English, French or Korean.** The **Language** setting (Settings, Plugins, Bot Inbox) follows the system language by default. Deadlines are read in English and French, whatever the panel speaks.
- **Bot areas.** The **Bot areas** setting maps each bot to the topic its items take when their question has no scope line, as `Bot = Area` pairs split by semicolons (`Ops Bot = Shed; Seed Keeper = Seeds`). A bot left out is its own topic.
- **Bot colors.** The **Bot colors** setting picks the colour of a bot or topic name, as `Name = colour` pairs split by semicolons, whatever their case (`Ops Bot = blue; Seeds = green`). The colours are blue, green, pink, purple, orange, teal, yellow, red and grey; grey is the Not started badge's grey, a shade darker on a light theme so it stays readable on its tint. It starts as `TRACE = blue; TRACE platform = blue; FORTIFIED = green; Opal = pink; Orca setup = grey`. A name left out, or given a colour not in that list, keeps a colour of its own picked from those no listed name uses, so it is never mistaken for one of them; red and orange are only ever chosen here, never picked for a name left out, since they read as Fix needed and Waiting.

![An unfolded item: the bot's question over a card of three proposed replies, the suggested one starred, Other... for your own words, and the chat and snooze icons beside the item's age](assets/screenshot-answer.png)

## Install

Needs Orca 1.4.265 or newer, with at least one bot.

In Orca, open Settings, then Plugins, search for **Bot Inbox** and install it. Or from a terminal:

```sh
orca plugin install ablause/orca-bot-inbox
```

Orca shows what the plugin may do and asks you to approve it. The panel appears as **Bot Inbox** in the right sidebar.

## What it is allowed to do

The plugin runs its own code on your machine, as you, which Orca marks as **Full access**: its worker is a Node process so it can run the `orca` CLI and read the bots' mascots from disk. Here is what that code does with it.

- **Your bots.** No plugin API lists bot items, so the worker runs `orca bot list` and `orca bot item list` for each bot, and `orca bot item show` when you unfold an item, and again for the unfolded item each time the list is read again, which keeps showing it until the new read lands. An item that cannot be read says why in its card. Closed and canceled items are left out.
- **Your bot groups.** No CLI command or plugin API lists them either, so the worker reads them from Orca's own database (`orchestration.db` in Orca's data folder), opened read-only for one query and closed at once. It never writes there; if the database cannot be read, the panel shows bots alone.
- **Your answers and nudges.** The only things it ever sends are the answer you pick or press **Send answer** for, and a **Nudge** you press on a stalled item, through `orca orchestration send` to the bot that owns the item, as a message in the item's chat. For an answer the item is read again first, so it never lands on a question already settled, nor twice with the same replies; another reply to a question the bot has not read yet changes the answer, and the message says it replaces the one sent before.
- **Orca.** `workspace:write` is used only to show a bot's workspace when you press **Open chat**; `workspace:read` to list workspace entries (ID, path, host, and kind) so **Open chat** can match a paired server's Git worktree to its local workspace ID; `agent:read` to read the bots again when an agent's status settles; `notifications:show` for what newly needs you; `settings:own` for the language and the bot areas.
- **The factory watchdog's status.** Once a minute at most, the worker reads `~/.factory/watchdog-status.json` on this computer, and `/volume1/appdata/orca-devbox/watchdog-status.json` on the NAS with `ssh nas cat <file>`, through your own `nas` ssh alias (no password prompt, a 5-second connection timeout). It only reads them; nothing is written on either machine.
- **Storage.** It keeps your snoozes, the answers it sent (each with its bot, its time and its replies, while the item stays open), the nudges it sent (each with its bot and its time, while the item stays open), which items you have seen and the **Show all work** switch in its own storage (`storage:own`), by item number.

It never changes, closes or reassigns an item, makes no network call other than the read-only ssh to the NAS above, and keeps no analytics.

## Limits

- Tested on macOS.
- The bots are read every 45 seconds and once an agent's status settles, so a change made elsewhere can take that long to show.
- An answer is a message in the item's chat, not a click on the bot's own reply buttons: the bot reads it as it reads anything you write there.
- Orca lets only a bot write on its item (`orca bot item comment` refuses anyone else, and no plugin API writes on items), so your answer is not added to the item's history. The panel keeps it and shows it in the unfolded item, on this computer only; the bot's own reply on the item is what everyone else sees.
- Answers sent before this version were saved without their bot and replies, so they never get **No reply yet**.
- **No reply yet** and the **Stalled** rules go by the item's last activity, which Orca moves for anything the bot or you do on the item, but not for its own automated events or a snooze.
- A nudge, like an answer, is a message to the bot and is not added to the item's history; the panel keeps when it left, on this computer only.
- A linked worker counts as running only while Orca reads it as working: one Orca cannot read at the moment counts as not running.
- A bot with more than 500 open items is cut at 500, and the panel says so.
- Uploaded bot pictures share a budget of 128 KiB, so the panel's data stays within what Orca carries in one message. A picture past it is left out, and its bot shows its initials.
- Orca manifests cannot be localised, so the panel's title and command stay in English.

## Develop

```sh
npm install
scripts/orca-types.sh .
npm run check
npm test
orca plugin dev watch .
```

`npm install` writes no symlinks (see `.npmrc`): Orca refuses a plugin folder that holds one, and `orca plugin dev watch .` loads this folder as it is.

## License

[MIT](LICENSE). The bundled Preact, htm and Lucide icons keep their own licenses, in `src/vendor`.
