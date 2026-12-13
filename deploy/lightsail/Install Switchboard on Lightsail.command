#!/bin/bash
# Run from Finder on your Mac with Switchboard-self-host.zip in the same folder.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
archive="Switchboard-self-host.zip"
digest="0262079feebd341b4860ff1c9bc6567f87bd2ab436cc31024b91bbd73e02d146"
fail() { printf '\n%s\n' "$*" >&2; exit 1; }
read_field() {
  printf '%s' "$1" >&2
  IFS= read -r value || exit 1
  printf '%s' "$value"
}
valid_ip() {
  [[ "$1" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || return 1
  local part
  local IFS=.
  for part in $1; do
    [[ "$part" == 0 || "$part" != 0* ]] && (( 10#$part <= 255 )) || return 1
  done
  [[ "$1" != 0.* && "$1" != 127.* && "$1" != 169.254.* ]]
}
valid_domain() {
  local name="$1" label
  [[ "$name" =~ ^([a-z0-9-]+\.)+[a-z]{2,63}$ && ${#name} -le 247 ]] || return 1
  local IFS=.
  for label in $name; do
    [[ "$label" != -* && "$label" != *- && ${#label} -le 63 ]] || return 1
  done
}
printf '\nSwitchboard   /   AWS Lightsail browser demo\n\n'
printf 'Use a new, dedicated Ubuntu 24.04 Lightsail server. This installs Docker,\nuploads the app and starts the browser service. Phone and AI stay off.\n\n'
[[ -f "$archive" ]] || fail "Keep this launcher in the same folder as $archive."
[[ "$(shasum -a 256 "$archive" | awk '{print $1}')" == "$digest" ]] || fail "This ZIP does not match the launcher. Use the original matching ZIP."
ip=$(read_field "Paste the server's static public IPv4 address, then press Return > ")
valid_ip "$ip" || fail "Enter the numeric IPv4 address shown in Lightsail."
domain=$(read_field "Domain only, such as example.com (no https or www) > ")
valid_domain "$domain" || fail "Enter your domain in lowercase, with no spaces, slashes, or URL prefix."
desk="desk.$domain"
voice="voice.$domain"
for host in "$desk" "$voice"; do
  addresses=$(dig +time=4 +tries=2 +short A "$host" | sort -u)
  [[ "$addresses" == "$ip" ]] || fail "$host does not yet point directly to $ip. Check the A record, disable proxying for this name, then try again after DNS updates."
  ipv6=$(dig +time=4 +tries=2 +short AAAA "$host")
  [[ -z "$ipv6" ]] || fail "Unexpected IPv6 record for $host. Use a new IPv4-only DNS name for this setup."
done
printf '\nChoose the Lightsail .pem file in the Finder dialog. It stays on your Mac.\n'
pem=$(osascript -e 'POSIX path of (choose file with prompt "Choose the Lightsail private key (.pem) for your server’s region")') || fail "No key selected."
[[ -f "$pem" && ! -L "$pem" && "$pem" == *.pem && -O "$pem" ]] || fail "Choose the .pem you downloaded from Lightsail."
printf '\nTarget server   ubuntu@%s\nWeb addresses   %s and %s\n' "$ip" "$desk" "$voice"
printf 'This restricts key permissions on your Mac and installs the browser demo on that server.\n'
answer=$(read_field 'Type INSTALL to continue, or press Return to cancel > ')
[[ "$answer" == "INSTALL" ]] || exit 0
chmod 400 "$pem"
opts=(-i "$pem" -o IdentitiesOnly=yes -o StrictHostKeyChecking=ask -o HostKeyAlgorithms=ssh-ed25519 -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no -o ForwardAgent=no -o ConnectTimeout=15 -o ServerAliveInterval=15)
target="ubuntu@$ip"
printf '\nOn first connection, verify the SHA256 fingerprint before typing yes.\n'
printf 'In Lightsail choose Connect using SSH, then run this on the server to compare it.\nssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub\n\n'
remote_dir=$(ssh "${opts[@]}" "$target" 'set -eu
  . /etc/os-release
  if [ "$ID" != ubuntu ] || [ "$VERSION_ID" != 24.04 ]; then echo "Use a new Ubuntu 24.04 server." >&2; exit 1; fi
  if [ -e "$HOME/Switchboard" ] && [ ! -f "$HOME/Switchboard/.lightsail-demo" ]; then echo "There is already a Switchboard folder. Stopping to protect it." >&2; exit 1; fi
  sudo -n true
  mktemp -d "$HOME/switchboard-upload.XXXXXXXX"') || fail "Could not verify this Ubuntu server. Check the SSH key region, static IP and port 22 access."
[[ "$remote_dir" =~ ^/home/ubuntu/switchboard-upload\.[A-Za-z0-9]+$ ]] || fail "Unexpected server response. No files sent."
scp "${opts[@]}" "$archive" "$target:$remote_dir/demo.zip"
ssh "${opts[@]}" "$target" bash -s -- "$remote_dir" "$desk" "$voice" "$digest" <<'REMOTE_INSTALL'
set -euo pipefail
umask 077
upload=$1
desk=$2
voice=$3
checksum=$4
cd "$upload"
printf '%s  demo.zip\n' "$checksum" | sha256sum -c -
if command -v cloud-init >/dev/null; then
  cloud-init status --wait || { echo 'Check cloud-init status in the Lightsail browser terminal.'; exit 1; }
fi
install_packages() {
  sudo -n env DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=120 install -y "$@"
}
if ! command -v unzip >/dev/null || ! command -v openssl >/dev/null || ! sudo -n docker compose version >/dev/null 2>&1; then
  sudo -n apt-get update
  install_packages ca-certificates curl openssl unzip
fi
if ! sudo -n docker compose version >/dev/null 2>&1; then
  if command -v docker >/dev/null; then echo 'Existing Docker installation lacks Compose. Stopping to protect the current setup.'; exit 1; fi
  sudo -n install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o docker.asc
  sudo -n install -m 0644 docker.asc /etc/apt/keyrings/docker.asc
  cat > docker.sources <<DOCKER_SOURCE
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: noble
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
DOCKER_SOURCE
  sudo -n install -m 0644 docker.sources /etc/apt/sources.list.d/docker.sources
  sudo -n apt-get update
  install_packages docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
sudo -n systemctl enable --now docker
if [ ! -e "$HOME/Switchboard" ]; then
  unzip -q demo.zip
  cd Switchboard
  chmod +x deploy/init.sh
  ./deploy/init.sh "$desk" "$voice"
  printf '%s\n' "$checksum" > .lightsail-demo
  cd ..
  mv -T Switchboard "$HOME/Switchboard"
fi
cd "$HOME/Switchboard"
if [ "$(cat .lightsail-demo)" != "$checksum" ] || ! grep -Fxq "DESK_HOST=$desk" .env || ! grep -Fxq "VOICE_HOST=$voice" .env; then
  echo "This server is set up for a different release or domain. No app changes made."
  exit 1
fi
sudo -n docker compose config --quiet
sudo -n docker compose up -d --build
sudo -n docker compose ps
REMOTE_INSTALL
printf '\nWaiting for HTTPS certificates and the web desk. This may take a few minutes.\n'
healthy=false
for n in {1..40}; do
  if curl -fs --max-time 6 "https://$desk/health" | grep -q '"service":"switchboard"' && curl -fs --max-time 6 "https://$voice/" >/dev/null; then
    healthy=true
    break
  fi
  sleep 5
done
[[ "$healthy" == true ]] || fail "The installation ran but HTTPS is not ready. Check ports 80/443 and both DNS records. See the troubleshooting section of the guide."
printf '\nDesk and voice HTTPS checks passed. Visit https://%s/login\n' "$desk"
printf 'This does not verify a real audio call. Use the two-device test in the guide.\n'
answer=$(read_field "Type COPY to place the private administrator key on your Mac clipboard, or press Return to skip > ")
if [[ "$answer" == COPY ]]; then
  admin=$(ssh "${opts[@]}" "$target" "sed -n 's/^ADMIN_KEY=//p' ~/Switchboard/.env")
  [[ "$admin" =~ ^[a-f0-9]{64}$ ]] || fail 'Could not retrieve the administrator key.'
  printf '%s' "$admin" | pbcopy
  unset admin
  printf 'Paste it into a password manager and the login page. Clear the clipboard afterward. Never share this key.\n'
fi
open "https://$desk/login"
