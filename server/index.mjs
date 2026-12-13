import { providers } from './providers.mjs'
import { vapiBridge } from './vapi.mjs'
import { setTimeout as sleep } from 'node:timers/promises'
import { createServer } from 'node:http'
import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createDesk, check } from './desk.mjs'
import { media } from './media.mjs'

process.umask(0o077)
const env = process.env
const port = Number(env.PORT || 4173)
const local = !env.PUBLIC_URL
const origin = local ? 'http://127.0.0.1:' + port : new URL(env.PUBLIC_URL).origin
const origins = new Set(local ? [origin, 'http://localhost:' + port] : [origin])
if (
  !local &&
  (!origin.startsWith('https://') ||
    !env.LIVEKIT_URL?.startsWith('wss://') ||
    env.ADMIN_KEY?.length < 32 ||
    !env.ADMIN_KEY ||
    env.LIVEKIT_API_SECRET?.length < 32)
) {
  throw Error('Deployment needs HTTPS, WSS, ADMIN_KEY and a LiveKit secret of at least 32 characters each.')
}
if (
  local &&
  (env.SIP_OUTBOUND_ID || env.SIP_INBOUND_ID || (env.BIND_ADDRESS && env.BIND_ADDRESS !== '127.0.0.1'))
)
  throw Error('Public mode required for SIP and non-loopback listening.')
const dir = env.DATA_DIR || 'data'
fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
const audio = media(env)
for (let attempt = 0; ; attempt++) {
  try {
    await audio.list()
    break
  } catch (e) {
    if (attempt >= 14) throw e
    await sleep(1000)
  }
}
// Local admin access is open on loopback. Never load paid provider credentials there.
const services = local ? {} : env
const desk = createDesk({
  providers: providers(services),
  ai: vapiBridge(services, audio),
  media: audio,
  path: dir + '/switchboard.sqlite',
  local,
  adminKey: env.ADMIN_KEY || randomBytes(32).toString('hex'),
  adminName: env.ADMIN_NAME || (local ? 'Hiroshi' : 'Administrator'),
  workspace: env.WORKSPACE_NAME,
})
const files = Object.fromEntries(
  fs
    .readdirSync('dist')
    .filter((f) => /\.(html|js|css|svg|woff2|txt)$/.test(f))
    .map((f) => ['/' + f, fs.readFileSync('dist/' + f)]),
)
const types = {
  js: 'text/javascript',
  css: 'text/css',
  html: 'text/html; charset=utf-8',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  txt: 'text/plain',
}
const rates = new Map()
setInterval(() => rates.clear(), 60000).unref()
const cookie = local ? 'sb_session' : '__Host-sb_session'
const opts = '; HttpOnly; SameSite=Strict; Path=/' + (local ? '' : '; Secure')
createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' " +
      env.LIVEKIT_URL +
      ' ' +
      env.LIVEKIT_URL.replace(/^ws/, 'http') +
      "; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  )
  const send = (value, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  try {
    if (req.method === 'GET' && req.url === '/health') {
      send({ ok: true, service: 'switchboard' })
      return
    }
    const host = req.headers.host
    check(origins.has((local ? 'http://' : 'https://') + host))
    if (local)
      check(!req.headers.forwarded && !req.headers['x-forwarded-for'] && !req.headers['x-forwarded-host'])
    const path = req.url.split('?')[0]
    if (req.method === 'GET') {
      const file = ['/', '/login', '/join'].includes(path) ? '/index.html' : path
      check(Object.hasOwn(files, file), 'Not found', 404)
      res.writeHead(200, { 'Content-Type': types[file.split('.').pop()] })
      res.end(files[file])
      return
    }
    check(
      req.method === 'POST' &&
        path === '/api' &&
        req.headers.origin === (local ? 'http://' : 'https://') + host &&
        req.headers['content-type'] === 'application/json',
    )
    let body = ''
    for await (const chunk of req) {
      body += chunk
      check(body.length < 32000, 'Request too large.', 413)
    }
    let p
    try {
      p = JSON.parse(body)
    } catch {
      check(false, 'Invalid request.', 400)
    }
    check(p && typeof p.action === 'string', 'Missing action.', 400)
    const ip = local ? req.socket.remoteAddress : req.headers['x-real-ip'] || req.socket.remoteAddress
    const small = ['login', 'join', 'dial', 'start', 'checkProvider'].includes(p.action)
    const group = ip + '|' + (small ? p.action : 'api')
    rates.set(group, (rates.get(group) || 0) + 1)
    check(rates.get(group) <= (small ? 25 : 3000), 'Too many requests. Try again in a minute.', 429)
    const token = req.headers.cookie
      ?.split('; ')
      .find((s) => s.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
    if (p.action === 'login') {
      const value = desk.login(p.key, p.local === true)
      res.setHeader('Set-Cookie', cookie + '=' + value + opts)
      send({})
      return
    }
    if (p.action === 'session') {
      send({ local, authenticated: desk.loggedIn(token) })
      return
    }
    const result = await desk.request(p, token)
    if (p.action === 'logout') res.setHeader('Set-Cookie', cookie + '=; Max-Age=0' + opts)
    send(result)
  } catch (e) {
    const safe = Number.isInteger(e.status) && e.constructor === Error
    if (!safe) console.error('Request error:', e.name, e.code || '')
    send(
      { error: safe ? e.message : 'The audio service could not complete the request.' },
      safe ? e.status : 502,
    )
  }
}).listen(port, env.BIND_ADDRESS || '127.0.0.1', () => {
  console.log('Switchboard ready at ' + origin + (local ? ' (local access only)' : ''))
})
setInterval(() => desk.sync().catch((e) => console.warn('Audio sync:', e.name)), 2200)
