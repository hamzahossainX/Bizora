# Bizora AI Marketing Autopilot — Demo Script

1. **Seed Demo Products:**
   ```bash
   set -a && source .env && source "$HOME/.bizora-dev-data/meta.env" && set +a
   DJANGO_SETTINGS_MODULE=bizora.local_settings .venv/bin/python manage.py seed_autopilot_demo --business 1
   ```
2. **Start All Services:** `./scripts/dev_up.sh`
3. **Connect Facebook Page:**
   - Open `http://localhost:3001/business/1/admin/integrations`
   - Click **Connect Facebook Page** (or verify **TechCherag** `1094826083705048` is connected).
4. **Brain Settings:**
   - Scroll to **Brain Settings & Autopilot Controls** under Admin → Integrations.
   - Review daily caps and toggle **Page Publishing** ON (confirm the dialog).
5. **Generate & Approve Drafts:**
   - Open `http://localhost:3001/business/1/growth`.
   - Click **Generate drafts now**.
   - Click a draft card to open the drawer, inspect the 1080x1080 image (or MP4 video), reasons, and caption, then click **Approve & Publish**.
