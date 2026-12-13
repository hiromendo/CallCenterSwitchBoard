# Self-host Switchboard

Run one private company workspace on a dedicated Linux server. Start with browser calls, then add telephone service when you have a SIP carrier. The [operator guide](../README.md) covers daily use. This is a single-server pilot with manual pickup by agents. It has no automatic server failover. For domestic numbers and hybrid agents, use the [Telnyx and Vapi setup](TELNYX-VAPI.md) after step 2.

## What to get

| Item | How to choose |
| --- | --- |
| Linux virtual machine | A dedicated server with a public IPv4 address near your callers. For a small pilot start with 2 vCPUs and 4 GB RAM, then load-test at your anticipated concurrency. This is a starting estimate. |
| Domain | Use two DNS names you control, such as `desk.example.com` and `voice.example.com`. Both point directly to the same server. |
| Administrator access | Install [Docker Engine with Compose](https://docs.docker.com/engine/install/), OpenSSL, and unzip on the server. Use SSH keys, restrict administration to trusted people, and keep the server patched. |
| Phone service, optional | For independent inbound teams, request one direct number per queue from a business SIP carrier. Ask for IP-based inbound calling, the carrier’s signaling and RTP networks, the outbound termination address, and the supported caller IDs. Hosting, domain, number rental and phone minutes may cost money. |

The web desk uses Node and SQLite. LiveKit carries audio. Valkey stores LiveKit state and SIP routing. Caddy terminates HTTPS. The optional LiveKit SIP process connects your carrier to the call rooms. There is no Five9 or 3CX account requirement.

## 1. Set up DNS and the firewall

Create DNS A records pointing both names directly at the server. Disable HTTP proxying on both. Only add AAAA records if IPv6 works end to end. The included Compose file uses **host networking on Linux**. Use an otherwise dedicated host. Enforce inbound restrictions at the cloud firewall as well as on the host.

| Inbound traffic | Allowed sources | Purpose |
| --- | --- | --- |
| TCP 22, or your SSH port | Your administration IPs | Server administration |
| TCP 80 and 443 | Internet | Caddy certificates, web desk and secure audio signaling |
| UDP 7882 and TCP 7881 | Internet | Direct WebRTC audio and TCP fallback |
| UDP 3478 | Internet | Built-in TURN over UDP |
| UDP and/or TCP 5060, only with phone service | Carrier signaling ranges | SIP calls |
| UDP 10000–20000, only with phone service | Carrier media ranges | Phone audio |

Keep TCP 4173, 6382 and 7880 private. No container management interface should be public. The audio configuration uses UDP multiplexing. Networks that allow only encrypted TCP 443 may need [TURN over TLS](https://docs.livekit.io/transport/self-hosting/deployment/), which is not part of this template. Test from your clients’ networks. See [LiveKit's port reference](https://docs.livekit.io/transport/self-hosting/ports-firewall/).

## 2. Start browser service

Copy the source ZIP to the server. Example from the folder containing the archive, using an SSH account named `deploy` with Docker access.

```sh
scp Switchboard-self-host.zip deploy@desk.example.com:~/
ssh deploy@desk.example.com
unzip Switchboard-self-host.zip
cd Switchboard
chmod +x deploy/init.sh
./deploy/init.sh desk.example.com voice.example.com
```

Substitute your DNS names everywhere. The script creates a private `.env` with random keys and refuses to overwrite it. Open that file with a terminal editor. Save `ADMIN_KEY` in your password manager. Set `WORKSPACE_NAME` and `ADMIN_NAME` as desired. Leave the phone fields empty until you configure a carrier. Keep this file out of chat, source control and public backups. Do not copy the local Mac database to this server.

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl -fsS https://desk.example.com/health
```

Allow time for the first build and certificate issuance. The health check should return `{"ok":true,"service":"switchboard"}`. If it fails, review `docker compose logs --tail 60 proxy desk livekit` privately. Logs can contain identifiers. Verify both DNS names, the firewall and whether another service occupies ports 80 or 443.

1. Open `https://desk.example.com/login` and use your **ADMIN_KEY**. Do not share that key with agents.
2. In **Team queues**, rename the example queues to match your teams or create more. A queue link goes to one team. Rotate a link to retire a published URL.
3. In **Agents**, create one account per person and select only their queues. Privately send each agent the sign-in URL and their unique key, shown once. Rotate or revoke a key from that page. Sessions last up to 12 hours. Sign in again before a long shift.
4. Share a queue link with a colleague on a second network. Answer, confirm audio in both directions, invite a third person and transfer to a second agent. Confirm that the original team loses access to the active call. Test each team's links before giving them to clients.
5. For a private conference, click **Start conference**, choose the host team and share its invitation from **Invite**. Approve each expected guest. Names are self-reported. Verify participants independently before discussing sensitive topics.

## 3. Connect regular phone numbers

**For Telnyx, follow [the Telnyx configuration](TELNYX-VAPI.md) in place of this section.** For a different SIP carrier, set `SIP_PROVIDER=custom` in `.env`. You can defer this section. Browser calls work without any phone setup. To use the dial pad, use a SIP trunk with IP or digest-authenticated outbound termination and IP-restricted inbound calls. A registration-only residential SIP account or a mobile phone number by itself is insufficient for this template.

1. Obtain the numbers and carrier configuration. Enable inbound and outbound calling at the provider. Set spending caps and allowed destinations there. Restrict inbound network access as in step 1. This is not an emergency calling service.
2. Assign each team's DID, including `+` and country code, in **Team queues → Edit**. Use only numbers the carrier has authorized. Use a single default queue if you have only one number. Browser queues remain separate. A shared number with a voice menu would require additional IVR routing.
3. Make a private copy of the example configuration.

```sh
umask 077
cp deploy/carrier.example.json carrier.json
chmod 600 carrier.json
```

Edit `carrier.json` on the server. Replace **every example**. Set `numbers` to the list of your authorized DIDs, `sourceNetworks` to the carrier's inbound signaling IPs or CIDRs, `address` to the termination hostname and optional port without a URI scheme, and `transport` to the carrier's outbound transport, `tcp`, `udp` or `tls`. Supply both credentials for digest authentication or leave both empty for source IP authentication. Keep carrier credentials private. This template accepts inbound SIP on port 5060. It does not provision inbound TLS or require SRTP. Confirm transport and privacy requirements with your carrier before handling real client calls.

```sh
docker compose --profile phone up -d
docker compose exec -T desk node scripts/trunks.mjs < carrier.json
```

The command creates the inbound and outbound trunks and an **individual** dispatch rule with prefix `sb-in-`. It prints two trunk IDs. Copy them to the matching `SIP_INBOUND_ID` and `SIP_OUTBOUND_ID` fields in `.env`. Set `SIP_ALLOWED_PREFIXES` to a comma-separated list of approved destinations, for example `+1415,+1650` for two area codes. The desk also checks each number against the queue country because +1 covers several countries. Restrict destinations at the carrier as well. Empty means outbound calling is off. The script reuses matching named trunks. It does not update existing secrets, transport or rules. Use the [LiveKit SIP APIs](https://docs.livekit.io/reference/telephony/sip-api/) for later carrier changes.

```sh
docker compose --profile phone config --quiet
docker compose --profile phone up -d
docker compose --profile phone ps
```

At the carrier, route each DID to the server's public SIP address on port 5060. Have the provider deliver the full called number in E.164 format, such as `+14155550100`. The server checks the inbound trunk ID and the called number. An unmatched number on the configured trunk is disconnected. Every inbound call gets a separate room. Avoid SIP forwarding loops.

**Pilot check** — Call each DID from a phone you control. Confirm the right desk rings, another queue cannot see the call, and audio works both ways. Try hold, resume, transferring, a browser guest, phone keypad tones and hangup. Test the outbound caller ID by calling your own approved number. Confirm disconnect and duration at the carrier. A phone caller may hear ringback while waiting. Carrier timeouts can end the call before the app's 30-minute queue limit. A phone participant joins the live conversation on answer, including when voicemail picks up.

## 4. Operations and limits

- The desk keeps call metadata, contact details, notes and hashed access keys in the `calls` volume. No recording is enabled. The `store` volume holds routing data and can contain trunk secrets. Caddy uses the `certificates` and `caddy_config` volumes. Protect all volumes, backups and credentials. Use encrypted disks and restrict Docker access. Define retention and deletion procedures before collecting real data. The app does not automatically purge history.
- Before updates, schedule downtime and finish active calls. Back up the four volumes and `.env` using an encrypted server snapshot with the services stopped. Test restoration on an isolated machine. Keep your source version with the backup. Do not run `docker compose down -v` on a live installation, as that discards named volumes.
- Use `docker compose --profile phone stop` to stop all services. Restart with `docker compose up -d --build` for browser service or `docker compose --profile phone up -d --build` for phone service. A restart ends ongoing calls and signs agents out. The Mac launcher is independent of Docker.
- Do not expose the Mac launcher, use development keys on the server, or run multiple desk replicas. This version uses one application process, local persistent storage and polling. It has individual key sign-in with no MFA. For a larger deployment, add identity controls, monitoring, redundancy and load testing. Review the system against your data handling requirements before using sensitive records.
- Validation included Chrome sessions on a single Mac and an isolated Docker SIP loopback. Internet NAT behavior, public certificate issuance, your carrier, real PSTN audio and concurrent production traffic require separate verification.

See the [LiveKit self-hosting overview](https://docs.livekit.io/transport/self-hosting/), [SIP deployment notes](https://docs.livekit.io/transport/self-hosting/sip-server/), [dispatch rules](https://docs.livekit.io/telephony/accepting-calls/dispatch-rule/) and [phone participant attributes](https://docs.livekit.io/reference/telephony/sip-participant/) for the underlying components.
