import { FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type {
  FeatureFlags,
  GroceryList,
  Household,
  Ingredient,
  MealPlan,
  MealSuggestions,
  MealType,
  PantryItem,
  PantryScanItem,
  Recipe,
  RecipeDraft,
} from "./types";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MEALS: MealType[] = ["breakfast", "lunch", "dinner"];
const TABS = ["Week", "Recipes", "Pantry", "Grocery", "Kitchen AI"] as const;
type Tab = (typeof TABS)[number];

const AISLES = ["Produce", "Meat & Seafood", "Dairy", "Bakery", "Pantry", "Frozen", "Spices", "Other"];
const ALLERGENS = ["nuts", "dairy", "gluten", "fish"];

function emptyIngredient(): Ingredient {
  return { name: "", quantity: 1, unit: "count", aisle: "Produce", allergens: [], vegetarian: true };
}

function emptyDraft(): RecipeDraft {
  return {
    title: "",
    description: "",
    servings: 4,
    prep_minutes: 15,
    cook_minutes: 20,
    estimated_cost: 8,
    tags: [],
    allergens: [],
    source_url: null,
    ingredients: [emptyIngredient()],
  };
}

function draftFromRecipe(recipe: Recipe): RecipeDraft {
  return {
    title: recipe.title,
    description: recipe.description,
    servings: recipe.servings,
    prep_minutes: recipe.prep_minutes,
    cook_minutes: recipe.cook_minutes,
    estimated_cost: recipe.estimated_cost,
    tags: [...recipe.tags],
    allergens: [...recipe.allergens],
    source_url: recipe.source_url,
    ingredients: recipe.ingredients.map((item) => ({ ...item })),
  };
}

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
  const [printPacket, setPrintPacket] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; body: string; action: () => Promise<void> } | null>(
    null,
  );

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

  function printView(packet = false) {
    setPrintPacket(packet);
    window.setTimeout(() => {
      window.print();
      setPrintPacket(false);
    }, 50);
  }

  if (!household || !plan || !grocery || !features) {
    return (
      <main className="shell">
        <p className="muted">{error || "Opening the demo kitchen…"}</p>
      </main>
    );
  }

  const showWeek = printPacket || tab === "Week";
  const showRecipes = printPacket || tab === "Recipes";
  const showPantry = printPacket || tab === "Pantry";
  const showGrocery = printPacket || tab === "Grocery";
  const showAi = !printPacket && tab === "Kitchen AI";

  return (
    <div className={printPacket ? "app print-packet" : "app"}>
      <header className="topbar">
        <div>
          <p className="kicker">Showcase App 1 · lavallet.net</p>
          <h1>Family Meal & Grocery Planner</h1>
          <p className="lede">
            Plan the week, keep the pantry honest, and shop by aisle. Demo Mode is on, so you can try
            every screen without an account.
          </p>
        </div>
        <div className="top-actions no-print">
          <span className="chip chip-demo">Demo Mode</span>
          <button className="btn" onClick={() => printView(false)}>
            Print this view
          </button>
          <button className="btn" onClick={() => printView(true)}>
            Print kitchen packet
          </button>
          <button className="btn" disabled={busy} onClick={() => run(async () => { await api.resetDemo(); })}>
            Reset demo kitchen
          </button>
        </div>
      </header>

      <section className="panel demo-banner no-print">
        <strong>Sample kitchen.</strong> Preferences, pantry counts, and a saved week live in the demo
        household. Reset restores the seeded data. Sign-in and family roles are a later slice.
      </section>

      {error ? <p className="error no-print">{error}</p> : null}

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

      <nav className="tabs no-print" aria-label="Planner sections">
        {TABS.map((item) => (
          <button key={item} className={item === tab ? "tab is-active" : "tab"} onClick={() => setTab(item)}>
            {item}
          </button>
        ))}
      </nav>

      {showWeek ? (
        <section className="panel print-section">
          <div className="section-head">
            <div>
              <p className="kicker">Week of {plan.week_start}</p>
              <h2>Saved meal plan</h2>
            </div>
            <p className="muted">Meals that conflict with a toggle are grayed out and drop out of the grocery list.</p>
          </div>
          <div className="week-grid">
            {DAYS.map((day, dayIndex) => (
              <article key={day} className="day-card">
                <h3>{day}</h3>
                {MEALS.map((meal) => {
                  const slot = slotsByDay.get(`${dayIndex}-${meal}`);
                  const unavailable = Boolean(slot?.conflicts.length);
                  return (
                    <label key={meal} className={unavailable ? "slot unavailable" : "slot"}>
                      <span>{meal}</span>
                      <select
                        value={slot?.recipe_id ?? ""}
                        disabled={busy}
                        onChange={(event) =>
                          run(async () => {
                            const value = event.target.value;
                            await api.assignSlot(dayIndex, meal, value ? Number(value) : null);
                          })
                        }
                      >
                        <option value="">Open</option>
                        {recipes.map((recipe) => {
                          const blocked = recipe.conflicts.length > 0 && recipe.id !== slot?.recipe_id;
                          return (
                            <option key={recipe.id} value={recipe.id} disabled={blocked}>
                              {blocked ? `${recipe.title} (unavailable)` : recipe.title}
                            </option>
                          );
                        })}
                      </select>
                      {unavailable ? <em>{slot?.conflicts.join(", ")}</em> : null}
                    </label>
                  );
                })}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {showRecipes ? (
        <RecipesPanel
          recipes={recipes}
          busy={busy}
          onSave={(id, payload) =>
            run(async () => {
              if (id) await api.updateRecipe(id, payload);
              else await api.createRecipe(payload);
            })
          }
          onDelete={(recipe) =>
            setConfirm({
              title: `Remove ${recipe.title}?`,
              body: "This deletes the recipe and clears it from any meal slot that uses it.",
              action: async () => {
                await api.deleteRecipe(recipe.id);
              },
            })
          }
        />
      ) : null}

      {showPantry ? (
        <PantryPanel
          items={pantry}
          busy={busy}
          foundryEnabled={features.foundry_enabled}
          onCreate={(payload) => run(async () => { await api.createPantry(payload); })}
          onCreateMany={(payloads) =>
            run(async () => {
              for (const payload of payloads) {
                await api.createPantry(payload);
              }
            })
          }
          onUpdate={(id, payload) => run(async () => { await api.updatePantry(id, payload); })}
          onDelete={(item) =>
            setConfirm({
              title: `Remove ${item.name}?`,
              body: "This removes the item from the pantry. Grocery quantities may go up.",
              action: async () => {
                await api.deletePantry(item.id);
              },
            })
          }
          onScan={async (photo) => api.scanPantry(photo)}
          onError={(message) => setError(message)}
        />
      ) : null}

      {showGrocery ? (
        <section className="panel print-section">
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

      {showAi ? (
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
            The core planner does not need Foundry. Recipe URL import and pantry photo scan stay
            unavailable until the API has Foundry credentials. Budget suggestions fall back to the
            lowest-cost catalog recipes that match the current toggles.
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

      {confirm ? (
        <div className="modal-backdrop no-print" role="presentation">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
            <h2 id="confirm-title">{confirm.title}</h2>
            <p>{confirm.body}</p>
            <div className="top-actions">
              <button className="btn" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                className="btn btn-solid"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await confirm.action();
                    setConfirm(null);
                  })
                }
              >
                Confirm removal
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RecipesPanel({
  recipes,
  busy,
  onSave,
  onDelete,
}: {
  recipes: Recipe[];
  busy: boolean;
  onSave: (id: number | null, payload: RecipeDraft) => void;
  onDelete: (recipe: Recipe) => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<RecipeDraft>(emptyDraft());
  const [open, setOpen] = useState(false);

  function startCreate() {
    setEditingId(null);
    setDraft(emptyDraft());
    setOpen(true);
  }

  function startEdit(recipe: Recipe) {
    setEditingId(recipe.id);
    setDraft(draftFromRecipe(recipe));
    setOpen(true);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const ingredients = draft.ingredients.filter((item) => item.name.trim());
    if (!ingredients.length) return;
    onSave(editingId, {
      ...draft,
      tags: draft.tags,
      ingredients,
    });
    setOpen(false);
    setDraft(emptyDraft());
    setEditingId(null);
  }

  function toggleListValue(key: "tags" | "allergens", value: string) {
    setDraft((current) => ({
      ...current,
      [key]: current[key].includes(value)
        ? current[key].filter((item) => item !== value)
        : [...current[key], value],
    }));
  }

  function updateIngredient(index: number, patch: Partial<Ingredient>) {
    setDraft((current) => ({
      ...current,
      ingredients: current.ingredients.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    }));
  }

  return (
    <section className="panel print-section">
      <div className="section-head">
        <div>
          <p className="kicker">Catalog</p>
          <h2>Recipes</h2>
        </div>
        <button className="btn btn-solid no-print" onClick={startCreate}>
          Add recipe
        </button>
      </div>

      {open ? (
        <form className="recipe-form no-print" onSubmit={submit}>
          <h3>{editingId ? "Edit recipe" : "New recipe"}</h3>
          <div className="form-grid">
            <label>
              Title
              <input
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                required
              />
            </label>
            <label>
              Price
              <input
                type="number"
                min={0}
                step={0.25}
                value={draft.estimated_cost}
                onChange={(event) => setDraft({ ...draft, estimated_cost: Number(event.target.value) })}
              />
            </label>
            <label>
              Prep minutes
              <input
                type="number"
                min={0}
                value={draft.prep_minutes}
                onChange={(event) => setDraft({ ...draft, prep_minutes: Number(event.target.value) })}
              />
            </label>
            <label>
              Cook minutes
              <input
                type="number"
                min={0}
                value={draft.cook_minutes}
                onChange={(event) => setDraft({ ...draft, cook_minutes: Number(event.target.value) })}
              />
            </label>
            <label>
              Servings
              <input
                type="number"
                min={1}
                value={draft.servings}
                onChange={(event) => setDraft({ ...draft, servings: Number(event.target.value) })}
              />
            </label>
          </div>
          <label>
            Description
            <textarea
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              rows={3}
            />
          </label>
          <div className="chips">
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.tags.includes("vegetarian")}
                onChange={() => toggleListValue("tags", "vegetarian")}
              />
              Vegetarian
            </label>
            {ALLERGENS.map((allergen) => (
              <label key={allergen} className="toggle">
                <input
                  type="checkbox"
                  checked={draft.allergens.includes(allergen)}
                  onChange={() => toggleListValue("allergens", allergen)}
                />
                Contains {allergen}
              </label>
            ))}
          </div>
          <div className="ingredient-editor">
            <div className="section-head">
              <h3>Ingredients</h3>
              <button
                type="button"
                className="btn"
                onClick={() => setDraft({ ...draft, ingredients: [...draft.ingredients, emptyIngredient()] })}
              >
                Add ingredient
              </button>
            </div>
            {draft.ingredients.map((item, index) => (
              <div key={index} className="ingredient-row">
                <input
                  value={item.name}
                  placeholder="Ingredient"
                  onChange={(event) => updateIngredient(index, { name: event.target.value })}
                  required={index === 0}
                />
                <input
                  type="number"
                  min={0}
                  step={0.25}
                  value={item.quantity}
                  onChange={(event) => updateIngredient(index, { quantity: Number(event.target.value) })}
                />
                <input
                  value={item.unit}
                  onChange={(event) => updateIngredient(index, { unit: event.target.value })}
                />
                <select
                  value={item.aisle}
                  onChange={(event) => updateIngredient(index, { aisle: event.target.value })}
                >
                  {AISLES.map((aisle) => (
                    <option key={aisle}>{aisle}</option>
                  ))}
                </select>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={item.vegetarian}
                    onChange={(event) => updateIngredient(index, { vegetarian: event.target.checked })}
                  />
                  Veg
                </label>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      ingredients: draft.ingredients.filter((_, itemIndex) => itemIndex !== index),
                    })
                  }
                  disabled={draft.ingredients.length === 1}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
          <div className="top-actions">
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-solid" disabled={busy}>
              {editingId ? "Save recipe" : "Create recipe"}
            </button>
          </div>
        </form>
      ) : null}

      <div className="recipe-grid">
        {recipes.map((recipe) => (
          <article
            key={recipe.id}
            className={recipe.conflicts.length ? "recipe-card unavailable" : "recipe-card"}
          >
            <header>
              <h3>{recipe.title}</h3>
              <div className="top-actions no-print">
                <button className="btn" onClick={() => startEdit(recipe)}>
                  Edit
                </button>
                <button className="btn" onClick={() => onDelete(recipe)}>
                  Remove
                </button>
              </div>
            </header>
            <p>{recipe.description || "Household recipe"}</p>
            <p className="muted">
              ${recipe.estimated_cost.toFixed(2)} · {recipe.servings} servings · prep {recipe.prep_minutes} min ·
              cook {recipe.cook_minutes} min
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
            {recipe.conflicts.length ? <em>Unavailable: {recipe.conflicts.join(", ")}</em> : null}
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
  foundryEnabled,
  onCreate,
  onCreateMany,
  onUpdate,
  onDelete,
  onScan,
  onError,
}: {
  items: PantryItem[];
  busy: boolean;
  foundryEnabled: boolean;
  onCreate: (payload: Omit<PantryItem, "id">) => void;
  onCreateMany: (payloads: Omit<PantryItem, "id">[]) => void;
  onUpdate: (id: number, payload: Omit<PantryItem, "id">) => void;
  onDelete: (item: PantryItem) => void;
  onScan: (photo: File) => Promise<{ items: PantryScanItem[]; notes: string }>;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [unit, setUnit] = useState("count");
  const [aisle, setAisle] = useState("Pantry");
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [detected, setDetected] = useState<PantryScanItem[]>([]);
  const [scanNotes, setScanNotes] = useState("");
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function scanPhoto() {
    if (!photo) return;
    setScanning(true);
    try {
      const result = await onScan(photo);
      setDetected(result.items);
      setScanNotes(result.notes);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not scan that photo.");
    } finally {
      setScanning(false);
    }
  }

  return (
    <section className="panel print-section">
      <div className="section-head">
        <div>
          <p className="kicker">On hand</p>
          <h2>Pantry</h2>
        </div>
        <p className="muted">Grocery quantities drop when the pantry already covers a line.</p>
      </div>
      <form
        className="inline-form no-print"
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

      <div className="photo-scan no-print">
        <div>
          <p className="kicker">Pantry photo scan</p>
          <p className="muted">
            Take or upload a photo of pantry items. Foundry proposes names, quantities, and aisles.
            You confirm before anything is added. This stays off until Foundry is configured.
          </p>
        </div>
        <label className={foundryEnabled ? "btn" : "btn is-disabled"}>
          Take or choose photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            disabled={!foundryEnabled}
            onChange={(event) => setPhoto(event.target.files?.[0] ?? null)}
          />
        </label>
        <button className="btn btn-solid" disabled={!foundryEnabled || !photo || scanning} onClick={scanPhoto}>
          {scanning ? "Scanning…" : "Scan photo"}
        </button>
        {!foundryEnabled ? <span className="chip">AI off</span> : null}
        {preview ? <img className="photo-preview" src={preview} alt="Pantry photo preview" /> : null}
        {detected.length ? (
          <div className="scan-results">
            <p className="muted">{scanNotes}</p>
            <ul>
              {detected.map((item, index) => (
                <li key={`${item.name}-${index}`}>
                  {item.quantity} {item.unit} {item.name} · {item.aisle}
                </li>
              ))}
            </ul>
            <button
              className="btn btn-solid"
              disabled={busy}
              onClick={() => {
                onCreateMany(
                  detected.map((item) => ({
                    name: item.name,
                    quantity: item.quantity,
                    unit: item.unit,
                    aisle: item.aisle,
                  })),
                );
                setDetected([]);
                setPhoto(null);
              }}
            >
              Add detected items
            </button>
          </div>
        ) : null}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Qty</th>
              <th>Aisle</th>
              <th className="no-print"></th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td>
                  <input
                    className="no-print"
                    type="number"
                    min={0}
                    step={0.5}
                    value={item.quantity}
                    onChange={(event) =>
                      onUpdate(item.id, { ...item, quantity: Number(event.target.value) })
                    }
                  />
                  <span className="print-only">
                    {item.quantity} {item.unit}
                  </span>
                  <span className="no-print"> {item.unit}</span>
                </td>
                <td>{item.aisle}</td>
                <td className="no-print">
                  <button className="btn" onClick={() => onDelete(item)}>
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
