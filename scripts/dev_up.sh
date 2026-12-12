#!/usr/bin/env bash
set -euo pipefail

# Start Bizora backend, frontend, and background job runner with scheduler.
# Never prints secrets.

if [ -f .env ]; then
  set -a; source .env; set +a
fi
if [ -f "$HOME/.bizora-dev-data/meta.env" ]; then
  set -a; source "$HOME/.bizora-dev-data/meta.env"; set +a
fi

export DJANGO_SETTINGS_MODULE="${DJANGO_SETTINGS_MODULE:-bizora.local_settings}"
export BIZORA_DATA_DIR="${BIZORA_DATA_DIR:-$HOME/.bizora-dev-data}"

cleanup() {
  trap - EXIT INT TERM
  kill 0 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "Starting Django backend on 127.0.0.1:8000..."
.venv/bin/python manage.py runserver 127.0.0.1:8000 --noreload &

echo "Starting BackgroundJob runner (--with-scheduler)..."
.venv/bin/python manage.py run_jobs --with-scheduler &

echo "Starting Next.js frontend on localhost:3001..."
(cd frontend && npm run dev -- -p 3001) &

wait
