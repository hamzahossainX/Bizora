# Bizora × Facebook Messenger — Page Connection Runbook

Step-by-step guide for connecting a Facebook Page to Bizora, from the Page owner's side and from the Bizora side. It also covers deployment and secrets.

> **Status of this document:** Reconciled against the Bizora production codebase and Meta's official Graph API documentation. Dashboard labels reflect Meta App Dashboard conventions.

---

## 1. Two Different Situations

| | **A. Test / own Page** | **B. Customer's Page (production)** |
|---|---|---|
| Who owns the Page | You or your team (has an app role) | A different business |
| Meta app mode | Development | Live |
| Permissions needed | Standard Access is enough | **Advanced Access** via App Review |
| Business Verification | Not needed | Required |
| Tech Provider verification | Not needed | Required for these permissions |
| Connect method | Provisioning command, or Connect Page | **Connect Page** (Facebook Login) only |

Meta states that **Advanced Access** is needed to receive notifications from people who do not have a role on your app, and that it requires App Review. [Meta Webhooks for Messenger]
Apps claimed by a business cannot be used by other businesses for these permissions until that business is verified as a Tech Provider. [Meta Tech Providers]

---

## 2. One-Time Meta App Setup (Bizora platform owner)

Done once per environment. Use **separate Meta apps** for development, staging and production.

1. Create the app at developers.facebook.com and choose the Messenger / Business use case.
2. Note the **App ID** and **App Secret** (App settings → Basic).
3. Add **Messenger API** (Use cases → Customize → Messenger API Settings).
4. Under *Configure webhooks* enter:
   - **Callback URL:** `https://<your-domain>/api/webhooks/meta/messenger/`
   - **Verify token:** the value of `META_VERIFY_TOKEN` (you generate it)
