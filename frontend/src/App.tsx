import { FormEvent, Fragment, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import type {
  FeatureFlags,
  GroceryList,
  GroceryStore,
  Household,
  PantryPrices,
  Ingredient,
  MealPlan,
  MealPlanHistory,
  MealSuggestion,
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
const LOOKS = [
  { id: "farmhouse", label: "Farmhouse linen" },
  { id: "mediterranean", label: "Mediterranean kitchen" },
  { id: "bakery", label: "Bakery morning" },
] as const;
type Look = (typeof LOOKS)[number]["id"];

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
    instructions: "",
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
    instructions: recipe.instructions || "",
    ingredients: recipe.ingredients.map((item) => ({ ...item })),
  };
}

function FaIcon({ name }: { name: string }) {
  return <i className={`fa-solid ${name}`} aria-hidden="true" />;
}

function PrintPreviewButton({
  onClick,
  label = "Print preview",
}: {
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="btn icon-btn no-print"
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <FaIcon name="fa-print" />
    </button>
  );
}

function isPastDay(weekStart: string, dayIndex: number) {
  const [year, month, day] = weekStart.split("-").map(Number);
  const slotDate = new Date(year, month - 1, day + dayIndex);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return slotDate < today;
}

function shiftWeek(weekStart: string, weeks: number) {
  const [year, month, day] = weekStart.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + weeks * 7));
  return next.toISOString().slice(0, 10);
}

function upcomingWeeks(currentWeek: string, futureWeeks = 4) {
  return Array.from({ length: futureWeeks + 1 }, (_, index) => shiftWeek(currentWeek, index));
}

function GroceryBudgetWarning({ grocery, budget }: { grocery: GroceryList; budget: number }) {
  if (grocery.estimated_total <= budget) return null;
  return (
    <p className="notice notice-warn">
      This grocery list exceeds the weekly budget of ${budget.toFixed(2)}. Approximate total: $
      {grocery.estimated_total.toFixed(2)}.
    </p>
  );
}

function catalogRecipeForSuggestion(item: MealSuggestion, recipes: Recipe[]) {
  if (item.recipe_id) {
    const byId = recipes.find((recipe) => recipe.id === item.recipe_id);
    if (byId) return byId;
  }
  const title = item.title.trim().toLowerCase();
  return recipes.find((recipe) => recipe.title.trim().toLowerCase() === title) ?? null;
}

