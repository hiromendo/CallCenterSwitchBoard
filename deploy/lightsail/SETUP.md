# Your first Switchboard demo on AWS Lightsail

**Goal** — Open the desk on your Mac, open a queue link on a phone using cellular data and talk in both directions. The first setup uses human browser calls. It leaves paid phone and AI services off.

### Prepare your Mac files

If you already have the original matching installer and ZIP, keep them together and go to step 1. For a fresh Git checkout, run these commands in Terminal from the root of your trusted clone. They make a ZIP of the current commit and a matching copy of the [installer](Install%20Switchboard%20on%20Lightsail.command) in a new local folder. Review the commit before packaging. The installer checks the ZIP against the hash embedded in its copy.

```bash
(
  set -eu
  mkdir -p dist
  bundle=$(mktemp -d dist/lightsail.XXXXXXXX)
  archive="$bundle/Switchboard-self-host.zip"
  launcher="Install Switchboard on Lightsail.command"
  git archive --format=zip --prefix=Switchboard/ --output="$archive" HEAD
  digest=$(shasum -a 256 "$archive" | awk '{print $1}')
  sed "s/^digest=.*/digest=\"$digest\"/" "deploy/lightsail/$launcher" > "$bundle/$launcher"
  chmod 700 "$bundle/$launcher"
  open "$bundle"
)
```

Keep the ZIP compressed and beside the generated installer. Never put keys, phone records or customer files in the repository.

## 1. Create an AWS account and a cost alert

