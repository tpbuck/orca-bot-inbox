import type { BotItem } from './protocol'
import { language, setLanguage, type Language } from './i18n'

// the assertions are written in French, whatever language the machine running them speaks
setLanguage('fr')

/** Runs a check in another language, then puts French back, even when the check throws. */
export async function inLanguage(next: Language, check: () => unknown): Promise<void> {
  const before = language()
  setLanguage(next)
  try {
    await check()
  } finally {
    setLanguage(before)
  }
}

export const NOW = Date.parse('2026-11-25T12:00:00Z')
export const DAY = 86_400_000

export function item(fields: Partial<BotItem> & Pick<BotItem, 'number'>): BotItem {
  return {
    bot: 'Cofounder',
    server: null,
    status: 'needs_you',
    title: `Carte ${fields.number}`,
    question: null,
    moreQuestions: 0,
    asks: [],
    part: null,
    noLongerAsked: [],
    waitsOn: null,
    createdAt: NOW - DAY,
    activityAt: fields.createdAt ?? NOW - DAY,
    scope: null,
    progress: { prs: [], workerRunning: false, pageLinked: false, wakesAt: [] },
    pictures: 0,
    chatId: null,
    groupId: null,
    prs: [],
    merged: [],
    saidReady: [],
    readyFor: {},
    snoozedUntil: null,
    questionId: null,
    questionHash: null,
    answeredAt: null,
    yourAnswer: null,
    quickReply: null,
    stalled: null,
    uid: null,
    request: null,
    partOf: null,
    ...fields
  }
}
