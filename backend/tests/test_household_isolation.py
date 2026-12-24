from app import database
from app.models import PantryItem
from app.seed import FAMILY_SLUG, get_household


def test_demo_reset_does_not_touch_family_household(client):
    db = database.SessionLocal()
    try:
        family = get_household(db, FAMILY_SLUG)
        assert family is not None
        db.add(
            PantryItem(
                household_id=family.id,
                name="family olive oil",
                quantity=1,
                unit="bottle",
                aisle="Pantry",
            )
        )
        db.commit()
        family_id = family.id
    finally:
        db.close()

    client.post("/api/pantry", json={"name": "demo apples", "quantity": 3, "unit": "count", "aisle": "Produce"})
    client.post("/api/demo/reset")

    pantry_names = {item["name"] for item in client.get("/api/pantry").json()}
    assert "demo apples" not in pantry_names
    assert "family olive oil" not in pantry_names

    db = database.SessionLocal()
    try:
        family_items = db.query(PantryItem).filter(PantryItem.household_id == family_id).all()
        assert any(item.name == "family olive oil" for item in family_items)
    finally:
        db.close()