function PantryPriceTable({ prices }: { prices: PantryPrices }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Previous price</th>
            <th>New price</th>
          </tr>
        </thead>
        <tbody>
          {prices.items.map((item) => (
            <tr key={item.id}>
              <td>
                {item.quantity} {item.unit} {item.name}
              </td>
              <td>${item.previous_price.toFixed(2)}</td>
              <td>${item.estimated_price.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SUGGESTION_BUTTONS = [
  { style: "budget", label: "Suggest budget-friendly meals", icon: "fa-lightbulb" },
  { style: "kid_friendly", label: "Suggest kid-friendly meals", icon: "fa-child" },
  { style: "elegant", label: "Suggest elegant meals", icon: "fa-gem" },
  { style: "festive", label: "Suggest festive meals", icon: "fa-gift" },
] as const;

function recipeDietaryLabels(recipe: Recipe) {
  const allergens = new Set(recipe.allergens.map((item) => item.toLowerCase()));
  const labels: string[] = [];
  if (!allergens.has("nuts")) labels.push("Nut-free");
  if (!allergens.has("dairy")) labels.push("Dairy-free");
  if (!allergens.has("gluten")) labels.push("Gluten-free");
  if (recipe.tags.some((tag) => tag.toLowerCase() === "vegetarian")) labels.push("Vegetarian");
  return labels;
}

const TAB_ICONS: Record<Tab, string> = {
  Week: "fa-calendar-week",
  Recipes: "fa-book-open",
  Pantry: "fa-box-open",
  Grocery: "fa-cart-shopping",
  "Kitchen AI": "fa-wand-magic-sparkles",
};

export default function App() {
  const [tab, setTab] = useState<Tab>("Week");
  const [household, setHousehold] = useState<Household | null>(null);
  const [features, setFeatures] = useState<FeatureFlags | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [pantry, setPantry] = useState<PantryItem[]>([]);
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [history, setHistory] = useState<MealPlanHistory | null>(null);
  const [grocery, setGrocery] = useState<GroceryList | null>(null);
  const [suggestions, setSuggestions] = useState<MealSuggestions | null>(null);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importUrl, setImportUrl] = useState("");
  const [printPreview, setPrintPreview] = useState(false);
  const [printRecipeId, setPrintRecipeId] = useState<number | null>(null);
  const [cameraHelp, setCameraHelp] = useState(false);
  const [photoDialog, setPhotoDialog] = useState<"closed" | "choose" | "camera" | "preview">("closed");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [detected, setDetected] = useState<PantryScanItem[]>([]);
  const [scanNotes, setScanNotes] = useState("");
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(0);
  const [lookFade, setLookFade] = useState(false);
  const [historyWeek, setHistoryWeek] = useState("");
  const [selectedWeek, setSelectedWeek] = useState("");
  const [currentWeek, setCurrentWeek] = useState("");
  const selectedWeekRef = useRef("");
  const [storeQuery, setStoreQuery] = useState("");
  const [storeResults, setStoreResults] = useState<GroceryStore[]>([]);
  const [pantryPrices, setPantryPrices] = useState<PantryPrices | null>(null);
  const [pantryPriceScope, setPantryPriceScope] = useState<"item" | "all" | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStream = useRef<MediaStream | null>(null);
  const uploadInput = useRef<HTMLInputElement | null>(null);
  const [openInstructions, setOpenInstructions] = useState<Record<number, boolean>>({});
  const [aiOn, setAiOn] = useState(false);
  const [look, setLook] = useState<Look>(() => {
    const saved = window.localStorage.getItem("meal-planner-look");
    return saved === "mediterranean" || saved === "bakery" ? saved : "farmhouse";
  });
  const [confirm, setConfirm] = useState<{
    title: string;
    body: string;
    action: () => Promise<void>;
    confirmLabel?: string;
  } | null>(null);

  async function refresh() {
    const week = selectedWeekRef.current || undefined;
    const [nextHousehold, nextFeatures, nextRecipes, nextPantry, nextPlan, nextHistory, nextGrocery] =
      await Promise.all([
        api.household(),
        api.features(),
        api.recipes(),
        api.pantry(),
        api.mealPlan(week),
        api.mealPlanHistory(),
        api.grocery(week),
      ]);
    setHousehold(nextHousehold);
    setFeatures(nextFeatures);
    setRecipes(nextRecipes);
    setPantry(nextPantry);
    setPlan(nextPlan);
    setHistory(nextHistory);
    setGrocery(nextGrocery);
    if (!selectedWeekRef.current) {
      selectedWeekRef.current = nextPlan.week_start;
      setSelectedWeek(nextPlan.week_start);
      setCurrentWeek(nextPlan.week_start);
    }
    if (!nextFeatures.foundry_enabled) setAiOn(false);
  }

  useEffect(() => {
    refresh().catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    document.body.dataset.look = look;
    window.localStorage.setItem("meal-planner-look", look);
  }, [look]);

  useEffect(() => {
    if (!history?.weeks.length) {
      setHistoryWeek("");
      return;
    }
    if (!history.weeks.some((week) => week.week_start === historyWeek)) {
      setHistoryWeek(history.weeks[0].week_start);
    }
  }, [history, historyWeek]);

  useEffect(() => {
    document.body.classList.toggle("print-preview-open", printPreview);
    return () => document.body.classList.remove("print-preview-open");
  }, [printPreview]);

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

  function openPrintPreview(recipeId: number | null = null) {
    setPrintRecipeId(recipeId);
    setPrintPreview(true);
  }

  function closePrintPreview() {
    setPrintPreview(false);
    setPrintRecipeId(null);
  }

  useEffect(() => {
    if (!photo) {
      setPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function stopCamera() {
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    cameraStream.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  function closePhotoDialog() {
    stopCamera();
    setPhotoDialog("closed");
    setCameraError(null);
    setDetected([]);
    setScanNotes("");
    setScanError(null);
    setPhoto(null);
  }

  function openPhotoDialog() {
    if (!features?.foundry_enabled || !aiOn) {
      setCameraHelp(true);
      return;
    }
    setCameraHelp(false);
    setDetected([]);
    setScanNotes("");
    setScanError(null);
    setPhoto(null);
    setCameraError(null);
    setPhotoDialog("choose");
  }

  function choosePhoto(file: File | null) {
    if (!file) return;
    stopCamera();
    setPhoto(file);
    setDetected([]);
    setScanNotes("");
    setScanError(null);
    setPhotoDialog("preview");
  }

  async function startCamera() {
    setCameraError(null);
    setPhotoDialog("camera");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      cameraStream.current = stream;
      setCameraReady((current) => current + 1);
    } catch {
      setCameraError("The camera or webcam is unavailable. Upload a photo from the file system instead.");
    }
  }

  useEffect(() => {
    if (photoDialog !== "camera" || !cameraStream.current || !videoRef.current) return;
    videoRef.current.srcObject = cameraStream.current;
    void videoRef.current.play();
  }, [photoDialog, cameraReady]);

  function captureCameraPhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setCameraError("The camera preview is not ready yet.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      choosePhoto(new File([blob], "pantry-camera.jpg", { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  }

  async function scanPhoto() {
    if (!photo) return;
    setScanning(true);
    setScanError(null);
    try {
      const result = await api.scanPantry(photo);
      setDetected(result.items);
      setScanNotes(result.notes);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Could not scan that photo.");
    } finally {
      setScanning(false);
    }
  }

  function updateDetected(index: number, patch: Partial<PantryScanItem>) {
    setDetected((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  }

  function changeLook(next: Look) {
    setLook(next);
    setLookFade(true);
  }

  function confirmPriceAllPantry() {
    if (!(household?.preferred_store_name || "").trim()) {
      setError("Choose a nearby grocery store before requesting prices.");
      return;
    }
    setConfirm({
      title: "Price all pantry items?",
      body: "This sets approximate prices on every item currently in the pantry at the saved grocery store. Those prices then update the grocery list and weekly budget.",
      confirmLabel: "Price all items",
      action: async () => {
        setPantryPrices(await api.pantryPrices());
        setPantryPriceScope("all");
      },
    });
  }

  if (!household || !plan || !grocery || !features || !history) {
    return (
      <main className="shell">
        <p className="muted">{error || "Opening the demo kitchen…"}</p>
      </main>
    );
  }

  const showWeek = tab === "Week";
  const showRecipes = tab === "Recipes";
  const showPantry = tab === "Pantry";
  const showGrocery = tab === "Grocery";
  const showAi = tab === "Kitchen AI";
  const aiEnabled = features.foundry_enabled && aiOn;

  return (
    <div
      className={printPreview ? "app print-preview-mode" : lookFade ? "app look-fade" : "app"}
      onAnimationEnd={() => setLookFade(false)}
    >
      {printPreview ? (
        <div className="print-preview-bar">
          <div>
            <strong>Print preview</strong>
            <p className="muted">
              Review the page below, then open the printer dialog. The browser preview uses this same layout.
            </p>
          </div>
          <div className="print-preview-actions">
            <button
              className="btn icon-btn"
              onClick={closePrintPreview}
              aria-label="Close preview"
              title="Close preview"
            >
              <FaIcon name="fa-xmark" />
            </button>
            <button
              className="btn icon-btn btn-solid"
              onClick={() => window.print()}
              aria-label="Open printer dialog"
              title="Open printer dialog"
            >
              <FaIcon name="fa-print" />
            </button>
          </div>
        </div>
      ) : null}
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
          <label className="look-switch">
            Look
            <select value={look} onChange={(event) => changeLook(event.target.value as Look)}>
              {LOOKS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <section className="panel demo-banner no-print">
        <div>
          <strong>Demo kitchen.</strong> Preferences, pantry counts, and a saved week live in the demo
          household. Reset restores the seeded data. Sign-in and family roles are a later slice.
        </div>
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(async () => {
              selectedWeekRef.current = "";
              setSelectedWeek("");
              setPantryPrices(null);
              setPantryPriceScope(null);
              await api.resetDemo();
            })
          }
        >
          Reset demo kitchen
        </button>
      </section>

      {error ? (
        <section className="panel error-banner no-print">
          <p className="error">{error}</p>
        </section>
      ) : null}

      <section className="panel toggles">
        <div className="constraints-heading">
          <p className="kicker">Dietary toggles and weekly budget</p>
          <p className="muted constraints-note">
            Meals that conflict with a toggle are turned off and drop out of the grocery list.
          </p>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={household.nut_free_guest_mode}
            onChange={(event) => toggleSetting("nut_free_guest_mode", event.target.checked)}
          />
          Nut-free
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={household.dairy_free}
            onChange={(event) => toggleSetting("dairy_free", event.target.checked)}
          />
          Dairy-free
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={household.gluten_free}
            onChange={(event) => toggleSetting("gluten_free", event.target.checked)}
          />
          Gluten-free
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={household.vegetarian}
            onChange={(event) => toggleSetting("vegetarian", event.target.checked)}
          />
          Vegetarian
        </label>
        <div className="budget-row">
          <label className="budget">
            Weekly budget
            <span className="budget-field">
              <span aria-hidden="true">$</span>
              <input
                type="number"
                min={20}
                step={5}
                value={household.weekly_budget}
                onChange={(event) => toggleSetting("weekly_budget", Number(event.target.value))}
              />
            </span>
          </label>
        </div>
      </section>

      <nav className="tabs no-print" aria-label="Planner sections">
        {TABS.map((item) => (
          <button key={item} className={item === tab ? "tab is-active" : "tab"} onClick={() => setTab(item)}>
            <FaIcon name={TAB_ICONS[item]} />
            {item}
          </button>
        ))}
      </nav>

      {showWeek ? (
        <section className="panel print-section">
          <div className="section-head">
            <div>
              <div className="section-kicker-row">
                <p className="kicker">Week of {plan.week_start}</p>
                <PrintPreviewButton onClick={() => openPrintPreview()} />
              </div>
              <p className="muted week-assign-note">Assign breakfast, lunch, and dinner for each day.</p>
            </div>
          </div>
          <label className="week-picker no-print">
            Week to plan
            <select
              value={selectedWeek || plan.week_start}
              disabled={busy}
              onChange={(event) => {
                const week = event.target.value;
                selectedWeekRef.current = week;
                setSelectedWeek(week);
                run(async () => undefined);
              }}
            >
              {upcomingWeeks(currentWeek || plan.week_start).map((week) => (
                <option key={week} value={week}>
                  {week === (currentWeek || plan.week_start) ? `Current week · ${week}` : `Future week · ${week}`}
                </option>
              ))}
            </select>
          </label>
          {printPreview ? (
            <table className="week-print-table">
              <tbody>
                {DAYS.map((day, dayIndex) => {
                  const pastDay = isPastDay(plan.week_start, dayIndex);
                  return (
                    <Fragment key={day}>
                      <tr className={pastDay ? "week-print-day past-day" : "week-print-day"}>
                        <th colSpan={3}>{day}</th>
                      </tr>
                      <tr className={pastDay ? "past-day" : undefined}>
                        {MEALS.map((meal) => {
                          const slot = slotsByDay.get(`${dayIndex}-${meal}`);
                          const title = slot?.recipe_title || "Open";
                          const conflicts = slot?.conflicts.length ? ` (${slot.conflicts.join(", ")})` : "";
                          const label = meal.charAt(0).toUpperCase() + meal.slice(1);
                          return (
                            <td key={meal}>
                              {label}: {title}
                              {conflicts}
                            </td>
                          );
                        })}
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          ) : (
          <div className="week-grid">
            {DAYS.map((day, dayIndex) => {
              const pastDay = isPastDay(plan.week_start, dayIndex);
              return (
              <article key={day} className={pastDay ? "day-card past-day" : "day-card"}>
                <h3>{day}</h3>
                {MEALS.map((meal) => {
                    const slot = slotsByDay.get(`${dayIndex}-${meal}`);
                    const unavailable = Boolean(slot?.conflicts.length);
                    return (
                      <label key={meal} className={unavailable ? "slot unavailable" : "slot"}>
                        <span>{meal}</span>
                        <select
                          value={slot?.recipe_id ?? ""}
                          disabled={busy || pastDay}
                          onChange={(event) =>
                            run(async () => {
                              const value = event.target.value;
                              await api.assignSlot(dayIndex, meal, value ? Number(value) : null, plan.week_start);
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
              );
            })}
          </div>
          )}
          <div className="history no-print">
            <p className="kicker">Meal plan history</p>
            {history.weeks.length ? (
              <>
                <label className="history-picker">
                  Week
                  <select value={historyWeek} onChange={(event) => setHistoryWeek(event.target.value)}>
                    {history.weeks.map((week) => (
                      <option key={week.week_start} value={week.week_start}>
                        Week of {week.week_start}
                      </option>
                    ))}
                  </select>
                </label>
                {history.weeks
                  .filter((week) => week.week_start === historyWeek)
                  .map((week) => (
                    <article key={week.week_start} className="history-card">
                      <h4>Week of {week.week_start}</h4>
                      {DAYS.map((day, dayIndex) => {
                        const meals = MEALS.map((meal) =>
                          week.slots.find(
                            (slot) =>
                              slot.day_of_week === dayIndex && slot.meal_type === meal && slot.recipe_title,
                          ),
                        ).filter((slot): slot is NonNullable<typeof slot> => Boolean(slot));
                        if (!meals.length) return null;
                        return (
                          <div key={`${week.week_start}-${day}`} className="history-day">
                            <strong>{day}</strong>
                            <ul>
                              {meals.map((slot) => (
                                <li key={`${week.week_start}-${slot.day_of_week}-${slot.meal_type}`}>
                                  {slot.meal_type}: {slot.recipe_title}
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}
                    </article>
                  ))}
              </>
            ) : (
              <p className="muted">No earlier weeks are saved yet.</p>
            )}
          </div>
        </section>
      ) : null}

      {showRecipes ? (
        <RecipesPanel
          recipes={recipes}
          pantry={pantry}
          busy={busy}
          printMode={printPreview}
          printRecipeId={printRecipeId}
          onPrint={openPrintPreview}
          openInstructions={openInstructions}
          onToggleInstructions={(id) =>
            setOpenInstructions((current) => ({ ...current, [id]: !current[id] }))
          }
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
          grocery={grocery}
          budget={household.weekly_budget}
          printMode={printPreview}
          onPrint={() => openPrintPreview()}
          onCreate={(payload) => run(async () => { await api.createPantry(payload); })}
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
          onCamera={openPhotoDialog}
          onPrices={(itemId) =>
            run(async () => {
              setPantryPrices(await api.pantryPrices(itemId));
              setPantryPriceScope("item");
              setTab("Pantry");
            })
          }
          onPriceAll={confirmPriceAllPantry}
          prices={pantryPrices}
        />
      ) : null}

      {showGrocery ? (
        <section className="panel print-section">
          <div className="section-head grocery-head">
            <div>
              <div className="section-kicker-row">
                <p className="kicker">
                  Grocery list{" "}
                  {grocery.week_start === (currentWeek || grocery.week_start)
                    ? "for the current week"
                    : `for future week ${grocery.week_start}`}
                </p>
                <PrintPreviewButton onClick={() => openPrintPreview()} />
              </div>
            </div>
            <div>
              <p className="muted">
                Grouped by aisle. Built from the week of {grocery.week_start}, minus pantry counts, after
                dietary toggles.
              </p>
              <p className="muted">Approximate grocery total: ${grocery.estimated_total.toFixed(2)}</p>
            </div>
          </div>
          <GroceryBudgetWarning grocery={grocery} budget={household.weekly_budget} />
          {grocery.skipped_meals.length ? (
            <p className="notice">Skipped for current toggles: {grocery.skipped_meals.join("; ")}</p>
          ) : null}
          <div className="aisle-grid">
            {grocery.aisles.map((group) => (
              <article key={group.aisle} className="aisle-card">
                <h3>{group.aisle}</h3>
                {printPreview ? (
                  <table className="grocery-print-table">
                    <tbody>
                      {group.items.map((item) => (
                        <tr key={`${item.name}-${item.unit}`}>
                          <td>
                            {item.quantity} {item.unit} {item.name}
                          </td>
                          <td className="grocery-print-recipes">{item.from_recipes.join(", ")}</td>
                          <td>~${item.estimated_cost.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <ul>
                    {group.items.map((item) => (
                      <li key={`${item.name}-${item.unit}`}>
                        <strong>
                          {item.quantity} {item.unit}
                        </strong>{" "}
                        {item.name}
                        <span>{item.from_recipes.join(", ")}</span>
                        <span>~${item.estimated_cost.toFixed(2)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {showAi ? (
        <section className="panel kitchen-ai">
          <div className="section-head">
            <div>
              <p className="kicker">Kitchen AI powered by Microsoft Foundry</p>
              <p className="muted">
                The core planner works with AI off. Foundry adds recipe import, photo scan, grocery
                cost estimates, and model-backed meal suggestions.
              </p>
            </div>
            <button
              type="button"
              className={aiEnabled ? "btn ai-toggle is-on" : "btn ai-toggle"}
              disabled={!features.foundry_enabled}
              aria-pressed={aiEnabled}
              onClick={() => setAiOn((current) => !current)}
            >
              <FaIcon name={aiEnabled ? "fa-toggle-on" : "fa-toggle-off"} />
              {aiEnabled ? "AI on" : "AI off"}
            </button>
          </div>

          <article className="ai-block">
            <p className="kicker">Recipe import</p>
            <p className="muted">
              Foundry reads a public recipe page and saves a structured recipe. This stays unavailable
              while AI is off.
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
                  disabled={!aiEnabled}
                />
              </label>
              <button className="btn" disabled={!aiEnabled || busy || !importUrl}>
                <FaIcon name="fa-link" />
                Import structured recipe
              </button>
            </form>
          </article>

          <article className="ai-block">
            <p className="kicker">Meal suggestions</p>
            <p className="muted">
              With AI on, Foundry suggests meals from the web and from your recipe catalog that match
              the options below. With AI off, the planner suggests recipes from the recipe catalog
              alone that match the options below.
            </p>
            <div className="suggest-actions">
              {SUGGESTION_BUTTONS.map((item) => (
                <button
                  key={item.style}
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      setSuggestions(await api.suggestMeals(item.style, aiEnabled));
                      setSuggestionsOpen(true);
                    })
                  }
                >
                  <FaIcon name={item.icon} />
                  {item.label}
                </button>
              ))}
            </div>
            {suggestions && suggestionsOpen ? (
              <div className="suggest-list">
                <div className="suggest-list-head">
                  <p className="kicker">
                    Source: {suggestions.source} · budget ${suggestions.budget.toFixed(0)}
                  </p>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setSuggestionsOpen(false)}
                  >
                    <FaIcon name="fa-chevron-up" />
                    Hide suggestions
                  </button>
                </div>
                {suggestions.suggestions.map((item) => {
                  const catalogRecipe = catalogRecipeForSuggestion(item, recipes);
                  return (
                    <article key={item.title} className="suggest-card">
                      <h3>{item.title}</h3>
                      <p>
                        ${item.estimated_cost.toFixed(2)} · {item.reason}
                        {item.source_url ? ` · ${item.source_url}` : ""}
                      </p>
                      {catalogRecipe ? (
                        <p className="catalog-flag">
                          <FaIcon name="fa-book" />
                          In recipe catalog
                        </p>
                      ) : (
                        <button
                          className="btn"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              if (item.source_url && aiEnabled) {
                                await api.importRecipe(item.source_url);
                              } else {
                                await api.createRecipe({
                                  title: item.title,
                                  description: item.reason,
                                  servings: 4,
                                  prep_minutes: 15,
                                  cook_minutes: 20,
                                  estimated_cost: item.estimated_cost,
                                  tags: [],
                                  allergens: [],
                                  source_url: item.source_url ?? null,
                                  instructions: "",
                                  ingredients: [
                                    {
                                      name: item.title,
                                      quantity: 1,
                                      unit: "count",
                                      aisle: "Other",
                                      allergens: [],
                                      vegetarian: true,
                                    },
                                  ],
                                });
                              }
                            })
                          }
                        >
                          <FaIcon name="fa-plus" />
                          Add to catalog
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : null}
          </article>

          <article className="ai-block photo-scan" id="pantry-scan">
            <p className="kicker">Pantry photo scan</p>
            <p className="muted">
              Choose the camera or a file, preview the photo, then scan it. Foundry proposes editable
              pantry fields. This stays off until Foundry is configured and AI is on.
            </p>
            <button className="btn" disabled={!aiEnabled} onClick={openPhotoDialog}>
              <FaIcon name="fa-camera" />
              Take / upload photo
            </button>
          </article>

          <article className="ai-block">
            <p className="kicker">Store selection and pricing</p>
            <p className="muted">
              Search for a nearby grocery store, save it as the household preference, then set
              approximate prices on the items currently in the pantry.
            </p>
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                run(async () => {
                  setStoreResults(await api.lookupStores(storeQuery));
                });
              }}
            >
              <label>
                Store or city
                <input
                  value={storeQuery}
                  onChange={(event) => setStoreQuery(event.target.value)}
                  placeholder="Chicago"
                />
              </label>
              <button className="btn" disabled={busy}>
                <FaIcon name="fa-magnifying-glass" />
                Look up stores
              </button>
            </form>
            {household.preferred_store_name ? (
              <p className="muted">
                Preferred store: {household.preferred_store_name}
                {household.preferred_store_location ? ` · ${household.preferred_store_location}` : ""}
              </p>
            ) : (
              <p className="muted">No grocery store is saved yet.</p>
            )}
            {storeResults.length ? (
              <div className="suggest-list">
                {storeResults.map((store) => (
                  <article key={`${store.name}-${store.location}`} className="suggest-card">
                    <h3>{store.name}</h3>
                    <p>{store.location}</p>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api.saveStore({
                            preferred_store_name: store.name,
                            preferred_store_location: store.location,
                          });
                        })
                      }
                    >
                      Save as preferred store
                    </button>
                  </article>
                ))}
              </div>
            ) : null}
            <button
              className="btn"
              disabled={busy}
              onClick={confirmPriceAllPantry}
            >
              <FaIcon name="fa-tags" />
              Price pantry items
            </button>
            {pantryPrices && pantryPriceScope === "all" ? (
              <div className="scan-results">
                <p className="muted">
                  Approximate pantry total at {pantryPrices.store_name}
                  {pantryPrices.store_location ? ` · ${pantryPrices.store_location}` : ""}: $
                  {pantryPrices.estimated_total.toFixed(2)}
                </p>
                <PantryPriceTable prices={pantryPrices} />
                <GroceryBudgetWarning grocery={grocery} budget={household.weekly_budget} />
              </div>
            ) : null}
          </article>
        </section>
      ) : null}

      {cameraHelp ? (
        <div className="modal-backdrop no-print" role="presentation">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="camera-help-title">
            <h2 id="camera-help-title">Take / upload photo</h2>
            <p>
              Use this to photograph pantry shelves or upload a picture. Foundry reads the photo and
              proposes editable pantry fields. You review them before placing anything in the pantry.
            </p>
            {features.foundry_enabled ? (
              <p>Foundry is configured. Turn AI on, then choose the camera or a file.</p>
            ) : (
              <p>
                This stays unavailable while Foundry is disabled. The planner does not send photos to a
                model until Foundry endpoint, key, and deployment are configured.
              </p>
            )}
            <div className="top-actions">
              <button className="btn" onClick={() => setCameraHelp(false)}>
                Close
              </button>
              <button
                className="btn btn-solid"
                onClick={() => {
                  setCameraHelp(false);
                  setTab("Kitchen AI");
                }}
              >
                Open Kitchen AI
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {photoDialog !== "closed" ? (
        <div className="modal-backdrop no-print" role="presentation">
          <div className="modal photo-dialog" role="dialog" aria-modal="true" aria-labelledby="photo-dialog-title">
            <h2 id="photo-dialog-title">Take / upload photo</h2>
            {photoDialog === "choose" ? (
              <>
                <p>Take a photo with the camera or webcam, or upload a photo from the file system.</p>
                <div className="photo-choice">
                  <button className="btn" onClick={() => void startCamera()}>
                    <FaIcon name="fa-camera" />
                    Take photo
                  </button>
                  <button className="btn" onClick={() => uploadInput.current?.click()}>
                    <FaIcon name="fa-upload" />
                    Upload photo
                  </button>
                  <input
                    ref={uploadInput}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(event) => choosePhoto(event.target.files?.[0] ?? null)}
                  />
                </div>
              </>
            ) : null}
            {photoDialog === "camera" ? (
              <>
                <video ref={videoRef} className="camera-live" autoPlay playsInline muted />
                {cameraError ? <p className="error">{cameraError}</p> : null}
                <div className="top-actions">
                  <button className="btn" onClick={() => { stopCamera(); setPhotoDialog("choose"); }}>
                    Back
                  </button>
                  <button className="btn btn-solid" onClick={captureCameraPhoto} disabled={Boolean(cameraError)}>
                    Capture photo
                  </button>
                </div>
              </>
            ) : null}
            {photoDialog === "preview" ? (
              <>
                {photoPreview ? <img className="photo-preview" src={photoPreview} alt="Pantry photo preview" /> : null}
                <button className="btn" disabled={!aiEnabled || !photo || scanning} onClick={() => void scanPhoto()}>
                  <FaIcon name="fa-magnifying-glass" />
                  {scanning ? "Scanning…" : "Scan photo"}
                </button>
                {!aiEnabled ? (
                  <p className="muted">Turn AI on to scan this photo with Foundry.</p>
                ) : null}
                {scanError ? <p className="error">{scanError}</p> : null}
                {detected.length ? (
                  <div className="scan-results">
                    <p className="muted">{scanNotes}</p>
                    {detected.map((item, index) => (
                      <div key={`scan-${index}`} className="scan-edit-row">
                        <label>
                          Item
                          <input
                            value={item.name}
                            onChange={(event) => updateDetected(index, { name: event.target.value })}
                          />
                        </label>
                        <label>
                          Quantity
                          <input
                            type="number"
                            min={0}
                            step={0.5}
                            value={item.quantity}
                            onChange={(event) => updateDetected(index, { quantity: Number(event.target.value) })}
                          />
                        </label>
                        <label>
                          Unit
                          <input
                            value={item.unit}
                            onChange={(event) => updateDetected(index, { unit: event.target.value })}
                          />
                        </label>
                        <label>
                          Aisle
                          <select
                            value={item.aisle}
                            onChange={(event) => updateDetected(index, { aisle: event.target.value })}
                          >
                            {AISLES.map((aisle) => (
                              <option key={aisle}>{aisle}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    ))}
                    <button
                      className="btn btn-solid"
                      disabled={busy || detected.some((item) => !item.name.trim())}
                      onClick={() =>
                        run(async () => {
                          for (const item of detected) {
                            await api.createPantry({
                              name: item.name,
                              quantity: item.quantity,
                              unit: item.unit,
                              aisle: item.aisle,
                              price: 0,
                            });
                          }
                          closePhotoDialog();
                          setTab("Pantry");
                        })
                      }
                    >
                      Place in pantry
                    </button>
                  </div>
                ) : null}
              </>
            ) : null}
            <div className="top-actions">
              <button className="btn" onClick={closePhotoDialog}>
                Close
              </button>
            </div>
          </div>
        </div>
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
                    try {
                      await confirm.action();
                    } finally {
                      setConfirm(null);
                    }
                  })
                }
              >
                {confirm.confirmLabel || "Confirm removal"}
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
  pantry,
  busy,
  printMode,
  printRecipeId,
  openInstructions,
  onToggleInstructions,
  onPrint,
  onSave,
  onDelete,
}: {
  recipes: Recipe[];
  pantry: PantryItem[];
  busy: boolean;
  printMode: boolean;
  printRecipeId: number | null;
  openInstructions: Record<number, boolean>;
  onToggleInstructions: (id: number) => void;
  onPrint: (recipeId?: number | null) => void;
  onSave: (id: number | null, payload: RecipeDraft) => void;
  onDelete: (recipe: Recipe) => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<RecipeDraft>(emptyDraft());
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [fromPantry, setFromPantry] = useState<Record<number, boolean>>({});
  const visibleRecipes = recipes.filter((recipe) => {
    if (printMode) return printRecipeId == null || recipe.id === printRecipeId;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return (
      recipe.title.toLowerCase().includes(needle) ||
      recipe.description.toLowerCase().includes(needle) ||
      recipe.ingredients.some((item) => item.name.toLowerCase().includes(needle))
    );
  });

  function startCreate() {
    setEditingId(null);
    setDraft(emptyDraft());
    setFromPantry({});
    setOpen(true);
  }

  function startEdit(recipe: Recipe) {
    setEditingId(recipe.id);
    setDraft(draftFromRecipe(recipe));
    setFromPantry({});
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
      <div className={printMode && printRecipeId != null ? "section-head no-print" : "section-head"}>
        <div>
          <div className="section-kicker-row">
            <p className="kicker">Recipe Catalog</p>
            <PrintPreviewButton onClick={() => onPrint()} />
          </div>
        </div>
        {open ? (
          <div className="top-actions no-print">
            <button
              type="button"
              className="btn icon-btn"
              onClick={() => setOpen(false)}
              aria-label="Cancel"
              title="Cancel"
            >
              <FaIcon name="fa-xmark" />
            </button>
            <button
              type="submit"
              form="recipe-form"
              className="btn icon-btn"
              disabled={busy}
              aria-label="Save recipe"
              title="Save recipe"
            >
              <FaIcon name="fa-floppy-disk" />
            </button>
          </div>
        ) : (
          <button
            className="btn icon-btn no-print"
            onClick={startCreate}
            aria-label="Add recipe"
            title="Add recipe"
          >
            <FaIcon name="fa-plus" />
          </button>
        )}
      </div>

      {open ? (
        <form id="recipe-form" className="recipe-form no-print" onSubmit={submit}>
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
          <label>
            Preparation instructions
            <textarea
              value={draft.instructions}
              onChange={(event) => setDraft({ ...draft, instructions: event.target.value })}
              rows={4}
            />
          </label>
          <div className="chips">
            <label className="check">
              <input
                type="checkbox"
                checked={draft.tags.includes("vegetarian")}
                onChange={() => toggleListValue("tags", "vegetarian")}
              />
              Vegetarian
            </label>
            {ALLERGENS.map((allergen) => (
              <label key={allergen} className="check">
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
            <h3>Ingredients</h3>
            {draft.ingredients.map((item, index) => (
              <div key={index} className="ingredient-block">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={Boolean(fromPantry[index])}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setFromPantry((current) => ({ ...current, [index]: checked }));
                      if (checked && pantry[0]) {
                        updateIngredient(index, {
                          name: pantry[0].name,
                          quantity: pantry[0].quantity,
                          unit: pantry[0].unit,
                          aisle: pantry[0].aisle,
                        });
                      }
                    }}
                  />
                  Use a pantry item
                </label>
              <div className="ingredient-row">
                {fromPantry[index] ? (
                  <select
                    value={item.name}
                    onChange={(event) => {
                      const chosen = pantry.find((pantryItem) => pantryItem.name === event.target.value);
                      if (!chosen) return;
                      updateIngredient(index, {
                        name: chosen.name,
                        quantity: chosen.quantity,
                        unit: chosen.unit,
                        aisle: chosen.aisle,
                      });
                    }}
                  >
                    {pantry.map((pantryItem) => (
                      <option key={pantryItem.id} value={pantryItem.name}>
                        {pantryItem.name}
                      </option>
                    ))}
                  </select>
                ) : (
                <input
                  value={item.name}
                  placeholder="Ingredient"
                  onChange={(event) => updateIngredient(index, { name: event.target.value })}
                  required={index === 0}
                />
                )}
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
                <label className="check">
                  <input
                    type="checkbox"
                    checked={item.vegetarian}
                    onChange={(event) => updateIngredient(index, { vegetarian: event.target.checked })}
                  />
                  Veg
                </label>
                <div className="ingredient-actions">
                  <button
                    type="button"
                    className="btn icon-btn"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        ingredients: draft.ingredients.filter((_, itemIndex) => itemIndex !== index),
                      })
                    }
                    disabled={draft.ingredients.length === 1}
                    aria-label="Remove ingredient"
                    title="Remove ingredient"
                  >
                    <FaIcon name="fa-trash-can" />
                  </button>
                  <button
                    type="button"
                    className="btn icon-btn"
                    onClick={() =>
                      setDraft({ ...draft, ingredients: [...draft.ingredients, emptyIngredient()] })
                    }
                    aria-label="Add ingredient"
                    title="Add ingredient"
                  >
                    <FaIcon name="fa-plus" />
                  </button>
                </div>
              </div>
              </div>
            ))}
          </div>
        </form>
      ) : null}

      {printMode ? null : (
        <label className="recipe-search no-print">
          Search recipes
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Title, description, or ingredient"
          />
        </label>
      )}

      <div className="recipe-grid">
        {visibleRecipes.map((recipe) => (
          <article
            key={recipe.id}
            className={recipe.conflicts.length ? "recipe-card unavailable" : "recipe-card"}
          >
            <header>
              <h3>{recipe.title}</h3>
              <div className="recipe-actions no-print">
                <PrintPreviewButton
                  onClick={() => onPrint(recipe.id)}
                  label={`Print preview for ${recipe.title}`}
                />
                <button
                  className="btn icon-btn"
                  onClick={() => startEdit(recipe)}
                  aria-label={`Edit ${recipe.title}`}
                  title="Edit"
                >
                  <FaIcon name="fa-pencil" />
                </button>
                <button
                  className="btn icon-btn"
                  onClick={() => onDelete(recipe)}
                  aria-label={`Remove ${recipe.title}`}
                  title="Remove"
                >
                  <FaIcon name="fa-trash-can" />
                </button>
              </div>
            </header>
            <p>{recipe.description || "Household recipe"}</p>
            <p className="muted">
              ${recipe.estimated_cost.toFixed(2)} · {recipe.servings} servings · prep {recipe.prep_minutes} min ·
              cook {recipe.cook_minutes} min
            </p>
            <div className="chips">
              {recipeDietaryLabels(recipe).map((label) => (
                <span key={label} className="chip">
                  {label}
                </span>
              ))}
              {recipe.tags
                .filter((tag) => tag.toLowerCase() !== "vegetarian")
                .map((tag) => (
                  <span key={tag} className="chip">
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
            <button
              className="btn icon-btn no-print"
              onClick={() => onToggleInstructions(recipe.id)}
              aria-label={
                openInstructions[recipe.id] ? "Hide preparation instructions" : "Preparation instructions"
              }
              title={
                openInstructions[recipe.id] ? "Hide preparation instructions" : "Preparation instructions"
              }
            >
              <FaIcon name="fa-list-ol" />
            </button>
            {printMode ? (
              <p className="recipe-print-instructions">
                {recipe.instructions || "No preparation instructions yet."}
              </p>
            ) : openInstructions[recipe.id] ? (
              <div className="instructions">
                <strong>Preparation instructions</strong>
                <p>{recipe.instructions || "No preparation instructions yet."}</p>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}

function PantryPanel({
  items,
  busy,
  grocery,
  budget,
  printMode,
  onPrint,
  onCreate,
  onUpdate,
  onDelete,
  onCamera,
  onPrices,
  onPriceAll,
  prices,
}: {
  items: PantryItem[];
  busy: boolean;
  grocery: GroceryList;
  budget: number;
  printMode: boolean;
  onPrint: () => void;
  onCreate: (payload: Omit<PantryItem, "id">) => void;
  onUpdate: (id: number, payload: Omit<PantryItem, "id">) => void;
  onDelete: (item: PantryItem) => void;
  onCamera: () => void;
  onPrices: (itemId: number) => void;
  onPriceAll: () => void;
  prices: PantryPrices | null;
}) {
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [unit, setUnit] = useState("count");
  const [aisle, setAisle] = useState("Pantry");
  const [price, setPrice] = useState(0);
  const [adding, setAdding] = useState(false);

  function resetDraft() {
    setName("");
    setQuantity(1);
    setUnit("count");
    setAisle("Pantry");
    setPrice(0);
    setAdding(false);
  }

  return (
    <section className="panel print-section">
      <div className="section-head">
        <div>
          <div className="section-kicker-row">
            <p className="kicker">Pantry items on hand</p>
            <PrintPreviewButton onClick={onPrint} />
          </div>
          {printMode ? null : (
            <p className="muted pantry-note">Grocery quantities decrease when the pantry already contains an item.</p>
          )}
        </div>
        <div className="pantry-actions no-print">
          {adding ? (
            <>
              <button
                type="button"
                className="btn icon-btn"
                onClick={resetDraft}
                aria-label="Cancel"
                title="Cancel"
              >
                <FaIcon name="fa-xmark" />
              </button>
              <button
                type="submit"
                form="pantry-form"
                className="btn icon-btn"
                disabled={busy}
                aria-label="Save item"
                title="Save item"
              >
                <FaIcon name="fa-floppy-disk" />
              </button>
              <button
                type="button"
                className="btn icon-btn pantry-camera"
                onClick={onCamera}
                aria-label="Take or upload a pantry photo"
                title="Take / upload photo"
              >
                <FaIcon name="fa-camera" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn icon-btn"
                onClick={() => setAdding(true)}
                aria-label="Add item"
                title="Add item"
              >
                <FaIcon name="fa-plus" />
              </button>
              <button
                type="button"
                className="btn"
                onClick={onPriceAll}
                disabled={busy}
                aria-label="Price all pantry items"
                title="Price all pantry items"
              >
                <FaIcon name="fa-tags" />
                Price all
              </button>
            </>
          )}
        </div>
      </div>
      {adding ? (
        <form
          id="pantry-form"
          className="pantry-form no-print"
          onSubmit={(event) => {
            event.preventDefault();
            onCreate({ name, quantity, unit, aisle, price });
            resetDraft();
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
          <input
            type="number"
            min={0}
            step={0.01}
            value={price}
            aria-label="Price"
            onChange={(event) => setPrice(Number(event.target.value))}
          />
          <select value={aisle} onChange={(event) => setAisle(event.target.value)}>
            {AISLES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </form>
      ) : null}
      {prices && !printMode ? (
        <div className="scan-results">
          <p className="muted">
            {prices.items.length === 1
              ? `Approximate price at ${prices.store_name}${
                  prices.store_location ? ` · ${prices.store_location}` : ""
                }: $${prices.estimated_total.toFixed(2)}`
              : `Approximate pantry total at ${prices.store_name}${
                  prices.store_location ? ` · ${prices.store_location}` : ""
                }: $${prices.estimated_total.toFixed(2)}`}
          </p>
          <PantryPriceTable prices={prices} />
          <GroceryBudgetWarning grocery={grocery} budget={budget} />
        </div>
      ) : null}

      <div className="table-wrap">
        <table className="pantry-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Qty</th>
              <th>Price</th>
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
                <td>
                  <span className="no-print">$</span>
                  <input
                    className="no-print price-input"
                    type="number"
                    min={0}
                    step={0.01}
                    value={item.price}
                    aria-label={`Price for ${item.name}`}
                    onChange={(event) =>
                      onUpdate(item.id, { ...item, price: Number(event.target.value) })
                    }
                  />
                  <span className="print-only">${item.price.toFixed(2)}</span>
                </td>
                <td>{item.aisle}</td>
                <td className="no-print">
                  <div className="pantry-actions">
                    <button
                      type="button"
                      className="btn icon-btn"
                      onClick={() => onPrices(item.id)}
                      disabled={busy}
                      aria-label={`Price ${item.name}`}
                      title={`Price ${item.name}`}
                    >
                      <FaIcon name="fa-tags" />
                    </button>
                    <button
                      className="btn icon-btn"
                      onClick={() => onDelete(item)}
                      aria-label={`Remove ${item.name}`}
                      title="Remove"
                    >
                      <FaIcon name="fa-trash-can" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
