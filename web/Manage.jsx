import { useState } from 'react'
import {
  Plus,
  Pencil,
  Mic,
  Copy,
  Trash2,
  Phone,
  Link2,
  History,
  ArrowUpRight,
  Download,
  Users,
  ContactRound,
  AudioLines,
  ArrowRight,
  Search,
  Check,
  ShieldCheck,
  Headphones,
  CircleAlert,
  PhoneIncoming,
  Globe,
  ExternalLink,
  ChevronRight,
} from 'lucide-react'
import { api, initials, QIcon, QueueSelect, Modal, Share, AudioSettings, elapsed } from './common'
export function Blank({ Icon, title, hint, children }) {
  return (
    <div className="empty">
      <div className="emptyicon">
        <Icon size={28} strokeWidth={1.7} />
      </div>
      <h3>{title}</h3>
      <p>{hint}</p>
      {children}
    </div>
  )
}
function Text({ label, value, set, max = 64, ...props }) {
  return (
    <label>
      {label}
      <input value={value} maxLength={max} onChange={(e) => set(e.target.value)} {...props} />
    </label>
  )
}
function PhoneHelp({ d }) {
  return (
    <div className="stack">
      <div className="notice">
        <Phone />
        {d.outbound ? 'Outbound dialing configured' : 'Phone service is not connected'}
      </div>
      <p>Use Telnyx SIP Trunking for domestic calls. Browser calls work without a carrier.</p>
      <ol>
        <li>Deploy Switchboard with HTTPS and a LiveKit SIP server.</li>
        <li>
          Connect your Telnyx FQDN connection and set the LiveKit trunk IDs and allowed calling prefixes.
        </li>
        <li>
          Choose a country, local caller ID and agent policy under <b>Call routing</b>.
        </li>
      </ol>
      <p>
        See the deployment guide in the project for setup commands. Never enter carrier credentials in the
        dial pad.
      </p>
      <a
        className="outline btn"
        href="https://docs.livekit.io/telephony/start/providers/telnyx/"
        target="_blank"
        rel="noreferrer"
      >
        Telnyx setup guide <ExternalLink />
      </a>
    </div>
  )
}
export function FormDialog({ modal, d, close, run, show, queue, choose, start }) {
  const { kind, item = {} } = modal
  const [name, set] = useState(item.name || ''),
    [phone, number] = useState(item.phone || ''),
    [company, org] = useState(item.company || ''),
    [team, select] = useState(item.queue || queue)
  const [assigned, assign] = useState(item.queues || []),
    [notes, write] = useState(item.notes || ''),
    [outcome, pick] = useState(item.outcome || 'Completed'),
    [rotate, swap] = useState(false)
  const [err, error] = useState(''),
    [busy, wait] = useState(false),
    [copied, copy] = useState(false)
  const q = d.queues.find((x) => x.id === team) || d.queues[0]
  const labels = { contact: 'contact', agent: 'agent', queue: 'queue' }
  const titles = {
    share: 'Share queue link',
    audio: 'Audio settings',
    phone: 'Phone service',
    key: 'Agent access key',
    wrap: 'Call details',
    finish: 'Wrap up call',
    profile: 'Edit profile',
    conference: 'New conference',
    confirm: 'Place phone call?',
    removeContact: 'Delete contact?',
    removeAgent: 'Revoke agent access?',
  }
  const editable = d.me.admin || item.owner === d.me.id
  async function submit(e) {
    e.preventDefault()
    wait(true)
    error('')
    try {
      if (kind === 'conference' || kind === 'confirm') {
        await start(team, kind === 'confirm' ? phone : '', name.trim() || 'Client conference')
        choose(team)
        close()
      } else {
        await run(async () => {
          const r = await api(kind === 'finish' ? 'wrap' : kind, {
            id: item.id,
            name,
            phone,
            company,
            queue: team,
            queues: assigned,
            notes,
            outcome,
            rotate,
          })
          if (r.secret) show('key', r)
          else close()
        }, true)
      }
    } catch (e) {
      error(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title={titles[kind] || (item.id ? 'Edit ' : 'New ') + labels[kind]} close={close}>
      {kind === 'share' ? (
        <>
          <QueueSelect d={d} value={q.id} change={select} />
          <Share queue local={d.local} link={q.link} />
        </>
      ) : kind === 'audio' ? (
        <AudioSettings />
      ) : kind === 'phone' ? (
        <PhoneHelp d={d} />
      ) : kind === 'key' ? (
        <div className="stack">
          <p>
            Share this key privately with the agent. It is shown only once. They can sign in at{' '}
            <b>{location.origin}/login</b>.
          </p>
          <input aria-label="Access key" readOnly onFocus={(e) => e.target.select()} value={item.secret} />
          <button
            className="primary"
            onClick={async () => {
              await navigator.clipboard.writeText(item.secret)
              copy(true)
            }}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? 'Copied' : 'Copy key'}
          </button>
        </div>
      ) : (
        <form className="stack" onSubmit={submit}>
          {['contact', 'agent', 'queue', 'profile'].includes(kind) && (
            <Text
              label={kind === 'queue' ? 'Queue name' : 'Full name'}
              required
              value={name}
              set={set}
              max={kind === 'queue' ? 38 : 60}
            />
          )}
          {['contact', 'queue'].includes(kind) && (
            <Text
              label={kind === 'queue' ? 'Inbound phone number (optional)' : 'Phone number'}
              type="tel"
              placeholder="+1 415 555 0123"
              value={phone}
              set={number}
              required={kind === 'contact'}
            />
          )}
          {kind === 'contact' && (
            <>
              <Text label="Company (optional)" value={company} set={org} />
              <QueueSelect d={d} value={team} change={select} />
            </>
          )}
          {kind === 'agent' && (
            <fieldset>
              <legend>Assigned queues</legend>
              {d.queues.map((q) => (
                <label key={q.id} className="check">
                  <input
                    type="checkbox"
                    checked={assigned.includes(q.id)}
                    onChange={(e) =>
                      assign(e.target.checked ? [...assigned, q.id] : assigned.filter((k) => k !== q.id))
                    }
                  />
                  {q.name}
                </label>
              ))}
            </fieldset>
          )}
          {['agent', 'queue'].includes(kind) && item.id && (
            <label className="check">
              <input type="checkbox" checked={rotate} onChange={(e) => swap(e.target.checked)} />
              {kind === 'queue'
                ? 'Replace the current queue link'
                : 'Replace access key and sign out this agent'}
            </label>
          )}
          {kind === 'conference' && (
            <>
              <Text label="Conference name" placeholder="Client conference" max={70} value={name} set={set} />
              <QueueSelect d={d} value={team} change={select} />
              <p>Start with your microphone, then invite guests by link or add them by phone.</p>
            </>
          )}
          {kind === 'confirm' && (
            <>
              <p>
                Call <b>{phone}</b> from {q.name}? This is a real phone call and carrier charges may apply.
              </p>
            </>
          )}
          {kind === 'removeAgent' && <p>{item.name} will be signed out and their key will stop working.</p>}
          {kind === 'removeContact' && (
            <p>
              Delete {item.name} from {q.name}? Their call history will remain.
            </p>
          )}
          {['wrap', 'finish'].includes(kind) && (
            <>
              <div>
                <h3>{item.title}</h3>
                <p>
                  {q.name} · {item.type} · {item.agent || 'Unanswered'}
                </p>
                {item.aiName && (
                  <small>
                    {item.aiName} · AI {item.handoff ? '· ' + item.handoff : ''}
                  </small>
                )}
              </div>
              <label>
                Outcome
                <select value={outcome} disabled={!editable} onChange={(e) => pick(e.target.value)}>
                  {[
                    ...new Set(
                      [
                        'Completed',
                        'Resolved',
                        'Follow up',
                        'Call back',
                        'No answer',
                        'Wrong number',
                        'No follow-up',
                        outcome,
                        item.outcome,
                      ].filter(Boolean),
                    ),
                  ].map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
              <label>
                Notes
                <textarea
                  rows="5"
                  maxLength={5000}
                  value={notes}
                  readOnly={!editable}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
            </>
          )}
          {err && <div className="error">{err}</div>}
          <div className="actions">
            <button type="button" className="outline" onClick={close}>
              {kind === 'finish' ? 'Skip' : 'Close'}
            </button>
            {(kind !== 'wrap' || editable) && (
              <button disabled={busy} className={kind.startsWith('remove') ? 'red' : 'primary'}>
                {busy
                  ? 'Please wait…'
                  : kind === 'conference'
                    ? 'Start conference'
                    : kind === 'confirm'
                      ? 'Call now'
                      : kind === 'removeContact'
                        ? 'Delete contact'
                        : kind === 'removeAgent'
                          ? 'Revoke access'
                          : kind === 'agent' && !item.id
                            ? 'Create agent'
                            : kind === 'finish'
                              ? 'Save outcome'
                              : 'Save'}
              </button>
            )}
          </div>
        </form>
      )}
    </Modal>
  )
}
export function exportCalls(rows, team) {
  const fields = [
    'Call',
    'Phone',
    'Queue',
    'Channel',
    'Agent',
    'Started',
    'Wait (s)',
    'Duration (s)',
    'Outcome',
    'Notes',
  ]
  const values = rows.map((c) => [
    c.title,
    c.phone,
    team(c.queue),
    c.type,
    c.agent,
    new Date(c.created).toISOString(),
    Math.floor(c.wait / 1000),
    Math.floor((c.ended - c.created - c.wait) / 1000),
    c.outcome,
    c.notes,
  ])
  const csv = [fields, ...values]
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            String(v ?? '')
              .replace(/^[\s]*[=+@-]/, (s) => "'" + s)
              .replaceAll('"', '""') +
            '"',
        )
        .join(','),
    )
    .join('\r\n')
  const el = document.createElement('a')
  el.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  el.download = 'switchboard-calls.csv'
  el.click()
  setTimeout(() => URL.revokeObjectURL(el.href), 3000)
}
export function Manage({ d, page, show, run, dial }) {
  const [query, search] = useState(''),
    [filter, choose] = useState(''),
    [period, time] = useState('7')
  const team = (id) => d.queues.find((v) => v.id === id)?.name || 'Unknown'
  const match = (c) =>
    (!filter || c.queue === filter) &&
    [c.title, c.phone, c.agent, c.name, c.company, c.outcome].some((x) =>
      x?.toLowerCase().includes(query.toLowerCase()),
    )
  const rows = d.history.filter(match)
  const contacts = d.contacts.filter(match).sort((a, b) => a.name.localeCompare(b.name))
  const admin = d.me.admin
  const stats = d.history.filter((c) => Date.now() - c.ended < Number(period) * 86400000)
  const statsFor = (q) => stats.filter((c) => !q || q === c.queue)
  const avg = (rows) => elapsed(rows.reduce((n, r) => n + r.wait, 0) / Math.max(1, rows.length))
  const missed = (r) => !r.started
  if (page === 'Settings')
    return (
      <div className="stack">
        <section className="card inset">
          <h2>My account</h2>
          <div className="line">
            <span className="avatar">{initials(d.me.name)}</span>
            <div className="grow">
              <b>{d.me.name}</b>
              <small>{admin ? 'Administrator' : 'Agent'}</small>
            </div>
            <button className="outline" onClick={() => show('profile', d.me)}>
              Edit profile
            </button>
          </div>
        </section>
        <section className="card inset">
          <h2>Calling</h2>
          <div className="line">
            <Mic />
            <div className="grow">
              <b>Audio settings</b>
              <small>Choose a microphone and test your speakers.</small>
            </div>
            <button className="outline" onClick={() => show('audio')}>
              Test audio
            </button>
          </div>
          <div className="line">
            <Globe />
            <div className="grow">
              <b>Browser links</b>
              <small>
                {d.local ? 'Local only. Deploy the app over HTTPS for remote clients.' : location.origin}
              </small>
            </div>
          </div>
          <div className="line">
            <Phone />
            <div className="grow">
              <b>Phone service</b>
              <small>
                Inbound {d.inbound ? 'configured' : 'off'} · Outbound{' '}
                {d.outbound ? 'configured for ' + d.prefixes.join(', ') : 'off'}
              </small>
            </div>
            <button className="outline" onClick={() => show('phone')}>
              Setup guide
            </button>
          </div>
        </section>
        <div>
          <button
            className="outline"
            onClick={() =>
              run(async () => {
                await api('logout')
                location.assign('/login')
              })
            }
          >
            Sign out
          </button>
        </div>
      </div>
    )
  if (page === 'Reports')
    return (
      <div className="stack">
        <div className="row spread">
          <h2>Call activity</h2>
          <select
            className="fit"
            aria-label="Reporting period"
            value={period}
            onChange={(e) => time(e.target.value)}
          >
            <option value="1">Last 24 hours</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
          </select>
        </div>
        <div className="metrics">
          {[
            ['Calls', stats.length],
            ['Handled', stats.filter((r) => r.started).length],
            ['Missed', stats.filter(missed).length],
            ['Avg. queue time', avg(stats.filter((c) => ['Phone', 'Browser'].includes(c.type)))],
          ].map(([label, n]) => (
            <section className="card inset" key={label}>
              <small>{label}</small>
              <h1>{n}</h1>
            </section>
          ))}
        </div>
        <section className="card table">
          <table>
            <thead>
              <tr>
                {['Queue', 'Handled', 'Missed', 'Conferences', 'Avg. queue time'].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.queues.map((q) => {
                const list = statsFor(q.id)
                return (
                  <tr key={q.id}>
                    <td>
                      <div className="row">
                        <QIcon q={q} />
                        {q.name}
                      </div>
                    </td>
                    <td>{list.filter((r) => r.started).length}</td>
                    <td>{list.filter(missed).length}</td>
                    <td>{list.filter((r) => r.type === 'Conference').length}</td>
                    <td>{avg(list.filter((c) => ['Phone', 'Browser'].includes(c.type)))}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
        <small>
          Based on the last 1,000 ended calls. Transfers count toward the final queue. Handled calls include
          outbound attempts and hosted conferences.
        </small>
      </div>
    )
  if (page === 'Team queues' || page === 'Agents') {
    const teams = page === 'Team queues'
    return (
      <section className="card inset">
        <div className="row spread">
          <h2>{teams ? 'Queue access' : 'Team members'}</h2>
          {admin && (
            <button className="primary" onClick={() => show(teams ? 'queue' : 'agent')}>
              <Plus />
              {teams ? 'New queue' : 'New agent'}
            </button>
          )}
        </div>
        <p>
          {teams
            ? 'Share a direct calling link or pause incoming alerts for individual queues.'
            : 'Agents can see contacts and calls only in their assigned queues.'}
        </p>
        {teams
          ? d.queues.map((q) => {
              const paused = d.me.paused.includes(q.id)
              return (
                <div className="line" key={q.id}>
                  <QIcon q={q} />
                  <div className="grow">
                    <b>{q.name}</b>
                    <small>
                      {q.phone || 'Browser link'} · {q.ready} available
                    </small>
                  </div>
                  <button className="outline compact" onClick={() => show('share', { queue: q.id })}>
                    <Link2 />
                    Share
                  </button>
                  <button
                    className={'compact ' + (paused ? 'primary' : 'outline')}
                    onClick={() => run(() => api('status', { queue: q.id, paused: !paused }))}
                  >
                    {paused ? 'Resume' : 'Pause'}
                  </button>
                  {admin && (
                    <button className="icon" aria-label={'Edit ' + q.name} onClick={() => show('queue', q)}>
                      <Pencil />
                    </button>
                  )}
                </div>
              )
            })
          : d.agents.map((a) => (
              <div className="line" key={a.id}>
                <span className="avatar">{initials(a.name)}</span>
                <div className="grow">
                  <b>{a.name}</b>
                  <small>{a.admin ? 'Administrator · All queues' : a.queues.map(team).join(', ')}</small>
                </div>
                <span className="muted">
                  {!a.online ? 'Offline' : a.busy ? 'In call' : a.away ? 'Away' : 'Online'}
                </span>
                {!a.admin && (
                  <>
                    <button className="icon" aria-label={'Edit ' + a.name} onClick={() => show('agent', a)}>
                      <Pencil />
                    </button>
                    <button
                      className="icon danger"
                      aria-label={'Revoke ' + a.name}
                      onClick={() => show('removeAgent', a)}
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
              </div>
            ))}
      </section>
    )
  }
  const directory = page === 'Contacts'
  return (
    <section className="card">
      <div className="toolbar">
        <label className="search">
          <Search />
          <input
            placeholder={directory ? 'Search contacts' : 'Search calls'}
            aria-label="Search"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select
          aria-label="Queue filter"
          className="fit"
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All queues</option>
          {d.queues.map((q) => (
            <option key={q.id} value={q.id}>
              {q.name}
            </option>
          ))}
        </select>
        {directory ? (
          <button className="primary" onClick={() => show('contact', { queue: filter || undefined })}>
            <Plus />
            Add contact
          </button>
        ) : (
          <button className="outline" disabled={!rows.length} onClick={() => exportCalls(rows, team)}>
            <Download />
            Export CSV
          </button>
        )}
      </div>
      {directory ? (
        contacts.length ? (
          contacts.map((c) => (
            <div className="line padded" key={c.id}>
              <span className="avatar">{initials(c.name)}</span>
              <div className="grow">
                <b>{c.name}</b>
                <small>
                  {c.company ? c.company + ' · ' : ''}
                  {team(c.queue)} · {c.phone}
                </small>
              </div>
              <button className="outline compact" onClick={() => dial(c)}>
                <Phone />
                Call
              </button>
              <button className="icon" aria-label={'Edit ' + c.name} onClick={() => show('contact', c)}>
                <Pencil />
              </button>
              <button
                className="icon danger"
                aria-label={'Delete ' + c.name}
                onClick={() => show('removeContact', c)}
              >
                <Trash2 />
              </button>
            </div>
          ))
        ) : (
          <Blank
            Icon={ContactRound}
            title="No contacts found"
            hint="Save a client’s phone number and team here."
          />
        )
      ) : rows.length ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                {['Call', 'Team queue', 'Agent', 'Duration', 'Outcome', ''].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <b>{r.title}</b>
                    <small>
                      {new Date(r.created).toLocaleString()} · {r.type}
                    </small>
                  </td>
                  <td>{team(r.queue)}</td>
                  <td>
                    {r.agent || '—'}
                    {r.aiName && r.handoff && <small>{r.handoff}</small>}
                  </td>
                  <td>{elapsed(r.ended - r.created - r.wait)}</td>
                  <td>{r.outcome}</td>
                  <td>
                    <button className="text" onClick={() => show('wrap', r)}>
                      Details <ChevronRight />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Blank Icon={History} title="No calls found" hint="Completed and missed calls appear here." />
      )}
    </section>
  )
}
