export type MealType = "breakfast" | "lunch" | "dinner";

export interface Ingredient {
  id?: number;
  name: string;
  quantity: number;
  unit: string;
  aisle: string;
  allergens: string[];
  vegetarian: boolean;
}

export interface Recipe {
  id: number;
  title: string;
  description: string;
  servings: number;
  prep_minutes: number;
  cook_minutes: number;
  estimated_cost: number;
  tags: string[];
  allergens: string[];
  source_url: string | null;
  instructions: string;
  ingredients: Ingredient[];
  conflicts: string[];
}

export interface PantryItem {
  id: number;
  name: string;
  quantity: number;
  unit: string;
  aisle: string;
  price: number;
}

export interface Household {
  id: number;
  slug: string;
  name: string;
  weekly_budget: number;
  nut_free_guest_mode: boolean;
  dairy_free: boolean;
  vegetarian: boolean;
  gluten_free: boolean;
  preferred_store_name: string;
  preferred_store_location: string;
  demo_mode: boolean;
}

export interface MealSlot {
  day_of_week: number;
  meal_type: MealType;
  recipe_id: number | null;
  recipe_title: string | null;
  conflicts: string[];
}

export interface MealPlan {
  week_start: string;
  slots: MealSlot[];
}

export interface MealPlanHistory {
  weeks: MealPlan[];
}

export interface GroceryItem {
  name: string;
  quantity: number;
  unit: string;
  aisle: string;
  from_recipes: string[];
  estimated_cost: number;
}

export interface GroceryList {
  week_start: string;
  aisles: { aisle: string; items: GroceryItem[] }[];
  skipped_meals: string[];
  omitted_ingredients: string[];
  estimated_total: number;
}

export interface FeatureFlags {
  demo_mode_default: boolean;
  foundry_enabled: boolean;
  ai_features: string[];
}

export interface MealSuggestion {
  title: string;
  estimated_cost: number;
  reason: string;
  recipe_id: number | null;
  source_url?: string | null;
}

export interface MealSuggestions {
  source: string;
  budget: number;
  suggestions: MealSuggestion[];
}

export interface PantryScanItem {
  name: string;
  quantity: number;
  unit: string;
  aisle: string;
  confidence: number | null;
}

export interface PantryScan {
  items: PantryScanItem[];
  notes: string;
}

export interface RecipeDraft {
  title: string;
  description: string;
  servings: number;
  prep_minutes: number;
  cook_minutes: number;
  estimated_cost: number;
  tags: string[];
  allergens: string[];
  source_url: string | null;
  instructions: string;
  ingredients: Ingredient[];
}

export interface DietarySettings {
  nut_free_guest_mode: boolean;
  dairy_free: boolean;
  vegetarian: boolean;
  gluten_free: boolean;
  weekly_budget: number;
}

export interface GroceryStore {
  name: string;
  location: string;
}

export interface PantryPriceItem {
  id: number;
  name: string;
  quantity: number;
  unit: string;
  previous_price: number;
  estimated_price: number;
}

export interface PantryPrices {
  store_name: string;
  store_location: string;
  items: PantryPriceItem[];
  estimated_total: number;
}
