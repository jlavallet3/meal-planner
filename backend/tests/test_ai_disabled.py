def test_planner_works_with_ai_disabled(client):
    features = client.get("/api/features").json()
    assert features["foundry_enabled"] is False
    assert features["ai_features"] == []
    assert features["demo_mode_default"] is True

    assert client.get("/api/recipes").status_code == 200
    assert client.get("/api/meal-plan").status_code == 200
    assert client.get("/api/pantry").status_code == 200
    grocery = client.get("/api/grocery-list")
    assert grocery.status_code == 200
    assert grocery.json()["aisles"]

    imported = client.post("/api/ai/import-recipe", json={"url": "https://example.com/recipe"})
    assert imported.status_code == 503
    assert "not configured" in imported.json()["detail"].lower()

    scanned = client.post(
        "/api/ai/scan-pantry",
        files={"photo": ("pantry.jpg", b"fake-image", "image/jpeg")},
    )
    assert scanned.status_code == 503
    assert "not configured" in scanned.json()["detail"].lower()

    suggestions = client.post("/api/ai/suggest-meals")
    assert suggestions.status_code == 200
    body = suggestions.json()
    assert body["source"] == "catalog"
    assert body["suggestions"]
    assert all(item["recipe_id"] for item in body["suggestions"])

    kid_friendly = client.post("/api/ai/suggest-meals", json={"style": "kid_friendly", "use_ai": False})
    assert kid_friendly.status_code == 200
    kid_body = kid_friendly.json()
    assert kid_body["source"] == "catalog"
    assert kid_body["suggestions"]
    assert all(item["recipe_id"] for item in kid_body["suggestions"])

    elegant = client.post("/api/ai/suggest-meals", json={"style": "elegant", "use_ai": False})
    festive = client.post("/api/ai/suggest-meals", json={"style": "festive", "use_ai": False})
    assert elegant.status_code == 200
    assert festive.status_code == 200
    assert elegant.json()["suggestions"]
    festive_titles = [item["title"] for item in festive.json()["suggestions"]]
    assert festive_titles
    assert "Citrus herb roast chicken" in festive_titles
    assert "Sheet-pan salmon" not in festive_titles


def test_scan_pantry_returns_editable_purchasable_fields(client, monkeypatch):
    from app.schemas import PantryScanItem

    async def fake_scan(_settings, _image_bytes, _content_type):
        return (
            [PantryScanItem(name="olive oil", quantity=1, unit="bottle", aisle="Pantry", confidence=0.91)],
            "Review the proposed pantry fields.",
        )

    monkeypatch.setattr("app.main.scan_pantry_image", fake_scan)
    response = client.post(
        "/api/ai/scan-pantry",
        files={"photo": ("pantry.jpg", b"fake-image", "image/jpeg")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["items"][0] == {
        "name": "olive oil",
        "quantity": 1,
        "unit": "bottle",
        "aisle": "Pantry",
        "confidence": 0.91,
    }
    assert "Review" in body["notes"]


def test_demo_reset_restores_seeded_week(client):
    recipes = {recipe["title"]: recipe for recipe in client.get("/api/recipes").json()}
    client.put(
        "/api/meal-plan/slots",
        json={"day_of_week": 2, "meal_type": "dinner", "recipe_id": recipes["Veggie tacos"]["id"]},
    )
    client.patch(
        "/api/household/settings",
        json={
            "nut_free_guest_mode": True,
            "dairy_free": False,
            "vegetarian": False,
            "gluten_free": False,
            "weekly_budget": 40,
        },
    )

    reset = client.post("/api/demo/reset")
    assert reset.status_code == 200
    household = client.get("/api/household").json()
    assert household["nut_free_guest_mode"] is False
    assert household["weekly_budget"] == 95.0

    plan = client.get("/api/meal-plan").json()
    wednesday = next(
        slot
        for slot in plan["slots"]
        if slot["day_of_week"] == 2 and slot["meal_type"] == "dinner"
    )
    assert wednesday["recipe_title"] == "Peanut noodles"
