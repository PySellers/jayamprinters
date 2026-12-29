"""Client round 12: Xerox and Printout are two separate services; Bill Book, Letter Pad ... are ordered as services of their own
(they share the Bill Books price list)."""

import catalog
from framework import admin, api, expect, expect_status, run
import t_round9
from t_round9 import get_pdf, new_customer, order, pdf_text

M_XP = "Round 12 - Xerox and Printout"


def total_of(item):
    r = api("POST", "/quotations/preview", {"tax_id": None, "with_gst": False, "items": [item]}, admin())
    expect_status(r, 200)
    expect(r.data["items"][0]["priceable"], r.data)
    return round(r.data["items"][0]["total_price"], 2)


def id_copy(kind, side, qty=10):
    return catalog.item("Xerox", "ID Size Copy (Aadhaar / DL / RC)", qty, [("Print Side", side), ("ID Size Type", kind)])


def run_all():
    catalog.clear()
    t_round9.S["cust"] = new_customer("Main12")

    def t():
        names = [c["name"] for c in api("GET", "/product-categories/?limit=500", token=admin()).data]
        expect("Xerox" in names and "Printout" in names and not any("Photocopy" in n for n in names), names)
        cats = {c["id"]: c["name"] for c in api("GET", "/product-categories/?limit=500", token=admin()).data}
        items = {(cats.get(p["category_id"]), p["name"]) for p in api("GET", "/products/?limit=3000", token=admin()).data if p["is_active"]}
        expect(("Xerox", "Xerox") in items and ("Xerox", "ID Size Copy (Aadhaar / DL / RC)") in items, "xerox items")
        expect(("Printout", "A3 Printout") in items and not any("Photocopy" in n for _, n in items), "printout items")
        expect(not any(c == "Printout" and "Xerox" in n for c, n in items), "no xerox item under Printout")
        return "Two separate services; the ID copy is under Xerox; no 'Photocopy' anywhere"
    run("R12X", M_XP, "Xerox and Printout are separate services and 'Photocopy' is gone", "Xerox + Printout", t)

    def t():
        got = [total_of(id_copy(k, s)) for k in ("ID Colour Xerox", "ID BW Xerox") for s in ("Single Side", "Double Side")]
        expect(all(v > 0 for v in got), got)
        expect(got[1] == 150 and got[3] == 40, f"double side Rs.15 / Rs.4 each: {got}")
        for qty in (1, 75, 2000):
            expect(total_of(id_copy("ID BW Xerox", "Double Side", qty)) == 4 * qty, f"qty {qty}")
        return f"ID copy priced under Xerox in every quantity band, 10 copies: {got}"
    run("R12X", M_XP, "ID size copy keeps its rates under Xerox", "Rs.15 / Rs.4 double side", t)

    def t():
        one = total_of(catalog.item("Printout", "A3 Printout", 10, [("Print Side", "One Side")]))
        both = total_of(catalog.item("Printout", "A3 Printout", 10, [("Print Side", "Front & Back")]))
        xer = total_of(catalog.item("Xerox", "Xerox", 10, [("Paper Size", "A3"), ("Colour", "Black & White"), ("Print Side", "Single Side")]))
        expect((one, both, xer) == (70, 130, 40), (one, both, xer))
        return "A3 printout asks only the side (Rs.7 / Rs.13); A3 xerox stays Rs.4 under Xerox"
    run("R12X", M_XP, "A3 printout and A3 xerox are priced apart", "7 / 13 / 4", t)

    def t():
        q, inv, job = order([id_copy("ID Colour Xerox", "Double Side")])
        sheet = api("GET", f"/job-cards/{job['id']}/sheet", token=admin())
        expect_status(sheet, 200)
        expect(sheet.data["sheet"]["type_of_printing"] == ["Xerox"], sheet.data["sheet"].get("type_of_printing"))
        pad = catalog.item("Bill Books & Stationery", "Sheet Printing - 1/4", 100, [("Document Type", "Letter Pad"), ("Paper/GSM Type", "80 GSM")])
        q, inv, job = order([pad])
        sheet = api("GET", f"/job-cards/{job['id']}/sheet", token=admin()).data["sheet"]
        expect(sheet["job_name"] == "Letter Pad", sheet["job_name"])
        expect(inv["items"][0]["description"].startswith("Letter Pad - 1/4"), inv["items"][0].get("description"))
        return "Job card of an ID copy is a Xerox job; a Letter Pad is called Letter Pad on the job card and the invoice"
    run("R12X", M_XP, "Job card and invoice names", "Xerox / Letter Pad", t)

    def bill_book(notes):
        return catalog.item("Bill Books & Stationery", "Sheet Printing - 1/4", 100, [("Document Type", "Bill Book"), ("Paper/GSM Type", "80 GSM")], notes=notes)

    def t():
        for gst in (True, False):
            q, inv, job = order([catalog.item("Printout", "A3 Printout", 100, [("Print Side", "One Side")])], gst=gst)
            paid = api("POST", f"/invoices/{inv['id']}/payments", {"amount": 100, "method": "cash", "is_advance": True}, admin())
            expect_status(paid, 200, 201)
            text = pdf_text(get_pdf(f"/invoices/{inv['id']}/bill-pdf?bill_type={'gst' if gst else 'cash'}"))
            if gst:
                expect("Paid" in text and "Total Amount After Tax" in text, "total and Paid on the GST bill")
                expect("Advance" not in text and "Balance" not in text, "no advance / balance lines on a GST bill")
            else:
                expect("Advance" in text and "Balance" in text, "the cash bill keeps advance and balance")
        return "GST bill: total and Paid only. Cash bill: Total, Advance, Balance"
    run("R12B", "Round 12 - Bills", "Advance and balance lines only on the non-GST bill", "GST: Paid; cash: Advance + Balance", t)

    def t():
        q, inv, job = order([bill_book("Printing colour: Royal")])
        sheet = api("GET", f"/job-cards/{job['id']}/sheet", token=admin()).data["sheet"]
        expect(sheet["printing_colours"] == ["Royal Blue"], sheet["printing_colours"])
        q, inv, job = order([bill_book("Printing colour: Magenta")])
        sheet = api("GET", f"/job-cards/{job['id']}/sheet", token=admin()).data["sheet"]
        expect(sheet["printing_colours"] == ["Mejentha"], sheet["printing_colours"])
        q, inv, job = order([bill_book("Printing colour: Multicolor")])
        sheet = api("GET", f"/job-cards/{job['id']}/sheet", token=admin()).data["sheet"]
        expect("Multicolor" in sheet["remarks"], sheet["remarks"])
        return "Royal and Magenta tick their boxes on the job card; the other new colours are written under Remarks"
    run("R12C", "Round 12 - Printing colours", "New printing colours reach the job card", "Ticked or in remarks", t)

    def t():
        asked = {
            "will the customer name fill automatically from the billing name": "Billing Person Name is entered",
            "what is the difference between xerox and printout": "Xerox and Printout each have their own service button",
            "why does the colour show nil for black and white": "start at \"Nil\"",
            "where is letter pad": "each have their own service button",
            "which printing colours can I choose": "Multicolor, Cyan, Yellow",
            "why is there no balance on the GST bill": "GST bill shows the total",
        }
        missed = []
        for question, wanted in asked.items():
            r = api("POST", "/assistant/ask", {"question": question}, admin())
            expect_status(r, 200)
            if wanted not in str(r.data):
                missed.append((question, str(r.data)[:160]))
        expect(not missed, missed)
        return f"{len(asked)} questions about the new changes are answered by the help chat"
    run("R12K", "Round 12 - Help chat", "The chat answers questions about the new changes", "Answer from the knowledge base", t)
