import { AccessToken, RoomServiceClient, SipClient, TrackSource } from 'livekit-server-sdk'
import { randomUUID } from 'node:crypto'
export function media(env) {
  const {
    LIVEKIT_API_KEY: key,
    LIVEKIT_API_SECRET: secret,
    LIVEKIT_URL: url,
    SIP_OUTBOUND_ID: trunk,
    SIP_INBOUND_ID: inbound,
  } = env
  if (!key || !secret || !url) throw Error('Missing LiveKit credentials. Use npm start locally.')
  const host = env.LIVEKIT_INTERNAL_URL || url.replace(/^ws/, 'http')
  const rooms = new RoomServiceClient(host, key, secret, { requestTimeout: 5 })
  const sip = new SipClient(host, key, secret)
  const prefixes = (env.SIP_ALLOWED_PREFIXES || '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => /^\+[1-9]\d{0,12}$/.test(p))
  const outboundConfig = async () =>
    trunk ? (await sip.listSipOutboundTrunk({ trunkIds: [trunk] })).find((t) => t.sipTrunkId === trunk) : null
  return {
    async checkTrunks(number) {
      const [out, ins, rules] = await Promise.all([
        outboundConfig(),
        inbound ? sip.listSipInboundTrunk({ trunkIds: [inbound] }) : [],
        inbound ? sip.listSipDispatchRule({ trunkIds: [inbound] }) : [],
      ])
      const incoming = ins.find((t) => t.sipTrunkId === inbound)
      return {
        inbound: !!incoming?.numbers.includes(number) && !!incoming.allowedAddresses.length,
        outbound: !!out?.numbers.includes(number),
        dispatch: rules.some(
          (r) =>
            r.trunkIds.includes(inbound) &&
            !r.hidePhoneNumber &&
            r.rule?.rule?.case === 'dispatchRuleIndividual' &&
            r.rule.rule.value.roomPrefix === 'sb-in-',
        ),
        telnyx: !!(
          out?.address === 'sip.telnyx.com' &&
          out.authUsername &&
          out.headers['X-Telnyx-Username'] === out.authUsername
        ),
      }
    },
    inbound,
    provider: env.SIP_PROVIDER || 'telnyx',
    outbound: !!trunk && prefixes.length > 0,
    prefixes,
    async grant(room, identity, name, isAgent = false) {
      const token = new AccessToken(key, secret, { identity, name, ttl: 45 })
      token.addGrant({
        roomJoin: true,
        room,
        canPublish: true,
        canSubscribe: true,
        canPublishData: isAgent,
        canPublishSources: [TrackSource.MICROPHONE],
      })
      return { url, token: await token.toJwt(), identity }
    },
    async dial(room, number, caller) {
      // Never allow a caller ID that isn't on this customer's trunk.
      const config = await outboundConfig()
      if (!caller || !config?.numbers.includes(caller)) throw Error('Caller ID is not on this trunk')
      if (env.SIP_PROVIDER === 'telnyx' && config.address !== 'sip.telnyx.com')
        throw Error('Wrong Telnyx trunk address')
      return sip.createSipParticipant(trunk, number, room, {
        participantIdentity: 'phone-' + randomUUID(),
        participantName: number,
        fromNumber: caller || undefined,
        waitUntilAnswered: true,
        playDialtone: true,
        ringingTimeout: 35,
        timeout: 45,
        maxCallDuration: 14400,
      })
    },
    list: () => rooms.listRooms(),
    members: (room) => rooms.listParticipants(room),
    kick: (room, id) =>
      rooms.removeParticipant(room, id, { revokeTokenTs: BigInt(Math.floor(Date.now() / 1000) + 1) }),
    close: (room) => rooms.deleteRoom(room),
  }
}
