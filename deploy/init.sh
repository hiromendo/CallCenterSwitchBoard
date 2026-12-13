#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
if [ "$#" -ne 2 ] || [ "$1" = "$2" ]; then
  echo "Usage: ./deploy/init.sh desk.example.com voice.example.com" >&2
  exit 2
fi
for domain in "$1" "$2"; do
  printf '%s\n' "$domain" | grep -Eq '^([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$' || { echo "Use DNS names in lowercase without a scheme or port."; exit 2; }
done
if [ -e .env ]; then echo "Keeping existing .env. Edit it in place to change your deployment."; exit 1; fi
admin=$(openssl rand -hex 32)
key=SB$(openssl rand -hex 10)
secret=sb$(openssl rand -hex 32)
set -C
cat > .env <<CONFIG
DESK_HOST=$1
VOICE_HOST=$2
ADMIN_KEY=$admin
ADMIN_NAME=Administrator
WORKSPACE_NAME=Switchboard
LIVEKIT_API_KEY=$key
LIVEKIT_API_SECRET=$secret
SIP_PROVIDER=telnyx
TELNYX_API_KEY=
TELNYX_CONNECTION_ID=
VAPI_PRIVATE_KEY=
VAPI_CONCURRENCY=3
VAPI_MAX_SECONDS=300
SIP_INBOUND_ID=
SIP_OUTBOUND_ID=
SIP_ALLOWED_PREFIXES=
CONFIG
echo "Created private .env. Save ADMIN_KEY in a password manager. Start with docker compose up -d --build"
