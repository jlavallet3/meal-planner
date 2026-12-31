from contextlib import asynccontextmanager
from datetime import date

from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from app.allergens import recipe_conflicts
from app.config import get_settings
from app import database
from app.database import Base, ensure_schema, get_db
from app.foundry import (
    FoundryDisabledError,
    FoundryError,
    foundry_status,
    import_recipe_from_url,
    local_budget_suggestions,
    normalize_suggestion_style,
    scan_pantry_image,
    suggest_budget_meals,
)
from app.grocery import build_grocery_list
from app.models import Household
from app.repositories import (
    assign_slot,
    create_pantry_item,
    create_recipe,
    delete_pantry_item,
    delete_recipe,
    get_or_create_meal_plan,
    list_meal_plan_history,
    get_pantry_item,
    get_recipe,
    list_pantry,
    list_recipes,
    monday_of,
    normalize_week_start,
    update_dietary_settings,
    update_pantry_item,
    update_recipe,
)
from app.schemas import (
    DietarySettings,
    FeatureFlags,
    GroceryListOut,
    GroceryStoreOut,
    HouseholdOut,
    PantryPriceOut,
    StorePreference,
    MealPlanHistoryOut,
    MealPlanOut,
    MealSlotIn,
    MealSlotOut,
    MealSuggestIn,
    MealSuggestionsOut,
    PantryItemIn,
    PantryItemOut,
    PantryScanOut,
    RecipeImportIn,
    RecipeIn,
    RecipeOut,
)
from app.seed import DEMO_SLUG, bootstrap, seed_demo_kitchen
from app.static_frontend import attach_frontend
from app.stores import estimate_pantry_prices, lookup_stores


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=database.engine)
    ensure_schema()
    db = next(get_db())
    try:
        bootstrap(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="Family Meal & Grocery Planner",
    description="Household meal plans, pantry, and aisle-grouped grocery lists. Demo Mode is the default.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def current_household(db: Session = Depends(get_db)) -> Household:
    """This slice always serves the demo household. Auth lands in a later issue."""
    from app.seed import get_household

    household = get_household(db, get_settings().default_household_slug or DEMO_SLUG)
    if household is None:
        bootstrap(db)
        household = get_household(db, DEMO_SLUG)
    if household is None:
        raise HTTPException(status_code=500, detail="Demo household is missing.")
    return household


def household_out(household: Household) -> HouseholdOut:
    return HouseholdOut(
        id=household.id,
        slug=household.slug,
        name=household.name,
        weekly_budget=household.weekly_budget,
        nut_free_guest_mode=household.nut_free_guest_mode,
        dairy_free=household.dairy_free,
        vegetarian=household.vegetarian,
        gluten_free=household.gluten_free,
        preferred_store_name=household.preferred_store_name or "",
        preferred_store_location=household.preferred_store_location or "",
        demo_mode=household.slug == DEMO_SLUG,
    )


def recipe_out(recipe, household: Household) -> RecipeOut:
    data = RecipeOut.model_validate(recipe)
    data.conflicts = recipe_conflicts(recipe, household)
    return data


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/features", response_model=FeatureFlags)
def features() -> FeatureFlags:
    status = foundry_status(get_settings())
    return FeatureFlags(
        demo_mode_default=True,
        foundry_enabled=status["foundry_enabled"],
        ai_features=status["ai_features"],
    )


@app.get("/api/household", response_model=HouseholdOut)
def get_household_route(household: Household = Depends(current_household)) -> HouseholdOut:
    return household_out(household)


@app.patch("/api/household/settings", response_model=HouseholdOut)
def patch_settings(
    payload: DietarySettings,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> HouseholdOut:
    updated = update_dietary_settings(db, household, payload)
    return household_out(updated)


@app.post("/api/demo/reset", response_model=HouseholdOut)
def reset_demo(db: Session = Depends(get_db)) -> HouseholdOut:
    household = seed_demo_kitchen(db)
    return household_out(household)


@app.patch("/api/household/store", response_model=HouseholdOut)
def patch_store(
    payload: StorePreference,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> HouseholdOut:
    household.preferred_store_name = payload.preferred_store_name.strip()
    household.preferred_store_location = payload.preferred_store_location.strip()
    db.commit()
    db.refresh(household)
    return household_out(household)


@app.get("/api/grocery-stores", response_model=list[GroceryStoreOut])
def grocery_stores(q: str = Query(default="")) -> list[GroceryStoreOut]:
    return lookup_stores(q)


@app.post("/api/pantry/prices", response_model=PantryPriceOut)
def pantry_prices(
    item_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> PantryPriceOut:
    if not (household.preferred_store_name or "").strip():
        raise HTTPException(status_code=400, detail="Choose a nearby grocery store before requesting prices.")
    items = list_pantry(db, household.id)
    if item_id is not None:
        item = get_pantry_item(db, household.id, item_id)
        if item is None:
            raise HTTPException(status_code=404, detail="Pantry item not found.")
        items = [item]
    priced = estimate_pantry_prices(household, items)
    db.commit()
    return priced


@app.get("/api/recipes", response_model=list[RecipeOut])
def recipes_index(
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> list[RecipeOut]:
    return [recipe_out(recipe, household) for recipe in list_recipes(db, household.id)]


@app.post("/api/recipes", response_model=RecipeOut, status_code=201)
def recipes_create(
    payload: RecipeIn,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> RecipeOut:
    recipe = create_recipe(db, household.id, payload)
    return recipe_out(recipe, household)


@app.patch("/api/recipes/{recipe_id}", response_model=RecipeOut)
def recipes_update(
    recipe_id: int,
    payload: RecipeIn,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> RecipeOut:
    recipe = get_recipe(db, household.id, recipe_id)
    if recipe is None:
        raise HTTPException(status_code=404, detail="Recipe not found.")
    updated = update_recipe(db, recipe, payload)
    return recipe_out(updated, household)


@app.get("/api/recipes/{recipe_id}", response_model=RecipeOut)
def recipes_show(
    recipe_id: int,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> RecipeOut:
    recipe = get_recipe(db, household.id, recipe_id)
    if recipe is None:
        raise HTTPException(status_code=404, detail="Recipe not found.")
    return recipe_out(recipe, household)


@app.delete("/api/recipes/{recipe_id}", status_code=204)
def recipes_delete(
    recipe_id: int,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> None:
    recipe = get_recipe(db, household.id, recipe_id)
    if recipe is None:
        raise HTTPException(status_code=404, detail="Recipe not found.")
    delete_recipe(db, recipe)


@app.get("/api/pantry", response_model=list[PantryItemOut])
def pantry_index(
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> list[PantryItemOut]:
    return [PantryItemOut.model_validate(item) for item in list_pantry(db, household.id)]


@app.post("/api/pantry", response_model=PantryItemOut, status_code=201)
def pantry_create(
    payload: PantryItemIn,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> PantryItemOut:
    return PantryItemOut.model_validate(create_pantry_item(db, household.id, payload))


@app.patch("/api/pantry/{item_id}", response_model=PantryItemOut)
def pantry_update(
    item_id: int,
    payload: PantryItemIn,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> PantryItemOut:
    item = get_pantry_item(db, household.id, item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Pantry item not found.")
    return PantryItemOut.model_validate(update_pantry_item(db, item, payload))


@app.delete("/api/pantry/{item_id}", status_code=204)
def pantry_delete(
    item_id: int,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> None:
    item = get_pantry_item(db, household.id, item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Pantry item not found.")
    delete_pantry_item(db, item)


def meal_plan_out(plan, household: Household) -> MealPlanOut:
    slots = []
    for slot in sorted(plan.slots, key=lambda item: (item.day_of_week, item.meal_type)):
        recipe = slot.recipe
        slots.append(
            MealSlotOut(
                day_of_week=slot.day_of_week,
                meal_type=slot.meal_type,
                recipe_id=slot.recipe_id,
                recipe_title=recipe.title if recipe else None,
                conflicts=recipe_conflicts(recipe, household) if recipe else [],
            )
        )
    return MealPlanOut(week_start=plan.week_start, slots=slots)


@app.get("/api/meal-plan/history", response_model=MealPlanHistoryOut)
def meal_plan_history(
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> MealPlanHistoryOut:
    weeks = [meal_plan_out(plan, household) for plan in list_meal_plan_history(db, household.id)]
    return MealPlanHistoryOut(weeks=weeks)


@app.get("/api/meal-plan", response_model=MealPlanOut)
def meal_plan_show(
    week_start: date | None = Query(default=None),
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> MealPlanOut:
    plan = get_or_create_meal_plan(db, household.id, normalize_week_start(week_start))
    return meal_plan_out(plan, household)


@app.put("/api/meal-plan/slots", response_model=MealPlanOut)
def meal_plan_assign(
    payload: MealSlotIn,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> MealPlanOut:
    if payload.recipe_id is not None and get_recipe(db, household.id, payload.recipe_id) is None:
        raise HTTPException(status_code=404, detail="Recipe not found.")
    week_start = normalize_week_start(payload.week_start)
    if week_start < monday_of():
        raise HTTPException(
            status_code=400,
            detail="Past weeks are read-only. Choose the current week or a future week.",
        )
    try:
        plan = get_or_create_meal_plan(db, household.id, week_start)
        plan = assign_slot(db, plan, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return meal_plan_out(plan, household)


@app.get("/api/grocery-list", response_model=GroceryListOut)
def grocery_list(
    week_start: date | None = Query(default=None),
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> GroceryListOut:
    plan = get_or_create_meal_plan(db, household.id, normalize_week_start(week_start))
    return build_grocery_list(household, plan, list_pantry(db, household.id))


@app.post("/api/ai/import-recipe", response_model=RecipeOut, status_code=201)
async def ai_import_recipe(
    payload: RecipeImportIn,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> RecipeOut:
    try:
        recipe_in = await import_recipe_from_url(get_settings(), payload.url)
    except FoundryDisabledError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except FoundryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    recipe = create_recipe(db, household.id, recipe_in)
    return recipe_out(recipe, household)


@app.post("/api/ai/suggest-meals", response_model=MealSuggestionsOut)
async def ai_suggest_meals(
    payload: MealSuggestIn | None = None,
    db: Session = Depends(get_db),
    household: Household = Depends(current_household),
) -> MealSuggestionsOut:
    request = payload or MealSuggestIn()
    try:
        style = normalize_suggestion_style(request.style)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    recipes = list_recipes(db, household.id)
    settings = get_settings()
    use_ai = settings.ai_configured if request.use_ai is None else request.use_ai
    if not settings.ai_configured or not use_ai:
        return MealSuggestionsOut(
            source="catalog",
            budget=household.weekly_budget,
            suggestions=local_budget_suggestions(recipes, household.weekly_budget, household, style),
        )

    try:
        suggestions = await suggest_budget_meals(
            settings,
            budget=household.weekly_budget,
            dietary={
                "nut_free_guest_mode": household.nut_free_guest_mode,
                "dairy_free": household.dairy_free,
                "vegetarian": household.vegetarian,
                "gluten_free": household.gluten_free,
            },
            pantry=[item.name for item in list_pantry(db, household.id)],
            recipes=[
                {
                    "id": recipe.id,
                    "title": recipe.title,
                    "estimated_cost": recipe.estimated_cost,
                    "allergens": recipe.allergens,
                    "tags": recipe.tags,
                }
                for recipe in recipes
            ],
            style=style,
        )
    except FoundryError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return MealSuggestionsOut(source="foundry", budget=household.weekly_budget, suggestions=suggestions)


@app.post("/api/ai/scan-pantry", response_model=PantryScanOut)
async def ai_scan_pantry(photo: UploadFile = File(...)) -> PantryScanOut:
    try:
        image_bytes = await photo.read()
        items, notes = await scan_pantry_image(
            get_settings(),
            image_bytes,
            photo.content_type or "application/octet-stream",
        )
    except FoundryDisabledError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except FoundryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return PantryScanOut(
        items=items,
        notes=notes or "Review and edit the proposed pantry fields before placing them in the pantry.",
    )


attach_frontend(app)
