// An item's topic, the list's main filter: what its decision brief's scope line names, else the
// area its bot belongs to in the plugin's settings, else the bot's own name.

/** The Bot areas setting's default: "Bot = Area" pairs, split by semicolons. */
export const DEFAULT_AREAS =
  'NAS bot = NAS; Software Factory = Factory; Opal = Opal; Orca Setup = Orca setup; VPN Relay = Orca setup; ' +
  'FORTIFIED = FORTIFIED; Staffing Guidance = Staffing Guidance; TRACE = TRACE platform; ' +
  'Humble = TRACE platform; Norman = TRACE platform'

const botKey = (bot: string) => bot.trim().toLowerCase()

/**
 * A "Name = Value" setting, Bot areas or Bot colors, as each value keyed by its name in lower case;
 * a part that is not "Name = Value" is skipped.
 */
export function parsePairs(text: string): Record<string, string> {
  const pairs: Record<string, string> = {}
  for (const part of text.split(/[;\n]/)) {
    const at = part.indexOf('=')
    const name = botKey(part.slice(0, at))
    const value = part.slice(at + 1).trim()
    if (at > 0 && name && value) pairs[name] = value
  }
  return pairs
}

/**
 * The topic a scope line names: "Garden platform" as is, "Garden app: Planner" the app, several
 * apps the first, "Garden platform, for Planner" the platform. Asides in brackets, a sentence after
 * the first, and what follows a comma are left out.
 */
export function scopeTopic(scope: string): string | null {
  const plain = scope.replace(/\([^)]*\)/g, ' ').split(/\.(?:\s|$)/)[0]!
  const apps = /\bapps?\s*:(.*)$/i.exec(plain)
  const first = (apps ? apps[1]!.split(/,|&|\band\b/i) : plain.split(','))[0]!
  return first.replace(/\s+/g, ' ').trim() || null
}

export function topicOf(item: { scope: string | null; bot: string }, areas: Readonly<Record<string, string>>): string {
  return (item.scope !== null ? scopeTopic(item.scope) : null) ?? areas[botKey(item.bot)] ?? item.bot.trim()
}

/** The Bot areas setting as the worker reads it: its default until the person writes their own. */
export const areasOf = (setting: unknown): Record<string, string> =>
  parsePairs(typeof setting === 'string' ? setting : DEFAULT_AREAS)

/** A bot named like the topic, whatever the case: the row names it once. */
export const sameName = (topic: string, bot: string) => botKey(topic) === botKey(bot)

/** The colours bot and topic names can take, by the word the Bot colors setting names them with. */
export const HUES = ['blue', 'green', 'pink', 'purple', 'orange', 'teal', 'yellow', 'red', 'grey'] as const
export type Hue = (typeof HUES)[number]

/** The Bot colors setting's default: "Name = colour" pairs, split by semicolons. */
export const DEFAULT_COLORS = 'TRACE = blue; TRACE platform = blue; FORTIFIED = green; Opal = pink; Orca setup = grey'

/** Colours a name takes only when the setting chooses them: unchosen, they would read as Fix needed and Waiting. */
const CHOSEN_ONLY: readonly Hue[] = ['red', 'orange']

const isHue = (word: string): word is Hue => (HUES as readonly string[]).includes(word)

/** The colour chosen for each name, keyed by the name in lower case; a colour not in HUES is left out. */
export function parseColors(text: string): Record<string, Hue> {
  const colors: Record<string, Hue> = {}
  for (const [name, word] of Object.entries(parsePairs(text))) {
    const hue = word.toLowerCase()
    if (isHue(hue)) colors[name] = hue
  }
  return colors
}

/** The Bot colors setting as the worker reads it: its default until the person writes their own. */
export const colorsOf = (setting: unknown): Record<string, Hue> =>
  parseColors(typeof setting === 'string' ? setting : DEFAULT_COLORS)

/**
 * A name's colour, the same whatever its case: the one the setting chooses for it, else one picked
 * by an FNV-1a hash of the name from the colours no chosen name uses, so it is never mistaken for one,
 * red and orange aside.
 */
export function nameHue(name: string, colors: Readonly<Record<string, Hue>>): Hue {
  const key = botKey(name)
  const chosen = colors[key]
  if (chosen) return chosen
  const taken = new Set(Object.values(colors))
  const hashable = HUES.filter((hue) => !CHOSEN_ONLY.includes(hue))
  const free = hashable.filter((hue) => !taken.has(hue))
  const pool = free.length ? free : hashable
  let hash = 0x811c9dc5
  for (const char of key) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193)
  return pool[(hash >>> 0) % pool.length]!
}