5. Press **Verify and save**. Meta sends a GET handshake and Bizora must answer HTTP 200 with the challenge.
6. Subscribe the webhook field **`messages`** only. Add other fields only when Bizora handles them.
7. Add **Facebook Login for Business** and create a *configuration* that requests these permissions (they appear in Meta's table of supported permissions):
   - `pages_show_list`
   - `pages_manage_metadata`
   - `pages_messaging`
8. Under Facebook Login settings, add the **Valid OAuth Redirect URI** (see section 6).
9. Add a Privacy Policy URL, Terms URL, app icon and data-deletion instructions (Settings → Basic).

---

## 3. Customer Page Requirements (what the Page owner must have)

- A Facebook Page (not a personal profile).
- The connecting person must be a **Page admin**, or have full control of the Page with the task to manage messages. In the Page selection screen only Pages they can manage are listed.
- Messenger enabled on the Page, and no conflicting setup that forbids API access. If the Page uses another chat tool, ask them to disconnect it first.
- Understand the **24-hour rule**: a Page may reply freely to a customer only within about 24 hours of that customer's last message. Later messages need a Meta-approved message tag or template.

---

## 4. Connect a New Page — Production Flow (Connect Page)

This is the flow for every new customer.

### Customer / workspace admin steps
1. Sign in to Bizora and open the workspace.
2. Go to **Integrations → Facebook Page Messenger**.
3. Click **Connect Page**.
4. Facebook Login opens. Sign in, review the permissions and accept.
5. Select the Page to connect (select only the Pages you want Bizora to use).
6. Return to Bizora. The Page appears as **Connected**.
7. Send a test message to the Page from a normal Facebook account. It should appear in **Support → Unified Inbox → Messenger**.
8. Reply from Bizora and confirm it arrives in Messenger.

### What Bizora does behind the scenes
1. Creates a **one-time state** value bound to session, workspace and user.
2. Redirects the user to Facebook Login for Business (with the configuration ID if used).
3. Receives the callback, **re-checks the user's role** in the workspace and **verifies the state** (single use).
4. Exchanges the authorization code for a token on the **server**.
5. Reads the list of Pages the user can manage and returns only safe names and IDs to the browser.
6. When the user selects a Page: obtains that Page's own access token, **encrypts and stores it server-side only**, and saves a Messenger connection tied to the workspace.
7. Subscribes the Page to the app's webhook field `messages` through `POST /{PAGE_ID}/subscribed_apps` with the Page token. Meta's documentation shows this call and says the `pages_manage_metadata` and `pages_messaging` permissions are required. [Meta Webhooks for Messenger]
8. Enforces **one active workspace per Page**. A Page already active elsewhere is rejected.

> Meta's docs note that a field receives webhooks only when it is subscribed at both the app level and the Page level. App-level subscription is the callback setup in section 2. Page-level subscription is step 7 above.

---

## 5. Connect a Test or Own Page (without OAuth)

For development, or if Connect Page is not ready, use the provisioning command. Run every command with the local environment variables:

```bash
export DJANGO_SETTINGS_MODULE=bizora.local_settings
export BIZORA_DATA_DIR="$HOME/.bizora-dev-data"
set -a; . "$HOME/.bizora-dev-data/meta.env"; set +a

python manage.py provision_messenger_page \
  --business-id <WORKSPACE_ID> \
  --page-id <PAGE_ID> \
  --page-name "<PAGE_NAME>"
```

The command asks for the Page token through a **secure prompt** using `getpass`. It is not passed as an argument and it is not written to shell history. Exact command flags: `--business-id <WORKSPACE_ID>` (required), `--page-id <PAGE_ID>` (required), and `--page-name "<PAGE_NAME>"` (optional).

How to get a Page token for a test Page:
1. App Dashboard → Messenger API Settings → *Generate access tokens*.
2. Pick the Page and click **Generate**.
3. Paste it into the prompt. Never put it in code, chat, tickets or commits.

The person who sends test messages needs an **app role** (Administrator, Developer or Tester) while the app is in development mode.

---

## 6. Environment Variables and Secrets

Two kinds of values exist. Do not mix them up.

### A. Platform-level (in env / secret manager)

Same for all customers. One set per environment.

| Variable | Purpose | Notes |
|---|---|---|
| `META_APP_ID` | Meta app identifier | Not secret, but keep per environment |
| `META_APP_SECRET` | Signs webhooks and OAuth exchange | **Secret** |
| `META_VERIFY_TOKEN` | Webhook GET handshake | **Secret**, generate randomly |
| `META_GRAPH_API_VERSION` | Graph version, for example `v27.0` | Update on a schedule |
| `META_OAUTH_CONFIG_ID` | Facebook Login for Business configuration | Optional |
| `MESSENGER_ENCRYPTION_KEY` | Encrypts stored Page tokens | **Secret**, required. Never lose it |
| `META_OAUTH_REDIRECT_URI` | OAuth callback URL **(verify name)** | Must match Meta exactly |

### B. Per-customer (in the database, never in env)

- **Page ID** and Page name
- **Page access token** — stored **encrypted** with `MESSENGER_ENCRYPTION_KEY`
- Workspace link and active status

Never place customer Page tokens in `.env`. Dozens or hundreds of customers cannot be handled through env files, and a leak would expose them all.

### Where to keep platform secrets

| Environment | Where |
|---|---|
| Local development | `~/.bizora-dev-data/meta.env`, permission `600`, outside git |
| Docker / compose | Orchestrator secrets or an env file kept off git |
| Cloud (any) | The provider's secret manager (AWS Secrets Manager, GCP Secret Manager, Azure Key Vault, Vault, Doppler, etc.) |

Rules:
- Never commit `.env` files. Commit an `.env.example` with placeholders only.
- Use **different** secrets in dev, staging and production.
- Rotate the App Secret and verify token if they leak. After a rotation, update the platform value and restart.
- **Key rotation:** changing `MESSENGER_ENCRYPTION_KEY` renders existing AES-256-GCM ciphertexts unreadable. When rotating the key, run an offline migration script to re-encrypt stored tokens under the new key, or have workspace admins reconnect their Pages.
- Redact tokens, secrets and message text from application logs.

---

## 7. Deployment Checklist

1. **Public HTTPS domain** with a valid certificate. Do not use Quick Tunnels in production.
2. Expose **only** the webhook route publicly. Keep admin, API and internal routes behind normal authentication.
3. Set all platform variables in the secret manager. Redeploy.
4. Run migrations.
5. In the Meta app (production), set the callback URL to `https://<domain>/api/webhooks/meta/messenger/` and the verify token. Press **Verify and save**.
6. Set the Facebook Login **Valid OAuth Redirect URI** to the production callback. It must be HTTPS and match exactly. In Bizora's Next.js proxy architecture, the route is `/api/backend/businesses/<business_id>/integrations/messenger/oauth/callback/` which proxies directly to Django's `/api/businesses/<business_id>/integrations/messenger/oauth/callback/`. Every connected workspace ID callback must be registered in the Meta App Dashboard or routed via a unified redirect callback with the workspace preserved in the cryptographically signed `state`.
7. Make sure the web server forwards the **raw request body** unchanged to the webhook. Signature verification depends on the exact bytes.
8. Allow Meta to reach the endpoint (no IP allow-list that blocks it, no login wall, no bot protection challenge).
9. Make the endpoint respond within a few seconds. Do heavy work in a background job.
10. Set up monitoring: webhook error rate, signature failures, Send API failures, token errors (code 190), and the 24-hour window rejections.
11. Back up the database and the encryption key **separately**.

---

## 8. Going Live for Other Businesses (Meta approvals)

Do this before real customers connect their own Pages.

1. **Business Verification** for the business that owns the Meta app.
2. **Tech Provider access verification**. Meta states that access verification is independent of App Review, and that each permission must still be approved for Advanced Access. [Meta Access Verification]
3. **App Review** for Advanced Access to the permissions in section 2 (`pages_show_list`, `pages_manage_metadata`, `pages_messaging`).
4. Prepare for the submission:
   - A **screencast** showing the full flow: Connect Page → customer message → agent reply in Bizora.
   - Written explanation of why each permission is needed.
   - A **test account and credentials** for the reviewer, plus a working test Page.
   - Privacy policy, terms of service, and data-deletion instructions.
5. After approval, switch the app to **Live** mode.
6. Re-test with a Page and a Facebook account that have **no role** on the app.

Typical delays can run from days to weeks, so start early. Do not give timing promises to customers.

---

## 9. Disconnect and Offboarding

When a customer disconnects a Page:

1. Bizora removes the Page-level subscription (`DELETE /{PAGE_ID}/subscribed_apps` with the Page token) via `unsubscribe_page_from_webhooks`.
2. Marks the connection status `DISABLED` and prevents any further outbound sends.
3. Keeps existing canonical conversations and message histories for auditing and CRM continuity.
4. Honours customer data-deletion requests under your privacy policy and Meta platform terms.

If a customer removes the app from their Facebook settings or loses admin rights, Page tokens become invalid. Bizora detects Graph error code 190 (OAuthException / invalid or expired access token) during Send API calls, marks the delivery as failed with an explanatory error, and prompts for reconnection.

---

## 10. Testing After Connecting

| Test | Expected result |
|---|---|
| Send text from a normal account | Appears in Inbox under Messenger within seconds |
| Send Bengali and emoji text | Displays correctly |
| Reply from Bizora within 24 hours | Arrives in Messenger, status Sent |
| Reply after 24 hours | Clear error, no silent failure |
| Send an image only | Ignored safely, no crash |
| Send same event twice (retry) | Only one message stored |
| Send with a wrong signature | Rejected with 401 |
| Connect the same Page to a second workspace | Rejected |
| Disconnect, then message the Page | Nothing new appears |

---

## 11. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| "Callback URL or verify token couldn't be validated" | Placeholder or wrong URL, tunnel down, token mismatch | Use the real HTTPS URL; copy the token exactly; check server logs |
| Verify works but no messages arrive | Page not subscribed, or sender has no app role in dev mode | Subscribe `messages` for the Page; add the sender as tester |
| Signature failures (401) | Wrong App Secret, body altered by a proxy | Re-copy the secret; forward raw bytes |
| Reply fails with token error | Expired or revoked Page token | Reconnect the Page |
| Reply fails outside the 24-hour window | Meta messaging window | Wait for a new customer message |
| Conversation exists but Inbox is empty | Frontend request failed | Check browser Network tab and API status |
| Connect Page fails at redirect | Redirect URI not exactly matching | Match scheme, host, path and trailing slash |
| Page is not listed after login | User lacks Page admin rights, or Page not selected in the dialog | Fix roles, reconnect and select the Page |
| Webhook stopped after a restart | Quick Tunnel URL changed | Use a stable domain; update Meta if the URL changes |

---

## 12. Known Limits of the Current Version

- Text messages only. Images, files, stickers and voice are ignored.
- Business Suite replies sent by humans directly from the Page are not shown (the `message_echoes` field is not subscribed).
- Customer name and profile picture depend on Meta profile access; a neutral fallback label is used when unavailable.
- No history import. Only messages received after connecting appear.
- Instagram and WhatsApp Cloud use separate setups.

---

## 13. Security Checklist

- [ ] Secrets only in env or a secret manager, never in git
- [ ] Separate Meta apps and secrets per environment
- [ ] Page tokens stored encrypted; encryption key backed up separately
- [ ] Signature verification on every webhook POST
- [ ] OAuth state is single use and bound to session, workspace and user
- [ ] Role re-checked in the OAuth callback
- [ ] Only the webhook route is public
- [ ] Logs contain no tokens or customer message text
- [ ] Test-time App Secret and Page tokens were rotated after development
- [ ] Reviewer test account removed or locked after approval

---

## 14. Quick Reference

| Item | Value |
|---|---|
| Webhook URL | `https://<domain>/api/webhooks/meta/messenger/` |
| Webhook field | `messages` |
| Page subscribe call | `POST /{PAGE_ID}/subscribed_apps?subscribed_fields=messages` (Page token) |
| Send API | `POST https://graph.facebook.com/<version>/{PAGE_ID}/messages` |
| Permissions | `pages_show_list`, `pages_manage_metadata`, `pages_messaging` |
| Reply window | About 24 hours after the customer's last message |
| Page tokens stored in | Database, encrypted |
| Platform secrets stored in | Environment / secret manager |

## 15. Sources

- Meta Webhooks for Messenger Platform — developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks/
- Facebook Login for Business — developers.facebook.com/documentation/facebook-login/facebook-login-for-business
- Page subscribed_apps reference — developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/
- Tech Providers and Access Verification — developers.facebook.com/docs/development/release/tech-providers/
- Business Verification — developers.facebook.com/documentation/development/release/business-verification

---

## 16. Browser Caching and Live Badge Polling

- **Authenticated Page Cache Control:** All `/business/:path*` routes send `Cache-Control: private, no-store, must-revalidate` via `frontend/next.config.mjs`, and the Support workspace page enforces `export const dynamic = 'force-dynamic'` with 5-second fetch timeouts. Hashed `/_next/static/*` assets keep standard immutable caching. If a developer browser previously cached an older response before this header was added, clear site data once (`DevTools → Application → Storage → Clear site data`).
- **Live Support Badge & Inbox Polling:** `AppShell` polls `GET /api/businesses/<id>/support/unread-count/` every **7 seconds** while the tab is visible (`document.visibilityState === 'visible'`), pauses when hidden, refreshes on `focus`, backs off exponentially on errors (up to 60s), and hides the badge when the count is `0`. It also updates the browser tab title (`(N) ...`).
- **Inbox Thread Refresh & Mark-Read:** Opening an unread thread calls `POST /api/businesses/<id>/conversations/<pk>/mark-read/` and immediately notifies `AppShell` to refresh the badge. `Support` polls both the conversation list and active thread every 7 seconds with smart scroll preservation (showing a `New messages ↓` chip if the agent is scrolled up).
