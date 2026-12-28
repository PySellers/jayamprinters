from datetime import datetime

from sqlalchemy import Column, DateTime, Integer, String

from app.core.database import Base


class WebOrderState(Base):
    """What the shop did with an order placed on the website (www.printxz.in).

    The order itself stays in the website's database and is read from there; only the staff's decision is kept here.
    No row means the order is still new.
    """

    __tablename__ = "web_order_states"

    web_order_id = Column(String(36), primary_key=True)
    order_number = Column(String(20), nullable=False)
    state = Column(String(10), nullable=False)  # entered | ignored
    quotation_id = Column(Integer, nullable=True)  # the billing order made from it, when made with "Take order"
    updated_by = Column(String, nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, nullable=False)
