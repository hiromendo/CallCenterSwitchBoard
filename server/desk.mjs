import { marketOf, domestic, activeFor, defaults, validRoute } from './routing.mjs'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createHash, randomUUID } from 'node:crypto'

const id = () => randomUUID()
const key = () => randomBytes(24).toString('base64url')
const hash = (s) => createHash('sha256').update(String(s)).digest('hex')
const clean = (s, n = 80) =>
  String(s ?? '')
    .trim()
    .slice(0, n)
const now = () => Date.now()
export function check(test, message = 'Access denied', status = 403) {
  if (!test) throw Object.assign(Error(message), { status })
}
function required(s, n) {
  const v = clean(s, n)
  check(v, 'Please fill in the required fields.', 400)
  return v
}
function number(value) {
  const n = clean(value, 40).replace(/[ .()-]/g, '')
  check(/^\+[1-9]\d{7,14}$/.test(n), 'Include a country code, for example +1 415 555 0123.', 400)
  return n
}
const withoutKey = ({ hash, ...rest }) => rest
const agentID = (a, c) => 'agent-' + a.id + '-' + c.transfers
const guestID = (g) => 'guest-' + g.id
export function createDesk({
  path,
  media,
  adminKey,
  ai = null,
  providers = {},
  local,
  adminName = 'Hiroshi',
  workspace = 'Switchboard',
}) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS records(bucket TEXT, id TEXT, content TEXT, PRIMARY KEY(bucket,id));
    CREATE TABLE IF NOT EXISTS history(id TEXT PRIMARY KEY, queue TEXT, ended INTEGER, content TEXT);
    CREATE INDEX IF NOT EXISTS time_idx ON history(ended DESC);`)
  const table = (bucket) =>
    new Map(
      db
        .prepare('SELECT id,content FROM records WHERE bucket=?')
        .all(bucket)
        .map((r) => [r.id, JSON.parse(r.content)]),
    )
  const queues = table('queues'),
    agents = table('agents'),
    contacts = table('contacts'),
    calls = table('calls')
  const collections = { queues, agents, contacts, calls }
  const save = (b, v) => {
    db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(b, v.id, JSON.stringify(v))
    collections[b].set(v.id, v)
    return v
  }
  const remove = (b, i) => {
    db.prepare('DELETE FROM records WHERE bucket=? AND id=?').run(b, i)
    collections[b].delete(i)
  }
  const all = (m) => Array.from(m.values())
  if (!queues.size)
    ['Support', 'Sales', 'Billing'].forEach((name, i) =>
      save('queues', { id: id(), name, link: key(), phone: '', color: i }),
    )
  save('agents', {
    id: 'owner',
    name: agents.get('owner')?.name || adminName,
    admin: true,
    hash: hash(adminKey),
    queues: [],
    paused: [],
    away: false,
  })
  const jobs = new Map(),
    planned = new Map()
  const absent = new Map()
  let historyRevision = id()
  const sessions = new Map(),
    seen = new Map(),
    guests = new Map(),
    cleanup = new Set(),
    dialing = new Set()
  const active = (a) => all(calls).find((c) => c.owner === a.id || c.claim === a.id)
  const allowed = (a, q) => a.admin || a.queues.includes(q)
  const available = (a, q) => allowed(a, q) && !a.away && !a.paused.includes(q) && !active(a)
  const present = (a) => now() - (seen.get(a.id) || 0) < 18000
  const own = (a, c) => check(c && c.owner === a.id && !c.moving, 'You are no longer hosting this call.', 409)
  const waiting = (q) =>
    all(calls)
      .filter((c) => c.queue === q && !c.owner)
      .sort((a, b) => a.since - b.since)
  const people = (c) => all(guests).filter((g) => g.call === c.id)
  function finish(c, outcome = 'Completed') {
    if (!calls.has(c.id)) return
    absent.delete(c.id)
    planned.delete(c.id)
    jobs.get(c.id)?.controller.abort()
    jobs.delete(c.id)
    const { room, invite, moving, ...record } = c
    record.ended = now()
    record.outcome = outcome
    if (!c.owner) record.wait += record.ended - c.since
    db.exec('BEGIN')
    db.prepare('INSERT OR REPLACE INTO history VALUES(?,?,?,?)').run(
      c.id,
      c.queue,
      record.ended,
      JSON.stringify(record),
    )
    remove('calls', c.id)
    db.exec('COMMIT')
    historyRevision = id()
    for (const g of people(c)) guests.delete(g.ticket)
    cleanup.add(room)
    void closeRoom(room)
  }
  async function closeRoom(room) {
    try {
      await media.close(room)
      cleanup.delete(room)
    } catch (e) {
      if (e.status === 404 || e.code === 'not_found') cleanup.delete(room)
    }
  }
  // A restart invalidates all ephemeral guest tickets. Do not reassign a previous room.
  for (const c of all(calls)) finish(c, 'Interrupted')
  function create(queue, title, type, owner = null, phone = '', room = 'sb-' + id()) {
    check(queues.has(queue), 'Queue no longer exists.', 404)
    return save('calls', {
      id: id(),
      queue,
      title,
      type,
      phone,
      room,
      owner: owner?.id || null,
      agent: owner?.name || '',
      invite: key(),
      created: now(),
      since: now(),
      started: owner ? now() : null,
      wait: 0,
      notes: '',
      hold: false,
      transfers: 0,
    })
  }
  // Plan only new inbound calls. Transfers and AI handoffs can never loop back to AI.
  function schedule(c, caller, consented) {
    const route = defaults(queues.get(c.queue))
    if (!caller || !consented || !activeFor(route, c.type, ai)) return
    planned.set(c.id, { caller, route, at: now() + (route.mode === 'ai' ? 0 : route.seconds * 1000) })
    if (route.mode === 'ai') runAI(c)
  }
  function runAI(c) {
    const job = planned.get(c.id)
    if (!job || c.owner || c.moving || !calls.has(c.id)) return
    planned.delete(c.id)
    const { route, caller } = job
    if (jobs.size >= ai.max) {
      c.aiName = route.name
      requeue(c, route.escalate, 'AI capacity reached')
      return
    }
    c.owner = 'vapi'
    c.agent = route.name + ' · AI'
    c.ai = 'connecting'
    c.started = now()
    c.wait += c.started - c.since
    c.aiName = route.name
    save('calls', c)
    const controller = new AbortController()
    const finished = Promise.resolve()
      .then(() =>
        ai.run({
          call: c,
          route,
          caller,
          team: queues.get(c.queue).name,
          signal: controller.signal,
          connected: () => {
            if (!controller.signal.aborted && calls.has(c.id)) {
              c.ai = 'talking'
              save('calls', c)
            }
          },
        }),
      )
      .catch(() => 'unavailable')
    jobs.set(c.id, { controller, finished, route })
    finished.then((why) => {
      if (controller.signal.aborted || !calls.has(c.id) || c.owner !== 'vapi') return
      jobs.delete(c.id)
      if (why === 'left') {
        finish(c, 'Caller left AI')
        return
      }
      const reasons = {
        requested: 'Caller requested a person',
        limit: 'AI time limit reached',
        disconnected: 'AI disconnected',
      }
      requeue(c, route.escalate, reasons[why] || 'AI unavailable')
    })
  }
  function requeue(c, queue, reason) {
    const changed = c.queue !== queue
    if (!c.owner) c.wait += now() - c.since
    Object.assign(c, {
      owner: null,
      queue,
      agent: '',
      ai: null,
      hold: false,
      invite: key(),
      since: now(),
      moving: false,
      handoff: reason,
      transfers: c.transfers + Number(changed),
    })
    save('calls', c)
  }
  async function releaseAI(c, a) {
    check(c?.owner === 'vapi' && !c.moving && jobs.has(c.id), 'This call is no longer with AI.', 409)
    const job = jobs.get(c.id)
    c.moving = true
    if (a) c.claim = a.id
    job.controller.abort()
    await job.finished
    jobs.delete(c.id)
    delete c.claim
    check(calls.has(c.id), 'The caller left.', 409)
    if (!a) {
      requeue(c, job.route.escalate, 'Caller requested a person')
      return
    }
    if (!agents.has(a.id) || !available(agents.get(a.id), c.queue)) {
      requeue(c, c.queue, 'Waiting for a person')
      check(false, 'Agent unavailable.', 409)
    }
    Object.assign(c, {
      moving: false,
      owner: a.id,
      agent: a.name,
      ai: null,
      handoff: 'Agent took over from AI',
    })
    save('calls', c)
  }
  const guestInfo = (link) => {
    const c = all(calls).find((c) => c.invite === link && c.owner && !c.moving)
    const q = c ? queues.get(c.queue) : all(queues).find((q) => q.link === link)
    check(q, 'This link has expired or is invalid.', 404)
    return { q, c }
  }
  function login(secret, openLocal = false) {
    const a = openLocal && local ? agents.get('owner') : all(agents).find((a) => a.hash === hash(secret))
    check(a, 'Invalid access key.', 401)
    const token = key()
    sessions.set(token, { agent: a.id, expires: now() + 12 * 3600000 })
    return token
  }
  function auth(token) {
    const session = sessions.get(token)
    const a = session?.expires > now() && agents.get(session.agent)
    check(a, 'Sign in to continue.', 401)
    return a
  }
  function history(a) {
    const qs = all(queues)
      .filter((q) => allowed(a, q.id))
      .map((q) => q.id)
    if (!qs.length) return []
    return db
      .prepare(
        'SELECT content FROM history WHERE queue IN (' +
          qs.map(() => '?').join(',') +
          ') ORDER BY ended DESC LIMIT 1000',
      )
      .all(...qs)
      .map((r) => JSON.parse(r.content))
  }
  function dashboard(a, known) {
    const revision = historyRevision + '-' + a.id + '-' + a.queues.join(',')
    const mine = active(a)
    seen.set(a.id, now())
    return {
      workspace,
      local,
      me: withoutKey(a),
      outbound: media.outbound,
      integrations: a.admin
        ? { vapi: !!ai, telnyx: !!providers.telnyx, provider: media.provider || 'telnyx', capacity: ai?.max }
        : undefined,
      inbound: !!media.inbound,
      prefixes: media.prefixes,
      queues: all(queues)
        .filter((q) => allowed(a, q.id))
        .map(({ routing, ...q }) => ({
          ...q,
          country: defaults({ ...q, routing }).country,
          ...(a.admin ? { routing: defaults({ ...q, routing }) } : {}),
          ready: all(agents).filter((b) => present(b) && available(b, q.id)).length,
        })),
      destinations: all(queues).map(({ id, name }) => ({ id, name })),
      agents: a.admin
        ? all(agents).map((b) => ({ ...withoutKey(b), online: present(b), busy: !!active(b) }))
        : [],
      contacts: all(contacts).filter((b) => allowed(a, b.queue)),
      calls: all(calls)
        .filter((c) => allowed(a, c.queue))
        .map(({ room, invite, ...c }) =>
          c.owner === a.id
            ? {
                ...c,
                invite,
                dialing: dialing.has(c.id),
                pending: people(c)
                  .filter((g) => !g.allowed)
                  .map(({ id, name }) => ({ id, name })),
              }
            : c,
        ),
      mine: mine?.owner === a.id ? mine.id : undefined,
      revision,
      history: revision === known ? undefined : history(a),
    }
  }
  async function request(p, session) {
    const act = p.action
    if (act === 'info') {
      const { q, c } = guestInfo(p.link)
      return {
        workspace,
        team: q.name,
        title: c?.title,
        conference: !!c,
        ai: !c && activeFor(defaults(q), 'Browser', ai),
        language: defaults(q).language,
      }
    }
    if (act === 'join') {
      const { q, c } = guestInfo(p.link)
      check(
        c ? people(c).length < 24 : waiting(q.id).length < 50,
        'The queue is full. Please try again later.',
        429,
      )
      const name = required(p.name, 60)
      const call = c || create(q.id, name, 'Browser')
      const g = { id: id(), ticket: key(), name, call: call.id, seen: now(), allowed: !c, primary: !c }
      guests.set(g.ticket, g)
      if (!c) schedule(call, guestID(g), p.acceptAI === true)
      return { ticket: g.ticket }
    }
    if (['guest', 'guestMedia', 'leave', 'human'].includes(act)) {
      const g = guests.get(p.ticket),
        c = g && calls.get(g.call)
      if (!c) return { ended: true }
      g.seen = now()
      if (act === 'human') {
        check(g.primary)
        planned.delete(c.id)
        if (c.owner === 'vapi') await releaseAI(c)
        return {}
      }
      if (act === 'leave') {
        guests.delete(g.ticket)
        if (c.owner === 'vapi' && g.primary) finish(c, 'Caller left AI')
        else if (!c.owner && !people(c).length && g.primary && (!c.transfers || c.aiName)) finish(c, 'Missed')
        else if (g.allowed) await media.kick(c.room, guestID(g)).catch(() => {})
        return { ended: true }
      }
      const ready = !!c.owner && g.allowed && !c.moving
      if (act === 'guestMedia') {
        check(ready)
        return media.grant(c.room, guestID(g), g.name)
      }
      return {
        ready,
        ai: c.ai || null,
        overflow: planned.has(c.id),
        hold: c.hold,
        team: queues.get(c.queue).name,
        agent: c.agent,
        position: waiting(c.queue).findIndex((v) => v.id === c.id) + 1,
      }
    }
    const a = auth(session)
    if (act === 'desk') return dashboard(a, p.revision)
    if (act === 'logout') {
      check(!active(a), 'End or transfer your current call first.', 409)
      sessions.delete(session)
      seen.delete(a.id)
      return {}
    }
    if (act === 'profile') {
      save('agents', { ...a, name: required(p.name, 60) })
      return {}
    }
    if (act === 'status') {
      if (p.queue) {
        check(allowed(a, p.queue) && queues.has(p.queue))
        const paused = new Set(a.paused)
        p.paused ? paused.add(p.queue) : paused.delete(p.queue)
        save('agents', { ...a, paused: [...paused] })
      } else save('agents', { ...a, away: !!p.away })
      return {}
    }
    if (act === 'checkProvider') {
      check(a.admin)
      if (p.provider === 'trunks') {
        const n = domestic(p.phone, p.country)
        check(
          n && media.checkTrunks && (media.inbound || media.outbound),
          'Configure both LiveKit trunks and enter a number first.',
          400,
        )
        try {
          return await media.checkTrunks(n)
        } catch {
          check(false, 'Could not read LiveKit SIP settings.', 502)
        }
      }
      if (p.provider === 'telnyx') {
        const n = domestic(p.phone, p.country)
        check(n && providers.telnyx, 'Configure the Telnyx API key and enter a local number first.', 400)
        try {
          return await providers.number(n)
        } catch {
          check(false, 'Telnyx could not verify this number. Check your server API key.', 502)
        }
      }
      check(p.provider === 'vapi' && providers.vapi, 'Set the Vapi private key on the server first.', 400)
      try {
        return await providers.assistant(p.assistantId)
      } catch {
        check(false, 'Vapi could not verify this assistant. Check the ID and server key.', 502)
      }
    }
    if (act === 'routing') {
      check(a.admin)
      const q = queues.get(p.id)
      check(q, 'Queue not found.', 404)
      const routing = validRoute(p, queues, check)
      const phone = clean(p.phone) ? domestic(p.phone, routing.country) : ''
      check(phone !== null, 'The local number must match this queue’s country.', 400)
      check(
        !phone || !all(queues).some((other) => other.id !== q.id && other.phone === phone),
        'This number belongs to another queue.',
        409,
      )
      check(
        !all(calls).some(
          (c) => c.queue === q.id && (q.phone !== phone || routing.country !== defaults(q).country),
        ),
        'Finish calls in this queue before changing phone service.',
        409,
      )
      save('queues', { ...q, country: routing.country, phone, routing })
      // Do not change a caller's consent or assistant mid-call.
      for (const c of all(calls)) if (c.queue === q.id) planned.delete(c.id)
      return { phone }
    }
    if (act === 'queue') {
      check(a.admin)
      const q = queues.get(p.id)
      check(!p.id || q, 'Unknown queue.', 404)
      const name = required(p.name, 38),
        phone = clean(p.phone) ? number(p.phone) : ''
      check(
        !all(queues).some(
          (v) =>
            v.id !== p.id && (v.name.toLowerCase() === name.toLowerCase() || (phone && v.phone === phone)),
        ),
        'Queue names and phone numbers must be unique.',
        409,
      )
      const country = q?.routing?.country || marketOf(phone) || q?.country || 'US'
      check(
        !phone || domestic(phone, country),
        'Enter a local number for this market. Change markets in Call routing.',
        400,
      )
      check(
        !q || q.phone === phone || !all(calls).some((c) => c.queue === q.id),
        'Finish current calls before changing this number.',
        409,
      )
      return save('queues', {
        country,
        routing: q?.routing,
        id: q?.id || id(),
        name,
        phone,
        link: q && !p.rotate ? q.link : key(),
        color: q?.color ?? queues.size % 6,
      })
    }
    if (act === 'agent' || act === 'removeAgent') {
      check(a.admin && p.id !== 'owner')
      const b = agents.get(p.id)
      check(!p.id || b, 'Unknown agent.', 404)
      check(!b || !active(b), 'Wait for this agent to finish their call.', 409)
      if (act === 'removeAgent' || p.rotate)
        for (const [k, s] of sessions) if (s.agent === p.id) sessions.delete(k)
      if (act === 'removeAgent') {
        check(b)
        remove('agents', p.id)
        return {}
      }
      const qs = all(queues)
        .filter((q) => p.queues?.includes(q.id))
        .map((q) => q.id)
      check(qs.length, 'Assign at least one queue.', 400)
      const secret = !b || p.rotate ? key() : undefined
      save('agents', {
        id: b?.id || id(),
        name: required(p.name, 60),
        queues: qs,
        admin: false,
        paused: b?.paused || [],
        away: b?.away || false,
        hash: secret ? hash(secret) : b.hash,
      })
      return { secret }
    }
    if (act === 'contact' || act === 'removeContact') {
      const prev = contacts.get(p.id)
      check(!p.id || (prev && allowed(a, prev.queue)))
      if (act === 'removeContact') {
        check(prev)
        remove('contacts', prev.id)
        return {}
      }
      check(queues.has(p.queue) && allowed(a, p.queue))
      return save('contacts', {
        id: prev?.id || id(),
        name: required(p.name, 64),
        queue: p.queue,
        phone:
          domestic(p.phone, defaults(queues.get(p.queue)).country) ||
          check(false, 'Use a domestic number for this team.', 400),
        company: clean(p.company, 70),
      })
    }
    if (act === 'wrap') {
      const r = db.prepare('SELECT content FROM history WHERE id=?').get(p.id)
      check(r, 'Call not found.', 404)
      const h = JSON.parse(r.content)
      check(allowed(a, h.queue) && (h.owner === a.id || a.admin))
      h.notes = clean(p.notes, 5000)
      h.outcome = required(p.outcome, 45)
      db.prepare('UPDATE history SET content=? WHERE id=?').run(JSON.stringify(h), h.id)
      historyRevision = id()
      return {}
    }
    const validateDial = (queue) => {
      check(media.outbound, 'Connect a phone carrier first.', 409)
      const q = queues.get(queue)
      check(q?.phone, 'Assign a local caller ID to this team in Call routing.', 409)
      const { country } = defaults(q)
      check(domestic(q.phone, country), 'The queue needs a matching local caller ID.', 409)
      const n = domestic(p.phone, country)
      check(n, 'This number is outside the permitted calling regions or is invalid.', 400)
      check(
        media.prefixes.some((prefix) => n.startsWith(prefix)),
        'This destination is outside the permitted calling regions.',
        403,
      )
      return n
    }
    if (act === 'start') {
      check(!active(a), 'You already have an active call.', 409)
      check(allowed(a, p.queue))
      const phone = p.phone ? validateDial(p.queue) : ''
      const label = phone
        ? all(contacts).find((b) => b.queue === p.queue && b.phone === phone)?.name || phone
        : required(p.title, 70)
      const c = create(p.queue, label, phone ? 'Outbound' : 'Conference', a, phone)
      return { id: c.id }
    }
    const c = calls.get(p.id)
    if (act === 'takeover') {
      check(c && allowed(a, c.queue))
      check(available(a, c.queue), 'Set yourself available for this queue first.', 409)
      await releaseAI(c, a)
      return { id: c.id }
    }
    if (act === 'answer') {
      check(c && !c.owner && !c.moving, 'Another agent answered or the caller left.', 409)
      check(available(a, c.queue), 'Set yourself available for this queue first.', 403)
      planned.delete(c.id)
      c.wait += now() - c.since
      c.owner = a.id
      c.started ??= now()
      c.agent = a.name
      save('calls', c)
      return { id: c.id }
    }
    own(a, c)
    if (act === 'media') return media.grant(c.room, agentID(a, c), a.name, true)
    if (act === 'notes') {
      c.notes = String(p.notes || '').slice(0, 5000)
      save('calls', c)
      return {}
    }
    if (act === 'hold') {
      c.hold = !!p.hold
      save('calls', c)
      return {}
    }
    if (act === 'admit') {
      const guest = people(c).find((g) => g.id === p.guest && !g.allowed)
      check(guest, 'Guest has left.', 404)
      if (p.allow) guest.allowed = true
      else guests.delete(guest.ticket)
      return {}
    }
    if (act === 'kick') {
      check(typeof p.identity === 'string' && p.identity !== agentID(a, c))
      const guest = people(c).find((g) => guestID(g) === p.identity)
      if (guest) guests.delete(guest.ticket)
      await media.kick(c.room, p.identity)
      return {}
    }
    if (act === 'dial') {
      const phone = validateDial(c.queue)
      check(!dialing.has(c.id) && !c.hold, 'Resume the call and finish any pending dial first.', 409)
      dialing.add(c.id)
      try {
        const members = await media.members(c.room)
        own(a, c)
        check(
          calls.has(c.id) && members.some((m) => m.identity === agentID(a, c)),
          'Connect your audio first.',
          409,
        )
        const result = await media.dial(c.room, phone, queues.get(c.queue).phone)
        if (!calls.has(c.id)) await closeRoom(c.room)
        return { answered: !!result }
      } catch (e) {
        if (!calls.has(c.id)) await closeRoom(c.room)
        check(false, 'Call did not connect. Check the number and phone service.', 502)
      } finally {
        dialing.delete(c.id)
      }
    }
    if (act === 'transfer') {
      check(queues.has(p.queue) && p.queue !== c.queue, 'Choose a different queue.', 400)
      check(!dialing.has(c.id), 'Wait for dialing to finish.', 409)
      c.moving = true
      try {
        const m = await media.members(c.room)
        check(
          m.some((v) => v.identity !== agentID(a, c)),
          'You need a caller to transfer.',
          409,
        )
        await media.kick(c.room, agentID(a, c))
        check(calls.has(c.id), 'The call ended.', 409)
        for (const g of people(c)) if (!g.allowed) guests.delete(g.ticket)
        Object.assign(c, {
          owner: null,
          agent: '',
          hold: false,
          queue: p.queue,
          since: now(),
          invite: key(),
          transfers: c.transfers + 1,
        })
      } finally {
        c.moving = false
      }
      save('calls', c)
      return {}
    }
    if (act === 'end') {
      finish(c)
      return {}
    }
    check(false, 'Unknown action.', 400)
  }
  let syncing = false
  async function sync() {
    if (syncing) return
    syncing = true
    try {
      for (const [k, s] of sessions) if (s.expires < now()) sessions.delete(k)
      for (const g of all(guests)) {
        const c = calls.get(g.call)
        if (g.seen < now() - 45000 && (!g.allowed || !c?.owner)) {
          guests.delete(g.ticket)
          if (g.primary && c && !c.owner && !people(c).length && (!c.transfers || c.aiName))
            finish(c, 'Missed')
        }
      }
      for (const room of cleanup) void closeRoom(room)
      for (const c of all(calls)) {
        if (planned.get(c.id)?.at <= now()) runAI(c)
        if (c.owner === 'vapi') continue
        if (!c.owner && now() - c.since > 1800000) finish(c, 'Timed out')
        else if (c.owner && !c.moving && now() - Math.max(c.started, seen.get(c.owner) || 0) > 120000)
          finish(c, 'Disconnected')
      }
      if (!media.inbound && !all(calls).some((c) => !c.owner && c.transfers)) return
      const rooms = await media.list()
      const live = new Set(rooms.filter((r) => r.numParticipants !== 0).map((r) => r.name))
      if (media.inbound)
        await Promise.all(
          rooms
            .filter(
              (r) =>
                r.name.startsWith('sb-in-') &&
                !cleanup.has(r.name) &&
                !all(calls).some((c) => c.room === r.name),
            )
            .map(async (r) => {
              const m = await media.members(r.name)
              const sip = m.find((v) => v.attributes?.['sip.trunkID'] === media.inbound)
              if (!sip) return
              const phone = clean(sip.attributes['sip.phoneNumber'], 40)
              const q = all(queues).find((q) => q.phone && q.phone === sip.attributes['sip.trunkPhoneNumber'])
              if (!q) {
                cleanup.add(r.name)
                await closeRoom(r.name)
                return
              }
              const caller = all(contacts).find((v) => v.queue === q.id && v.phone === phone)
              const incoming = create(
                q.id,
                caller?.name || phone || 'Private number',
                'Phone',
                null,
                phone,
                r.name,
              )
              schedule(incoming, sip.identity, true)
            }),
        )
      for (const c of all(calls)) {
        if (c.moving || c.owner || people(c).some((g) => g.allowed)) continue
        if (!live.has(c.room)) {
          if (!absent.has(c.id)) absent.set(c.id, now())
          if (now() - absent.get(c.id) > 3200) {
            finish(c, 'Missed')
            absent.delete(c.id)
          }
        } else absent.delete(c.id)
      }
    } finally {
      syncing = false
    }
  }
  return {
    request,
    login,
    loggedIn: (token) => {
      try {
        return !!auth(token)
      } catch {
        return false
      }
    },
    sync,
    close: () => {
      for (const job of jobs.values()) job.controller.abort()
      db.close()
    },
  }
}
