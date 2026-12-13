import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const release = '1.14.0'
const mac = process.platform === 'darwin'
const target = process.platform + '-' + process.arch
const sha = {
  'darwin-arm64': '97ea33a64108380e1db41db036c2dc7b6d06683418a84348d2844cd16f4848cc',
  'linux-arm64': '30938fd4ffbee4d9e828e5c411342d7d3c9babe4dc0313b6046400ef7c4908c5',
  'linux-x64': '9e1e8fccab70d0b5c0c9a507e94d0935fa8aead7aeef9bb4140a1127a1af793b',
}[target]
const dest = '.local/livekit-server'
if (!fs.existsSync(dest) && !process.env.LIVEKIT_URL && !process.env.LIVEKIT_BIN) {
  if (!sha) throw new Error('Install livekit-server and set LIVEKIT_BIN to its path.')
  const url = mac
    ? 'https://ghcr.io/v2/homebrew/core/livekit/blobs/sha256:' + sha
    : 'https://github.com/livekit/livekit/releases/download/v' +
      release +
      '/livekit_' +
      release +
      '_linux_' +
      (process.arch === 'x64' ? 'amd64' : 'arm64') +
      '.tar.gz'
  const archive = '.local/livekit.tar.gz'
  fs.mkdirSync('.local', { recursive: true, mode: 0o700 })
  console.log('Downloading LiveKit ' + release + ' for ' + target)
  execFileSync(
    'curl',
    ['-fLsS', '--retry', '2', ...(mac ? ['-H', 'Authorization: Bearer QQ=='] : []), url, '-o', archive],
    { stdio: 'inherit' },
  )
  if (createHash('sha256').update(fs.readFileSync(archive)).digest('hex') !== sha)
    throw new Error('LiveKit checksum mismatch')
  execFileSync('tar', ['-xzf', archive, '-C', '.local'])
  if (mac) fs.copyFileSync(join('.local/livekit', release, 'bin/livekit-server'), dest)
  fs.chmodSync(dest, 0o755)
  fs.unlinkSync(archive)
  execFileSync(dest, ['--version'], { stdio: 'inherit' })
}
