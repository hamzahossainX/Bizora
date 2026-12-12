# Facebook Page Connection Runbook

## 1. ONE-TIME PLATFORM SETUP (Owner)
Configured once at the platform level via environment variables (never exposed to customers):

- `META_APP_ID`: Bizora Meta App ID
- `META_APP_SECRET`: Bizora Meta App Secret
- `META_VERIFY_TOKEN`: Platform webhook verification token
- `META_GRAPH_API_VERSION`: e.g. `v27.0`
- `MESSENGER_ENCRYPTION_KEY`: 32-byte hex key for AES-256-GCM Page token encryption
- `META_OAUTH_SCOPES`: `pages_show_list,pages_messaging,pages_manage_metadata,pages_manage_posts,pages_read_engagement`
- `META_SUBSCRIBED_FIELDS`: `messages,message_echoes,messaging_postbacks`

In **Meta App Dashboard → Messenger → API Settings**:
1. Set the single platform **Callback URL** to `https://<your-domain>/api/webhooks/meta/messenger/` and **Verify Token** to `META_VERIFY_TOKEN`.
2. Ensure the background scheduler (`python manage.py run_jobs --with-scheduler`) is running so `self_heal_messenger_connections` checks subscriptions and token health every 6 hours.
3. Monitor webhook health at `GET /api/platform/messenger/webhook-status/` (platform staff/superuser only).

## 2. CUSTOMER FLOW (Zero Setup)
Customers never touch webhooks, tokens, URLs, or Meta dashboards:

1. Open **Admin → Configuration → Connections** in Bizora.
2. Click **Connect Facebook Page** and approve the Facebook Login prompt.
3. Bizora redirects back, lists authorized Pages, and upon clicking **Connect \<Page\>**:
   - Encrypts and stores the Page Access Token server-side.
   - Automatically calls `POST /{page_id}/subscribed_apps` with `META_SUBSCRIBED_FIELDS`.
   - Verifies the subscription via `GET /{page_id}/subscribed_apps`.
4. The panel shows **Healthy**, **Missing permission**, or **Needs reconnect** with a one-click **Reconnect** button.
5. Clicking **Disconnect Page** calls `DELETE /{page_id}/subscribed_apps`, removes the stored token, and preserves historical inbox threads.
