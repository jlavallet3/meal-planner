from datetime import date, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import Household, MealPlan, MealSlot, PantryItem, Recipe, RecipeIngredient
from app.repositories import MEAL_TYPES, monday_of

DEMO_SLUG = "demo"
FAMILY_SLUG = "family"


def _ingredient(
    name: str,
    quantity: float,
    unit: str,
    aisle: str,
    allergens: list[str] | None = None,
    vegetarian: bool = True,
) -> RecipeIngredient:
    return RecipeIngredient(
        name=name,
        quantity=quantity,
        unit=unit,
        aisle=aisle,
        allergens=allergens or [],
        vegetarian=vegetarian,
    )


DEMO_RECIPES = [
    {
        "title": "Sheet-pan salmon",
        "description": "Roasted salmon with potatoes and green beans.",
        "servings": 4,
        "prep_minutes": 15,
        "cook_minutes": 25,
        "estimated_cost": 16.5,
        "tags": ["weeknight", "elegant"],
        "allergens": ["fish"],
        "ingredients": [
            ("salmon fillets", 4, "count", "Meat & Seafood", [], False),
            ("baby potatoes", 1.5, "lb", "Produce", [], True),
            ("green beans", 12, "oz", "Produce", [], True),
            ("olive oil", 2, "tbsp", "Pantry", [], True),
            ("lemon", 1, "count", "Produce", [], True),
        ],
    },
    {
        "title": "Weeknight turkey chili",
        "description": "A mild chili that reheats well for lunches.",
        "servings": 6,
        "prep_minutes": 15,
        "cook_minutes": 35,
        "estimated_cost": 12.0,
        "tags": ["batch", "kid-friendly"],
        "allergens": [],
        "ingredients": [
            ("ground turkey", 1.5, "lb", "Meat & Seafood", [], False),
            ("kidney beans", 2, "can", "Pantry", [], True),
            ("diced tomatoes", 1, "can", "Pantry", [], True),
            ("onion", 1, "count", "Produce", [], True),
            ("chili powder", 2, "tbsp", "Spices", [], True),
        ],
    },
    {
        "title": "Peanut noodles",
        "description": "Weeknight noodles with peanut sauce. Turned off when Nut-free is on.",
        "servings": 4,
        "prep_minutes": 10,
        "cook_minutes": 15,
        "estimated_cost": 8.5,
        "tags": ["vegetarian"],
        "allergens": ["nuts", "gluten"],
        "ingredients": [
            ("wheat noodles", 12, "oz", "Pantry", ["gluten"], True),
            ("peanut butter", 0.5, "cup", "Pantry", ["nuts"], True),
            ("soy sauce", 3, "tbsp", "Pantry", ["gluten"], True),
            ("scallions", 4, "count", "Produce", [], True),
            ("lime", 1, "count", "Produce", [], True),
        ],
    },
    {
        "title": "Veggie tacos",
        "description": "Black bean tacos with cabbage slaw.",
        "servings": 4,
        "prep_minutes": 15,
        "cook_minutes": 15,
        "estimated_cost": 9.0,
        "tags": ["vegetarian", "kid-friendly"],
        "allergens": ["gluten"],
        "ingredients": [
            ("corn tortillas", 8, "count", "Bakery", [], True),
            ("black beans", 2, "can", "Pantry", [], True),
            ("cabbage", 0.5, "head", "Produce", [], True),
            ("avocado", 2, "count", "Produce", [], True),
            ("lime", 2, "count", "Produce", [], True),
        ],
    },
    {
        "title": "Overnight oats",
        "description": "Make-ahead breakfast jars.",
        "servings": 4,
        "prep_minutes": 10,
        "cook_minutes": 0,
        "estimated_cost": 5.0,
        "tags": ["vegetarian", "breakfast"],
        "allergens": ["dairy", "gluten"],
        "ingredients": [
            ("rolled oats", 2, "cup", "Pantry", ["gluten"], True),
            ("milk", 2, "cup", "Dairy", ["dairy"], True),
            ("Greek yogurt", 1, "cup", "Dairy", ["dairy"], True),
            ("banana", 2, "count", "Produce", [], True),
            ("honey", 2, "tbsp", "Pantry", [], True),
        ],
    },
    {
        "title": "Chicken stir fry",
        "description": "Skillet chicken and vegetables over rice.",
        "servings": 4,
        "prep_minutes": 20,
        "cook_minutes": 15,
        "estimated_cost": 13.0,
        "tags": ["weeknight"],
        "allergens": ["gluten"],
        "ingredients": [
            ("chicken breast", 1.5, "lb", "Meat & Seafood", [], False),
            ("broccoli", 1, "head", "Produce", [], True),
            ("bell pepper", 2, "count", "Produce", [], True),
            ("rice", 2, "cup", "Pantry", [], True),
            ("soy sauce", 3, "tbsp", "Pantry", ["gluten"], True),
        ],
    },
    {
        "title": "Margherita pasta",
        "description": "Tomato pasta with mozzarella.",
        "servings": 4,
        "prep_minutes": 10,
        "cook_minutes": 20,
        "estimated_cost": 10.0,
        "tags": ["vegetarian"],
        "allergens": ["dairy", "gluten"],
        "ingredients": [
            ("pasta", 12, "oz", "Pantry", ["gluten"], True),
            ("crushed tomatoes", 1, "can", "Pantry", [], True),
            ("mozzarella", 8, "oz", "Dairy", ["dairy"], True),
            ("basil", 1, "bunch", "Produce", [], True),
            ("olive oil", 2, "tbsp", "Pantry", [], True),
        ],
    },
    {
        "title": "Black bean soup",
        "description": "Budget soup with pantry staples.",
        "servings": 6,
        "prep_minutes": 10,
        "cook_minutes": 30,
        "estimated_cost": 6.5,
        "tags": ["vegetarian", "budget"],
        "allergens": [],
        "ingredients": [
            ("black beans", 3, "can", "Pantry", [], True),
            ("onion", 1, "count", "Produce", [], True),
            ("carrot", 2, "count", "Produce", [], True),
            ("vegetable broth", 4, "cup", "Pantry", [], True),
            ("cumin", 1, "tbsp", "Spices", [], True),
        ],
    },
    {
        "title": "Banana pancakes",
        "description": "Weekend breakfast.",
        "servings": 4,
        "prep_minutes": 10,
        "cook_minutes": 15,
        "estimated_cost": 4.5,
        "tags": ["vegetarian", "breakfast", "kid-friendly"],
        "allergens": ["dairy", "gluten"],
        "ingredients": [
            ("flour", 1.5, "cup", "Pantry", ["gluten"], True),
            ("milk", 1.25, "cup", "Dairy", ["dairy"], True),
            ("egg", 2, "count", "Dairy", [], True),
            ("banana", 2, "count", "Produce", [], True),
            ("butter", 2, "tbsp", "Dairy", ["dairy"], True),
        ],
    },
    {
        "title": "Tomato basil soup",
        "description": "Simple lunch soup.",
        "servings": 4,
        "prep_minutes": 10,
        "cook_minutes": 25,
        "estimated_cost": 7.0,
        "tags": ["vegetarian", "elegant"],
        "allergens": ["dairy"],
        "ingredients": [
            ("crushed tomatoes", 2, "can", "Pantry", [], True),
            ("onion", 1, "count", "Produce", [], True),
            ("vegetable broth", 2, "cup", "Pantry", [], True),
            ("cream", 0.5, "cup", "Dairy", ["dairy"], True),
            ("basil", 1, "bunch", "Produce", [], True),
        ],
    },
    {
        "title": "Citrus herb roast chicken",
        "description": "A festive roast with citrus, herbs, and potatoes.",
        "servings": 6,
        "prep_minutes": 20,
        "cook_minutes": 70,
        "estimated_cost": 18.0,
        "tags": ["festive", "elegant"],
        "allergens": [],
        "ingredients": [
            ("whole chicken", 1, "count", "Meat & Seafood", [], False),
            ("baby potatoes", 2, "lb", "Produce", [], True),
            ("lemon", 2, "count", "Produce", [], True),
            ("rosemary", 1, "bunch", "Produce", [], True),
            ("olive oil", 2, "tbsp", "Pantry", [], True),
        ],
    },
]

