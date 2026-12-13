# CallCenterSwitchBoard

A self-hosted voice desk for teams that share client calls. It uses LiveKit for WebRTC conferences, LiveKit SIP for phone service, React for the browser app and SQLite for contacts and call records. The repository retains its [Apache 2.0 license](LICENSE). Switchboard application code carries its original [MIT license](LICENSE-MIT). Third-party components retain their own licenses.

**[Deploy on a server](deploy/SELF-HOST.md)** for remote clients or follow the [AWS Lightsail walkthrough for Mac](deploy/lightsail/SETUP.md). The local launcher is for trying the workflow on one trusted computer.

![Switchboard call desk](docs/call-desk.png)

## Telnyx and optional Vapi

Open **Call routing** in the administrator sidebar. Choose a team, select its domestic market (US, Mexico or Guatemala), and choose human only, AI first, or human first with delayed AI pickup. A preview shows the greeting and human handoff path. Local mode saves these rules for preview without contacting a provider.

[Set up Telnyx, optional Vapi and human handoffs](deploy/TELNYX-VAPI.md). Use one private deployment per client company. Telnyx and Vapi are commercial services with separate accounts and charges.

![Customer routing settings](docs/routing.png)

## Try it on this Mac

Open **Start Switchboard.command**, then visit [the call desk](http://127.0.0.1:4173). The launcher checks for Node 24 or later, installs missing dependencies, starts a private LiveKit process, and opens the browser. Keep its Terminal window open. Control-C stops both services. If the desk was already running, the launcher only opens it.

1. Choose **Audio settings** and test your mic and speaker. Use headphones when testing multiple tabs.
2. Select **Share queue link** and **Open link**. Enter a test name in the client tab and choose **Join queue**. Switch back to the desk and answer. You can mute, hold, open a keypad, write notes or transfer to another queue.
3. Choose **Invite** and open that link in another tab. Approve the new person with **Admit**. Only the host sees admission requests. For a fresh meeting choose **Start conference** on the desk.
4. Choose **End call**, confirm, and save an outcome. Review **Call history** and **Reports**.
5. Use **Team queues** to rename Support, Sales and Billing, add another team, replace a link or pause incoming alerts. Use **Agents** to create individual access keys. Keep each key private. Sign in at `/login` in a separate browser profile to test an agent’s queue assignments.

A queue link stays valid until an administrator replaces it. Conference links expire when the call ends or transfers. Clients need a microphone and a modern web browser. No client account is needed. You share links yourself.

**Local mode** binds the desk to 127.0.0.1 and lets anyone using that machine open the administrator desk. Keep real client data out of this mode. Local links work only on this machine. Do not put a tunnel or reverse proxy in front of it. The deployment uses a separate database, authenticated accounts and HTTPS.

## Operating model

- The human queue shows the oldest waiting calls first. Available agents pick a call. The server assigns it to one agent, even if two answer at the same time. One agent can host one call at a time. Keep one desk tab per agent.
- An agent can belong to several queues, pause a single queue, or set Away globally. Every agent sees the names of transfer destinations. Caller details, history and contacts are limited to assigned queues. All assigned agents can see the queue's notes. The administrator sees all teams.
- A transfer sends the call and notes to another queue and disconnects the current agent. This is a direct handoff. It does not create a private consultation with the next agent. The final team owns the history entry.
- Hold pauses the host's mic and incoming sound. Browser clients also pause their sound and see a hold message. Telephone participants in the same conference can still hear each other. Use a separate call for private discussions.
- Agents can add browser guests and, once enabled, dial participants into the same room. A guest who leaves does not close the room for other participants. The host ends the call and sets the outcome. No recording or transcription is enabled.
- Reports use the most recent 1,000 ended calls visible to the agent, and count hosted rooms and attempted outbound calls as handled. Duration includes time on hold and time the host waited for participants, and excludes time queued. Use the carrier's records for billing.
- Designed as a single-server pilot. Calls in progress are interrupted by server restarts. Client browser tickets and staff sessions expire on restart. There is no high availability, predictive dialer, IVR, SMS, supervisor monitoring, scheduled conference PIN, or automated callback system.

## Local development

Requires Node 24+, npm, curl and tar. The installer pins the SHA-256 of LiveKit 1.14.0 for Apple Silicon on macOS 27 and for Linux arm64/x64. On another system install a compatible [LiveKit server](https://docs.livekit.io/transport/self-hosting/local/) and set `LIVEKIT_BIN` to the executable's absolute path.

```sh
npm ci --ignore-scripts
npm start
```

The local database lives in `data/switchboard.sqlite`. Media setup uses `.local/`. Both are excluded from the source package. For a different port set `PORT` or `MEDIA_PORT` before launching. The default audio service uses ports 17980–17982. Rebuild and restart after edits.

## Verification

```sh
npm test
npm run test:browser
```

The browser test starts a temporary server on 4183 and uses installed Google Chrome with generated microphone audio. It checks three participants, guest admission, cross-team transfers, authorization, wrap-up and the mobile layout. Its files go to `test-results/`.

The SIP integration test includes a local stand-in for Vapi's WebSocket. It verifies audio in both directions, keypad 0 escalation and agent takeover of a browser caller. The test uses a Docker **internal** network without published ports. It creates private test trunks, sends audio across a phone call between two in-network endpoints and checks that both receive non-silent audio. No carrier credentials or real numbers are used.

```sh
docker build -t switchboard-desk:local .
docker build -t switchboard-sip-check:local -f tests/Dockerfile tests
docker compose -f tests/stack.yaml up --abort-on-container-exit --exit-code-from check
docker compose -f tests/stack.yaml down
```

## Design references

The workflows draw on [Five9 agent call management](https://documentation.five9.com/bundle/agent-desktop-plus/page/agent-desktop-plus/hot-keys/call-management.htm), [Five9 transfers](https://documentation.five9.com/bundle/agent-desktop-plus/page/agent-desktop-plus/calls/transferring-calls.htm), [3CX queue calling links](https://www.3cx.com/docs/manual/call-center-queues/) and [agent queue status](https://www.3cx.com/docs/pbx-queue-status/). Switchboard is independent software and does not connect to either vendor.
