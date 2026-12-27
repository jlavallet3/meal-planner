"""Nearby grocery store lookup and pantry price estimates.

This slice does not call a live store API. Lookup filters a local catalog,
and prices are approximate shelf estimates for the saved store.
"""

from app.models import Household, PantryItem
from app.schemas import GroceryStoreOut, PantryPriceItem, PantryPriceOut

STORE_CATALOG = [
    GroceryStoreOut(name="Neighborhood Market", location="Chicago, IL"),
    GroceryStoreOut(name="Lakeside Grocers", location="Chicago, IL"),
    GroceryStoreOut(name="Oak Street Foods", location="Chicago, IL"),
    GroceryStoreOut(name="River North Pantry", location="Chicago, IL"),
    GroceryStoreOut(name="West Loop Market", location="Chicago, IL"),
]

UNIT_PRICES = {
    "bottle": 4.5,
    "jar": 3.25,
    "can": 1.4,
    "cup": 0.85,
    "lb": 3.1,
    "oz": 0.45,
    "tbsp": 0.2,
    "count": 0.75,
    "bunch": 1.8,
}


def lookup_stores(query: str) -> list[GroceryStoreOut]:
    needle = " ".join(query.lower().split())
    if not needle:
        return STORE_CATALOG
    return [
        store
        for store in STORE_CATALOG
        if needle in store.name.lower() or needle in store.location.lower()
    ]


def estimate_item_price(item: PantryItem) -> float:
    unit_price = UNIT_PRICES.get(item.unit.lower(), 1.5)
    return round(unit_price * item.quantity, 2)


def estimate_pantry_prices(household: Household, items: list[PantryItem]) -> PantryPriceOut:
    priced = []
    for item in items:
        previous_price = round(item.price or 0.0, 2)
        new_price = estimate_item_price(item)
        item.price = new_price
        priced.append(
            PantryPriceItem(
                id=item.id,
                name=item.name,
                quantity=item.quantity,
                unit=item.unit,
                previous_price=previous_price,
                estimated_price=new_price,
            )
        )
    store_name = (household.preferred_store_name or "").strip() or "Approximate local prices"
    store_location = (household.preferred_store_location or "").strip() if store_name != "Approximate local prices" else ""
    return PantryPriceOut(
        store_name=store_name,
        store_location=store_location,
        items=priced,
        estimated_total=round(sum(item.estimated_price for item in priced), 2),
    )
