"""
Development-only Webhook Gateway for Meta Facebook Messenger.
Strict reverse proxy that ONLY accepts and forwards requests matching:
  /api/webhooks/meta/messenger/
All other paths (admin, internal APIs, login, demo sessions) are rejected with HTTP 404/403.
Runs on localhost to safely interface between public tunnels (e.g. Cloudflare) and Django.
"""
import http.server
import urllib.error
import urllib.request
import sys
import logging

ALLOWED_PATH = "/api/webhooks/meta/messenger/"
DEFAULT_GATEWAY_PORT = 8085
DEFAULT_DJANGO_PORT = 8000

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("webhook_gateway")


class WebhookGatewayHandler(http.server.BaseHTTPRequestHandler):
    django_url = f"http://127.0.0.1:{DEFAULT_DJANGO_PORT}"

    def do_GET(self):
        self._proxy_request("GET")

    def do_POST(self):
        self._proxy_request("POST")

    def _proxy_request(self, method: str):
        # Strict route firewall
        path_only = self.path.split("?")[0]
        if path_only != ALLOWED_PATH:
            logger.warning("REJECTED forbidden path attempt: %s %s from %s", method, self.path, self.client_address[0])
            self.send_response(404)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"Not Found: Gateway only routes /api/webhooks/meta/messenger/")
            return

        # Read body if present
        content_length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(content_length) if content_length > 0 else None

        # Build backend request
        target_url = f"{self.django_url}{self.path}"
        req_headers = {}
        for header, value in self.headers.items():
            if header.lower() not in ("host", "connection"):
                req_headers[header] = value

        req = urllib.request.Request(target_url, data=body, headers=req_headers, method=method)

        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                resp_body = resp.read()
                self.send_response(resp.status)
                for k, v in resp.getheaders():
                    if k.lower() not in ("transfer-encoding", "content-length", "connection"):
                        self.send_header(k, v)
                self.send_header("Content-Length", str(len(resp_body)))
                self.end_headers()
                self.wfile.write(resp_body)
                logger.info("Forwarded %s %s -> Django HTTP %s", method, path_only, resp.status)
        except urllib.error.HTTPError as err:
            err_body = err.read()
            self.send_response(err.code)
            for k, v in err.headers.items():
                if k.lower() not in ("transfer-encoding", "content-length", "connection"):
                    self.send_header(k, v)
            self.send_header("Content-Length", str(len(err_body)))
            self.end_headers()
            self.wfile.write(err_body)
            logger.info("Forwarded %s %s -> Django HTTP %s", method, path_only, err.code)
        except Exception as exc:
            logger.error("Failed connecting to Django on %s: %s", target_url, exc)
            self.send_response(502)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"Bad Gateway: Django backend unavailable")

    def log_message(self, format, *args):
        # Suppress default server log to avoid printing sensitive query parameters
        pass


def run_gateway(port=DEFAULT_GATEWAY_PORT, django_port=DEFAULT_DJANGO_PORT):
    WebhookGatewayHandler.django_url = f"http://127.0.0.1:{django_port}"
    server_address = ("127.0.0.1", port)
    httpd = http.server.HTTPServer(server_address, WebhookGatewayHandler)
    logger.info("Meta Webhook Gateway running on http://127.0.0.1:%d forwarding strictly to %s", port, ALLOWED_PATH)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        logger.info("Gateway stopped.")
        httpd.server_close()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_GATEWAY_PORT
    django_port = int(sys.argv[2]) if len(sys.argv) > 2 else DEFAULT_DJANGO_PORT
    run_gateway(port, django_port)