DEMO_PANTRY = [
    ("olive oil", 1, "bottle", "Pantry"),
    ("rice", 4, "cup", "Pantry"),
    ("soy sauce", 1, "bottle", "Pantry"),
    ("onion", 3, "count", "Produce"),
    ("rolled oats", 1, "cup", "Pantry"),
    ("cumin", 1, "jar", "Spices"),
    ("chili powder", 1, "jar", "Spices"),
]

# Monday-Sunday dinners plus a few breakfasts/lunches. Wednesday dinner is peanut noodles.
RECIPE_INSTRUCTIONS = {
    "Sheet-pan salmon": "Heat the oven to 425°F. Toss potatoes and green beans with olive oil, roast 10 minutes, add salmon and lemon, then roast until the fish flakes.",
    "Weeknight turkey chili": "Brown the turkey with onion, add beans, tomatoes, and chili powder, then simmer 25 minutes. Serve or pack for lunches.",
    "Peanut noodles": "Cook the noodles, whisk peanut butter with soy sauce and lime, toss with noodles, and finish with scallions.",
    "Veggie tacos": "Warm the tortillas, heat the beans, shred the cabbage, and serve with avocado and lime.",
    "Overnight oats": "Stir oats, milk, yogurt, banana, and honey into jars. Chill overnight and eat cold.",
    "Chicken stir fry": "Cook the rice. Stir-fry chicken, then broccoli and pepper, add soy sauce, and serve over rice.",
    "Margherita pasta": "Boil the pasta. Simmer tomatoes with olive oil, toss with pasta, mozzarella, and basil.",
    "Black bean soup": "Simmer onion, carrot, beans, broth, and cumin for 25 minutes. Mash a few beans to thicken.",
    "Banana pancakes": "Whisk flour, milk, and egg, fold in banana, and cook in butter until golden on both sides.",
    "Tomato basil soup": "Simmer tomatoes, onion, and broth, blend until smooth, then stir in cream and basil.",
    "Citrus herb roast chicken": "Heat the oven to 400°F. Rub the chicken with olive oil, lemon, and rosemary, surround it with potatoes, and roast until the juices run clear.",
}