1. Visit [AWS](https://aws.amazon.com/) and choose **Create account**. If you have an account, sign in. Verify your email and complete the contact, payment and identity prompts AWS shows. Set up [multifactor authentication](https://docs.aws.amazon.com/IAM/latest/UserGuide/enable-mfa-for-root.html). Keep sign-in codes and keys private.
2. If AWS offers a Free plan and it lets you create the selected server, you can use it for the demo. Watch its expiration date. The [Free plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) closes after six months or when the credits are used up, whichever comes first. A paid plan continues billing after credits expire. Basic support is sufficient.
3. In the AWS console search for **Budgets**. Choose **Create budget → Use a template (simplified) → Monthly cost budget**. For a new demo-only account, enter **$30**, add your email and save. This is an [alert](https://docs.aws.amazon.com/cost-management/latest/userguide/budget-templates.html), not a hard spending cap. A domain, taxes, snapshots, extra traffic and other resources can add cost.

## 2. Create one server

Open [Lightsail](https://lightsail.aws.amazon.com/) → **Instances → Create instance**. AWS calls a virtual server an instance. Use these settings on the [creation screen](https://docs.aws.amazon.com/lightsail/latest/userguide/getting-started-with-amazon-lightsail.html).

| Setting | Select |
| --- | --- |
| Location | US East (N. Virginia), us-east-1, if available. Keep the default zone. |
| Platform | Linux/Unix |
| Blueprint | OS Only → Ubuntu 24.04 LTS |
| SSH key | Default key for this region |
| Launch script | Leave blank |
| Network | Dual-stack, with a public IPv4 address |
| Plan | Standard Linux, 4 GB memory, 2 vCPUs, 80 GB SSD |
| Name and quantity | switchboard-demo, one instance |

Check the [price](https://aws.amazon.com/lightsail/pricing/) before clicking **Create instance**. The selected plan lists $24/month before credits. This starts a billable resource. Wait for **Running**.

## 3. Give the server a fixed address

In the left navigation choose **Networking → Create static IP**. Select the same region, attach it to **switchboard-demo**, name it **switchboard-ip** and choose **Create**. Copy the new IPv4 address, four numbers separated by dots. Use it everywhere below. A blue pushpin next to the address confirms it is [attached](https://docs.aws.amazon.com/lightsail/latest/userguide/lightsail-create-static-ip.html).

## 4. Set the firewall

Return to **Instances → switchboard-demo → Networking**. In **IPv4 firewall**, edit existing rules with the pencil or choose **Add rule**. Use one rule per row. Use **Custom** to enter a port that has no preset. Save each rule. [AWS firewall instructions](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-editing-firewall-rules.html)

| Application | Protocol | Port | Allowed source |
| --- | --- | --- | --- |
| SSH | TCP | 22 | Restrict to your Mac network's public IPv4 address. Also check **Allow Lightsail browser SSH/RDP** for the next step. |
| HTTP | TCP | 80 | All IPv4 addresses |
| HTTPS | TCP | 443 | All IPv4 addresses |
| Custom | TCP | 7881 | All IPv4 addresses |
| Custom | UDP | 7882 | All IPv4 addresses |
| Custom | UDP | 3478 | All IPv4 addresses |

Use your current network's public IP for SSH, distinct from the server address. Check that there is no other unrestricted SSH rule. This walkthrough uses IPv4. Under **IPv6 firewall**, remove unrestricted SSH access as well. Leave other ports closed. The browser demo does not need SIP ports.

## 5. Connect your domain name

Use a domain you control with two unused names. If you do not have one, you can [register a domain through Lightsail](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-register-new-domain.html) for an additional fee. If you already have a website, leave its existing records and nameservers alone.

In the service managing your domain's DNS records, choose **Add record** twice. If the domain were example.com, you would create these entries.

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| A | desk | Your new static IPv4 | Default |
| A | voice | Same static IPv4 | Default |

Some providers ask for the full names desk.example.com and voice.example.com. Use your domain instead of example.com. For Cloudflare, select **DNS only** for these records. Use no AAAA records for these two names. Allow time for the changes to reach your Mac. The installer checks both names before uploading the app.

## 6. Download the key and verify the server

1. Open the Lightsail account menu in the top bar → **Account → SSH keys → Default keys**. Click the download icon for the server's region. Keep the [private key file](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-managing-ssh-keys.html) ending in .pem on your Mac. Do not send it in chat.
2. On the instance select **Connect using SSH**. A terminal opens in the browser. Paste the single line below and press Return. Leave the window open so you can compare the server fingerprint.

```sh
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

The value beginning with SHA256 identifies the server. This command displays the public fingerprint and does not change the key.

## 7. Install from your Mac

In Finder open **Install Switchboard on Lightsail.command**. Use a new, dedicated server. The helper checks the ZIP and DNS records, asks you to select your .pem file, then shows the destination. It restricts the selected key to owner-read access on your Mac.

1. Paste the static IPv4 address and press Return.
2. Type your domain only, such as `example.com`. Omit `https://`, `www`, `desk` and `voice`.
3. Choose your downloaded .pem file. Confirm the server details and type **INSTALL**.
4. At the first SSH prompt compare the SHA256 fingerprint with the browser terminal. Type **yes** only if they match. Stop if they differ.
5. Leave the window open while the helper uploads the ZIP over SSH, installs [Docker](https://docs.docker.com/engine/install/ubuntu/), generates private server settings, starts the containers and checks HTTPS on both addresses. Only the app ZIP is uploaded. The .pem file stays local.
6. When the checks pass, type **COPY** if you want the Switchboard administrator key on your Mac clipboard. Paste it into a password manager, then into the sign-in screen at `https://desk.example.com/login` with your actual domain. Copy something harmless afterward to replace the clipboard contents. This key is separate from your AWS login.
7. If you skip COPY, the private administrator key is the ADMIN_KEY line of `~/Switchboard/.env` on the server. You can view just that key in the private Lightsail SSH terminal using `sed -n 's/^ADMIN_KEY=//p' ~/Switchboard/.env`. Do not screen-share or send the result.

## 8. Run the first customer experience test

- On your Mac, sign in, check **Audio settings** and set yourself to **Available**. Leave the desk open.
- Go to **Team queues → Support → Share → Copy link**. Open only that queue link on your phone. Turn off Wi-Fi for this test. Keep the Mac on its normal network and wear headphones.
- Enter a test name, allow microphone access and tap **Join queue**. On your Mac, choose **Answer**. Check audio in both directions. End the call and look for it under **Call history**.
- For a sales demo, share the queue link with the customer. Use **Agents** to create a limited staff account if they should experience answering calls too. Keep the administrator key private.
- For AI and real phone numbers, follow the [Telnyx and Vapi guide](../TELNYX-VAPI.md), also included inside the ZIP. Test with your own approved numbers before inviting customers.

## If you get stuck

| Symptom | Check |
| --- | --- |
| Server missing | Confirm that Lightsail shows the region where you created it. |
| DNS check failed | Make sure each name points to the attached static IPv4. Check that proxying is off and retry after DNS updates. |
| SSH times out | Check the port 22 rule. If you changed Wi-Fi or VPN, update the permitted address. |
| Permission denied | Confirm you selected the regional key for this server and the Ubuntu image. |
| HTTPS does not start | Confirm TCP 80 and 443 are open and both names resolve. In Lightsail browser SSH run `cd ~/Switchboard && sudo docker compose ps`. |
| Login works but audio fails | Confirm microphone permissions, voice DNS, TCP 7881 and UDP 7882 and 3478. Try a second network. Some restricted business networks need additional TURN/TLS configuration. |

## When the demo is finished

If you want to keep the demo available, leave the instance running. If retiring it, back up any records you need before deleting it. [AWS continues to bill stopped Lightsail instances](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html). To end those charges, delete the demo instance and release its unused static IP. Remove the two DNS records and check for any snapshots, extra disks or domain renewals you no longer need.
