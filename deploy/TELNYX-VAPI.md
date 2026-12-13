# Telnyx and optional Vapi setup

Switchboard connects phone callers through Telnyx SIP and browser callers through WebRTC. LiveKit keeps the original caller in a private room. The AI participant exchanges audio with Vapi over a secure WebSocket. When a human takes over, Switchboard stops the AI stream and gives that agent access to the same call. Vapi needs no phone number, Telnyx login or public webhook for this flow.

**Use a separate deployment per customer.** Give each customer a dedicated server, database, LiveKit credentials, carrier connection, Vapi organization or scoped account and administrator key. Teams within one customer share an administration boundary. Do not use team queues to separate unrelated companies.

## 1. Choose how the customer answers calls

Open **Call routing** as the administrator. Pick a team, set its domestic calling country and local number, and save. The browser language follows the selected language. The administrator and agent interface is in English.

| Mode | What happens |
| --- | --- |
| Human only | The next available agent can answer. This is the default. |
| AI first | An eligible inbound caller connects to the team's Vapi assistant. A human can take over from the Active tab. |
| Human first | The call waits for a human for 5–120 seconds. If nobody answers, AI picks up on the next routing check, normally within another 2.2 seconds. |

Enable browser and inbound phone channels separately. Browser guests must explicitly opt in to send audio to AI. Phone AI is off by default. If enabled, the assistant introduces itself as AI and says how to request a person. Connecting audio to Vapi starts before that greeting plays. If prior consent is required, keep this channel off until an appropriate upstream consent process is in place. Outbound dialing and private conference invitations remain human-led.

A guest can select **Talk to a person** or **Hablar con una persona**. A phone caller can press **0** while AI is on the line. An available agent with access to the current queue can use **Call desk → Active → Take over**. The assistant disconnects before human conversation begins. Caller requests, service failures, AI time limits and full AI capacity send the call to the configured human queue. Handoffs never re-enter AI. A handoff still needs a person available to answer. Closing the AI connection while the caller remains is treated as a handoff. Calls left waiting expire after 30 minutes or earlier if the carrier disconnects.

A server without a Vapi key or a team without an assistant ID keeps new calls in the original human queue. Changing settings doesn't move a live call or turn on AI mid-conversation. To stop an active AI call without hanging up on the caller, use **Take over**. Existing delayed-pickup timers are canceled when that team's routing is saved.

## 2. Activate domestic phone service

Start with [the Linux and HTTPS steps](SELF-HOST.md). Use a Telnyx account and phone numbers authorized for the customer.

