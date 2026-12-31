"""Household-scoped data access.

Routes talk to these functions instead of issuing SQL. Azure SQL can replace
SQLite later without changing planner behavior.
"""

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models import Household, MealPlan, MealSlot, PantryItem, Recipe, RecipeIngredient
from app.schemas import DietarySettings, MealSlotIn, PantryItemIn, RecipeIn

MEAL_TYPES = ("breakfast", "lunch", "dinner")
HISTORY_WEEKS_KEPT = 5


def monday_of(day: date | None = None) -> date:
    current = day or date.today()
    return current - timedelta(days=current.weekday())


def normalize_week_start(week_start: date | None = None) -> date:
    return monday_of(week_start)


def get_household_by_slug(db: Session, slug: str) -> Household | None:
    return db.scalar(select(Household).where(Household.slug == slug))


def list_recipes(db: Session, household_id: int) -> list[Recipe]:
    stmt = (
        select(Recipe)
        .where(Recipe.household_id == household_id)
        .options(selectinload(Recipe.ingredients))
        .order_by(Recipe.title)
    )
    return list(db.scalars(stmt))


def get_recipe(db: Session, household_id: int, recipe_id: int) -> Recipe | None:
    stmt = (
        select(Recipe)
        .where(Recipe.household_id == household_id, Recipe.id == recipe_id)
        .options(selectinload(Recipe.ingredients))
    )
    return db.scalar(stmt)


def create_recipe(db: Session, household_id: int, payload: RecipeIn) -> Recipe:
    recipe = Recipe(
        household_id=household_id,
        title=payload.title,
        description=payload.description,
        servings=payload.servings,
        prep_minutes=payload.prep_minutes,
        cook_minutes=payload.cook_minutes,
        estimated_cost=payload.estimated_cost,
        tags=payload.tags,
        allergens=payload.allergens,
        source_url=payload.source_url,
        instructions=payload.instructions,
    )
    recipe.ingredients = [
        RecipeIngredient(
            name=item.name,
            quantity=item.quantity,
            unit=item.unit,
            aisle=item.aisle,
            allergens=item.allergens,
            vegetarian=item.vegetarian,
        )
        for item in payload.ingredients
    ]
    db.add(recipe)
    db.commit()
    db.refresh(recipe)
    return get_recipe(db, household_id, recipe.id)  # type: ignore[return-value]


def update_recipe(db: Session, recipe: Recipe, payload: RecipeIn) -> Recipe:
    recipe.title = payload.title
    recipe.description = payload.description
    recipe.servings = payload.servings
    recipe.prep_minutes = payload.prep_minutes
    recipe.cook_minutes = payload.cook_minutes
    recipe.estimated_cost = payload.estimated_cost
    recipe.tags = payload.tags
    recipe.allergens = payload.allergens
    recipe.source_url = payload.source_url
    recipe.instructions = payload.instructions
    recipe.ingredients.clear()
    db.flush()
    recipe.ingredients = [
        RecipeIngredient(
            name=item.name,
            quantity=item.quantity,
            unit=item.unit,
            aisle=item.aisle,
            allergens=item.allergens,
            vegetarian=item.vegetarian,
        )
        for item in payload.ingredients
    ]
    db.commit()
    return get_recipe(db, recipe.household_id, recipe.id)  # type: ignore[return-value]


def delete_recipe(db: Session, recipe: Recipe) -> None:
    slots = list(db.scalars(select(MealSlot).where(MealSlot.recipe_id == recipe.id)))
    for slot in slots:
        slot.recipe_id = None
    db.delete(recipe)
    db.commit()


def list_pantry(db: Session, household_id: int) -> list[PantryItem]:
    stmt = select(PantryItem).where(PantryItem.household_id == household_id).order_by(PantryItem.name)
    return list(db.scalars(stmt))


