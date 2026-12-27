"""Optional Microsoft Foundry client.

The planner never requires this module. Calls happen only when endpoint,
API key, and deployment are configured.
"""

from __future__ import annotations

import json
from typing import Any
from urllib.parse import urlparse

import httpx

from app.config import Settings
from app.schemas import MealSuggestionOut, PantryScanItem, RecipeIn

RECIPE_SCHEMA_HINT = {
    "title": "string",
    "description": "string",
    "servings": 4,
    "prep_minutes": 15,
    "cook_minutes": 20,
    "estimated_cost": 10.0,
    "tags": ["weeknight"],
    "allergens": ["nuts"],
    "ingredients": [
        {
            "name": "string",
            "quantity": 1,
            "unit": "cup",
            "aisle": "Produce",
            "allergens": [],
            "vegetarian": True,
        }
    ],
}


class FoundryDisabledError(RuntimeError):
    pass


class FoundryError(RuntimeError):
    pass


def foundry_status(settings: Settings) -> dict[str, Any]:
    return {
        "foundry_enabled": settings.ai_configured,
        "ai_features": (
            ["recipe_url_import", "budget_meal_suggestions", "pantry_photo_scan"]
            if settings.ai_configured
            else []
        ),
    }


async def import_recipe_from_url(settings: Settings, url: str) -> RecipeIn:
    _require_foundry(settings)
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise FoundryError("Recipe URL must be an http or https address.")
    page_text = await _fetch_public_page(url)
    payload = await _chat_json(
        settings,
        system=(
            "Extract one recipe as JSON only. Use this shape: "
            f"{json.dumps(RECIPE_SCHEMA_HINT)}. "
            "Aisles must be one of Produce, Meat & Seafood, Dairy, Bakery, Pantry, Frozen, Spices, Other."
        ),
        user=f"Recipe URL: {url}\n\nPage text:\n{page_text[:12000]}",
    )
    payload["source_url"] = url
    return RecipeIn.model_validate(payload)


async def suggest_budget_meals(
    settings: Settings,
    *,
    budget: float,
    dietary: dict[str, Any],
    pantry: list[str],
    recipes: list[dict[str, Any]],
) -> list[MealSuggestionOut]:
    _require_foundry(settings)
    payload = await _chat_json(
        settings,
        system=(
            "Suggest 3 to 5 budget-friendly dinners as JSON: "
            '{"suggestions":[{"title":"string","estimated_cost":0,"reason":"string","recipe_id":null}]}. '
            "Prefer recipes already in the catalog when they fit. Do not invent pantry items."
        ),
        user=json.dumps(
            {
                "weekly_budget": budget,
                "dietary": dietary,
                "pantry": pantry,
                "catalog": recipes,
            }
        ),
    )
    suggestions = payload.get("suggestions", payload if isinstance(payload, list) else [])
    return [MealSuggestionOut.model_validate(item) for item in suggestions]


async def scan_pantry_image(
    settings: Settings, image_bytes: bytes, content_type: str
) -> tuple[list[PantryScanItem], str]:
    _require_foundry(settings)
    if content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise FoundryError("Pantry photos must be JPEG, PNG, or WebP.")
    if len(image_bytes) > 5_000_000:
        raise FoundryError("Pantry photos must be 5 MB or smaller.")
    import base64

    data_url = f"data:{content_type};base64,{base64.b64encode(image_bytes).decode('ascii')}"
    payload = await _chat_json(
        settings,
        system=(
            "Identify grocery or pantry items in the photo. Return JSON only: "
            '{"items":[{"name":"string","quantity":1,"unit":"jar","aisle":"Pantry","confidence":0.8}],'
            '"notes":"string"}. '
            "Aisles must be one of Produce, Meat & Seafood, Dairy, Bakery, Pantry, Frozen, Spices, Other. "
            "Guess the item name and aisle. Set quantity and unit to the purchasable amount a shopper "
            "would buy, such as 1 jar, 1 bottle, 12 eggs, or 3 count. Skip non-food objects."
        ),
        user=[
            {"type": "text", "text": "Propose pantry entries for the items visible in this photo."},
            {"type": "image_url", "image_url": {"url": data_url}},
        ],
    )
    items = payload.get("items", []) if isinstance(payload, dict) else payload
    notes = payload.get("notes", "") if isinstance(payload, dict) else ""
    return [PantryScanItem.model_validate(item) for item in items], str(notes or "")


def local_budget_suggestions(
    recipes: list[Any],
    budget: float,
    household: Any,
) -> list[MealSuggestionOut]:
    from app.allergens import recipe_conflicts

    affordable = [
        recipe
        for recipe in recipes
        if recipe.estimated_cost <= budget and not recipe_conflicts(recipe, household)
    ]
    affordable.sort(key=lambda recipe: recipe.estimated_cost)
    return [
        MealSuggestionOut(
            title=recipe.title,
            estimated_cost=recipe.estimated_cost,
            reason="Lowest-cost catalog recipe that fits the current dietary toggles.",
            recipe_id=recipe.id,
        )
        for recipe in affordable[:5]
    ]


def _require_foundry(settings: Settings) -> None:
    if not settings.ai_configured:
        raise FoundryDisabledError("Microsoft Foundry is not configured.")


async def _fetch_public_page(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host in {"localhost", "127.0.0.1", "::1"} or host.endswith(".local"):
        raise FoundryError("Recipe import only fetches public pages.")
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
        response = await client.get(url, headers={"User-Agent": "meal-planner-demo/0.1"})
        response.raise_for_status()
        return response.text


async def _chat_json(settings: Settings, system: str, user: str | list[dict[str, Any]]) -> Any:
    endpoint = settings.foundry_endpoint.rstrip("/")
    url = (
        f"{endpoint}/openai/deployments/{settings.foundry_deployment}/chat/completions"
        f"?api-version={settings.foundry_api_version}"
    )
    body = {
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
    }
    headers = {"api-key": settings.foundry_api_key, "Content-Type": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            response = await client.post(url, headers=headers, json=body)
    except httpx.HTTPError as exc:
        raise FoundryError("Foundry could not be reached.") from exc
    if response.status_code >= 400:
        raise FoundryError(f"Foundry request failed with status {response.status_code}.")
    data = response.json()
    try:
        content = data["choices"][0]["message"]["content"]
        return json.loads(content)
    except (KeyError, IndexError, json.JSONDecodeError) as exc:
        raise FoundryError("Foundry returned a response that was not structured JSON.") from exc
