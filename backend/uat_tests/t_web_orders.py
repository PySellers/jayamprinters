"""Website Orders. A stand-in for the website's order feed runs on 127.0.0.1:8765, so start the backend under test with
WEBSITE_API_URL=http://127.0.0.1:8765/api and BILLING_INTEGRATION_KEY=uat-web-key (otherwise this module is skipped)."""
import json
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from framework import admin, api, as_role, expect, expect_status, run

M = "Website orders"
KEY = "uat-web-key"
TAG = uuid.uuid4().hex[:6]
ORDER = {
    "id": str(uuid.uuid4()), "order_number": "SJP" + TAG, "created_at": "2026-12-28T05:30:00Z", "status": "pending",
    "payment_method": "pay_at_shop", "payment_status": "unpaid", "delivery_method": "standard", "subtotal": 498.0,
    "discount_amount": 0.0, "shipping_fee": 0.0, "total": 498.0, "customer_name": f"Web {TAG}",
    "customer_email": f"{TAG}@example.com", "customer_phone": "9000000001",
    "address": {"full_name": f"Web {TAG}", "phone": "9000000001", "line1": "1 Test Street", "city": "Chennai", "state": "TN", "pincode": "600130"},
    "items": [{"id": "i1", "product_name": "Standard Visiting Cards", "quantity": 2, "unit_price": 249.0, "line_total": 498.0,
               "variant_labels": ["300gsm"], "uploaded_file_url": None}],
}
SEEN_KEYS = []


class Website(BaseHTTPRequestHandler):
    def do_GET(self):
        SEEN_KEYS.append(self.headers.get("X-Integration-Key"))
        ok = self.path == "/api/integration/orders" and self.headers.get("X-Integration-Key") == KEY
        body = json.dumps([ORDER] if ok else {"error": "no"}).encode()
        self.send_response(200 if ok else 401)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def listed(token=None):
    r = api("GET", "/web-orders/", token=token or admin())
    expect_status(r, 200)
    return r.data


def state_of():
    return next(o for o in listed()["orders"] if o["id"] == ORDER["id"])


def run_all():
    server = ThreadingHTTPServer(("127.0.0.1", 8765), Website)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        if not listed()["configured"]:
            print("Website feed not configured on this backend - module skipped")
            return

        def t():
            o = state_of()
            expect(o["billing_state"] == "new" and o["customer_phone"] == "9000000001", o)
            expect(KEY in SEEN_KEYS, "the shared key was not sent")
            return "A website order is listed as new, with customer and items"
        run("WEB", M, "New website orders reach billing", "Listed as new", t)

        def t():
            expect_status(api("GET", "/web-orders/", token=as_role("counter")), 200)
            expect_status(api("GET", "/web-orders/", token=as_role("accounts")), 200)
            expect_status(api("GET", "/web-orders/", token=as_role("production")), 403)
            expect_status(api("GET", "/web-orders/"), 401)
            return "Admin, counter and accounts see them; the shop-floor login and strangers do not"
        run("WEB", M, "Who can see website orders", "Money roles only", t)

        def t():
            before = api("GET", "/web-orders/new-count", token=admin()).data["count"]
            expect(before >= 1, before)
            r = api("PUT", f"/web-orders/{ORDER['id']}/state", {"state": "entered", "order_number": ORDER["order_number"]}, as_role("counter"))
            expect_status(r, 200)
            o = state_of()
            expect(o["billing_state"] == "entered" and o["handled_by"], o)
            after = api("GET", "/web-orders/new-count", token=admin()).data["count"]
            expect(after == before - 1, (before, after))
            return "Marked entered, with the name of who did it; the menu number went down"
        run("WEB", M, "Mark a website order as entered", "State saved and count updated", t)

        def t():
            for wanted in ("ignored", "new"):
                expect_status(api("PUT", f"/web-orders/{ORDER['id']}/state", {"state": wanted, "order_number": ORDER["order_number"]}, admin()), 200)
                expect(state_of()["billing_state"] == wanted, wanted)
            expect_status(api("PUT", f"/web-orders/{ORDER['id']}/state", {"state": "gone", "order_number": "x"}, admin()), 422)
            return "Not needed and back to New both work; an unknown state is refused"
        run("WEB", M, "Not needed / move back to New", "State follows", t)

        def t():
            server.shutdown()
            server.server_close()
            r = api("GET", "/web-orders/", token=admin())
            expect_status(r, 503)
            expect("website could not be reached" in (r.data or {}).get("detail", "").lower(), r.data)
            return "A clear message is shown when the website is away"
        run("WEB", M, "Website not reachable", "503 with a message", t)
    finally:
        try:
            server.shutdown()
            server.server_close()
        except Exception:
            pass
