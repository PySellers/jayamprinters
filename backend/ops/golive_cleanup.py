"""Go-live clean-up: removes the TEST orders and customers and the demo users, and keeps all the set-up.

  python ops/golive_cleanup.py --keep-users admin@srijayam.com,staff@srijayam.com            (dry run: shows the plan, changes nothing)
  python ops/golive_cleanup.py --keep-users admin@srijayam.com,staff@srijayam.com --execute  (does it, in ONE transaction)

Deleted: customers, quotations (+ lines), invoices (+ rows, payments, edit log), job cards (+ steps, proofs, events, comments, materials),
delivery challans, outsource jobs (+ payments), the receipts of sale / outsource payments, the Credit / Debit book, and every user not
in --keep-users.
Kept: products, prices and rate grids, attributes, extra charges, taxes, HSN codes, company details (and the bill number series),
machines, printing types, work centers and workflows, purchases, vendors, stock, the cash ledger and cheques.
It stops without changing anything if something that stays still points at something that goes.
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from sqlalchemy import text  # noqa: E402

from app.core.database import Base, SessionLocal  # noqa: E402
import app.models  # noqa: E402,F401  (registers every table)

ap = argparse.ArgumentParser()
ap.add_argument("--keep-users", required=True, help="comma separated e-mails of the users that stay")
ap.add_argument("--execute", action="store_true")
args = ap.parse_args()
keep_emails = [e.strip().lower() for e in args.keep_users.split(",") if e.strip()]

tables = {t.name: t for t in Base.metadata.sorted_tables}

# everything that hangs on customers / quotations / invoices / job cards (stock and purchases are kept: see below)
KEEP_TABLES = {"inventory_items", "purchase_items"}
doomed = {"customers", "quotations", "invoices", "job_cards"}
changed = True
while changed:
    changed = False
    for t in Base.metadata.sorted_tables:
        if t.name in doomed or t.name in KEEP_TABLES:
            continue
        if any(fk.column.table.name in doomed for fk in t.foreign_keys):
            doomed.add(t.name)
            changed = True
doomed |= {"credit_debit_entries"} & set(tables)
order = [t.name for t in reversed(Base.metadata.sorted_tables) if t.name in doomed]

db = SessionLocal()
if not args.execute:
    db.execute(text("SET TRANSACTION READ ONLY"))


def count(sql, **p):
    return db.execute(text(sql), p).scalar() or 0


def rows_of(name):
    return count('SELECT COUNT(*) FROM "' + name + '"')


print("=== PLAN ===")
for name in order:
    print(f"delete all rows of {name}: {rows_of(name)}")
sale_receipts = count("SELECT COUNT(*) FROM payment_proofs WHERE kind IN ('sale', 'outsource')") if "payment_proofs" in tables else 0
print(f"delete payment receipts (sale / outsource): {sale_receipts}")

users = db.execute(text("SELECT id, name, email FROM users ORDER BY id")).fetchall()
keep = [u for u in users if (u.email or "").lower() in keep_emails]
drop = [u for u in users if (u.email or "").lower() not in keep_emails]
missing = [e for e in keep_emails if e not in [(u.email or "").lower() for u in users]]
if missing:
    sys.exit(f"STOP: these users to keep do not exist: {missing}")
if not keep:
    sys.exit("STOP: no user would be left")
print("users KEPT:", [f"{u.name} <{u.email}>" for u in keep])
print("users DELETED:", [f"{u.name} <{u.email}>" for u in drop])

# guards: what stays must not point at what goes
problems = []
for t in Base.metadata.sorted_tables:
    if t.name in doomed:
        continue
    for fk in t.foreign_keys:
        target = fk.column.table.name
        col = fk.parent.name
        if target in doomed:
            n = count('SELECT COUNT(*) FROM "' + t.name + '" WHERE "' + col + '" IS NOT NULL')
            if n:
                problems.append(f"{t.name}.{col} points at {target} in {n} rows (it stays)")
        if target == "users" and drop:
            ids = [u.id for u in drop]
            n = db.execute(text(f'SELECT COUNT(*) FROM "{t.name}" WHERE "{col}" = ANY(:ids)'), {"ids": ids}).scalar() or 0
            if n and not fk.parent.nullable and t.name != "user_work_centers":
                problems.append(f"{t.name}.{col} needs a user that would be deleted ({n} rows)")
if problems:
    print("STOP - nothing was changed. Resolve first:")
    for p in problems:
        print("  -", p)
    sys.exit(2)
print("guards: OK (nothing that stays points at what goes)")

if not args.execute:
    db.rollback()
    print("\nDRY RUN - nothing was changed. Add --execute to do it.")
    sys.exit(0)

# ---- do it, all or nothing
for name in order:
    db.execute(text(f'DELETE FROM "{name}"'))
if "payment_proofs" in tables:
    db.execute(text("DELETE FROM payment_proofs WHERE kind IN ('sale', 'outsource')"))
if drop:
    ids = [u.id for u in drop]
    for t in Base.metadata.sorted_tables:
        if t.name in doomed:
            continue
        for fk in t.foreign_keys:
            if fk.column.table.name == "users":
                col = fk.parent.name
                if fk.parent.nullable:
                    db.execute(text(f'UPDATE "{t.name}" SET "{col}" = NULL WHERE "{col}" = ANY(:ids)'), {"ids": ids})
                elif t.name == "user_work_centers":
                    db.execute(text(f'DELETE FROM "{t.name}" WHERE "{col}" = ANY(:ids)'), {"ids": ids})
    db.execute(text("DELETE FROM users WHERE id = ANY(:ids)"), {"ids": ids})
db.commit()

print("\n=== AFTER ===")
for name in order:
    print(f"{name}: {rows_of(name)}")
print("users left:", [f"{u.name} <{u.email}>" for u in db.execute(text("SELECT name, email FROM users ORDER BY id")).fetchall()])
print("kept (not touched): products", count("SELECT COUNT(*) FROM products"), "| price cells", count("SELECT COUNT(*) FROM price_matrix_cells"),
      "| purchases", count("SELECT COUNT(*) FROM purchases"), "| stock items", count("SELECT COUNT(*) FROM inventory_items"),
      "| cash entries", count("SELECT COUNT(*) FROM cash_transactions"))
print("DONE")
