import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const port = 4183,
  base = 'http://127.0.0.1:' + port
fs.mkdirSync('test-results', { recursive: true })
const data = fs.mkdtempSync('test-results/db-')
const server = spawn(process.execPath, ['scripts/start.mjs'], {
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    DATA_DIR: data,
    PORT: port,
    MEDIA_PORT: 18080,
    TEST_MODE: '1',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
let browser
const errors = []
async function make(name, width = 1400, height = 945) {
  const page = await browser.newPage({
    viewport: { width, height },
    permissions: ['microphone', 'clipboard-read', 'clipboard-write'],
  })
  page.setDefaultTimeout(13000)
  page.on('pageerror', (e) => {
    console.log(name, 'ERROR', e.message)
    errors.push(e.message)
  })
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !/channel|closed peer connection/i.test(m.text()))
      console.log(name, m.type(), m.text().slice(0, 220))
  })
  return page
}
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const view = (p, n) => p.screenshot({ path: 'test-results/' + n + '.png', fullPage: true })
const text = (p, t) => p.getByText(t, { exact: true }).first().waitFor({ state: 'visible' })
const hasAudio = async (p, count = 1) =>
  p.waitForFunction(
    (n) =>
      document.querySelectorAll('audio').length >= n &&
      [...document.querySelectorAll('audio')].every(
        (a) => a.srcObject?.getTracks().some((t) => t.readyState === 'live') && a.currentTime > 0.25,
      ),
    count,
    { timeout: 20000 },
  )
