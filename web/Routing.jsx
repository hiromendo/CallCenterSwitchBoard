import { useState } from 'react'
import {
  Headphones,
  Bot,
  PhoneIncoming,
  Clock3,
  Check,
  ArrowUpRight,
  Workflow,
  Globe,
  Phone,
  Settings2,
  AudioLines,
  Info,
} from 'lucide-react'
import { api, QIcon, Modal } from './common'
import { greetingFor } from '../server/greeting.mjs'
import './routing.css'
const markets = {
  US: ['United States', '+1', '415 555 0123'],
  MX: ['Mexico', '+52', '55 1234 5678'],
  GT: ['Guatemala', '+502', '2234 5678'],
}
const modes = [
  ['human', Headphones, 'Human only', 'Your team answers every call.'],
  ['ai', Bot, 'AI first', 'Vapi answers and can hand off.'],
  ['overflow', Clock3, 'Human first', 'AI picks up after a wait.'],
]
function Node({ Icon, label, description, accent }) {
  return (
    <div className={'routeNode ' + (accent || '')}>
      <span>
        <Icon size={19} />
      </span>
      <div>
        <b>{label}</b>
        <small>{description}</small>
      </div>
    </div>
  )
}
function Setup({ close, d }) {
  return (
    <Modal title="Connect services" close={close}>
      {d.local && (
        <div className="notice">
          <Info />
          Local mode saves your rules here for preview. Add credentials only on the deployed server.
        </div>
      )}
      <div>
        <h3>1. Telnyx phone service</h3>
        <p>
          Create an FQDN connection and a domestic voice profile. Assign local numbers, then configure LiveKit
          with the Telnyx template in the deployment guide. The optional API key enables number checks.
        </p>
        <a href="https://portal.telnyx.com/" target="_blank" rel="noreferrer" className="text">
          Telnyx portal <ArrowUpRight />
        </a>
      </div>
      <div>
        <h3>2. Vapi voice assistant</h3>
        <p>
          Add <code>VAPI_PRIVATE_KEY</code> to your server environment. Create an assistant in Vapi, choose
          its voice and transcriber and paste its assistant ID into the AI settings. Add the prompt variables
          listed there.
        </p>
        <a href="https://dashboard.vapi.ai/" target="_blank" rel="noreferrer" className="text">
          Vapi dashboard <ArrowUpRight />
        </a>
      </div>
      <button className="primary" onClick={close}>
        Done
      </button>
    </Modal>
  )
}
export function Routing({ d, run }) {
  const [id, select] = useState(d.queues[0].id),
    [setup, open] = useState(false),
    [dirty, mark] = useState(false)
  const q = d.queues.find((q) => q.id === id) || d.queues[0]
  return (
    <div className="routing stack">
      <div className="row spread pick">
        <div className="row tabsQ" role="group" aria-label="Choose team">
          {d.queues.map((t) => (
            <button
              key={t.id}
              aria-pressed={t.id === q.id}
              onClick={() => {
                if (t.id !== q.id && (!dirty || window.confirm('Discard unsaved changes?'))) {
                  mark(false)
                  select(t.id)
                }
              }}
            >
              <QIcon q={t} />
              {t.name}
            </button>
          ))}
        </div>
        <button className="outline" onClick={() => open(true)}>
          <Settings2 />
          Connect services
        </button>
      </div>
      <Editor key={q.id} {...{ d, q, run, mark, dirty }} />
      {setup && <Setup d={d} close={() => open(false)} />}
    </div>
  )
}
function Editor({ d, q, run, mark, dirty }) {
  const [r, edit] = useState({ ...q.routing, phone: q.phone }),
    [error, report] = useState(''),
    [saved, done] = useState(false),
    [busy, wait] = useState(false)
  const [checks, checked] = useState({}),
    [channel, preview] = useState('browser')
  const update = (next) => {
    edit({ ...r, ...next })
    mark(true)
    done(false)
    report('')
    checked({})
  }
  const set = (field) => (e) => update({ [field]: e.target.value })
  const ai = r.mode !== 'human',
    phone = channel === 'phone'
  const hasAI = ai && (phone ? r.phoneAI : r.browser)
  const ready = !!(d.integrations.vapi && r.assistantId)
  const route = d.queues.find((x) => x.id === r.escalate) || q
  async function verify(provider) {
    checked((c) => ({ ...c, [provider]: 'Checking…' }))
    try {
      const res = await api('checkProvider', {
        provider,
        country: r.country,
        phone: r.phone,
        assistantId: r.assistantId,
      })
      const issues = ['inbound', 'dispatch', 'outbound', 'telnyx'].filter((k) => !res[k])
      const msg =
        provider === 'trunks'
          ? issues.length
            ? 'Check these settings in LiveKit · ' + issues.join(', ')
            : 'Both trunks, routing rule and Telnyx caller ID match.'
          : provider === 'vapi'
            ? res.name +
              (res.template
                ? ' · Prompt variable found'
                : ' · Add the prompt variable in Vapi to use instructions')
            : !res.owned
              ? 'Number not found on this Telnyx account'
              : !res.assigned
                ? 'Number found. Assign a connection.'
                : res.matches === false
                  ? 'Assigned to a different connection'
                  : res.matches
                    ? 'Number and connection match · ' + res.status
                    : 'Number assigned · ' + res.status
      checked((c) => ({ ...c, [provider]: msg }))
    } catch (e) {
      checked((c) => ({ ...c, [provider]: e.message }))
    }
  }
  async function save(e) {
    e.preventDefault()
    report('')
    wait(true)
    try {
      await run(async () => {
        const res = await api('routing', { id: q.id, ...r })
        edit((prev) => ({ ...prev, phone: res.phone }))
      }, true)
      mark(false)
      done(true)
    } catch (e) {
      report(e.message)
    } finally {
      wait(false)
    }
  }
  const service = (name, on, copy) => (
    <div className="row svc">
      <i className={on ? 'ok' : ''} />
      <b>{name}</b>
      <small>{copy}</small>
    </div>
  )
  return (
    <form className="routeGrid" onSubmit={save}>
      <div className="stack">
        <section className="card stack inset">
          <h2>Who answers {q.name} calls?</h2>
          <div className="strategies">
            {modes.map(([v, Icon, name, hint]) => (
              <button
                key={v}
                type="button"
                aria-label={name}
                aria-pressed={r.mode === v}
                onClick={() => update({ mode: v })}
              >
                <div className="row spread">
                  <Icon />
                  <i>{r.mode === v && <Check />}</i>
                </div>
                <b>{name}</b>
                <small>{hint}</small>
              </button>
            ))}
          </div>
          {r.mode === 'overflow' && (
            <label>
              Wait before AI answers · {r.seconds} seconds
              <input
                aria-label="Seconds before AI pickup"
                type="range"
                min={5}
                max={120}
                step={5}
                value={r.seconds}
                onChange={(e) => update({ seconds: +e.target.value })}
              />
            </label>
          )}
          {ai && (
            <div className="stack">
              <div className="row channels">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={r.browser}
                    onChange={(e) => update({ browser: e.target.checked })}
                  />
                  Browser calls with opt-in
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={r.phoneAI}
                    onChange={(e) => update({ phoneAI: e.target.checked })}
                  />
                  Inbound phone calls
                </label>
              </div>
              <label>
                Human handoff queue
                <select value={r.escalate} onChange={set('escalate')}>
                  {d.queues.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                Callers can press 0 or ask for a person in the browser. If AI fails, the call waits for this
                team.
              </small>
            </div>
          )}
        </section>
        <section className="card stack inset">
          <div className="row spread">
            <h2>Local phone service</h2>
            <span className="providerName">
              <Phone />
              Telnyx
            </span>
          </div>
          <div className="twoFields">
            <label>
              Calling country
              <select
                value={r.country}
                onChange={(e) =>
                  update({
                    country: e.target.value,
                    language: e.target.value === 'US' ? 'en' : 'es',
                    phone: '',
                  })
                }
              >
                {Object.entries(markets).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v[0]} ({v[1]})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Local number (optional)
              <input type="tel" value={r.phone} onChange={set('phone')} placeholder={markets[r.country][2]} />
            </label>
          </div>
          {!ai && (
            <label>
              Caller language
              <select value={r.language} onChange={set('language')}>
                <option value="en">English</option>
                <option value="es">Español</option>
              </select>
            </label>
          )}
          <small>
            Used for inbound routing and outgoing caller ID. Only domestic landlines and mobile numbers are
            allowed. Leave blank for browser calls only.
          </small>
          {(d.inbound || d.outbound) && (
            <button type="button" className="outline" disabled={!r.phone} onClick={() => verify('trunks')}>
              Check SIP configuration
            </button>
          )}
          {checks.trunks && <small role="status">{checks.trunks}</small>}
          {d.integrations.telnyx && (
            <button type="button" className="outline" disabled={!r.phone} onClick={() => verify('telnyx')}>
              Check Telnyx number
            </button>
          )}
          {checks.telnyx && <small role="status">{checks.telnyx}</small>}
        </section>
        {ai && (
          <section className="card stack inset">
            <div className="row spread">
              <h2>AI assistant</h2>
              <span className="providerName">
                <AudioLines />
                Vapi
              </span>
            </div>
            <div className="twoFields">
              <label>
                Assistant name
                <input value={r.name} onChange={set('name')} maxLength={45} required />
              </label>
              <label>
                Greeting language
                <select value={r.language} onChange={set('language')}>
                  <option value="en">English</option>
                  <option value="es">Español</option>
                </select>
              </label>
            </div>
            <label>
              Vapi assistant ID
              <input
                value={r.assistantId}
                placeholder="Paste an assistant UUID"
                onChange={(e) => update({ assistantId: e.target.value.trim() })}
                maxLength={36}
              />
            </label>
            {d.integrations.vapi && (
              <button
                type="button"
                className="outline"
                disabled={!r.assistantId}
                onClick={() => verify('vapi')}
              >
                Check assistant
              </button>
            )}
            {checks.vapi && <small role="status">{checks.vapi}</small>}
            <label>
              Greeting after the AI introduction
              <textarea
                maxLength={350}
                rows={2}
                value={r.greeting}
                onChange={set('greeting')}
                placeholder={r.language === 'es' ? '¿En qué te puedo ayudar?' : 'How can I help?'}
              />
            </label>
            <label>
              Team instructions
              <textarea
                maxLength={1800}
                rows={4}
                value={r.instructions}
                onChange={set('instructions')}
                placeholder="Explain your policies, common questions and when to involve a person."
              />
            </label>
            <small>
              Include <code>{'{{switchboardInstructions}}'}</code> and{' '}
              <code>{'{{switchboardLanguage}}'}</code> in your Vapi system prompt. Configure voice, model and
              transcription in Vapi.
            </small>
            <div className="notice">
              <Info />
              Enabled calls send live audio to Vapi and its configured providers. The assistant announces
              itself before the greeting.
            </div>
          </section>
        )}
      </div>
      <div className="routeSide stack">
        <section className="card inset stack">
          <div className="row spread">
            <h2>Route preview</h2>
            <Workflow size={20} color="var(--accent)" />
          </div>
          <div className="switcher">
            {['browser', 'phone'].map((v) => (
              <button type="button" key={v} aria-pressed={channel === v} onClick={() => preview(v)}>
                {v === 'browser' ? <Globe /> : <Phone />}
                {v === 'browser' ? 'Browser' : 'Phone'}
              </button>
            ))}
          </div>
          <div className="tree">
            <Node
              Icon={PhoneIncoming}
              label={q.name}
              description={phone ? r.phone || 'No number assigned' : 'Queue link'}
            />
            {(!hasAI || r.mode === 'overflow') && (
              <Node
                Icon={Headphones}
                label="Human agents"
                description={hasAI ? 'First ' + r.seconds + ' seconds' : 'Wait for the next available agent'}
                accent="green"
              />
            )}
            {hasAI && (
              <>
                <Node
                  Icon={Bot}
                  label={(r.name || 'Assistant') + ' · AI'}
                  description={phone ? 'Answers through Vapi' : 'With caller permission'}
                  accent="purple"
                />
                <Node
                  Icon={Headphones}
                  label={route.name + ' team'}
                  description="On request or AI failure"
                  accent="green"
                />
              </>
            )}
          </div>
          {hasAI && (
            <div className="quote" lang={r.language}>
              {greetingFor(r, phone)}
            </div>
          )}
          {ai && !ready && (
            <div className="notice">
              Human pickup stays active until an assistant ID and server key are configured.
            </div>
          )}
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <button className="primary" disabled={busy || !dirty}>
            {saved ? (
              <>
                <Check />
                Routing saved
              </>
            ) : busy ? (
              'Saving…'
            ) : (
              'Save routing'
            )}
          </button>
        </section>
        <section className="card inset stack services">
          <h3>Service status</h3>
          {service(
            'Telnyx',
            d.inbound && d.outbound,
            d.inbound && d.outbound
              ? 'Trunks configured'
              : d.inbound
                ? 'Inbound only'
                : d.outbound
                  ? 'Outbound only'
                  : 'Setup needed',
          )}
          {service('Vapi', d.integrations.vapi, d.integrations.vapi ? 'Server key set' : 'Optional')}
          <small>
            {d.local
              ? 'Local preview only. Deploy a private workspace for each customer.'
              : 'Customer workspace · ' + d.workspace}
          </small>
        </section>
      </div>
    </form>
  )
}
