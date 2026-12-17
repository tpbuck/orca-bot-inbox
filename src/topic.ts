// An item's topic, the list's main filter: what its decision brief's scope line names, else the
// area its bot belongs to in the plugin's settings, else the bot's own name.

/** The Bot areas setting's default: "Bot = Area" pairs, split by semicolons. */
export const DEFAULT_AREAS =
  'NAS bot = NAS; Software Factory = Factory; Opal = Opal; Orca Setup = Orca setup; VPN Relay = Orca setup; ' +
  'FORTIFIED = FORTIFIED; Staffing Guidance = Staffing Guidance; TRACE = TRACE platform; ' +
  'Humble = TRACE platform; Norman = TRACE platform'

const botKey = (bot: string) => bot.trim().toLowerCase()

/** The area of each bot, keyed by its name in lower case; a part that is not "Bot = Area" is skipped. */
export function parseAreas(text: string): Record<string, string> {
  const areas: Record<string, string> = {}
  for (const part of text.split(/[;\n]/)) {
    const at = part.indexOf('=')
    const bot = botKey(part.slice(0, at))
    const area = part.slice(at + 1).trim()
    if (at > 0 && bot && area) areas[bot] = area
  }
  return areas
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
  parseAreas(typeof setting === 'string' ? setting : DEFAULT_AREAS)

/** A bot named like the topic, whatever the case: the row names it once. */
export const sameName = (topic: string, bot: string) => botKey(topic) === botKey(bot)

/** How many colours bot and topic names share out. */
export const TONES = 8

/** A name's colour, 0 to TONES - 1, the same whatever its case: an FNV-1a hash of the name. */
export function nameTone(name: string): number {
  let hash = 0x811c9dc5
  for (const char of botKey(name)) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193)
  return (hash >>> 0) % TONES
}
