import { SipClient } from 'livekit-server-sdk'
import fs from 'node:fs'
import { isIP } from 'node:net'
import { marketOf, domestic } from '../server/routing.mjs'
const requireValue = (v, m) => {
  if (!v) throw Error(m)
}
export function validate(c) {
  requireValue(
    c.numbers?.length && c.numbers.every((n) => /^\+[1-9][0-9]{7,14}$/.test(n)),
    'Set numbers to the E.164 numbers on your trunk.',
  )
  requireValue(
    c.sourceNetworks?.length &&
      c.sourceNetworks.every((s) => {
        const [ip, bits, ...rest] = s.split('/')
        const size = isIP(ip)
        return (
          size &&
          !rest.length &&
          (bits === undefined ||
            (Number.isInteger(Number(bits)) && Number(bits) > 0 && Number(bits) <= (size === 4 ? 32 : 128)))
        )
      }),
    'Set sourceNetworks to the signaling IPs or CIDRs from your carrier.',
  )
  requireValue(
    /^[a-zA-Z0-9.-]+(:[0-9]{1,5})?$/.test(c.address || ''),
    'Use a carrier hostname and optional port.',
  )
  requireValue(['udp', 'tcp', 'tls'].includes(c.transport), 'transport must be udp, tcp or tls')
  requireValue(!!c.username === !!c.password, 'Set both username and password for digest authentication.')
  if (c.provider === 'telnyx' || c.address === 'sip.telnyx.com') {
    requireValue(
      c.address === 'sip.telnyx.com' && c.transport === 'tcp',
      'Use the Telnyx SIP endpoint with TCP.',
    )
    requireValue(
      c.username && c.password && !/[\r\n]/.test(c.username),
      'Set both Telnyx SIP credentials, separate from your API key.',
    )
    requireValue(
      c.numbers.every((n) => domestic(n, marketOf(n)) === n),
      'Use approved local US, Mexican or Guatemalan numbers.',
    )
  }
  requireValue(!c.address.endsWith('.invalid'), 'Replace the example address.')
}
export async function provision(c, sip) {
  validate(c)
  const [ins, outs, rules] = await Promise.all([
    sip.listSipInboundTrunk(),
    sip.listSipOutboundTrunk(),
    sip.listSipDispatchRule(),
  ])
  const name = 'Switchboard'
  const existing = ins.find((t) => t.name === name)
  const outbound = outs.find((t) => t.name === name)
  requireValue(
    !existing ||
      (JSON.stringify(existing.numbers) === JSON.stringify(c.numbers) &&
        JSON.stringify(existing.allowedAddresses) === JSON.stringify(c.sourceNetworks)),
    'The existing inbound trunk differs. Review it before changing numbers or sources.',
  )
  requireValue(
    !outbound ||
      (outbound.address === c.address && JSON.stringify(outbound.numbers) === JSON.stringify(c.numbers)),
    'An outbound trunk already exists for different settings.',
  )
  const telnyx = c.address === 'sip.telnyx.com'
  if (telnyx && outbound)
    requireValue(
      outbound.authUsername === c.username && outbound.headers?.['X-Telnyx-Username'] === c.username,
      'Existing Telnyx authentication differs. Update the LiveKit outbound trunk first.',
    )
  const input =
    existing || (await sip.createSipInboundTrunk(name, c.numbers, { allowedAddresses: c.sourceNetworks }))
  if (!rules.some((r) => r.name === name && r.trunkIds.includes(input.sipTrunkId))) {
    await sip.createSipDispatchRule(
      { type: 'individual', roomPrefix: 'sb-in-' },
      { name, trunkIds: [input.sipTrunkId], hidePhoneNumber: false },
    )
  }
  const output =
    outbound ||
    (await sip.createSipOutboundTrunk(name, c.address, c.numbers, {
      transport: { udp: 1, tcp: 2, tls: 3 }[c.transport],
      authUsername: c.username || undefined,
      ...(telnyx ? { headers: { 'X-Telnyx-Username': c.username } } : {}),
      authPassword: c.password || undefined,
    }))
  return { SIP_INBOUND_ID: input.sipTrunkId, SIP_OUTBOUND_ID: output.sipTrunkId }
}
if (import.meta.main) {
  const c = JSON.parse(fs.readFileSync(0, 'utf8'))
  const env = process.env
  const sip = new SipClient(env.LIVEKIT_INTERNAL_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET)
  const result = await provision(c, sip)
  for (const [k, v] of Object.entries(result)) console.log(k + '=' + v)
}
