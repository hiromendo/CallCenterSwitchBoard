import { useEffect, useState, useRef } from 'react'
import {
  Link2,
  Users,
  UserRoundPlus,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  PhoneForwarded,
  X,
  Pause,
  Play,
  Grip,
  CircleCheck,
  Headphones,
  Volume2,
  RefreshCw,
  Delete,
  ContactRound,
  ChevronDown,
  Radio,
  AudioLines,
  LoaderCircle,
  ArrowUpRight,
  CircleHelp,
  Monitor,
  Check,
  ArrowRight,
} from 'lucide-react'
import { api, initials, QueueSelect, Modal, Share, Clock, Logo, Wave, Orb } from './common'
import { useAudio, preflight } from './audio'
export function Pad({ press }) {
  return (
    <div className="pad">
      {[...'123456789*0#'].map((v, i) => (
        <button type="button" key={v} aria-label={v} onClick={() => press(v)}>
          {v}
          <small>{['', 'ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ', '', '+', ''][i]}</small>
        </button>
      ))}
    </div>
  )
}
export function Dialer({ d, queue, choose, value, setValue, call, show, openContacts }) {
  return (
    <section className="card dialer">
      <div className="row spread">
        <h2>Dial pad</h2>
        <button className="icon" aria-label="Choose contact" title="Choose contact" onClick={openContacts}>
          <ContactRound />
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          call(value)
        }}
      >
        <div className="number">
          <button
            type="button"
            className="icon"
            onClick={() => setValue(value.startsWith('+') ? value.slice(1) : '+' + value)}
            aria-label="International prefix"
          >
            +
          </button>
          <input
            type="tel"
            aria-label="Phone number"
            placeholder={
              d.queues.find((q) => q.id === queue)?.country === 'MX'
                ? 'México · 10 digits'
                : d.queues.find((q) => q.id === queue)?.country === 'GT'
                  ? 'Guatemala · 8 digits'
                  : 'Enter a number'
            }
            value={value}
            maxLength={30}
            onChange={(e) => setValue(e.target.value.replace(/[^+0-9 ()*#.-]/g, ''))}
          />
          <button
            type="button"
            className="icon"
            aria-label="Backspace"
            onClick={() => setValue(value.slice(0, -1))}
          >
            <Delete />
          </button>
        </div>
        <Pad press={(n) => setValue((value + n).slice(0, 30))} />
        <div className="from">
          <span>Call from</span>
          <select aria-label="Call from" value={queue} onChange={(e) => choose(e.target.value)}>
            {d.queues.map((q) => (
              <option key={q.id} value={q.id}>
                {q.name}
                {q.phone ? ' · ' + q.phone : ''}
              </option>
            ))}
          </select>
          <ChevronDown />
        </div>
        <button className="primary callbtn" type="submit">
          <Phone />
          Call
        </button>
      </form>
      {!d.outbound && (
        <button className="text setup" onClick={() => show('phone')}>
          Set up phone service <ArrowUpRight />
        </button>
      )}
    </section>
  )
}
export function AudioStatus({ audio, es = false }) {
  return (
    <div className="row center">
      {audio.blocked && (
        <button className="outline" onClick={audio.play}>
          <Volume2 />
          {es ? 'Activar sonido' : 'Enable sound'}
        </button>
      )}
      {!['Connected', 'Connecting', 'Reconnecting'].includes(audio.status) && (
        <button className="outline" onClick={audio.reconnect}>
          <RefreshCw />
          {es ? 'Reconectar audio' : 'Reconnect audio'}
        </button>
      )}
    </div>
  )
}
function Participants({ audio, kick, es = false }) {
  return (
    <div className="participants">
      {audio.people.map((p) => (
        <div key={p.identity} className="person row">
          <span className={'avatar ' + (p.speaking ? 'speaking' : '')}>{initials(p.name)}</span>
          <div className="grow">
            <b>
              {p.name}
              {p.me ? (es ? ' (tú)' : ' (you)') : ''}
            </b>
            <small>
              {p.phone ||
                (es
                  ? p.speaking
                    ? 'Hablando'
                    : p.muted
                      ? 'Silenciado'
                      : 'En línea'
                  : p.speaking
                    ? 'Speaking'
                    : p.muted
                      ? 'Muted'
                      : 'Connected')}
            </small>
          </div>
          {p.muted ? <MicOff /> : p.speaking ? <AudioLines color="#12a27e" /> : <Mic />}
          {!p.me && kick && (
            <button className="icon danger" aria-label={'Remove ' + p.name} onClick={() => kick(p)}>
              <X />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
export function Client() {
  const link = location.hash.slice(1)
  const [acceptAI, allowAI] = useState(false)
  const [info, update] = useState(null),
    [name, set] = useState(''),
    [ticket, save] = useState(''),
    [state, status] = useState({}),
    [err, error] = useState(''),
    [busy, wait] = useState(false)
  const es = info?.language === 'es'
  useEffect(() => {
    api('info', { link })
      .then(update)
      .catch((e) => error(e.message))
  }, [])
  useEffect(() => {
    if (!ticket) return
    let live = true,
      t
    async function check() {
      try {
        const s = await api('guest', { ticket })
        if (!live) return
        error('')
        status(s)
        if (s.ended) {
          save('')
          return
        }
      } catch {
        if (live) error(es ? 'Reconectando…' : 'Reconnecting to the call desk…')
      }
      if (live) t = setTimeout(check, 1100)
    }
    check()
    const leave = () => api('leave', { ticket }).catch(() => {})
    window.addEventListener('pagehide', leave)
    return () => {
      live = false
      clearTimeout(t)
      window.removeEventListener('pagehide', leave)
    }
  }, [ticket])
  async function join(e) {
    e.preventDefault()
    wait(true)
    error('')
    try {
      await preflight()
      const r = await api('join', { link, name, acceptAI })
      save(r.ticket)
    } catch (e) {
      error(
        es && !e.status ? 'Autoriza el uso del micrófono en tu navegador e inténtalo de nuevo.' : e.message,
      )
    } finally {
      wait(false)
    }
  }
  function leave() {
    api('leave', { ticket }).catch(() => {})
    save('')
    status({ ended: true })
    error('')
  }
  return (
    <div className="guest" lang={es ? 'es' : 'en'}>
      <Logo />
      <div className="card guestbox">
        <div className="guestart">
          <Wave />
          <Orb />
        </div>
        <div className="guestbody">
          {err && <p className="error">{err}</p>}
          {info && !ticket && !state.ended && (
            <form className="stack" onSubmit={join}>
              <div>
                <small className="over">
                  {info.workspace} · {info.team}
                </small>
                <h1>{info.title || (es ? 'Habla con ' : 'Talk to ') + info.team}</h1>
                <p>
                  {es
                    ? info.conference
                      ? 'El anfitrión te dará acceso a la conferencia.'
                      : 'Entra en la fila para hablar con el siguiente agente disponible.'
                    : info.conference
                      ? 'The host will let you into the conference.'
                      : 'Join the queue to speak with the next available agent.'}
                </p>
              </div>
              <label>
                {es ? 'Tu nombre' : 'Your name'}
                <input
                  value={name}
                  maxLength={60}
                  onChange={(e) => set(e.target.value)}
                  required
                  autoComplete="name"
                  placeholder={es ? 'Nombre completo' : 'Full name'}
                />
              </label>
              {info.ai && (
                <label className="check ai-choice">
                  <input type="checkbox" checked={acceptAI} onChange={(e) => allowAI(e.target.checked)} />
                  {info.language === 'es'
                    ? 'Acepto hablar con el asistente de IA de Vapi. Si no marco la casilla, esperaré a una persona.'
                    : 'Allow a Vapi AI assistant to answer. Leave unchecked to wait for a person.'}
                </label>
              )}
              <button className="primary" disabled={busy}>
                <Mic />
                {es
                  ? busy
                    ? 'Comprobando micrófono…'
                    : info.conference
                      ? 'Solicitar acceso'
                      : 'Entrar en la fila'
                  : busy
                    ? 'Checking microphone…'
                    : info.conference
                      ? 'Request to join'
                      : 'Join queue'}
              </button>
              <small>
                {es
                  ? 'Solo audio. El micrófono se activa al entrar a la llamada.'
                  : 'Audio only. Your microphone connects after admission.'}
              </small>
            </form>
          )}
          {ticket && !state.ready && (
            <div className="stack centerText">
              <LoaderCircle className="spin" />
              <h2>
                {es
                  ? state.position
                    ? 'Esperando a ' + state.team
                    : 'Esperando al anfitrión'
                  : state.position
                    ? 'Waiting for ' + state.team
                    : 'Waiting for the host'}
              </h2>
              <p>
                {es
                  ? (state.position ? 'Tu lugar en la fila es el ' + state.position + '. ' : '') +
                    'Mantén esta pestaña abierta. Tu micrófono está apagado.'
                  : (state.position ? 'You’re number ' + state.position + ' in the queue. ' : '') +
                    'Keep this tab open. Your microphone is off.'}
              </p>
              {state.overflow && (
                <button
                  className="outline"
                  onClick={() => api('human', { ticket }).catch((e) => error(e.message))}
                >
                  {es ? 'Esperar a una persona' : 'Wait for a person'}
                </button>
              )}
              <button className="red" onClick={leave}>
                <PhoneOff />
                {es ? 'Salir' : 'Leave'}
              </button>
            </div>
          )}
          {ticket && state.ready && (
            <ClientCall {...{ ticket, state, leave, error }} language={info?.language} />
          )}
          {state.ended && (
            <div className="centerText">
              <CircleCheck size={36} />
              <h2>{es ? 'Llamada finalizada' : 'Call ended'}</h2>
              <p>{es ? 'Puedes cerrar esta pestaña.' : 'You can close this tab.'}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
function ClientCall({ ticket, state, leave, error, language }) {
  const audio = useAudio({ ticket, hold: state.hold })
  const es = language === 'es'
  return (
    <div className="stack centerText">
      <small className="over">
        {state.team} ·{' '}
        {es
          ? {
              Connecting: 'Conectando',
              Connected: 'En línea',
              Disconnected: 'Sin conexión',
              Reconnecting: 'Reconectando',
            }[audio.status] || 'Audio no disponible'
          : audio.status}
      </small>
      <h2>
        {es
          ? state.ai === 'connecting'
            ? 'Conectando con ' + state.agent
            : state.hold
              ? 'Llamada en espera'
              : 'Hablando con ' + state.agent
          : state.ai === 'connecting'
            ? 'Connecting to ' + state.agent
            : state.hold
              ? 'Agent on hold'
              : 'Talking with ' + state.agent}
      </h2>
      {state.ai && (
        <button className="primary" onClick={() => api('human', { ticket }).catch((e) => error(e.message))}>
          <Headphones />
          {language === 'es' ? 'Hablar con una persona' : 'Talk to a person'}
        </button>
      )}
      <AudioStatus audio={audio} es={es} />
      <Participants audio={audio} es={es} />
      <div className="actions center">
        <button className="outline" onClick={audio.toggle}>
          {audio.muted ? (
            <>
              <MicOff />
              {es ? 'Activar micrófono' : 'Unmute'}
            </>
          ) : (
            <>
              <Mic />
              {es ? 'Silenciar' : 'Mute'}
            </>
          )}
        </button>
        <button className="red" onClick={leave}>
          <PhoneOff />
          {es ? 'Salir' : 'Leave'}
        </button>
      </div>
    </div>
  )
}
export function Live({ d, c, run, show, autoDial, end, refresh }) {
  const [panel, open] = useState(null),
    [phone, setPhone] = useState(''),
    [destination, setDestination] = useState(''),
    [notes, write] = useState(c.notes)
  const [saved, setSaved] = useState(''),
    [dialing, setDialing] = useState(false),
    [held, setHeld] = useState(c.hold),
    [locked, lock] = useState(false)
  const audio = useAudio({ id: c.id, hold: held })
  const q = d.queues.find((q) => q.id === c.queue)
  const last = useRef(c.notes)
  const hadCaller = useRef(false)
  if (audio.people.length > 1) hadCaller.current = true
  const close = () => open(null)
  const act = (a, p) => api(a, { id: c.id, ...p })
  useEffect(() => {
    if (last.current === notes) return
    setSaved('Saving…')
    const t = setTimeout(
      () =>
        act('notes', { notes })
          .then(() => {
            last.current = notes
            setSaved('Saved')
          })
          .catch(() => setSaved('Save failed')),
      550,
    )
    return () => clearTimeout(t)
  }, [notes])
  function dial(n) {
    setDialing(true)
    close()
    run(async () => {
      try {
        await act('dial', { phone: n })
      } finally {
        setDialing(false)
      }
    })
  }
  useEffect(() => {
    if (audio.status === 'Connected' && autoDial.current?.id === c.id) {
      const n = autoDial.current.phone
      autoDial.current = null
      dial(n)
    }
  }, [audio.status])
  async function changeHold() {
    lock(true)
    setHeld(!held)
    try {
      await act('hold', { hold: !held })
      await refresh()
    } catch (e) {
      setHeld(held)
      throw e
    } finally {
      lock(false)
    }
  }
  return (
    <div className="livegrid">
      <div className="stack">
        <section className="card livecard">
          {c.handoff && (
            <div className="notice">
              <Headphones />
              {c.handoff} · {c.aiName} (AI)
            </div>
          )}
          <div className="stage">
            <Wave />
            <div className="stagehead">
              <span className="livepill">
                <i />
                {held ? 'On hold' : dialing || c.dialing ? 'Dialing…' : audio.status}
              </span>
              <Clock since={c.started} />
            </div>
            <div className="onstage">
              <Orb />
              <h2>{c.title}</h2>
              <span>
                {q.name} · {c.type}
              </span>
            </div>
          </div>
          <div className="controls">
            <button className={audio.muted ? 'pressed' : ''} onClick={audio.toggle}>
              {audio.muted ? <MicOff /> : <Mic />}
              {audio.muted ? 'Unmute' : 'Mute'}
            </button>
            <button disabled={locked} className={held ? 'pressed' : ''} onClick={() => run(changeHold)}>
              {held ? <Play /> : <Pause />}
              {held ? 'Resume' : 'Hold'}
            </button>
            <button onClick={() => open('add')}>
              <UserRoundPlus />
              Invite
            </button>
            <button onClick={() => open('transfer')}>
              <PhoneForwarded />
              Transfer
            </button>
            <button onClick={() => open('pad')}>
              <Grip />
              Keypad
            </button>
            <button className="end" onClick={() => open('end')}>
              <PhoneOff />
              End call
            </button>
          </div>
          {held && (
            <p className="notice">
              Your microphone and incoming audio are paused. Phone participants can still hear each other.
            </p>
          )}
          {hadCaller.current && audio.people.length === 1 && audio.status === 'Connected' && (
            <p className="notice">
              You’re the only person left. End the call to save an outcome or invite another participant.
            </p>
          )}
          <AudioStatus audio={audio} />
        </section>
        <section className="card inset stack">
          <div className="row spread">
            <h2>Call notes</h2>
            <small>{saved}</small>
          </div>
          <textarea
            aria-label="Call notes"
            maxLength={5000}
            value={notes}
            onChange={(e) => write(e.target.value)}
            rows="4"
            placeholder="Add details or follow-up steps for your team…"
          />
          <small>Visible to agents in this queue. Notes follow a transfer.</small>
        </section>
      </div>
      <div className="stack">
        {c.pending.length > 0 && (
          <section className="card inset stack">
            <h2>Waiting for approval</h2>
            {c.pending.map((g) => (
              <div key={g.id} className="row">
                <b className="grow">{g.name}</b>
                <button
                  className="primary compact"
                  onClick={() => run(() => act('admit', { guest: g.id, allow: true }))}
                >
                  Admit
                </button>
                <button
                  aria-label="Decline"
                  className="icon"
                  onClick={() => run(() => act('admit', { guest: g.id, allow: false }))}
                >
                  <X />
                </button>
              </div>
            ))}
          </section>
        )}
        <section className="card inset stack">
          <h2>
            Participants <span className="count">{audio.people.length}</span>
          </h2>
          <Participants audio={audio} kick={(p) => open(p)} />
          <button className="outline" onClick={() => open('add')}>
            <Link2 />
            Share call link
          </button>
          <button className="text" onClick={() => (d.outbound ? open('dial') : show('phone'))}>
            <Phone />
            Add by phone
          </button>
        </section>
      </div>
      {panel === 'add' && (
        <Modal title="Invite to call" close={close}>
          <Share link={c.invite} local={d.local} />
          <button
            className="text"
            onClick={() => {
              close()
              d.outbound ? open('dial') : show('phone')
            }}
          >
            <Phone />
            Add by phone
          </button>
        </Modal>
      )}
      {panel === 'dial' && (
        <Modal title="Dial into this call" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              dial(phone)
            }}
          >
            <label>
              Phone number
              <input
                required
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={'Local number · ' + q.country}
              />
            </label>
            <p>This places a real call from {q.name}. Carrier charges may apply.</p>
            <button disabled={held || dialing} className="primary">
              <Phone />
              {held ? 'Resume to dial' : 'Call number'}
            </button>
          </form>
        </Modal>
      )}
      {panel === 'transfer' && (
        <Modal title="Transfer to queue" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              run(async () => {
                await act('notes', { notes })
                await act('transfer', { queue: destination })
                close()
              })
            }}
          >
            <p>
              You’ll leave the call. The next team will see these notes and the caller in their waiting list.
            </p>
            <label>
              Destination
              <select required value={destination} onChange={(e) => setDestination(e.target.value)}>
                <option value="">Select a queue</option>
                {d.destinations
                  .filter((v) => v.id !== c.queue)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </select>
            </label>
            <button className="primary">
              <PhoneForwarded />
              Transfer call
            </button>
          </form>
        </Modal>
      )}
      {panel === 'pad' && (
        <Modal title="Send keypad tones" close={close}>
          <p>Use these keys for automated phone menus.</p>
          <Pad press={(v) => run(() => audio.dtmf(v))} />
        </Modal>
      )}
      {panel === 'end' && (
        <Modal title="End call for everyone?" close={close}>
          <p>All participants will disconnect and the invite link will expire.</p>
          <div className="actions">
            <button className="outline" onClick={close}>
              Cancel
            </button>
            <button
              className="red"
              onClick={() =>
                run(async () => {
                  await act('notes', { notes })
                  await act('end')
                  end({ ...c, notes })
                })
              }
            >
              End for everyone
            </button>
          </div>
        </Modal>
      )}
      {panel?.identity && (
        <Modal title="Remove participant?" close={close}>
          <p>{panel.name} will disconnect from this call.</p>
          <button
            className="red"
            onClick={() =>
              run(async () => {
                await act('kick', { identity: panel.identity })
                close()
              })
            }
          >
            Remove
          </button>
        </Modal>
      )}
    </div>
  )
}
