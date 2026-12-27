def grocery_names(payload: dict) -> set[str]:
    names: set[str] = set()
    for aisle in payload["aisles"]:
        for item in aisle["items"]:
            names.add(item["name"].lower())
    return names


def test_health_and_demo_defaults(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    household = client.get("/api/household").json()
    assert household["slug"] == "demo"
    assert household["demo_mode"] is True
    recipes = client.get("/api/recipes").json()
    assert len(recipes) >= 8
    pantry = client.get("/api/pantry").json()
    assert any(item["name"] == "rice" for item in pantry)
    plan = client.get("/api/meal-plan").json()
    dinners = [slot for slot in plan["slots"] if slot["meal_type"] == "dinner" and slot["recipe_id"]]
    assert len(dinners) == 7


def test_grocery_list_groups_by_aisle_and_subtracts_pantry(client):
    grocery = client.get("/api/grocery-list").json()
    aisles = [group["aisle"] for group in grocery["aisles"]]
    assert aisles == sorted(aisles, key=lambda name: [
        "Produce",
        "Meat & Seafood",
        "Dairy",
        "Bakery",
        "Pantry",
        "Frozen",
        "Spices",
        "Other",
    ].index(name) if name in {
        "Produce",
        "Meat & Seafood",
        "Dairy",
        "Bakery",
        "Pantry",
        "Frozen",
        "Spices",
        "Other",
    } else 99)
    names = grocery_names(grocery)
    assert "salmon fillets" in names
    # Rice is in the pantry in a larger quantity than the stir-fry needs.
    rice_lines = [
        item
        for group in grocery["aisles"]
        for item in group["items"]
        if item["name"].lower() == "rice"
    ]
    assert rice_lines == []


def test_assigning_a_meal_changes_the_grocery_list(client):
    recipes = {recipe["title"]: recipe for recipe in client.get("/api/recipes").json()}
    before = grocery_names(client.get("/api/grocery-list").json())
    assert "wheat noodles" in before

    response = client.put(
        "/api/meal-plan/slots",
        json={"day_of_week": 2, "meal_type": "dinner", "recipe_id": recipes["Veggie tacos"]["id"]},
    )
    assert response.status_code == 200
    after = grocery_names(client.get("/api/grocery-list").json())
    assert "wheat noodles" not in after
    assert "corn tortillas" in after


def test_recipe_and_pantry_crud(client):
    created = client.post(
        "/api/recipes",
        json={
            "title": "Cucumber salad",
            "estimated_cost": 3.5,
            "tags": ["vegetarian"],
            "ingredients": [
                {"name": "cucumber", "quantity": 2, "unit": "count", "aisle": "Produce"}
            ],
        },
    )
    assert created.status_code == 201
    recipe_id = created.json()["id"]
    assert client.get(f"/api/recipes/{recipe_id}").json()["title"] == "Cucumber salad"

    pantry = client.post(
        "/api/pantry",
        json={"name": "cucumber", "quantity": 1, "unit": "count", "aisle": "Produce"},
    )
    assert pantry.status_code == 201
    assert pantry.json()["price"] == 0
    item_id = pantry.json()["id"]
    updated = client.patch(
        f"/api/pantry/{item_id}",
        json={"name": "cucumber", "quantity": 4, "unit": "count", "aisle": "Produce", "price": 0},
    )
    assert updated.json()["quantity"] == 4
    assert client.delete(f"/api/pantry/{item_id}").status_code == 204
    assert client.delete(f"/api/recipes/{recipe_id}").status_code == 204


def test_recipe_update_keeps_multiple_ingredients_and_details(client):
    created = client.post(
        "/api/recipes",
        json={
            "title": "Herb rice bowl",
            "description": "Weeknight bowl",
            "servings": 3,
            "prep_minutes": 12,
            "cook_minutes": 18,
            "estimated_cost": 9.25,
            "tags": ["vegetarian"],
            "allergens": [],
            "ingredients": [
                {"name": "rice", "quantity": 1, "unit": "cup", "aisle": "Pantry", "vegetarian": True},
                {"name": "spinach", "quantity": 4, "unit": "oz", "aisle": "Produce", "vegetarian": True},
            ],
        },
    )
    assert created.status_code == 201
    recipe_id = created.json()["id"]
    updated = client.patch(
        f"/api/recipes/{recipe_id}",
        json={
            "title": "Herb rice bowl",
            "description": "Updated bowl",
            "servings": 4,
            "prep_minutes": 10,
            "cook_minutes": 20,
            "estimated_cost": 10.5,
            "tags": ["vegetarian", "weeknight"],
            "allergens": ["dairy"],
            "ingredients": [
                {"name": "rice", "quantity": 1.5, "unit": "cup", "aisle": "Pantry", "vegetarian": True},
                {"name": "spinach", "quantity": 5, "unit": "oz", "aisle": "Produce", "vegetarian": True},
                {"name": "feta", "quantity": 2, "unit": "oz", "aisle": "Dairy", "allergens": ["dairy"], "vegetarian": True},
            ],
        },
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["description"] == "Updated bowl"
    assert body["estimated_cost"] == 10.5
    assert body["prep_minutes"] == 10
    assert len(body["ingredients"]) == 3
    assert "dairy" in body["allergens"]


def test_recipes_include_preparation_instructions(client):
    recipes = client.get("/api/recipes").json()
    salmon = next(recipe for recipe in recipes if recipe["title"] == "Sheet-pan salmon")
    assert "425" in salmon["instructions"]


def test_meal_plan_history_lists_previous_weeks(client):
    history = client.get("/api/meal-plan/history").json()
    assert len(history["weeks"]) == 5
    current = client.get("/api/meal-plan").json()["week_start"]
    assert all(week["week_start"] < current for week in history["weeks"])
    first_week = history["weeks"][0]["slots"]
    assert any(slot["meal_type"] == "breakfast" and slot["recipe_title"] for slot in first_week)
    assert any(slot["meal_type"] == "lunch" and slot["recipe_title"] for slot in first_week)
    assert any(slot["meal_type"] == "dinner" and slot["recipe_title"] for slot in first_week)


def test_meal_plan_history_drops_weeks_older_than_five(client):
    from datetime import date, timedelta

    current = date.fromisoformat(client.get("/api/meal-plan").json()["week_start"])
    stale = (current - timedelta(days=7 * 6)).isoformat()
    created = client.get("/api/meal-plan", params={"week_start": stale})
    assert created.status_code == 200
    history = client.get("/api/meal-plan/history").json()
    starts = [week["week_start"] for week in history["weeks"]]
    assert stale not in starts
    assert len(starts) == 5


def test_grocery_list_includes_approximate_item_costs(client):
    grocery = client.get("/api/grocery-list").json()
    assert grocery["estimated_total"] > 0
    first_item = grocery["aisles"][0]["items"][0]
    assert first_item["estimated_cost"] > 0


def test_store_lookup_preference_and_pantry_prices(client):
    stores = client.get("/api/grocery-stores", params={"q": "chicago"}).json()
    assert stores
    saved = client.patch(
        "/api/household/store",
        json={"preferred_store_name": stores[0]["name"], "preferred_store_location": stores[0]["location"]},
    )
    assert saved.status_code == 200
    assert saved.json()["preferred_store_name"] == stores[0]["name"]
    prices = client.post("/api/pantry/prices")
    assert prices.status_code == 200
    body = prices.json()
    assert body["store_name"] == stores[0]["name"]
    assert body["estimated_total"] > 0
    assert body["items"]
    assert all(item["previous_price"] == 0 for item in body["items"])
    pantry = client.get("/api/pantry").json()
    rice = next(item for item in pantry if item["name"] == "rice")
    assert rice["price"] > 0
    single = client.post("/api/pantry/prices", params={"item_id": rice["id"]})
    assert single.status_code == 200
    single_body = single.json()
    assert len(single_body["items"]) == 1
    assert single_body["items"][0]["name"] == "rice"
    assert single_body["items"][0]["previous_price"] == rice["price"]
    assert single_body["estimated_total"] == single_body["items"][0]["estimated_price"]


def test_pantry_prices_work_without_a_saved_store(client):
    response = client.post("/api/pantry/prices")
    assert response.status_code == 200
    body = response.json()
    assert body["store_name"] == "Approximate local prices"
    assert body["estimated_total"] > 0
    pantry = client.get("/api/pantry").json()
    assert all(item["price"] > 0 for item in pantry)


def test_setting_pantry_prices_updates_matching_grocery_costs(client):
    stores = client.get("/api/grocery-stores", params={"q": "chicago"}).json()
    client.patch(
        "/api/household/store",
        json={"preferred_store_name": stores[0]["name"], "preferred_store_location": stores[0]["location"]},
    )
    pantry = client.get("/api/pantry").json()
    rice = next(item for item in pantry if item["name"] == "rice")
    client.patch(
        f"/api/pantry/{rice['id']}",
        json={"name": "rice", "quantity": 1, "unit": "cup", "aisle": "Pantry", "price": 0},
    )
    before = client.get("/api/grocery-list").json()
    rice_before = next(
        item for aisle in before["aisles"] for item in aisle["items"] if item["name"] == "rice"
    )
    priced = client.post("/api/pantry/prices", params={"item_id": rice["id"]})
    assert priced.status_code == 200
    after = client.get("/api/grocery-list").json()
    rice_after = next(
        item for aisle in after["aisles"] for item in aisle["items"] if item["name"] == "rice"
    )
    assert rice_after["estimated_cost"] != rice_before["estimated_cost"]
    assert rice_after["estimated_cost"] == round(0.85 * rice_after["quantity"], 2)


def test_future_week_can_be_planned_separately_from_current_week(client):
    from datetime import date, timedelta

    recipes = {recipe["title"]: recipe for recipe in client.get("/api/recipes").json()}
    current = date.fromisoformat(client.get("/api/meal-plan").json()["week_start"])
    future = (current + timedelta(days=7)).isoformat()

    future_plan = client.get("/api/meal-plan", params={"week_start": future})
    assert future_plan.status_code == 200
    assert future_plan.json()["week_start"] == future
    assert all(slot["recipe_id"] is None for slot in future_plan.json()["slots"])

    assigned = client.put(
        "/api/meal-plan/slots",
        json={
            "day_of_week": 0,
            "meal_type": "dinner",
            "recipe_id": recipes["Veggie tacos"]["id"],
            "week_start": future,
        },
    )
    assert assigned.status_code == 200
    monday = next(
        slot
        for slot in assigned.json()["slots"]
        if slot["day_of_week"] == 0 and slot["meal_type"] == "dinner"
    )
    assert monday["recipe_title"] == "Veggie tacos"

    current_plan = client.get("/api/meal-plan").json()
    current_monday = next(
        slot
        for slot in current_plan["slots"]
        if slot["day_of_week"] == 0 and slot["meal_type"] == "dinner"
    )
    assert current_monday["recipe_title"] == "Sheet-pan salmon"

    future_grocery = client.get("/api/grocery-list", params={"week_start": future}).json()
    assert future_grocery["week_start"] == future
    names = grocery_names(future_grocery)
    assert "corn tortillas" in names
    assert "salmon fillets" not in names

    history = client.get("/api/meal-plan/history").json()
    assert all(week["week_start"] < current.isoformat() for week in history["weeks"])


def test_parallel_first_load_of_a_new_week_succeeds(client):
    from concurrent.futures import ThreadPoolExecutor
    from datetime import date, timedelta

    current = date.fromisoformat(client.get("/api/meal-plan").json()["week_start"])
    future = (current + timedelta(days=21)).isoformat()

    def load_plan():
        return client.get("/api/meal-plan", params={"week_start": future})

    def load_grocery():
        return client.get("/api/grocery-list", params={"week_start": future})

    with ThreadPoolExecutor(max_workers=2) as pool:
        plan_future = pool.submit(load_plan)
        grocery_future = pool.submit(load_grocery)
        plan = plan_future.result()
        grocery = grocery_future.result()

    assert plan.status_code == 200
    assert grocery.status_code == 200
    assert plan.json()["week_start"] == future
    assert grocery.json()["week_start"] == future


def test_past_weeks_cannot_be_replanned(client):
    from datetime import date, timedelta

    recipes = {recipe["title"]: recipe for recipe in client.get("/api/recipes").json()}
    current = date.fromisoformat(client.get("/api/meal-plan").json()["week_start"])
    past = (current - timedelta(days=7)).isoformat()
    response = client.put(
        "/api/meal-plan/slots",
        json={
            "day_of_week": 0,
            "meal_type": "dinner",
            "recipe_id": recipes["Veggie tacos"]["id"],
            "week_start": past,
        },
    )
    assert response.status_code == 400


def test_deleting_a_planned_recipe_clears_the_meal_slot(client):
    recipes = {recipe["title"]: recipe for recipe in client.get("/api/recipes").json()}
    peanut_id = recipes["Peanut noodles"]["id"]
    deleted = client.delete(f"/api/recipes/{peanut_id}")
    assert deleted.status_code == 204
    plan = client.get("/api/meal-plan").json()
    wednesday = next(
        slot for slot in plan["slots"] if slot["day_of_week"] == 2 and slot["meal_type"] == "dinner"
    )
    assert wednesday["recipe_id"] is None
