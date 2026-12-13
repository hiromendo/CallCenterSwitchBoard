import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

await import('./build.mjs')
if (!process.env.LIVEKIT_URL) {
  if (process.env.PUBLIC_URL || process.env.SIP_OUTBOUND_ID || process.env.SIP_INBOUND_ID)
    throw Error('Set LIVEKIT_URL for deployment or phone service.')
  await import('./media.mjs')
  const secret = randomBytes(36).toString('hex')
  const port = Number(process.env.MEDIA_PORT || 17980)
  const config = {
    port,
    bind_addresses: ['127.0.0.1'],
    rtc: {
      node_ip: '127.0.0.1',
      use_external_ip: false,
      enable_loopback_candidate: true,
      ips: { includes: ['127.0.0.1/32'] },
      tcp_port: port + 1,
      udp_port: port + 2,
    },
    token_revocation: { enabled: true },
    keys: { switchboard: secret },
    logging: { level: 'warn' },
  }
  const child = spawn(process.env.LIVEKIT_BIN || '.local/livekit-server', [], {
    stdio: 'inherit',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LIVEKIT_CONFIG: JSON.stringify(config) },
  })
  child.on('exit', (code) => {
    process.exit(code || 0)
  })
  process.on('exit', () => child.kill())
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, () => process.exit(0))
  process.env.LIVEKIT_URL = 'ws://127.0.0.1:' + port
  process.env.LIVEKIT_API_KEY = 'switchboard'
  process.env.LIVEKIT_API_SECRET = secret
  for (let i = 0; i < 50; i++) {
    if (
      await fetch('http://127.0.0.1:' + port)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await sleep(100)
  }
}
await import('../server/index.mjs')