DEMO_WEEK = {
    (0, "breakfast"): "Overnight oats",
    (0, "dinner"): "Sheet-pan salmon",
    (1, "lunch"): "Tomato basil soup",
    (1, "dinner"): "Weeknight turkey chili",
    (2, "dinner"): "Peanut noodles",
    (3, "dinner"): "Veggie tacos",
    (4, "lunch"): "Black bean soup",
    (4, "dinner"): "Chicken stir fry",
    (5, "breakfast"): "Banana pancakes",
    (5, "dinner"): "Margherita pasta",
    (6, "dinner"): "Black bean soup",
}

HISTORY_WEEKS = [
    {
        (0, "breakfast"): "Overnight oats",
        (0, "dinner"): "Veggie tacos",
        (1, "lunch"): "Tomato basil soup",
        (1, "dinner"): "Chicken stir fry",
        (2, "dinner"): "Black bean soup",
        (3, "dinner"): "Margherita pasta",
        (4, "lunch"): "Black bean soup",
        (4, "dinner"): "Weeknight turkey chili",
        (5, "breakfast"): "Overnight oats",
        (5, "dinner"): "Sheet-pan salmon",
        (6, "dinner"): "Tomato basil soup",
    },
    {
        (0, "dinner"): "Margherita pasta",
        (1, "breakfast"): "Overnight oats",
        (1, "dinner"): "Veggie tacos",
        (2, "lunch"): "Black bean soup",
        (2, "dinner"): "Chicken stir fry",
        (3, "dinner"): "Black bean soup",
        (4, "dinner"): "Sheet-pan salmon",
        (5, "breakfast"): "Banana pancakes",
        (5, "dinner"): "Weeknight turkey chili",
        (6, "lunch"): "Tomato basil soup",
    },
    {
        (0, "dinner"): "Sheet-pan salmon",
        (1, "lunch"): "Tomato basil soup",
        (1, "dinner"): "Weeknight turkey chili",
        (2, "dinner"): "Veggie tacos",
        (3, "breakfast"): "Overnight oats",
        (3, "dinner"): "Chicken stir fry",
        (4, "dinner"): "Margherita pasta",
        (5, "breakfast"): "Banana pancakes",
        (5, "dinner"): "Black bean soup",
        (6, "lunch"): "Tomato basil soup",
    },
    {
        (0, "breakfast"): "Overnight oats",
        (0, "dinner"): "Chicken stir fry",
        (1, "dinner"): "Margherita pasta",
        (2, "lunch"): "Black bean soup",
        (2, "dinner"): "Sheet-pan salmon",
        (3, "dinner"): "Veggie tacos",
        (4, "dinner"): "Weeknight turkey chili",
        (5, "breakfast"): "Banana pancakes",
        (5, "dinner"): "Black bean soup",
        (6, "dinner"): "Tomato basil soup",
    },
    {
        (0, "dinner"): "Black bean soup",
        (1, "breakfast"): "Overnight oats",
        (1, "lunch"): "Tomato basil soup",
        (1, "dinner"): "Sheet-pan salmon",
        (2, "dinner"): "Chicken stir fry",
        (3, "dinner"): "Margherita pasta",
        (4, "lunch"): "Black bean soup",
        (4, "dinner"): "Veggie tacos",
        (5, "breakfast"): "Banana pancakes",
        (5, "dinner"): "Weeknight turkey chili",
        (6, "dinner"): "Tomato basil soup",
    },
]


