"""Orders placed on the website, read from the website's order feed.

Needs WEBSITE_API_URL and BILLING_INTEGRATION_KEY. Without them the screen says it is not connected.
"""
import json
import logging
import time
import urllib.error
import urllib.request
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.web_order import WebOrderState

logger = logging.getLogger(__name__)

CACHE_SECONDS = 20
_cache: Dict[str, Any] = {"at": 0.0, "orders": None}


class WebsiteUnavailable(Exception):
    pass


def configured() -> bool:
    return bool(settings.WEBSITE_API_URL and settings.BILLING_INTEGRATION_KEY)


def fetch_orders(fresh: bool = False) -> List[Dict[str, Any]]:
    """The latest website orders, newest first. Kept for a few seconds so the menu badge of every screen
    does not call the website each time."""
    if not configured():
        return []
    if not fresh and _cache["orders"] is not None and time.monotonic() - _cache["at"] < CACHE_SECONDS:
        return _cache["orders"]
    request = urllib.request.Request(
        settings.WEBSITE_API_URL.rstrip("/") + "/integration/orders",
        headers={"X-Integration-Key": settings.BILLING_INTEGRATION_KEY, "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            orders = json.load(response)
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as error:
        logger.warning("Website orders could not be read: %s", error)
        raise WebsiteUnavailable("The website could not be reached. Please try again in a minute.") from error
    _cache.update(at=time.monotonic(), orders=orders)
    return orders


def with_states(db: Session, orders: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Each order with what billing did with it: state is new, entered or ignored."""
    ids = [o["id"] for o in orders]
    rows = db.query(WebOrderState).filter(WebOrderState.web_order_id.in_(ids)).all() if ids else []
    states = {r.web_order_id: r for r in rows}
    out = []
    for order in orders:
        row = states.get(order["id"])
        out.append({
            **order,
            "billing_state": row.state if row else "new",
            "quotation_id": row.quotation_id if row else None,
            "handled_by": row.updated_by if row else None,
        })
    return out


def new_count(db: Session) -> int:
    return sum(
        1 for o in with_states(db, fetch_orders())
        if o["billing_state"] == "new" and o.get("status") != "cancelled"
    )
