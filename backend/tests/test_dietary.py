from tests.test_planner import grocery_names


def enable_nut_free(client):
    household = client.get("/api/household").json()
    response = client.patch(
        "/api/household/settings",
        json={
            "nut_free_guest_mode": True,
            "dairy_free": household["dairy_free"],
            "vegetarian": household["vegetarian"],
            "gluten_free": household["gluten_free"],
            "weekly_budget": household["weekly_budget"],
        },
    )
    assert response.status_code == 200
    assert response.json()["nut_free_guest_mode"] is True


def test_nut_free_guest_mode_removes_nut_items_from_grocery_list(client):
    before = grocery_names(client.get("/api/grocery-list").json())
    assert "peanut butter" in before

    enable_nut_free(client)

    grocery = client.get("/api/grocery-list").json()
    after = grocery_names(grocery)
    assert "peanut butter" not in after
    assert any("Peanut noodles" in meal for meal in grocery["skipped_meals"])

    recipes = client.get("/api/recipes").json()
    peanut = next(recipe for recipe in recipes if recipe["title"] == "Peanut noodles")
    assert "Contains nuts" in peanut["conflicts"]

    plan = client.get("/api/meal-plan").json()
    wednesday = next(
        slot
        for slot in plan["slots"]
        if slot["day_of_week"] == 2 and slot["meal_type"] == "dinner"
    )
    assert "Contains nuts" in wednesday["conflicts"]


def test_vegetarian_toggle_skips_meat_meals(client):
    household = client.get("/api/household").json()
    client.patch(
        "/api/household/settings",
        json={
            "nut_free_guest_mode": False,
            "dairy_free": False,
            "vegetarian": True,
            "gluten_free": False,
            "weekly_budget": household["weekly_budget"],
        },
    )
    grocery = client.get("/api/grocery-list").json()
    names = grocery_names(grocery)
    assert "salmon fillets" not in names
    assert "ground turkey" not in names
    assert any("Sheet-pan salmon" in meal for meal in grocery["skipped_meals"])
