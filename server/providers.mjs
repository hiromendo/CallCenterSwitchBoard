import { assistantID } from './routing.mjs'

// Provider URLs and credentials are never supplied by a caller or browser.
export function providers(env, request = fetch) {
  const vapi = env.VAPI_PRIVATE_KEY?.trim()
  const telnyx = env.TELNYX_API_KEY?.trim()
  const connection = env.TELNYX_CONNECTION_ID?.trim()
  async function get(url, token) {
    const r = await request(url, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
      redirect: 'error',
    })
    if (!r.ok) throw Error('Provider check failed')
    return r.json()
  }
  return {
    vapi: !!vapi,
    telnyx: !!telnyx,
    async assistant(id) {
      if (!vapi || !assistantID.test(id)) throw Error('Missing Vapi settings')
      const a = await get('https://api.vapi.ai/assistant/' + id, vapi)
      if (a.id !== id) throw Error('Assistant unavailable')
      return {
        name: String(a.name || 'Assistant').slice(0, 80),
        template: JSON.stringify(a.model?.messages || []).includes('{{switchboardInstructions}}'),
      }
    },
    async number(n) {
      if (!telnyx || !/^\+\d{8,15}$/.test(n)) throw Error('Missing Telnyx settings')
      const url = new URL('https://api.telnyx.com/v2/phone_numbers')
      url.searchParams.set('filter[phone_number]', n.slice(1))
      const list = await get(url, telnyx)
      const found = list.data?.find((p) => p.phone_number === n)
      return {
        owned: !!found,
        assigned: !!found?.connection_id,
        matches: connection ? String(found?.connection_id) === connection : null,
        status: String(found?.status || 'unknown').slice(0, 40),
      }
    },
  }
}
