from datetime import date

from sqlalchemy import Boolean, Date, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import JSON

from app.database import Base


class Household(Base):
    __tablename__ = "households"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    weekly_budget: Mapped[float] = mapped_column(Float, default=120.0)
    nut_free_guest_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    dairy_free: Mapped[bool] = mapped_column(Boolean, default=False)
    vegetarian: Mapped[bool] = mapped_column(Boolean, default=False)
    gluten_free: Mapped[bool] = mapped_column(Boolean, default=False)
    preferred_store_name: Mapped[str] = mapped_column(String(160), default="")
    preferred_store_location: Mapped[str] = mapped_column(String(160), default="")

    recipes: Mapped[list["Recipe"]] = relationship(back_populates="household", cascade="all, delete-orphan")
    pantry_items: Mapped[list["PantryItem"]] = relationship(
        back_populates="household", cascade="all, delete-orphan"
    )
    meal_plans: Mapped[list["MealPlan"]] = relationship(
        back_populates="household", cascade="all, delete-orphan"
    )


class Recipe(Base):
    __tablename__ = "recipes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    servings: Mapped[int] = mapped_column(Integer, default=4)
    prep_minutes: Mapped[int] = mapped_column(Integer, default=15)
    cook_minutes: Mapped[int] = mapped_column(Integer, default=20)
    estimated_cost: Mapped[float] = mapped_column(Float, default=0.0)
    tags: Mapped[list[str]] = mapped_column(JSON, default=list)
    allergens: Mapped[list[str]] = mapped_column(JSON, default=list)
    source_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    instructions: Mapped[str] = mapped_column(Text, default="")

    household: Mapped[Household] = relationship(back_populates="recipes")
    ingredients: Mapped[list["RecipeIngredient"]] = relationship(
        back_populates="recipe", cascade="all, delete-orphan"
    )


class RecipeIngredient(Base):
    __tablename__ = "recipe_ingredients"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    quantity: Mapped[float] = mapped_column(Float, default=1.0)
    unit: Mapped[str] = mapped_column(String(32), default="count")
    aisle: Mapped[str] = mapped_column(String(64), default="Other")
    allergens: Mapped[list[str]] = mapped_column(JSON, default=list)
    vegetarian: Mapped[bool] = mapped_column(Boolean, default=True)

    recipe: Mapped[Recipe] = relationship(back_populates="ingredients")


class PantryItem(Base):
    __tablename__ = "pantry_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    quantity: Mapped[float] = mapped_column(Float, default=0.0)
    unit: Mapped[str] = mapped_column(String(32), default="count")
    aisle: Mapped[str] = mapped_column(String(64), default="Other")
    price: Mapped[float] = mapped_column(Float, default=0.0)

    household: Mapped[Household] = relationship(back_populates="pantry_items")


class MealPlan(Base):
    __tablename__ = "meal_plans"
    __table_args__ = (UniqueConstraint("household_id", "week_start", name="uq_household_week"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    week_start: Mapped[date] = mapped_column(Date)

    household: Mapped[Household] = relationship(back_populates="meal_plans")
    slots: Mapped[list["MealSlot"]] = relationship(back_populates="meal_plan", cascade="all, delete-orphan")


class MealSlot(Base):
    __tablename__ = "meal_slots"
    __table_args__ = (UniqueConstraint("meal_plan_id", "day_of_week", "meal_type", name="uq_plan_slot"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    meal_plan_id: Mapped[int] = mapped_column(ForeignKey("meal_plans.id"), index=True)
    day_of_week: Mapped[int] = mapped_column(Integer)
    meal_type: Mapped[str] = mapped_column(String(16))
    recipe_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id"), nullable=True)

    meal_plan: Mapped[MealPlan] = relationship(back_populates="slots")
    recipe: Mapped[Recipe | None] = relationship()
