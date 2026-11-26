# Development-Only Meta Webhook Gateway

This gateway (`scripts/webhook_gateway.py`) is a dedicated single-path reverse proxy designed for local webhook development with Meta / Facebook Messenger.

### Security Guarantees
- **Strict Route Whitelist:** Forwards only `GET` and `POST` requests targeting `/api/webhooks/meta/messenger/`.
- **Zero Lateral Access:** Any attempt to reach `/admin/`, `/api/businesses/`, `/frontend/session/`, or any other route is immediately rejected with HTTP 404/403 at the gateway.
- **Log Privacy:** Query parameters and headers are not printed to logs.

### Usage
```bash
# Start gateway on port 8085 forwarding to Django on port 8000:
.venv/bin/python scripts/webhook_gateway.py 8085 8000
```