def create_pantry_item(db: Session, household_id: int, payload: PantryItemIn) -> PantryItem:
    item = PantryItem(household_id=household_id, **payload.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


def update_pantry_item(db: Session, item: PantryItem, payload: PantryItemIn) -> PantryItem:
    data = payload.model_dump()
    if data["quantity"] != item.quantity and item.quantity > 0 and data["price"] == item.price:
        data["price"] = round(item.price * data["quantity"] / item.quantity, 2)
    for key, value in data.items():
        setattr(item, key, value)
    db.commit()
    db.refresh(item)
    return item


def get_pantry_item(db: Session, household_id: int, item_id: int) -> PantryItem | None:
    return db.scalar(
        select(PantryItem).where(PantryItem.household_id == household_id, PantryItem.id == item_id)
    )


def delete_pantry_item(db: Session, item: PantryItem) -> None:
    db.delete(item)
    db.commit()


def update_dietary_settings(db: Session, household: Household, payload: DietarySettings) -> Household:
    household.nut_free_guest_mode = payload.nut_free_guest_mode
    household.dairy_free = payload.dairy_free
    household.vegetarian = payload.vegetarian
    household.gluten_free = payload.gluten_free
    household.weekly_budget = payload.weekly_budget
    db.commit()
    db.refresh(household)
    return household


def prune_meal_plan_history(db: Session, household_id: int, before: date | None = None) -> None:
    cutoff = before or monday_of()
    oldest_kept = cutoff - timedelta(days=7 * HISTORY_WEEKS_KEPT)
    stale = list(
        db.scalars(
            select(MealPlan).where(
                MealPlan.household_id == household_id,
                MealPlan.week_start < oldest_kept,
            )
        )
    )
    for plan in stale:
        db.delete(plan)
    if stale:
        db.commit()


def list_meal_plan_history(db: Session, household_id: int, before: date | None = None) -> list[MealPlan]:
    cutoff = before or monday_of()
    prune_meal_plan_history(db, household_id, cutoff)
    oldest_kept = cutoff - timedelta(days=7 * HISTORY_WEEKS_KEPT)
    stmt = (
        select(MealPlan)
        .where(
            MealPlan.household_id == household_id,
            MealPlan.week_start < cutoff,
            MealPlan.week_start >= oldest_kept,
        )
        .options(selectinload(MealPlan.slots).selectinload(MealSlot.recipe).selectinload(Recipe.ingredients))
        .order_by(MealPlan.week_start.desc())
    )
    return list(db.scalars(stmt))


def _load_plan_for_week(db: Session, household_id: int, week_start: date) -> MealPlan | None:
    return db.scalar(
        select(MealPlan)
        .where(MealPlan.household_id == household_id, MealPlan.week_start == week_start)
        .options(selectinload(MealPlan.slots).selectinload(MealSlot.recipe).selectinload(Recipe.ingredients))
    )


def get_or_create_meal_plan(db: Session, household_id: int, week_start: date | None = None) -> MealPlan:
    start = week_start or monday_of()
    plan = _load_plan_for_week(db, household_id, start)
    if plan:
        _ensure_slots(db, plan)
        return _reload_plan(db, plan.id)

    plan = MealPlan(household_id=household_id, week_start=start)
    db.add(plan)
    try:
        db.flush()
        _ensure_slots(db, plan)
        db.commit()
    except IntegrityError:
        db.rollback()
        plan = _load_plan_for_week(db, household_id, start)
        if plan is None:
            raise
        _ensure_slots(db, plan)
        db.commit()
    return _reload_plan(db, plan.id)


def _reload_plan(db: Session, plan_id: int) -> MealPlan:
    plan = db.scalar(
        select(MealPlan)
        .where(MealPlan.id == plan_id)
        .options(selectinload(MealPlan.slots).selectinload(MealSlot.recipe).selectinload(Recipe.ingredients))
    )
    assert plan is not None
    return plan


def _ensure_slots(db: Session, plan: MealPlan) -> None:
    existing = {(slot.day_of_week, slot.meal_type) for slot in plan.slots}
    created = False
    for day in range(7):
        for meal_type in MEAL_TYPES:
            if (day, meal_type) not in existing:
                db.add(MealSlot(meal_plan_id=plan.id, day_of_week=day, meal_type=meal_type, recipe_id=None))
                created = True
    if created:
        db.flush()


def assign_slot(db: Session, plan: MealPlan, payload: MealSlotIn) -> MealPlan:
    meal_type = payload.meal_type.lower()
    if meal_type not in MEAL_TYPES:
        raise ValueError("meal_type must be breakfast, lunch, or dinner")
    slot = next(
        (
            item
            for item in plan.slots
            if item.day_of_week == payload.day_of_week and item.meal_type == meal_type
        ),
        None,
    )
    if slot is None:
        slot = MealSlot(meal_plan_id=plan.id, day_of_week=payload.day_of_week, meal_type=meal_type)
        db.add(slot)
    slot.recipe_id = payload.recipe_id
    db.commit()
    return _reload_plan(db, plan.id)
