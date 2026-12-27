import type {
  DietarySettings,
  FeatureFlags,
  GroceryList,
  GroceryStore,
  Household,
  PantryPrices,
  MealPlan,
  MealPlanHistory,
  MealSuggestions,
  PantryItem,
  PantryScan,
  Recipe,
  RecipeDraft,
} from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!(init?.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, {
    ...init,
    headers,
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
  saveStore: (payload: { preferred_store_name: string; preferred_store_location: string }) =>
    request<Household>("/api/household/store", { method: "PATCH", body: JSON.stringify(payload) }),
  lookupStores: (query: string) =>
    request<GroceryStore[]>(`/api/grocery-stores?q=${encodeURIComponent(query)}`),
  pantryPrices: (itemId?: number) =>
    request<PantryPrices>(itemId ? `/api/pantry/prices?item_id=${itemId}` : "/api/pantry/prices", {
      method: "POST",
    }),
  recipes: () => request<Recipe[]>("/api/recipes"),
  createRecipe: (payload: RecipeDraft) =>
    request<Recipe>("/api/recipes", { method: "POST", body: JSON.stringify(payload) }),
  updateRecipe: (id: number, payload: RecipeDraft) =>
    request<Recipe>(`/api/recipes/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteRecipe: (id: number) => request<void>(`/api/recipes/${id}`, { method: "DELETE" }),
  pantry: () => request<PantryItem[]>("/api/pantry"),
  createPantry: (payload: Omit<PantryItem, "id">) =>
    request<PantryItem>("/api/pantry", { method: "POST", body: JSON.stringify(payload) }),
  updatePantry: (id: number, payload: Omit<PantryItem, "id">) =>
    request<PantryItem>(`/api/pantry/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deletePantry: (id: number) => request<void>(`/api/pantry/${id}`, { method: "DELETE" }),
  mealPlan: (weekStart?: string) =>
    request<MealPlan>(weekStart ? `/api/meal-plan?week_start=${encodeURIComponent(weekStart)}` : "/api/meal-plan"),
  mealPlanHistory: () => request<MealPlanHistory>("/api/meal-plan/history"),
  assignSlot: (day_of_week: number, meal_type: string, recipe_id: number | null, week_start?: string) =>
    request<MealPlan>("/api/meal-plan/slots", {
      method: "PUT",
      body: JSON.stringify({ day_of_week, meal_type, recipe_id, week_start }),
    }),
  grocery: (weekStart?: string) =>
    request<GroceryList>(
      weekStart ? `/api/grocery-list?week_start=${encodeURIComponent(weekStart)}` : "/api/grocery-list",
    ),
  importRecipe: (url: string) =>
    request<Recipe>("/api/ai/import-recipe", { method: "POST", body: JSON.stringify({ url }) }),
  suggestMeals: (style: string, useAi: boolean) =>
    request<MealSuggestions>("/api/ai/suggest-meals", {
      method: "POST",
      body: JSON.stringify({ style, use_ai: useAi }),
    }),
  scanPantry: (photo: File) => {
    const body = new FormData();
    body.append("photo", photo);
    return request<PantryScan>("/api/ai/scan-pantry", { method: "POST", body });
  },
};
