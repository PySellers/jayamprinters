"""
Client request (Dec 2026): Xerox and Printout are two separate services, and the word "Photocopy" is dropped.

  * "Xerox / Photocopy" (service and item)  -> "Xerox"
  * "A3 Xerox / Printout" (under Printout)  -> "A3 Printout": black & white printout only. The A3 xerox choices it also had are
    switched off - Xerox has its own A3 rates.
  * "ID Size Copy" (a xerox copy)           -> moves from Printout to Xerox, with the same rates.

Safe to run any number of times, and on an empty database. Used by the migration and by the seed scripts.
"""
from sqlalchemy.orm import Session

from app.models.attribute import Attribute, AttributeOption
from app.models.price_matrix import PriceMatrixCell, PriceMatrixCellOption
from app.models.product import Product, ProductCategory
from app.models.quantity_slab import QuantitySlab

OLD_XEROX = "Xerox / Photocopy"
OLD_A3 = "A3 Xerox / Printout"
NEW_A3 = "A3 Printout"
ID_ITEM = "ID Size Copy (Aadhaar / DL / RC)"
SIDE_MAP = {"One Side": "Single Side", "Front & Back": "Double Side"}


def apply(db: Session) -> None:
    xerox = db.query(ProductCategory).filter_by(name="Xerox").first()
    if xerox is None:
        xerox = db.query(ProductCategory).filter_by(name=OLD_XEROX).first()
        if xerox is None:
            return
        xerox.name = "Xerox"
    for item in db.query(Product).filter_by(category_id=xerox.id, name=OLD_XEROX):
        item.name = "Xerox"
    db.flush()

    printout = db.query(ProductCategory).filter_by(name="Printout").first()
    if printout is None:
        return
    _a3_printout_only(db, printout)
    _move_id_copy(db, printout, xerox)
    db.flush()


def _attribute(db: Session, category: ProductCategory, name: str):
    return db.query(Attribute).filter_by(category_id=category.id, name=name).first()


def _a3_printout_only(db: Session, printout: ProductCategory) -> None:
    item = db.query(Product).filter_by(category_id=printout.id, name=OLD_A3).first()
    if item is None:
        return
    item.name = NEW_A3
    item.description = "A3 printout, black & white - rate per page (A3 xerox is under Xerox)"
    a3 = _attribute(db, printout, "A3 Type")
    if a3 is None:
        return
    kept = {o.id for o in db.query(AttributeOption).filter_by(attribute_id=a3.id, value="BW Printout")}
    for cell in db.query(PriceMatrixCell).filter_by(product_id=item.id):
        for choice in [c for c in cell.options if c.attribute_id == a3.id]:
            if choice.attribute_option_id in kept:
                cell.options.remove(choice)  # only one kind is left, so it is no longer a choice
            else:
                cell.is_active = False
    a3.is_active = False


def _move_id_copy(db: Session, printout: ProductCategory, xerox: ProductCategory) -> None:
    item = db.query(Product).filter_by(category_id=printout.id, name=ID_ITEM).first()
    if item is None:
        return
    old_side = _attribute(db, printout, "Print Side")
    side = _attribute(db, xerox, "Print Side")
    id_type = _attribute(db, printout, "ID Size Type")
    slabs = (db.query(QuantitySlab).filter_by(category_id=xerox.id, is_incremental=False)
             .order_by(QuantitySlab.min_quantity).all())
    if old_side is None or side is None or id_type is None or not slabs:
        return
    side_option = {o.value: o.id for o in db.query(AttributeOption).filter_by(attribute_id=side.id)}
    old_value = {o.id: o.value for o in db.query(AttributeOption).filter_by(attribute_id=old_side.id)}
    if not all(v in side_option for v in SIDE_MAP.values()):
        return

    for cell in db.query(PriceMatrixCell).filter_by(product_id=item.id, is_active=True).all():
        for choice in cell.options:
            if choice.attribute_id == old_side.id:
                choice.attribute_id = side.id
                choice.attribute_option_id = side_option[SIDE_MAP[old_value[choice.attribute_option_id]]]
        pairs = [(c.attribute_id, c.attribute_option_id) for c in cell.options]
        # one rate for any quantity, written into every quantity band of Xerox so the owner can see and change it
        cell.quantity_slab_id = slabs[0].id
        for slab in slabs[1:]:
            copy = PriceMatrixCell(product_id=item.id, quantity_slab_id=slab.id, unit_price=cell.unit_price, is_active=True)
            copy.options = [PriceMatrixCellOption(attribute_id=a, attribute_option_id=o) for a, o in pairs]
            db.add(copy)

    item.category_id = xerox.id
    item.description = "Aadhaar, driving licence, RC and any ID-size copy - single or double side"
    id_type.category_id = xerox.id
    id_type.product_id = item.id
    id_type.is_required = True

    # paper size and colour belong to the ordinary xerox copies, not to the ID copy
    copies = db.query(Product).filter_by(category_id=xerox.id, name="Xerox").first()
    if copies is not None:
        for name in ("Paper Size", "Colour"):
            attribute = _attribute(db, xerox, name)
            if attribute is not None:
                attribute.product_id = copies.id
