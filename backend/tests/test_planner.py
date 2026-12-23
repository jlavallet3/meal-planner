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
    item_id = pantry.json()["id"]
    updated = client.patch(
        f"/api/pantry/{item_id}",
        json={"name": "cucumber", "quantity": 4, "unit": "count", "aisle": "Produce"},
    )
    assert updated.json()["quantity"] == 4
    assert client.delete(f"/api/pantry/{item_id}").status_code == 204
    assert client.delete(f"/api/recipes/{recipe_id}").status_code == 204
