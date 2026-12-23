import { FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type {
  FeatureFlags,
  GroceryList,
  Household,
  MealPlan,
  MealSuggestions,
  MealType,
  PantryItem,
  Recipe,
} from "./types";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MEALS: MealType[] = ["breakfast", "lunch", "dinner"];
const TABS = ["Week", "Recipes", "Pantry", "Grocery", "Kitchen AI"] as const;
type Tab = (typeof TABS)[number];

const AISLES = ["Produce", "Meat & Seafood", "Dairy", "Bakery", "Pantry", "Frozen", "Spices", "Other"];

export default function App() {
  const [tab, setTab] = useState<Tab>("Week");
  const [household, setHousehold] = useState<Household | null>(null);
  const [features, setFeatures] = useState<FeatureFlags | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [pantry, setPantry] = useState<PantryItem[]>([]);
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [grocery, setGrocery] = useState<GroceryList | null>(null);
  const [suggestions, setSuggestions] = useState<MealSuggestions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importUrl, setImportUrl] = useState("");

  async function refresh() {
    const [nextHousehold, nextFeatures, nextRecipes, nextPantry, nextPlan, nextGrocery] = await Promise.all([
      api.household(),
      api.features(),
      api.recipes(),
      api.pantry(),
      api.mealPlan(),
      api.grocery(),
    ]);
    setHousehold(nextHousehold);
    setFeatures(nextFeatures);
    setRecipes(nextRecipes);
    setPantry(nextPantry);
    setPlan(nextPlan);
    setGrocery(nextGrocery);
  }

  useEffect(() => {
    refresh().catch((err: Error) => setError(err.message));
  }, []);

  const slotsByDay = useMemo(() => {
    const map = new Map<string, MealPlan["slots"][number]>();
    plan?.slots.forEach((slot) => map.set(`${slot.day_of_week}-${slot.meal_type}`, slot));
    return map;
  }, [plan]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleSetting(key: keyof Household, value: boolean | number) {
    if (!household) return;
    const next = { ...household, [key]: value };
    setHousehold(next);
    await run(async () => {
      await api.saveSettings({
        nut_free_guest_mode: next.nut_free_guest_mode,
        dairy_free: next.dairy_free,
        vegetarian: next.vegetarian,
        gluten_free: next.gluten_free,
        weekly_budget: next.weekly_budget,
      });
    });
  }

  if (!household || !plan || !grocery || !features) {
    return (
      <main className="shell">
        <p className="muted">{error || "Opening the demo kitchen…"}</p>
      </main>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <p className="kicker">Showcase App 1 · lavallet.net</p>
          <h1>Family Meal & Grocery Planner</h1>
          <p className="lede">
            Plan the week, keep the pantry honest, and shop by aisle. Demo Mode is on, so you can try
            every screen without an account.
          </p>
        </div>
        <div className="top-actions">
          <span className="chip chip-demo">Demo Mode</span>
          <button className="btn" disabled={busy} onClick={() => run(async () => { await api.resetDemo(); })}>
            Reset demo kitchen
          </button>
        </div>
      </header>

      <section className="panel demo-banner">
        <strong>Sample kitchen.</strong> Preferences, pantry counts, and a saved week live in the demo
        household. Reset restores the seeded data. Sign-in and family roles are a later slice.
      </section>

      {error ? <p className="error">{error}</p> : null}

      <section className="panel toggles">
        <div>
          <p className="kicker">Dietary toggles</p>
          <h2>Household constraints</h2>
        </div>
        <label className="toggle">
          <input
            type="checkbox"
            checked={household.nut_free_guest_mode}
            onChange={(event) => toggleSetting("nut_free_guest_mode", event.target.checked)}
          />
          Nut-free guest mode
        </label>
        <label className="toggle">
          <input
            type="checkbox"
            checked={household.dairy_free}
            onChange={(event) => toggleSetting("dairy_free", event.target.checked)}
          />
          Dairy-free
        </label>
        <label className="toggle">
          <input
            type="checkbox"
            checked={household.vegetarian}
            onChange={(event) => toggleSetting("vegetarian", event.target.checked)}
          />
          Vegetarian
        </label>
        <label className="toggle">
          <input
            type="checkbox"
            checked={household.gluten_free}
            onChange={(event) => toggleSetting("gluten_free", event.target.checked)}
          />
          Gluten-free
        </label>
        <label className="budget">
          Weekly budget
          <input
            type="number"
            min={20}
            step={5}
            value={household.weekly_budget}
            onChange={(event) => toggleSetting("weekly_budget", Number(event.target.value))}
          />
        </label>
      </section>

      <nav className="tabs" aria-label="Planner sections">
        {TABS.map((item) => (
          <button key={item} className={item === tab ? "tab is-active" : "tab"} onClick={() => setTab(item)}>
            {item}
          </button>
        ))}
      </nav>

      {tab === "Week" ? (
        <section className="panel">
          <div className="section-head">
            <div>
              <p className="kicker">Week of {plan.week_start}</p>
              <h2>Saved meal plan</h2>
            </div>
            <p className="muted">Meals that conflict with a toggle stay visible and drop out of the grocery list.</p>
          </div>
          <div className="week-grid">
            {DAYS.map((day, dayIndex) => (
              <article key={day} className="day-card">
                <h3>{day}</h3>
                {MEALS.map((meal) => {
                  const slot = slotsByDay.get(`${dayIndex}-${meal}`);
                  return (
                    <label key={meal} className={slot?.conflicts.length ? "slot conflict" : "slot"}>
                      <span>{meal}</span>
                      <select
                        value={slot?.recipe_id ?? ""}
                        onChange={(event) =>
                          run(async () => {
                            const value = event.target.value;
                            await api.assignSlot(dayIndex, meal, value ? Number(value) : null);
                          })
                        }
                      >
                        <option value="">Open</option>
                        {recipes.map((recipe) => (
                          <option key={recipe.id} value={recipe.id}>
                            {recipe.title}
                          </option>
                        ))}
                      </select>
                      {slot?.conflicts.length ? <em>{slot.conflicts.join(", ")}</em> : null}
                    </label>
                  );
                })}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {tab === "Recipes" ? (
        <RecipesPanel
          recipes={recipes}
          busy={busy}
          onCreate={(payload) => run(async () => { await api.createRecipe(payload); })}
          onDelete={(id) => run(async () => { await api.deleteRecipe(id); })}
        />
      ) : null}

      {tab === "Pantry" ? (
        <PantryPanel
          items={pantry}
          busy={busy}
          onCreate={(payload) => run(async () => { await api.createPantry(payload); })}
          onUpdate={(id, payload) => run(async () => { await api.updatePantry(id, payload); })}
          onDelete={(id) => run(async () => { await api.deletePantry(id); })}
        />
      ) : null}

      {tab === "Grocery" ? (
        <section className="panel">
          <div className="section-head">
            <div>
              <p className="kicker">Aisle grouped</p>
              <h2>Grocery list</h2>
            </div>
            <p className="muted">Built from the saved week, minus pantry counts, after dietary toggles.</p>
          </div>
          {grocery.skipped_meals.length ? (
            <p className="notice">Skipped for current toggles: {grocery.skipped_meals.join("; ")}</p>
          ) : null}
          <div className="aisle-grid">
            {grocery.aisles.map((group) => (
              <article key={group.aisle} className="aisle-card">
                <h3>{group.aisle}</h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={`${item.name}-${item.unit}`}>
                      <strong>
                        {item.quantity} {item.unit}
                      </strong>{" "}
                      {item.name}
                      <span>{item.from_recipes.join(", ")}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {tab === "Kitchen AI" ? (
        <section className="panel">
          <div className="section-head">
            <div>
              <p className="kicker">Optional Microsoft Foundry</p>
              <h2>Recipe import and budget suggestions</h2>
            </div>
            <span className={features.foundry_enabled ? "chip chip-live" : "chip"}>
              {features.foundry_enabled ? "Foundry configured" : "AI off"}
            </span>
          </div>
          <p className="muted">
            The core planner does not need Foundry. Recipe URL import stays unavailable until the API
            has Foundry credentials. Budget suggestions fall back to the lowest-cost catalog recipes
            that match the current toggles.
          </p>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              run(async () => {
                await api.importRecipe(importUrl);
                setImportUrl("");
                setTab("Recipes");
              });
            }}
          >
            <label>
              Recipe URL
              <input
                value={importUrl}
                onChange={(event) => setImportUrl(event.target.value)}
                placeholder="https://example.com/recipe"
                disabled={!features.foundry_enabled}
              />
            </label>
            <button className="btn btn-solid" disabled={!features.foundry_enabled || busy || !importUrl}>
              Import structured recipe
            </button>
          </form>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                setSuggestions(await api.suggestMeals());
              })
            }
          >
            Suggest budget-friendly meals
          </button>
          {suggestions ? (
            <div className="suggest-list">
              <p className="kicker">
                Source: {suggestions.source} · budget ${suggestions.budget.toFixed(0)}
              </p>
              {suggestions.suggestions.map((item) => (
                <article key={item.title} className="suggest-card">
                  <h3>{item.title}</h3>
                  <p>
                    ${item.estimated_cost.toFixed(2)} · {item.reason}
                  </p>
                </article>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function RecipesPanel({
  recipes,
  busy,
  onCreate,
  onDelete,
}: {
  recipes: Recipe[];
  busy: boolean;
  onCreate: (payload: { title: string; description: string; estimated_cost: number; ingredients: Recipe["ingredients"] }) => void;
  onDelete: (id: number) => void;
}) {
  const [title, setTitle] = useState("");
  const [ingredient, setIngredient] = useState("");
  const [aisle, setAisle] = useState("Produce");

  function submit(event: FormEvent) {
    event.preventDefault();
    onCreate({
      title,
      description: "",
      estimated_cost: 8,
      ingredients: [{ name: ingredient, quantity: 1, unit: "count", aisle, allergens: [], vegetarian: true }],
    });
    setTitle("");
    setIngredient("");
  }

  return (
    <section className="panel">
      <div className="section-head">
        <div>
          <p className="kicker">Catalog</p>
          <h2>Recipes</h2>
        </div>
      </div>
      <form className="inline-form" onSubmit={submit}>
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Recipe title" required />
        <input
          value={ingredient}
          onChange={(event) => setIngredient(event.target.value)}
          placeholder="Main ingredient"
          required
        />
        <select value={aisle} onChange={(event) => setAisle(event.target.value)}>
          {AISLES.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <button className="btn btn-solid" disabled={busy}>
          Add recipe
        </button>
      </form>
      <div className="recipe-grid">
        {recipes.map((recipe) => (
          <article key={recipe.id} className={recipe.conflicts.length ? "recipe-card conflict" : "recipe-card"}>
            <header>
              <h3>{recipe.title}</h3>
              <button className="btn" onClick={() => onDelete(recipe.id)}>
                Remove
              </button>
            </header>
            <p>{recipe.description || "Household recipe"}</p>
            <p className="muted">
              ${recipe.estimated_cost.toFixed(2)} · {recipe.prep_minutes + recipe.cook_minutes} min
            </p>
            <div className="chips">
              {recipe.tags.map((tag) => (
                <span key={tag} className="chip">
                  {tag}
                </span>
              ))}
              {recipe.allergens.map((tag) => (
                <span key={tag} className="chip chip-warn">
                  {tag}
                </span>
              ))}
            </div>
            {recipe.conflicts.length ? <em>{recipe.conflicts.join(", ")}</em> : null}
            <ul>
              {recipe.ingredients.map((item) => (
                <li key={`${recipe.id}-${item.name}`}>
                  {item.quantity} {item.unit} {item.name}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

function PantryPanel({
  items,
  busy,
  onCreate,
  onUpdate,
  onDelete,
}: {
  items: PantryItem[];
  busy: boolean;
  onCreate: (payload: Omit<PantryItem, "id">) => void;
  onUpdate: (id: number, payload: Omit<PantryItem, "id">) => void;
  onDelete: (id: number) => void;
}) {
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [unit, setUnit] = useState("count");
  const [aisle, setAisle] = useState("Pantry");

  return (
    <section className="panel">
      <div className="section-head">
        <div>
          <p className="kicker">On hand</p>
          <h2>Pantry</h2>
        </div>
        <p className="muted">Grocery quantities drop when the pantry already covers a line.</p>
      </div>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          onCreate({ name, quantity, unit, aisle });
          setName("");
        }}
      >
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Item" required />
        <input
          type="number"
          min={0}
          step={0.5}
          value={quantity}
          onChange={(event) => setQuantity(Number(event.target.value))}
        />
        <input value={unit} onChange={(event) => setUnit(event.target.value)} />
        <select value={aisle} onChange={(event) => setAisle(event.target.value)}>
          {AISLES.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <button className="btn btn-solid" disabled={busy}>
          Add item
        </button>
      </form>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Qty</th>
              <th>Aisle</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={item.quantity}
                    onChange={(event) =>
                      onUpdate(item.id, { ...item, quantity: Number(event.target.value) })
                    }
                  />{" "}
                  {item.unit}
                </td>
                <td>{item.aisle}</td>
                <td>
                  <button className="btn" onClick={() => onDelete(item.id)}>
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
