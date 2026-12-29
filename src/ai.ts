// Asks Gemini to turn an unusual sentence into a spreading rule. Common sentences are read on
// the device (readRule in spread.ts), so this runs only for the rest. It goes through Firebase
// AI Logic on the Gemini free tier: no key lives in the app, and nobody needs to sign in.
import { GoogleAIBackend, Schema, getAI, getGenerativeModel } from 'firebase/ai'
import { ReCaptchaEnterpriseProvider, initializeAppCheck } from 'firebase/app-check'
import { app } from './cloud'
import { dayKey } from './schedule'
import type { SpreadRule } from './spread'

/** A small, fast model. Change it here when Google retires it. */
const MODEL = 'gemini-3.5-flash-lite'

const schema = Schema.object({
  properties: {
    from: Schema.string({ description: 'First day a task may go on, YYYY-MM-DD.' }),
    until: Schema.string({ description: 'Last day a task may go on, YYYY-MM-DD. Leave out when open-ended.' }),
    everyDays: Schema.integer({ description: '1 = every allowed day, 2 = every other allowed day, and so on.' }),
    weekdays: Schema.array({
      items: Schema.integer(),
      description: 'Allowed weekdays, 0 = Sunday to 6 = Saturday. Empty means every day.',
    }),
    perDay: Schema.integer({ description: 'Most tasks on one day. Use 99 for no limit.' }),
    windowStart: Schema.integer({ description: 'Earliest start, minutes after midnight.' }),
    windowEnd: Schema.integer({ description: 'Latest end, minutes after midnight.' }),
  },
  optionalProperties: ['until'],
})

/**
 * Firebase requires App Check for Gemini, so only this app can spend its free quota. The public
 * reCAPTCHA site key below allows taskeex.vercel.app and localhost. It starts the first time
 * Gemini is asked, so the rest of the app never loads reCAPTCHA.
 */
const RECAPTCHA_SITE_KEY = '6Le9QVQuAAAAAPpXzTlERHPTaaxC6Z6EaQVm9cb1'
let appCheckOn = false
function ai() {
  if (!appCheckOn) {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true })
    appCheckOn = true
  }
  return getAI(app, { backend: new GoogleAIBackend() })
}

/** Gives up after a while, so a blocked or slow network falls back instead of spinning. */
const inTime = <T>(work: Promise<T>, ms = 20_000) =>
  Promise.race([work, new Promise<never>((_, fail) => setTimeout(() => fail(new Error('Gemini took too long')), ms))])

let model: ReturnType<typeof getGenerativeModel> | null = null

export async function askGemini(sentence: string, now = new Date()): Promise<Partial<SpreadRule>> {
  model ??= getGenerativeModel(ai(), {
    model: MODEL,
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 },
  })
  const today = `${dayKey(now)} (${now.toLocaleDateString('en', { weekday: 'long' })})`
  const prompt = [
    'Someone is spreading several to-do tasks across their calendar and described how in their own words.',
    'Turn the description into the rule. Use sensible defaults for anything not said:',
    'from today, every day, every weekday allowed, one task a day, between 09:00 and 21:00.',
    `Today is ${today}.`,
    `Description: """${sentence.slice(0, 300)}"""`,
  ].join('\n')
  const result = await inTime(model.generateContent(prompt))
  return JSON.parse(result.response.text())
}

const tasksSchema = Schema.object({
  properties: {
    tasks: Schema.array({
      items: Schema.string(),
      maxItems: 30,
      description: 'One line per task, in the quick add form described in the prompt.',
    }),
  },
})

let tasksModel: ReturnType<typeof getGenerativeModel> | null = null

/**
 * Finds the to-do tasks in pasted notes, like Todoist's "Extract tasks". Each comes back as a
 * line the task box understands ("Send deck friday p1"), so the person sees and edits plain text
 * before anything is added.
 */
export async function askTasks(notes: string, now = new Date()): Promise<string[]> {
  tasksModel ??= getGenerativeModel(ai(), {
    model: MODEL,
    generationConfig: { responseMimeType: 'application/json', responseSchema: tasksSchema, temperature: 0 },
  })
  const today = `${dayKey(now)} (${now.toLocaleDateString('en', { weekday: 'long' })})`
  const prompt = [
    'Pick out the things to do in these notes, for a to-do app. Leave out anything already done or only background.',
    'Write each task as one short line: a short name starting with a verb, then, only if the notes say so:',
    'a day (today, tomorrow, monday, next week, in 3 days), a time (6pm, 18:00, 6-7pm), a length (30m, 1h),',
    'a repeat (every day, weekdays, every monday), and p1 for something urgent or important.',
    'Never invent a day or time. Write in the language of the notes. At most 30 tasks.',
    `Today is ${today}.`,
    `Notes: """${notes.slice(0, 6000)}"""`,
  ].join('\n')
  const result = await inTime(tasksModel.generateContent(prompt))
  const out = JSON.parse(result.response.text()) as { tasks?: unknown }
  return Array.isArray(out.tasks) ? out.tasks.filter((t): t is string => typeof t === 'string' && !!t.trim()).map((t) => t.trim()) : []
}