let host, guest, other
try {
  const boot = await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('Test server exited')
    }),
  ])
  console.log(String(boot[0]))
  if (!String(boot[0]).includes('ready')) await pause(1800)
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  host = await make('desk')
  await host.goto(base)
  await text(host, 'No calls waiting')
  await host.evaluate(() => document.fonts.ready)
  await view(host, 'desk')
  await host.setViewportSize({ width: 390, height: 844 })
  await pause(350)
  await view(host, 'mobile')
  assert.equal(await host.evaluate(() => document.body.scrollWidth), 390)
  await host.setViewportSize({ width: 1280, height: 820 })
  await view(host, 'laptop')
  if (process.argv.includes('--preview')) console.log('Preview complete')
  else {
    await click(host, 'Call routing')
    await click(host, 'Human first')
    await host.getByLabel('Calling country').selectOption('MX')
    await host.getByLabel('Local number (optional)').fill('5512345678')
    await host.getByLabel('Assistant name').fill('Sofía')
    await host.getByLabel('Greeting after').fill('¿Cómo puedo ayudarte?')
    await host.getByLabel('Inbound phone calls').check()
    await click(host, 'Save routing')
    await text(host, 'Routing saved')
    await host.evaluate(() => window.scrollTo(0, 0))
    await host.screenshot({ path: 'test-results/routing.png' })
    await host.setViewportSize({ width: 390, height: 844 })
    await view(host, 'routing-mobile')
    assert.equal(await host.evaluate(() => document.body.scrollWidth), 390)
    await host.setViewportSize({ width: 1280, height: 820 })
    await click(host, 'Connect services')
    await click(host, 'Done')
    await click(host, 'Call desk')
    await click(host, 'Share Support queue link')
    const esPage = await make('es', 390, 844)
    await esPage.goto(await host.locator('dialog input').inputValue())
    await text(esPage, 'Entrar en la fila')
    assert.equal(await esPage.getByRole('checkbox').count(), 0)
    await view(esPage, 'spanish')
    await esPage.close()
    await click(host, 'Close')
    await click(host, 'Call routing')
    assert.equal(await host.getByLabel('Local number (optional)').inputValue(), '+525512345678')
    assert.equal(await host.getByLabel('Greeting language').inputValue(), 'es')
    await host.getByLabel('Calling country').selectOption('US')
    await click(host, 'Human only')
    await click(host, 'Save routing')
    await text(host, 'Routing saved')
    console.log('Domestic routing, offline AI configuration and responsive form passed')
    await click(host, 'Agents')
    await click(host, 'New agent')
    await host.getByLabel('Full name').fill('Team Agent')
    await host.getByRole('checkbox', { name: 'Sales' }).check()
    await click(host, 'Create agent')
    const key = await host.getByLabel('Access key').inputValue()
    await click(host, 'Close')
    const receiver = await make('sales')
    await receiver.goto(base + '/login')
    await receiver.getByLabel('Access key').fill(key)
    await click(receiver, 'Sign in')
    await text(receiver, 'No calls waiting')
    assert.equal(await receiver.locator('.qcard').count(), 1)
    assert.equal(await receiver.getByText('Call routing').count(), 0)
    await click(host, 'Call desk')
    await click(host, 'Share Support queue link')
    const url = await host.locator('dialog input').inputValue()
    await click(host, 'Close')
    guest = await make('client', 390, 844)
    await guest.goto(url)
    await guest.getByLabel('Your name').fill('Jordan Lee')
    await view(guest, 'join')
    await click(guest, 'Join queue')
    await text(guest, 'Waiting for Support')
    await click(host, 'Answer')
    await text(host, 'Jordan Lee')
    await hasAudio(host)
    await hasAudio(guest)
    console.log('Two-way microphone audio tracks playing')
    await click(host, 'Mute')
    await text(host, 'Unmute')
    await click(host, 'Unmute')
    await click(host, 'Hold')
    await text(guest, 'Agent on hold')
    await click(host, 'Resume')
    await text(guest, 'Talking with Hiroshi')
    await host.getByLabel('Call notes').fill('Test follow-up')
    await text(host, 'Saved')
    await click(host, 'Invite')
    const room = await host.locator('dialog input').inputValue()
    await click(host, 'Close')
    other = await make('guest2', 800, 840)
    await other.goto(room)
    await other.getByLabel('Your name').fill('Kai Chen')
    await click(other, 'Request to join')
    await text(host, 'Waiting for approval')
    assert.equal(await other.locator('audio').count(), 0)
    await click(host, 'Admit')
    await Promise.all([hasAudio(other, 2), hasAudio(host, 2), hasAudio(guest, 2)])
    console.log('Three-way audio connected after admission')
    await view(host, 'conference')
    await click(host, 'Remove Kai Chen')
    await click(host, 'Remove')
    await text(other, 'Call ended')
    assert.equal(await receiver.getByText('Jordan Lee').count(), 0)
    await click(host, 'Transfer')
    await host.getByLabel('Destination').selectOption({ label: 'Sales' })
    await click(host, 'Transfer call')
    await text(guest, 'Waiting for Sales')
    await click(receiver, 'Answer')
    await text(receiver, 'Jordan Lee')
    await Promise.all([hasAudio(receiver), hasAudio(guest)])
    assert.equal(await receiver.getByLabel('Call notes').inputValue(), 'Test follow-up')
    console.log('Queue transfer kept notes and reconnected audio')
    await click(receiver, 'End call')
    await click(receiver, 'End for everyone')
    await text(guest, 'Call ended')
    await receiver.getByLabel('Outcome').selectOption('Resolved')
    await click(receiver, 'Save outcome')
    await click(receiver, 'Call history')
    await text(receiver, 'Resolved')
    await click(host, 'Contacts')
    await click(host, 'Add contact')
    await host.getByLabel('Full name').fill('Sky Martin')
    await host.getByLabel('Phone number').fill('+14155550123')
    await click(host, 'Save')
    await text(host, 'Sky Martin')
    await click(host, 'Call desk')
    await click(host, 'Start conference')
    await host.getByLabel('Conference name').fill('Planning session')
    await click(host.locator('dialog'), 'Start conference')
    await text(host, 'Planning session')
    await text(host, 'Hiroshi (you)')
    await click(host, 'End call')
    await click(host, 'End for everyone')
    await click(host, 'Skip')
    console.log('History, contacts, agent login and new conference passed')
    assert.deepEqual(errors, [])
  }
} catch (e) {
  for (const [p, n] of [
    [host, 'host'],
    [guest, 'guest'],
    [other, 'other'],
  ])
    if (p && !p.isClosed()) {
      await view(p, 'fail-' + n)
      console.log(n, (await p.locator('body').innerText()).slice(0, 700))
    }
  throw e
} finally {
  await browser?.close()
  server.kill('SIGTERM')
}
