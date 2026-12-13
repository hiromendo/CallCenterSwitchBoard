#!/bin/zsh
unsetopt BG_NICE
set -eu
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)'; then
  echo 'Install Node.js 24 or newer from https://nodejs.org and reopen this file.'
  exit 1
fi
url=http://127.0.0.1:4173
ready() {
  curl -fsS --max-time 1 "$url/health" 2>/dev/null | grep -q '"service":"switchboard"'
}
if ready; then
  open "$url"
  exit 0
fi
if [[ ! -f node_modules/esbuild/package.json ]]; then npm ci --ignore-scripts --no-fund; fi
node scripts/media.mjs
echo "Keep this window open while using Switchboard. Press Control-C to stop."
(
  for i in {1..50}; do
    if ready; then open "$url"; break; fi
    sleep .3
  done
) &
exec node scripts/start.mjs