- **United States** — choose an eligible US geographic number. US dialing allows US local fixed and mobile numbers, excluding Canadian and other non-US destinations sharing +1.
- **Mexico** — choose an eligible +52 number. Local dialing uses ten digits without a leading mobile 1. See [Mexico number documentation](https://support.telnyx.com/en/articles/5466793-mexico-did-requirements).
- **Guatemala** — choose an eligible +502 number. Local dialing uses eight digits. The customer's business may need registration, tax and local address documents. See [Guatemala number documentation](https://support.telnyx.com/en/articles/15397771-guatemala-did-requirements).

For Mexico and Guatemala select numbers with [Telnyx Local Calling](https://support.telnyx.com/en/articles/6622229-pstn-replacement-local-calling-with-telnyx) enabled. Verify availability, permitted call-center traffic, caller ID and the domestic rate with Telnyx. Switchboard checks number format and country. Only the carrier can confirm the actual route and tariff.

1. In [Telnyx Mission Control](https://portal.telnyx.com/), create an FQDN SIP connection with inbound and outbound calling. Set the FQDN to your public SIP host, for example `voice.example.com`, port 5060, DNS type A, transport TCP. Use +E.164 for both caller and destination formats. Use a dedicated SIP username and password. See the [LiveKit Telnyx guide](https://docs.livekit.io/telephony/start/providers/telnyx/).
2. Attach a voice profile with destinations restricted to the customer's country and appropriate spending and concurrency limits. Check [Telnyx voice profile permissions](https://support.telnyx.com/en/articles/4320411-more-about-outbound-voice-profiles). Assign the approved numbers to that connection. Configure the firewall from the current [Telnyx signaling and RTP ranges](https://support.telnyx.com/en/articles/1130687-whitelisting-telnyx-ip-addresses). Do not copy webhook IPs into the SIP list.
3. In the deployed project root, create a private carrier file.

```sh
umask 077
cp deploy/telnyx.example.json carrier.json
chmod 600 carrier.json
```

4. Replace the example number with the team's authorized number, including its country code. Include every number on this trunk in `numbers`. Fill in `sourceNetworks` with your Telnyx SIP signaling IPs or CIDRs, and enter the dedicated SIP username and password. The setup requires the Telnyx TCP endpoint, restricts inbound signaling and sends the `X-Telnyx-Username` header for digest authentication. The private API key is separate from SIP credentials.
5. Start the optional phone service and create the LiveKit trunks. This provisions LiveKit only. It never purchases, ports, or reassigns Telnyx numbers.

```sh
docker compose --profile phone up -d --build
docker compose exec -T desk node scripts/trunks.mjs < carrier.json
```

6. Copy the two printed trunk IDs into the matching fields in the server's private `.env`. Use only the needed prefix for each deployment. For example, for a Mexico customer use the following settings with the actual IDs. The same pattern uses `+502` for Guatemala and `+1` for the US. More restrictive area prefixes are supported. An empty list disables dialing.

```dotenv
SIP_PROVIDER=telnyx
SIP_INBOUND_ID=
SIP_OUTBOUND_ID=
SIP_ALLOWED_PREFIXES=+52
TELNYX_API_KEY=
TELNYX_CONNECTION_ID=
```

7. Optionally enter the Telnyx API v2 key and FQDN connection ID to enable **Check Telnyx number**. This makes a read-only lookup for the exact number and compares its connection assignment. It never sends your API key to the browser. **Check SIP configuration** independently checks both LiveKit trunks, the local number, individual dispatch rule and Telnyx header. A successful lookup does not establish call quality or account approval.
8. Apply the configuration when there are no calls in progress. Set the same number under **Call routing**. The desk only dials with a local caller ID included on the configured outbound trunk.

```sh
docker compose --profile phone config --quiet
docker compose --profile phone up -d
```

The template uses TCP SIP and RTP. It does not require encrypted phone media. Review your organization's transport requirements before taking live calls. Existing custom SIP deployments that do not use Telnyx should set `SIP_PROVIDER=custom` and use their existing trunk configuration.

## 3. Add Vapi when ready

1. In the [Vapi dashboard](https://dashboard.vapi.ai/) create an assistant. Choose a voice, language-capable transcriber and model for the customer. Use a standard voice assistant with WebSocket audio. Start with no external actions or automated phone transfers.
2. Add this template to the assistant's system prompt, then customize it for the business. Keep the placeholders as written.

```text
You support the {{switchboardTeam}} team. Speak in {{switchboardLanguage}}.
You are an AI assistant. Keep answers short and ask one question at a time.
Follow the team's instructions below. Never invent prices, availability or commitments.
{{switchboardInstructions}}
If a caller needs a person, explain that phone callers can press zero
and browser callers can select the human assistance button.
Never request passwords, one-time codes or full payment card details.
```

3. Set the Vapi private API key only on the deployed server. The two limits below are the defaults for the entire customer installation. The duration includes setup. Each active assistant can incur Vapi and model charges. Set budget limits at the provider.

```dotenv
VAPI_PRIVATE_KEY=
VAPI_CONCURRENCY=3
VAPI_MAX_SECONDS=300
```

4. Restart with the Compose command above. For browser-only deployments omit `--profile phone`. The local Mac launcher deliberately ignores private provider keys because it lets anyone on the machine open the administrator desk.
5. In **Call routing**, choose **AI first** or **Human first**. Paste the assistant's UUID, then use **Check assistant**. Set the name, English or Spanish greeting, team instructions and handoff queue. Vapi voices and recognition language must also be configured in Vapi. Instructions apply only when the saved assistant references the variable. Save the rule. The preview shows the intended path even when service keys are missing.

The integration uses [Vapi WebSocket transport](https://docs.vapi.ai/calls/websocket-transport) with raw mono 16 kHz PCM and [per-call assistant overrides](https://docs.vapi.ai/assistants/assistant-overrides). It sends the caller's live audio, team name, language, greeting and instructions. It excludes contacts, notes and telephone numbers from its API payload. It requests disabled Vapi recording, logging and stored transcript artifacts. Review provider retention, tools and subprocessors independently. Avoid personal data in free-text settings. Switchboard does not save audio or transcripts.

When Vapi emits final user transcript events, a small English/Spanish phrase matcher can also trigger human assistance. The optional client-side function name `request_human` is recognized if emitted on the socket. Keypad 0, the browser button and agent takeover do not depend on speech recognition. No external tool URL or separate SIP forwarding number is required.

## 4. Acceptance test before client use

- Use test numbers controlled by the customer. Check domestic inbound calls, outbound caller ID and callback routing. Confirm international destinations are rejected at both layers. The number and profile checks do not place a call.
- Start with a browser guest who declines AI. Confirm a person can answer. Repeat with opt-in and test both pickup policies. Verify the actual Vapi voice, greeting and custom instructions in both languages you plan to support.
- Call the queue by phone, wait for the AI introduction and press 0. Have a human answer and verify audio both ways. Repeat with an agent choosing **Take over**. Confirm that the Vapi session ends and the human conversation is private.
- Check how the team handles unanswered calls. Stop new AI calls by saving **Human only**. To remove Vapi across the deployment, clear its key and redeploy during downtime.
- Check Telnyx and Vapi billing records, caller ID, and privacy settings before expanding beyond the pilot. No public carrier or live Vapi account is included in this software package.
