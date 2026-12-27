from datetime import date

from pydantic import BaseModel, Field


class IngredientIn(BaseModel):
    name: str
    quantity: float = 1.0
    unit: str = "count"
    aisle: str = "Other"
    allergens: list[str] = Field(default_factory=list)
    vegetarian: bool = True


class IngredientOut(IngredientIn):
    id: int

    model_config = {"from_attributes": True}


class RecipeIn(BaseModel):
    title: str
    description: str = ""
    servings: int = 4
    prep_minutes: int = 15
    cook_minutes: int = 20
    estimated_cost: float = 0.0
    tags: list[str] = Field(default_factory=list)
    allergens: list[str] = Field(default_factory=list)
    source_url: str | None = None
    instructions: str = ""
    ingredients: list[IngredientIn] = Field(default_factory=list)


class RecipeOut(RecipeIn):
    id: int
    ingredients: list[IngredientOut]
    conflicts: list[str] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class PantryItemIn(BaseModel):
    name: str
    quantity: float
    unit: str = "count"
    aisle: str = "Other"
    price: float = 0.0


class PantryItemOut(PantryItemIn):
    id: int

    model_config = {"from_attributes": True}


class DietarySettings(BaseModel):
    nut_free_guest_mode: bool = False
    dairy_free: bool = False
    vegetarian: bool = False
    gluten_free: bool = False
    weekly_budget: float = 120.0


class HouseholdOut(BaseModel):
    id: int
    slug: str
    name: str
    weekly_budget: float
    nut_free_guest_mode: bool
    dairy_free: bool
    vegetarian: bool
    gluten_free: bool
    preferred_store_name: str = ""
    preferred_store_location: str = ""
    demo_mode: bool

    model_config = {"from_attributes": True}


class MealSlotOut(BaseModel):
    day_of_week: int
    meal_type: str
    recipe_id: int | None
    recipe_title: str | None = None
    conflicts: list[str] = Field(default_factory=list)


class MealPlanOut(BaseModel):
    week_start: date
    slots: list[MealSlotOut]


class MealPlanHistoryOut(BaseModel):
    weeks: list[MealPlanOut]


class MealSlotIn(BaseModel):
    day_of_week: int = Field(ge=0, le=6)
    meal_type: str
    recipe_id: int | None = None
    week_start: date | None = None


class GroceryLineOut(BaseModel):
    name: str
    quantity: float
    unit: str
    aisle: str
    from_recipes: list[str]
    estimated_cost: float = 0.0


class GroceryAisleOut(BaseModel):
    aisle: str
    items: list[GroceryLineOut]


class GroceryListOut(BaseModel):
    week_start: date
    aisles: list[GroceryAisleOut]
    skipped_meals: list[str]
    omitted_ingredients: list[str]
    estimated_total: float = 0.0


class FeatureFlags(BaseModel):
    demo_mode_default: bool = True
    foundry_enabled: bool
    ai_features: list[str]


class RecipeImportIn(BaseModel):
    url: str


class MealSuggestIn(BaseModel):
    style: str = "budget"
    use_ai: bool | None = None


class MealSuggestionOut(BaseModel):
    title: str
    estimated_cost: float
    reason: str
    recipe_id: int | None = None
    source_url: str | None = None


class MealSuggestionsOut(BaseModel):
    source: str
    budget: float
    suggestions: list[MealSuggestionOut]


class PantryScanItem(BaseModel):
    name: str
    quantity: float = 1.0
    unit: str = "count"
    aisle: str = "Other"
    confidence: float | None = None


class PantryScanOut(BaseModel):
    items: list[PantryScanItem]
    notes: str = ""


class StorePreference(BaseModel):
    preferred_store_name: str = ""
    preferred_store_location: str = ""


class GroceryStoreOut(BaseModel):
    name: str
    location: str


class PantryPriceItem(BaseModel):
    id: int
    name: str
    quantity: float
    unit: str
    previous_price: float
    estimated_price: float


class PantryPriceOut(BaseModel):
    store_name: str
    store_location: str
    items: list[PantryPriceItem]
    estimated_total: float
