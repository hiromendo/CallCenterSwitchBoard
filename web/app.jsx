import { Routing } from './Routing'
import { Workflow } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { useEffect, useState, useRef } from 'react'
import {
  PhoneIncoming,
  PhoneCall,
  Phone,
  ContactRound,
  History,
  Settings,
  Users,
  Menu,
  Headphones,
  ChevronDown,
  X,
  AudioLines,
  Link2,
  ChartNoAxesCombined,
  Layers3,
  ArrowRight,
  CircleHelp,
  Mic,
  Radio,
  Check,
  Lock,
  Monitor,
  Globe,
  Ellipsis,
  Plus,
  ChevronRight,
  ListFilter,
  ArrowUpRight,
  UserRoundPlus,
  Inbox,
} from 'lucide-react'
import { Logo, Clock, QIcon, initials, Wave, Orb, api, chime } from './common'
import { preflight } from './audio'
import { Client, Live, Dialer } from './Calls'
import { FormDialog, Manage, Blank } from './Manage'
import './app.css'
function Login({ login, local }) {
  const [key, set] = useState(''),
    [error, report] = useState('')
  const submit = (onMac) => login({ key, local: onMac }).catch((e) => report(e.message))
  return (
    <div className="guest">
      <Logo />
      <section className="card guestbox">
        <form
          className="stack guestbody"
          onSubmit={(e) => {
            e.preventDefault()
            submit(false)
          }}
        >
          <h1>Agent sign in</h1>
          <p>Use the access key from your administrator.</p>
          <label>
            Access key
            <input
              type="password"
              value={key}
              autoComplete="current-password"
              required
              onChange={(e) => set(e.target.value)}
            />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="primary">
            Sign in <ArrowRight />
          </button>
          {local && (
            <button type="button" className="outline" onClick={() => submit(true)}>
              Open local administrator desk
            </button>
          )}
        </form>
      </section>
    </div>
  )
}
function Side({ d, page, go, menu, close }) {
  const nav = (label, Icon) => (
    <button key={label} className={label === page ? 'selected' : ''} onClick={() => go(label)}>
      <Icon />
      {label}
    </button>
  )
  return (
    <>
      {menu && <button className="overlay" aria-label="Dismiss navigation" onClick={close} />}
      <aside className={menu ? 'open' : ''}>
        <Logo />
        <nav>
          <small>Workspace</small>
          {nav('Call desk', Headphones)}
          {nav('Call history', History)}
          {nav('Contacts', ContactRound)}
          {nav('Reports', ChartNoAxesCombined)}
          <small>Management</small>
          {nav('Team queues', Layers3)}
          {d.me.admin && nav('Call routing', Workflow)}
          {d.me.admin && nav('Agents', Users)}
          {nav('Settings', Settings)}
        </nav>
        <div className="sidebottom">
          <button className="mode" onClick={() => go('Settings')}>
            {d.local ? <Monitor /> : <Globe />}
            {d.local ? 'Local workspace' : d.workspace}
            <CircleHelp />
          </button>
          <button className="profile" onClick={() => go('Settings')}>
            <span className="avatar">{initials(d.me.name)}</span>
            <div className="grow">
              {d.me.name}
              <small>{d.me.admin ? 'Administrator' : 'Agent'}</small>
            </div>
            <Ellipsis />
          </button>
        </div>
      </aside>
    </>
  )
}
function Queues({ d, filter, apply, go, show }) {
  return (
    <div className="teams">
      <div className="row spread">
        <h2>Team queues</h2>
        <button className="text" onClick={() => go('Team queues')}>
          Manage queues <ArrowRight />
        </button>
      </div>
      <div className="queuecards">
        {d.queues.map((q) => {
          const calls = d.calls.filter((c) => c.queue === q.id),
            n = calls.filter((c) => !c.owner).length
          return (
            <div className={'card qcard ' + (filter === q.id ? 'chosen' : '')} key={q.id}>
              <button
                className="qselect"
                onClick={() => apply(filter === q.id ? '' : q.id)}
                aria-pressed={filter === q.id}
              >
                <QIcon q={q} />
                <div>
                  <b>
                    {q.name}
                    {d.me.paused.includes(q.id) ? ' · Paused' : ''}
                  </b>
                  <small>
                    <strong>{n}</strong> waiting <em /> <strong>{calls.length - n}</strong> active
                    {q.routing?.mode &&
                      q.routing.mode !== 'human' &&
                      d.integrations?.vapi &&
                      q.routing.assistantId && <span className="aiflag">AI</span>}
                  </small>
                </div>
              </button>
              <button
                className="icon"
                title={'Share ' + q.name + ' queue link'}
                aria-label={'Share ' + q.name + ' queue link'}
                onClick={() => show('share', { queue: q.id })}
              >
                <Link2 />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
function Waiting({ d, filter, apply, show, answer }) {
  const [tab, change] = useState(false)
  const calls = d.calls.filter((c) => !filter || c.queue === filter).sort((a, b) => a.since - b.since)
  const list = calls.filter((c) => !!c.owner === tab)
  const team = (id) => d.queues.find((q) => q.id === id)
  return (
    <section className="card waiting">
      <div className="row spread tabs">
        <div className="row">
          {[false, true].map((v) => (
            <button className={v === tab ? 'active' : ''} key={String(v)} onClick={() => change(v)}>
              {v ? 'Active' : 'Waiting'}{' '}
              <span className="count">{calls.filter((c) => !!c.owner === v).length}</span>
            </button>
          ))}
        </div>
        <label className="filter">
          <ListFilter />
          <select value={filter} aria-label="Filter calls" onChange={(e) => apply(e.target.value)}>
            <option value="">All queues</option>
            {d.queues.map((q) => (
              <option key={q.id} value={q.id}>
                {q.name}
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
      </div>
      {list.length ? (
        list.map((c) => (
          <div className="line padded" key={c.id}>
            <span className="avatar">{initials(c.title)}</span>
            <div className="grow">
              <b>{c.title}</b>
              <small>
                {team(c.queue).name} · {c.type} {c.transfers ? '· Transfer' : ''}
                {c.ai && (
                  <span className="aiflag">{c.ai === 'connecting' ? 'Connecting to AI' : c.agent}</span>
                )}
                {c.handoff && <span className="handoff">{c.handoff}</span>}
              </small>
            </div>
            <Clock since={c.owner ? c.started : c.since} />
            {c.ai ? (
              <button
                className="outline compact"
                disabled={c.moving || d.me.away || d.me.paused.includes(c.queue)}
                onClick={() => answer(c)}
              >
                Take over
              </button>
            ) : c.owner ? (
              <small>{c.agent}</small>
            ) : d.me.away || d.me.paused.includes(c.queue) ? (
              <small>Paused</small>
            ) : (
              <button className="primary compact" onClick={() => answer(c)}>
                <Phone />
                Answer
              </button>
            )}
          </div>
        ))
      ) : (
        <Blank
          Icon={tab ? Headphones : PhoneIncoming}
          title={tab ? 'No active calls' : 'No calls waiting'}
          hint={
            tab
              ? 'Answered calls and conferences will appear here.'
              : 'Incoming phone and browser calls will appear here.'
          }
        >
          {!tab && (
            <button className="text" onClick={() => show('share', { queue: filter || d.queues[0].id })}>
              <Link2 />
              Share queue link
            </button>
          )}
        </Blank>
      )}
    </section>
  )
}
function Desk() {
  const [d, set] = useState(),
    [auth, sign] = useState(),
    [page, open] = useState('Call desk'),
    [menu, slide] = useState(false),
    [modal, dialog] = useState(),
    [filter, apply] = useState(''),
    [from, choose] = useState(''),
    [value, digits] = useState(''),
    [error, report] = useState(''),
    [offline, down] = useState(false),
    [status, pop] = useState(false)
  const latest = useRef(),
    autoDial = useRef(),
    seq = useRef(0),
    called = useRef(new Set()),
    seen = useRef(false)
  const go = (p) => {
    open(p)
    slide(false)
    pop(false)
    window.scrollTo(0, 0)
  }
  const show = (kind, item) => dialog({ kind, item })
  const close = () => dialog(null)
  const team = d?.queues.find((q) => q.id === from) || d?.queues[0]
  const queue = team?.id
  async function refresh() {
    const current = ++seq.current
    try {
      const data = await api('desk', { revision: latest.current })
      if (current !== seq.current) return
      latest.current = data.revision
      down(false)
      set((prev) => ({ ...data, history: data.history ?? prev?.history ?? [] }))
      const calls = data.calls.filter((c) => !c.owner && !data.me.paused.includes(c.queue) && !data.me.away)
      if (seen.current && calls.some((c) => !called.current.has(c.id)) && !data.mine) chime()
      called.current = new Set(calls.map((c) => c.id))
      seen.current = true
      document.title = (calls.length ? '(' + calls.length + ') ' : '') + 'Switchboard · Call desk'
    } catch (e) {
      if (e.status === 401) {
        sign(await api('session'))
        latest.current = null
        set(null)
      } else down(true)
    }
  }
  async function login(params) {
    await api('login', params)
    history.replaceState(null, '', '/')
    sign(null)
    await refresh()
  }
  useEffect(() => {
    async function boot() {
      try {
        const s = await api('session')
        if (location.pathname === '/login') {
          sign(s)
          return
        }
        if (!s.authenticated) {
          if (s.local) {
            await login({ local: true })
            return
          }
          sign(s)
          return
        }
        await refresh()
      } catch {
        down(true)
      }
    }
    boot()
  }, [])
  useEffect(() => {
    if (!d) return
    const t = setInterval(refresh, 1550)
    return () => clearInterval(t)
  }, [!!d])
  useEffect(() => {
    if (error) {
      const t = setTimeout(() => report(''), 5500)
      return () => clearTimeout(t)
    }
  }, [error])
  useEffect(() => {
    if (d?.mine) go('Call desk')
  }, [d?.mine])
  async function run(fn, rethrow = false) {
    try {
      await fn()
      await refresh()
    } catch (e) {
      if (rethrow) throw e
      report(e.message)
      await refresh()
    }
  }
  async function start(queue, phone, title) {
    await preflight()
    const { id } = await api('start', { queue, phone, title })
    if (phone) autoDial.current = { id, phone }
    go('Call desk')
    await refresh()
  }
  function call(n, q = queue) {
    if (!d.outbound) {
      show('phone')
      return
    }
    n = n.replace(/[ ().-]/g, '')
    const country = d.queues.find((v) => v.id === q)?.country
    if (!n.startsWith('+'))
      n =
        country === 'US' && /^1\d{10}$/.test(n)
          ? '+' + n
          : ({ US: '+1', GT: '+502', MX: '+52' }[country] || '') + n
    if (!/^\+[1-9]\d{7,14}$/.test(n)) {
      report('Enter a phone number with its country code.')
      return
    }
    show('confirm', { phone: n, queue: q })
  }
  if (!d)
    return auth ? (
      <Login login={login} local={auth.local} />
    ) : (
      <div className="guest">
        <Logo />
        {offline && (
          <button className="outline" onClick={() => location.reload()}>
            Reconnect
          </button>
        )}
      </div>
    )
  const c = d.calls.find((c) => c.id === d.mine)
  const current = page === 'Call desk'
  const answer = (c) =>
    run(async () => {
      await preflight()
      await api(c.ai ? 'takeover' : 'answer', { id: c.id })
    })
  function select(v) {
    apply(v)
    if (v) choose(v)
  }
  return (
    <div className="app">
      <Side {...{ d, page, go, menu }} close={() => slide(false)} />
      <main>
        <header>
          <div className="row">
            <button className="icon menu" aria-label="Open menu" onClick={() => slide(true)}>
              <Menu />
            </button>
            <h1>{page}</h1>
          </div>
          <div className="row headbuttons">
            <button className="outline audio" aria-label="Audio settings" onClick={() => show('audio')}>
              <AudioLines />
              <span>Audio settings</span>
            </button>
            <div className="statusbox">
              <button className={'status ' + (d.me.away ? 'away' : '')} onClick={() => pop(!status)}>
                <i />
                {c ? 'In call' : d.me.away ? 'Away' : 'Available'}
                <ChevronDown />
              </button>
              {status && (
                <>
                  <button className="clickout" aria-label="Dismiss" onClick={() => pop(false)} />
                  <div className="popover card">
                    {['Available', 'Away'].map((s, i) => (
                      <button
                        key={s}
                        onClick={() => {
                          pop(false)
                          run(() => api('status', { away: !!i }))
                        }}
                      >
                        {s}
                        {!!i === d.me.away && <Check />}
                      </button>
                    ))}
                    <small>Away pauses call alerts in all queues.</small>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>
        <div className="content">
          {offline && <div className="notice">Connection interrupted. Reconnecting…</div>}
          {c && (
            <div hidden={!current}>
              <Live
                key={c.id}
                {...{ c, d, run, show, autoDial, refresh }}
                end={(item) => show('finish', item)}
              />
            </div>
          )}
          {!current && c && (
            <button className="primary return" onClick={() => go('Call desk')}>
              <Phone />
              Return to {c.title} <Clock since={c.started} />
            </button>
          )}
          {current && !c && (
            <>
              <Queues {...{ d, filter, go, show }} apply={select} />
              <div className="deskgrid">
                <div className="deskleft">
                  <section className="hero">
                    <Wave />
                    <Orb />
                    <div className="herotext">
                      <h2>Conference call</h2>
                      <p>Bring clients together by link or phone.</p>
                      <button onClick={() => show('conference')}>
                        <Plus />
                        Start conference
                      </button>
                    </div>
                  </section>
                  <Waiting {...{ d, filter, show, answer }} apply={select} />
                </div>
                <Dialer
                  {...{ d, queue, choose, show, value, call }}
                  setValue={digits}
                  openContacts={() => go('Contacts')}
                />
              </div>
            </>
          )}
          {page === 'Call routing' && d.me.admin && <Routing {...{ d, run }} />}
          {!current && page !== 'Call routing' && (
            <Manage
              key={page}
              {...{ d, page, show, run }}
              dial={(contact) => {
                if (c) {
                  go('Call desk')
                  report('Use Invite to add a participant to your call.')
                  return
                }
                choose(contact.queue)
                digits(contact.phone)
                go('Call desk')
                call(contact.phone, contact.queue)
              }}
            />
          )}
        </div>
      </main>
      {modal && <FormDialog key={modal.kind} {...{ modal, d, close, run, show, queue, choose, start }} />}
      {error && (
        <button className="toast" role="alert" onClick={() => report('')}>
          {error}
          <X />
        </button>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')).render(location.pathname === '/join' ? <Client /> : <Desk />)
