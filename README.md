# Family Meal & Grocery Planner

Showcase App 1 for [lavallet.net](https://lavallet.net). This first slice is a runnable FastAPI + React planner. A visitor can open Demo Mode, plan a week, and shop from an aisle-grouped grocery list without signing up.

Tracked by [lavallet.net issue #6](https://github.com/jlavallet3/lavallet.net/issues/6). Sign-in, Administrator, and Family User roles are [issue #21](https://github.com/jlavallet3/lavallet.net/issues/21) and are not in this slice.

## What this slice includes

- Recipes with description, price, prep/cook time, dietary tags, multiple ingredients, and preparation instructions
- Confirmed recipe and pantry removal
- A weekly meal plan with earlier-week history, pantry counts, and a grocery list grouped by aisle
- Dietary toggles, including Nut-free, that turn off conflicting meals and change the grocery list
- Print preview, then the printer dialog, for the current view or a kitchen packet
- Demo Mode as the default: a pre-seeded sample kitchen in its own household row
- Local SQLite persistence behind a data-access boundary that can later point at Azure SQL Database
- Optional Microsoft Foundry hooks for structured recipe URL import, budget-friendly meal suggestions, and pantry photo scan
- The core planner works with AI features disabled

## What is intentionally not deployed yet

This repository does **not** provision or deploy:

- Azure SQL Database
- Azure Container Apps
- Microsoft Foundry
- Any other cloud resource

The `lavallet.net` project card stays **In Progress**. Live hosting, Azure SQL, and Foundry credentials come later.

## Run locally

Requirements: Python 3.12+, Node.js 20+.

```bash
# Backend
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
cd backend && .venv/bin/uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the Vite URL, usually [http://localhost:5173](http://localhost:5173). The frontend proxies `/api` to FastAPI on port 8000.

On first start the API creates `backend/data/meal_planner.db` and seeds the demo kitchen.

## Demo Mode

Visitors land in Demo Mode. There is no account wall.

The sample kitchen includes household preferences, pantry counts, ten recipes, and a saved week. Wednesday dinner is peanut noodles so **Nut-free** has a visible effect: that meal is turned off, and peanut butter drops off the grocery list.

**Reset demo kitchen** restores the seeded household. Demo writes stay on the demo household row. A separate family household row exists for later auth work and is not used by this UI.

## Dietary toggles and the grocery list

The grocery list is generated from the saved week, then:

1. Meals that conflict with an active toggle are skipped
2. Remaining blocked ingredients are omitted
3. Pantry quantities are subtracted
4. Lines are grouped by aisle

Toggles: Nut-free, dairy-free, vegetarian, gluten-free.

## AI features

Microsoft Foundry is **off unless configured**. The app starts and the planner works with no Foundry credentials.

Copy `.env.example` only when you want to try the optional integration. Set all of:

- `FOUNDRY_ENDPOINT`
- `FOUNDRY_API_KEY`
- `FOUNDRY_DEPLOYMENT`

Leave `FOUNDRY_ENABLED` empty, or set it to `false` to force AI off. Do not commit secrets.

When Foundry is off:

- Recipe URL import returns HTTP 503
- Pantry photo scan returns HTTP 503
- Budget suggestions fall back to the lowest-cost catalog recipes that match the current toggles

When Foundry is configured, **Take / Upload Photo** opens a choice to use the camera or webcam, or to upload a file. The photo is previewed, **Scan photo** appears under that preview, and Foundry proposes editable pantry fields. **Place in pantry** saves them after review. The Pantry tab camera button opens the same flow. Pantry items keep a price that defaults to $0. **Price all** and the row price buttons set approximate local prices even when AI is off, and matching grocery lines then use the pantry unit price. Grocery lines show an approximate cost, and the grocery list warns when that total exceeds the weekly budget. Meal plan history keeps the last five weeks and drops anything older. Store lookup filters a local catalog; this slice does not call a live store autocomplete API.

## Data access and Azure SQL later

Planner routes call repository functions in `backend/app/repositories.py`. This slice uses SQLite through SQLAlchemy.

To point at Azure SQL later, set `DATABASE_URL` to a SQL Server connection string and install a SQL Server driver. Do not change route or grocery-list behavior for that swap. This slice does not create the Azure database.

## Tests

```bash
cd backend
.venv/bin/pytest -q
```

The tests cover demo defaults, aisle grouping, pantry subtraction, meal-plan edits, nut-free and vegetarian toggles changing the grocery list, planner routes with AI disabled, demo reset, and demo isolation from the unused family household.

Frontend production build:

```bash
cd frontend
npm run build
```
