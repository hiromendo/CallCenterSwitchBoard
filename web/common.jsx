import { useEffect, useState, useRef } from 'react'
import {
  X,
  Link2,
  Copy,
  ExternalLink,
  AlertCircle,
  Check,
  AudioLines,
  Headphones,
  BriefcaseBusiness,
  Wallet,
  Users,
  HeartHandshake,
  Building,
  Mic,
  Volume2,
} from 'lucide-react'
export async function api(action, params = {}) {
  const r = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, action }),
    keepalive: action === 'leave',
    signal: AbortSignal.timeout(action === 'dial' ? 52000 : 12000),
  })
  const data = await r.json()
  if (!r.ok) throw Object.assign(Error(data.error || 'Please try again.'), { status: r.status })
  return data
}
export const linkFor = (link) => location.origin + '/join#' + link
export const initials = (name) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase()
export function elapsed(ms) {
  let s = Math.max(0, Math.floor(ms / 1000))
  return (
    (s >= 3600 ? Math.floor(s / 3600) + ':' : '') +
    String(Math.floor(s / 60) % 60).padStart(2, '0') +
    ':' +
    String(s % 60).padStart(2, '0')
  )
}
export function Clock({ since }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="timer">{elapsed(Date.now() - since)}</span>
}
export function Logo() {
  return (
    <div className="brand">
      <img src="/icon.svg" width="34" height="34" alt="" />
      Switchboard
    </div>
  )
}
export function QIcon({ q }) {
  const Icon = [Headphones, BriefcaseBusiness, Wallet, Users, HeartHandshake, Building][q.color]
  return (
    <span className={'qicon q' + q.color}>
      <Icon size={21} />
    </span>
  )
}
export function Modal({ title, close, children }) {
  const ref = useRef()
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal">
        <div className="row spread">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function QueueSelect({ d, value, change, label = 'Team queue' }) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {d.queues.map((q) => (
          <option key={q.id} value={q.id}>
            {q.name}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Share({ link, local, queue = false }) {
  const [copied, setCopied] = useState(false),
    input = useRef()
  const url = linkFor(link)
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    } catch {
      input.current.select()
    }
  }
  return (
    <div className="stack">
      <p>
        {queue
          ? 'Clients who use this link enter the team’s waiting list.'
          : 'Guests with this link need your approval to join. It expires when the call ends or transfers.'}
      </p>
      <label>
        {queue ? 'Queue link' : 'Conference link'}
        <div className="linkbox">
          <Link2 />
          <input readOnly ref={input} value={url} onFocus={(e) => e.target.select()} />
        </div>
      </label>
      {local && (
        <div className="notice">
          <AlertCircle />
          Local links only work on this Mac. Open one in another tab to try the client experience.
        </div>
      )}
      <div className="actions">
        <a className="btn outline" href={url} target="_blank" rel="noreferrer">
          <ExternalLink />
          Open link
        </a>
        <button className="primary" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </div>
  )
}
export function AudioSettings() {
  const [devices, setDevices] = useState([]),
    [level, setLevel] = useState(0),
    [err, setErr] = useState(''),
    [running, setRunning] = useState(false)
  const [input, setInput] = useState(localStorage.mic || '')
  const stop = useRef(() => {})
  useEffect(() => () => stop.current(), [])
  async function mic(device) {
    stop.current()
    setRunning(false)
    setErr('')
    let closed = false,
      stream,
      ctx,
      frame
    stop.current = () => {
      closed = true
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach((t) => t.stop())
      ctx?.close()
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: device ? { deviceId: { ideal: device } } : true,
      })
      if (closed) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      setRunning(true)
      ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      ctx.createMediaStreamSource(stream).connect(analyser)
      const samples = new Uint8Array(512)
      function draw() {
        analyser.getByteTimeDomainData(samples)
        setLevel(Math.min(100, Math.max(...samples.map((n) => Math.abs(n - 128))) * 2))
        frame = requestAnimationFrame(draw)
      }
      draw()
      setDevices(
        (await navigator.mediaDevices.enumerateDevices()).filter(
          (x) => x.kind === 'audioinput' && x.deviceId !== 'default',
        ),
      )
    } catch {
      setErr('Allow microphone access in your browser and try again.')
    }
  }
  return (
    <div className="stack">
      <p>Check your audio before joining a call. Nothing is recorded.</p>
      <label>
        Microphone
        <select
          value={input}
          onChange={(e) => {
            localStorage.mic = e.target.value
            setInput(e.target.value)
            mic(e.target.value)
          }}
        >
          <option value="">System default</option>
          {devices.map((x) => (
            <option value={x.deviceId} key={x.deviceId}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <div className="meter" role="meter" aria-label="Microphone level" aria-valuenow={running ? level : 0}>
        <i style={{ width: running ? level + '%' : 0 }} />
      </div>
      {err && <p className="error">{err}</p>}
      <div className="actions">
        <button className="outline" onClick={() => chime()}>
          <Volume2 />
          Test speaker
        </button>
        <button
          className="primary"
          onClick={() => {
            if (running) {
              stop.current()
              setRunning(false)
            } else mic(input)
          }}
        >
          <Mic />
          {running ? 'Stop test' : 'Test mic'}
        </button>
      </div>
    </div>
  )
}
export function chime() {
  const ac = new AudioContext()
  for (const [i, n] of [523, 659, 784].entries()) {
    const o = ac.createOscillator(),
      g = ac.createGain(),
      t = ac.currentTime + i * 0.13
    o.frequency.value = n
    g.gain.setValueAtTime(0.001, t)
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.018)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4)
    o.connect(g).connect(ac.destination)
    o.start(t)
    o.stop(t + 0.41)
  }
  setTimeout(() => ac.close(), 1000)
}
export function Wave({ small = false }) {
  return (
    <svg
      className={'wave ' + (small ? 'small' : '')}
      viewBox="0 0 620 220"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {Array.from({ length: 39 }, (_, i) => {
        const a = i / 38
        return (
          <path
            key={i}
            fill="none"
            stroke={i < 16 ? '#bcbaff' : i < 27 ? '#95d3ff' : '#e8ceff'}
            opacity={0.2 + 0.28 * a}
            strokeWidth=".9"
            d={
              'M-40 ' +
              (139 + 95 * a) +
              ' C110 ' +
              (238 - 80 * a) +
              ' 160 ' +
              (28 + 210 * a) +
              ' 313 ' +
              (116 + 58 * a) +
              ' S460 ' +
              (-50 + 296 * a) +
              ' 545 ' +
              (89 + 33 * a) +
              ' S645 ' +
              (216 - 210 * a) +
              ' 725 50'
            }
          />
        )
      })}
    </svg>
  )
}
export function Orb() {
  return (
    <div className="orb">
      <AudioLines size={37} strokeWidth={2.1} />
    </div>
  )
}
