import type {
  DietarySettings,
  FeatureFlags,
  GroceryList,
  Household,
  MealPlan,
  MealSuggestions,
  PantryItem,
  Recipe,
} from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      if (body.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* keep status text */
    }
    throw new Error(detail);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

export const api = {
  features: () => request<FeatureFlags>("/api/features"),
  household: () => request<Household>("/api/household"),
  saveSettings: (payload: DietarySettings) =>
    request<Household>("/api/household/settings", { method: "PATCH", body: JSON.stringify(payload) }),
  resetDemo: () => request<Household>("/api/demo/reset", { method: "POST" }),
  recipes: () => request<Recipe[]>("/api/recipes"),
  createRecipe: (payload: Partial<Recipe> & { title: string; ingredients: Recipe["ingredients"] }) =>
    request<Recipe>("/api/recipes", { method: "POST", body: JSON.stringify(payload) }),
  deleteRecipe: (id: number) => request<void>(`/api/recipes/${id}`, { method: "DELETE" }),
  pantry: () => request<PantryItem[]>("/api/pantry"),
  createPantry: (payload: Omit<PantryItem, "id">) =>
    request<PantryItem>("/api/pantry", { method: "POST", body: JSON.stringify(payload) }),
  updatePantry: (id: number, payload: Omit<PantryItem, "id">) =>
    request<PantryItem>(`/api/pantry/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deletePantry: (id: number) => request<void>(`/api/pantry/${id}`, { method: "DELETE" }),
  mealPlan: () => request<MealPlan>("/api/meal-plan"),
  assignSlot: (day_of_week: number, meal_type: string, recipe_id: number | null) =>
    request<MealPlan>("/api/meal-plan/slots", {
      method: "PUT",
      body: JSON.stringify({ day_of_week, meal_type, recipe_id }),
    }),
  grocery: () => request<GroceryList>("/api/grocery-list"),
  importRecipe: (url: string) =>
    request<Recipe>("/api/ai/import-recipe", { method: "POST", body: JSON.stringify({ url }) }),
  suggestMeals: () => request<MealSuggestions>("/api/ai/suggest-meals", { method: "POST" }),
};