def ensure_households(db: Session) -> None:
    if get_household(db, DEMO_SLUG) is None:
        db.add(
            Household(
                slug=DEMO_SLUG,
                name="Demo kitchen",
                weekly_budget=95.0,
                nut_free_guest_mode=False,
            )
        )
    if get_household(db, FAMILY_SLUG) is None:
        db.add(Household(slug=FAMILY_SLUG, name="Family kitchen", weekly_budget=120.0))
    db.commit()


def get_household(db: Session, slug: str) -> Household | None:
    return db.scalar(select(Household).where(Household.slug == slug))


def seed_demo_kitchen(db: Session, week_start: date | None = None) -> Household:
    ensure_households(db)
    household = get_household(db, DEMO_SLUG)
    assert household is not None
    _clear_household_planner(db, household)
    household.name = "Demo kitchen"
    household.weekly_budget = 95.0
    household.nut_free_guest_mode = False
    household.dairy_free = False
    household.vegetarian = False
    household.gluten_free = False
    household.preferred_store_name = ""
    household.preferred_store_location = ""

    recipes_by_title: dict[str, Recipe] = {}
    for spec in DEMO_RECIPES:
        recipe = Recipe(
            household_id=household.id,
            title=spec["title"],
            description=spec["description"],
            servings=spec["servings"],
            prep_minutes=spec["prep_minutes"],
            cook_minutes=spec["cook_minutes"],
            estimated_cost=spec["estimated_cost"],
            tags=spec["tags"],
            allergens=spec["allergens"],
            instructions=RECIPE_INSTRUCTIONS.get(spec["title"], ""),
        )
        recipe.ingredients = [
            _ingredient(name, quantity, unit, aisle, allergens, vegetarian)
            for name, quantity, unit, aisle, allergens, vegetarian in spec["ingredients"]
        ]
        db.add(recipe)
        recipes_by_title[recipe.title] = recipe

    for name, quantity, unit, aisle in DEMO_PANTRY:
        db.add(
            PantryItem(
                household_id=household.id,
                name=name,
                quantity=quantity,
                unit=unit,
                aisle=aisle,
                price=0.0,
            )
        )

    db.flush()
    current_week = week_start or monday_of()
    _add_week(db, household.id, current_week, DEMO_WEEK, recipes_by_title)
    for index, history_week in enumerate(HISTORY_WEEKS, start=1):
        _add_week(
            db,
            household.id,
            current_week - timedelta(days=7 * index),
            history_week,
            recipes_by_title,
        )
    db.commit()
    db.refresh(household)
    return household


def _add_week(
    db: Session,
    household_id: int,
    week_start: date,
    meals: dict,
    recipes_by_title: dict[str, Recipe],
) -> None:
    plan = MealPlan(household_id=household_id, week_start=week_start)
    db.add(plan)
    db.flush()
    for day in range(7):
        for meal_type in MEAL_TYPES:
            title = meals.get((day, meal_type))
            recipe = recipes_by_title.get(title) if title else None
            db.add(
                MealSlot(
                    meal_plan_id=plan.id,
                    day_of_week=day,
                    meal_type=meal_type,
                    recipe_id=recipe.id if recipe else None,
                )
            )


def bootstrap(db: Session) -> None:
    ensure_households(db)
    demo = get_household(db, DEMO_SLUG)
    assert demo is not None
    recipe_count = db.scalar(select(Recipe.id).where(Recipe.household_id == demo.id).limit(1))
    if recipe_count is None:
        seed_demo_kitchen(db)


def _clear_household_planner(db: Session, household: Household) -> None:
    plan_ids = list(db.scalars(select(MealPlan.id).where(MealPlan.household_id == household.id)))
    if plan_ids:
        db.execute(delete(MealSlot).where(MealSlot.meal_plan_id.in_(plan_ids)))
        db.execute(delete(MealPlan).where(MealPlan.id.in_(plan_ids)))
    recipe_ids = list(db.scalars(select(Recipe.id).where(Recipe.household_id == household.id)))
    if recipe_ids:
        db.execute(delete(RecipeIngredient).where(RecipeIngredient.recipe_id.in_(recipe_ids)))
        db.execute(delete(Recipe).where(Recipe.id.in_(recipe_ids)))
    db.execute(delete(PantryItem).where(PantryItem.household_id == household.id))
    db.flush()
