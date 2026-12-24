"""Dietary matching used by the planner and grocery list."""

from app.models import Household, Recipe, RecipeIngredient

NUT_TOKENS = (
    "peanut",
    "almond",
    "cashew",
    "walnut",
    "pecan",
    "pistachio",
    "hazelnut",
    "nut butter",
    "pesto",
)
DAIRY_TOKENS = ("milk", "cheese", "yogurt", "butter", "cream", "dairy")
GLUTEN_TOKENS = ("wheat", "flour", "bread", "pasta", "noodle", "tortilla", "soy sauce", "bun")
MEAT_TOKENS = ("chicken", "turkey", "beef", "pork", "salmon", "fish", "bacon", "sausage")


def _contains_token(name: str, tokens: tuple[str, ...]) -> bool:
    lowered = name.lower()
    return any(token in lowered for token in tokens)


def ingredient_allergens(ingredient: RecipeIngredient) -> set[str]:
    found = {item.lower() for item in (ingredient.allergens or [])}
    if _contains_token(ingredient.name, NUT_TOKENS):
        found.add("nuts")
    if _contains_token(ingredient.name, DAIRY_TOKENS) and "peanut butter" not in ingredient.name.lower():
        found.add("dairy")
    if _contains_token(ingredient.name, GLUTEN_TOKENS):
        found.add("gluten")
    return found


def recipe_conflicts(recipe: Recipe, household: Household) -> list[str]:
    reasons: list[str] = []
    recipe_allergens = {item.lower() for item in (recipe.allergens or [])}
    for ingredient in recipe.ingredients:
        recipe_allergens |= ingredient_allergens(ingredient)

    if household.nut_free_guest_mode and "nuts" in recipe_allergens:
        reasons.append("Contains nuts")
    if household.dairy_free and "dairy" in recipe_allergens:
        reasons.append("Contains dairy")
    if household.gluten_free and "gluten" in recipe_allergens:
        reasons.append("Contains gluten")
    if household.vegetarian:
        tags = {tag.lower() for tag in (recipe.tags or [])}
        if "vegetarian" not in tags and any(
            (not ingredient.vegetarian) or _contains_token(ingredient.name, MEAT_TOKENS)
            for ingredient in recipe.ingredients
        ):
            reasons.append("Not vegetarian")
    return reasons


def ingredient_blocked(ingredient: RecipeIngredient, household: Household) -> str | None:
    allergens = ingredient_allergens(ingredient)
    if household.nut_free_guest_mode and "nuts" in allergens:
        return "nuts"
    if household.dairy_free and "dairy" in allergens:
        return "dairy"
    if household.gluten_free and "gluten" in allergens:
        return "gluten"
    if household.vegetarian and (
        (not ingredient.vegetarian) or _contains_token(ingredient.name, MEAT_TOKENS)
    ):
        return "meat"
    return None
