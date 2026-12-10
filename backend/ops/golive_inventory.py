"""READ-ONLY inventory of what is in the database before going live: row counts per table, the users and the customers.
Run as a one-off job (python ops/golive_inventory.py); it changes nothing."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from sqlalchemy import text  # noqa: E402

from app.core.database import Base, SessionLocal  # noqa: E402
import app.models  # noqa: E402,F401  (registers every table)
from app.models.customer import Customer  # noqa: E402
from app.models.invoice import Invoice  # noqa: E402
from app.models.job_card import JobCard  # noqa: E402
from app.models.user import User  # noqa: E402

db = SessionLocal()
db.execute(text("SET TRANSACTION READ ONLY"))

print("=== ROW COUNTS (tables with data) ===")
for table in Base.metadata.sorted_tables:
    n = db.execute(text(f'SELECT COUNT(*) FROM "{table.name}"')).scalar()
    if n:
        print(f"{table.name}: {n}")

print("\n=== USERS ===")
for u in db.query(User).order_by(User.id).all():
    print(f"id={u.id} | {u.name} | {u.email} | role={u.role.value if hasattr(u.role, 'value') else u.role} | active={u.is_active}")

print("\n=== CUSTOMERS ===")
rows = db.query(Customer).order_by(Customer.id).all()
print(f"{len(rows)} customers")
for c in rows[:400]:
    print(f"  {c.id}: {c.name} / {c.billing_person_name or '-'}")

print("\n=== ORDERS ===")
inv = db.query(Invoice).all()
if inv:
    print(f"invoices: {len(inv)}; dates {min(i.invoice_date for i in inv)} to {max(i.invoice_date for i in inv)}; paid money Rs {sum(i.amount_paid or 0 for i in inv):,.2f}")
jobs = db.query(JobCard).all()
if jobs:
    by = {}
    for j in jobs:
        by[j.status.value if hasattr(j.status, 'value') else j.status] = by.get(j.status.value if hasattr(j.status, 'value') else j.status, 0) + 1
    print(f"job cards: {len(jobs)} by status {by}")
db.rollback()
print("\nDONE (nothing was changed)")
