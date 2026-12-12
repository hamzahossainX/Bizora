# Connect Facebook Page — End-to-End Runbook (Phase 0)

Exact click steps to connect a Facebook Page (e.g., **TechCherag**, ID `1094826083705048`) to Bizora workspace `1` with both messaging and publishing permissions.

---

## 1. Meta App Dashboard Setup

1. Open [Meta for Developers](https://developers.facebook.com/) → select your Bizora app.
2. **Facebook Login for Business (`META_OAUTH_CONFIG_ID`):**
   - Go to **Facebook Login for Business → Configurations** (or create a new configuration).
   - Ensure **Permissions** include:
     - `pages_show_list`
     - `pages_messaging`
     - `pages_read_engagement`
     - `pages_manage_metadata`
     - `pages_manage_posts` *(required for Phase 3 photo/video publishing)*
   - Set **Valid OAuth Redirect URIs** to match your Bizora callback URL:
     - Local: `http://localhost:8000/api/businesses/1/integrations/messenger/oauth/callback/` (or via Next.js proxy if configured).
3. **Messenger API Settings → Webhooks:**
   - **Callback URL:** `https://<your-tunnel-or-domain>/api/webhooks/meta/messenger/`
   - **Verify Token:** your `META_VERIFY_TOKEN` from `~/.bizora-dev-data/meta.env`
   - Click **Verify and save**.
   - Subscribe to webhook fields:
     - `messages`
     - `message_echoes`
     - `messaging_postbacks`

---

## 2. Connect Page in Bizora Admin UI

1. Start Django (`8000`), Next.js (`3001`), webhook gateway (`8085`), and Cloudflare tunnel.
2. Open `http://localhost:3001/business/1/admin/integrations` (or **Integrations** in the sidebar).
3. In the **Facebook Messenger** card, click **Connect Facebook Page**.
4. Approve the Facebook Login prompt and select **TechCherag** (`1094826083705048`) — ignore `Pointfex`.
5. Bizora stores the encrypted Page token in `IntegrationConnection` and auto-subscribes the Page to `messages`, `message_echoes`, and `messaging_postbacks`.
6. Confirm the card shows:
   - **Active Page:** `TechCherag (ID: 1094826083705048)`
   - **Token:** `VALID`
   - If publishing permissions are missing, click **Reconnect to grant publishing permission**.

---

## 3. Verify Inbound, Echoes & Image Attachments

1. Send a text message and an image from Messenger to **TechCherag**.
2. Open `http://localhost:3001/business/1/support` → **Messenger** thread:
   - Customer text and image attachment render in the thread.
3. Send a message directly from the **TechCherag** Facebook Page Inbox:
   - `message_echoes` delivers it into the same Bizora thread as an `OUTGOING` agent bubble without duplicating replies sent from Bizora.
