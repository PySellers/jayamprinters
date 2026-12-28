from datetime import datetime
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import User
from app.models.web_order import WebOrderState
from app.services import web_order_service

router = APIRouter(prefix="/web-orders", tags=["website orders"])


class StateChange(BaseModel):
    state: Literal["new", "entered", "ignored"]
    order_number: str = Field(max_length=20)
    quotation_id: Optional[int] = None


@router.get("/")
def list_web_orders(db: Session = Depends(get_db)):
    if not web_order_service.configured():
        return {"configured": False, "orders": []}
    try:
        orders = web_order_service.fetch_orders(fresh=True)
    except web_order_service.WebsiteUnavailable as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(error))
    return {"configured": True, "orders": web_order_service.with_states(db, orders)}


@router.get("/new-count")
def new_web_order_count(db: Session = Depends(get_db)):
    """For the number beside the menu item. The website being away must not disturb other screens."""
    try:
        return {"count": web_order_service.new_count(db)}
    except web_order_service.WebsiteUnavailable:
        return {"count": 0}


@router.put("/{web_order_id}/state")
def set_web_order_state(web_order_id: str, change: StateChange, db: Session = Depends(get_db),
                        user: User = Depends(get_current_user)):
    if len(web_order_id) > 36:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown website order")
    row = db.get(WebOrderState, web_order_id)
    if change.state == "new":
        if row:
            db.delete(row)
    else:
        if not row:
            row = WebOrderState(web_order_id=web_order_id)
            db.add(row)
        row.order_number = change.order_number
        row.state = change.state
        row.quotation_id = change.quotation_id
        row.updated_by = user.name
        row.updated_at = datetime.utcnow()
    db.commit()
    return {"web_order_id": web_order_id, "billing_state": change.state}
