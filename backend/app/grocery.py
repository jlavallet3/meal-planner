from collections import defaultdict

from app.allergens import ingredient_blocked, recipe_conflicts
from app.models import Household, MealPlan, PantryItem
from app.schemas import GroceryAisleOut, GroceryLineOut, GroceryListOut

AISLE_ORDER = [
    "Produce",
    "Meat & Seafood",
    "Dairy",
    "Bakery",
    "Pantry",
    "Frozen",
    "Spices",
    "Other",
]


def _normalize(name: str) -> str:
    return " ".join(name.lower().split())


def build_grocery_list(
    household: Household,
    plan: MealPlan,
    pantry_items: list[PantryItem],
) -> GroceryListOut:
    pantry_index: dict[tuple[str, str], float] = defaultdict(float)
    for item in pantry_items:
        pantry_index[(_normalize(item.name), item.unit.lower())] += item.quantity

    needed: dict[tuple[str, str, str], dict] = {}
    skipped_meals: list[str] = []
    omitted_ingredients: list[str] = []

    for slot in sorted(plan.slots, key=lambda item: (item.day_of_week, item.meal_type)):
        recipe = slot.recipe
        if recipe is None:
            continue
        conflicts = recipe_conflicts(recipe, household)
        if conflicts:
            skipped_meals.append(f"{recipe.title} ({', '.join(conflicts)})")
            continue
        for ingredient in recipe.ingredients:
            blocked = ingredient_blocked(ingredient, household)
            if blocked:
                omitted_ingredients.append(f"{ingredient.name} ({blocked})")
                continue
            key = (_normalize(ingredient.name), ingredient.unit.lower(), ingredient.aisle)
            line = needed.setdefault(
                key,
                {
                    "name": ingredient.name,
                    "quantity": 0.0,
                    "unit": ingredient.unit,
                    "aisle": ingredient.aisle,
                    "from_recipes": [],
                },
            )
            line["quantity"] += ingredient.quantity
            if recipe.title not in line["from_recipes"]:
                line["from_recipes"].append(recipe.title)

    grouped: dict[str, list[GroceryLineOut]] = defaultdict(list)
    for (name_key, unit_key, aisle), line in needed.items():
        remaining = line["quantity"] - pantry_index.get((name_key, unit_key), 0.0)
        if remaining <= 0:
            continue
        grouped[aisle].append(
            GroceryLineOut(
                name=line["name"],
                quantity=round(remaining, 2),
                unit=line["unit"],
                aisle=aisle,
                from_recipes=line["from_recipes"],
            )
        )

    aisles: list[GroceryAisleOut] = []
    for aisle in AISLE_ORDER:
        items = sorted(grouped.pop(aisle, []), key=lambda item: item.name.lower())
        if items:
            aisles.append(GroceryAisleOut(aisle=aisle, items=items))
    for aisle, items in sorted(grouped.items()):
        aisles.append(GroceryAisleOut(aisle=aisle, items=sorted(items, key=lambda item: item.name.lower())))

    return GroceryListOut(
        week_start=plan.week_start,
        aisles=aisles,
        skipped_meals=skipped_meals,
        omitted_ingredients=sorted(set(omitted_ingredients)),
    )
