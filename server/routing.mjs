import { parsePhoneNumberFromString } from 'libphonenumber-js/max'
export const countries = { US: '+1', MX: '+52', GT: '+502' }
export const assistantID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export function marketOf(phone) {
  const parsed = parsePhoneNumberFromString(String(phone || ''))
  return parsed && Object.hasOwn(countries, parsed.country) ? parsed.country : null
}
export function domestic(input, country) {
  const raw = String(input || '').replace(/[ ().-]/g, '')
  if (!Object.hasOwn(countries, country) || !/^\+?\d{8,15}$/.test(raw)) return null
  const n = raw.startsWith('+')
    ? raw
    : country === 'US' && /^1\d{10}$/.test(raw)
      ? '+' + raw
      : countries[country] + raw
  const parsed = parsePhoneNumberFromString(n)
  if (
    !parsed?.isValid() ||
    parsed.number !== n ||
    parsed.country !== country ||
    !['MOBILE', 'FIXED_LINE', 'FIXED_LINE_OR_MOBILE'].includes(parsed.getType())
  )
    return null
  return parsed.number
}
export function defaults(q) {
  const country = q.country || marketOf(q.phone) || 'US'
  return {
    country,
    mode: 'human',
    seconds: 20,
    assistantId: '',
    name: 'Alex',
    greeting: '',
    instructions: '',
    language: country === 'US' ? 'en' : 'es',
    browser: true,
    phoneAI: false,
    escalate: q.id,
    ...q.routing,
  }
}
export function validRoute(input, queues, check) {
  const { mode, language, seconds, assistantId, country, escalate } = input
  check(
    Object.hasOwn(countries, country) &&
      ['human', 'ai', 'overflow'].includes(mode) &&
      ['en', 'es'].includes(language),
    'Choose a market, a language and a valid call route.',
    400,
  )
  check(Number.isInteger(seconds) && seconds >= 5 && seconds <= 120, 'Enter 5 to 120 seconds.', 400)
  check(queues.has(escalate), 'Choose a human handoff queue.', 400)
  check(!assistantId || assistantID.test(assistantId), 'Enter a Vapi assistant ID in UUID format.', 400)
  const { name, greeting, instructions } = input
  for (const [v, max] of [
    [name, 45],
    [greeting, 350],
    [instructions, 1800],
  ])
    check(typeof v === 'string' && v.length <= max, 'Check your assistant details.', 400)
  check(!/[{}]/.test(name + greeting), 'Names and greetings must be plain text.', 400)
  if (mode !== 'human')
    check(
      name.trim() && (input.browser === true || input.phoneAI === true),
      'Name the assistant and select at least one channel.',
      400,
    )
  return {
    country,
    mode,
    language,
    seconds,
    assistantId: assistantId || '',
    escalate,
    name: name.trim(),
    greeting: greeting.trim(),
    instructions: instructions.trim(),
    browser: input.browser === true,
    phoneAI: input.phoneAI === true,
  }
}
export const activeFor = (route, channel, enabled) =>
  !!(
    enabled &&
    route.mode !== 'human' &&
    route.assistantId &&
    (channel === 'Phone' ? route.phoneAI : route.browser)
  )
