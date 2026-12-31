# Family Meal & Grocery Planner

Showcase App 1 for [lavallet.net](https://lavallet.net). This first slice is a runnable FastAPI + React planner. A visitor can open Demo Mode, plan a week, and shop from an aisle-grouped grocery list without signing up.

Tracked by [lavallet.net issue #6](https://github.com/jlavallet3/lavallet.net/issues/6). Sign-in, Administrator, and Family User roles are [issue #21](https://github.com/jlavallet3/lavallet.net/issues/21) and are not in this slice.

## What this slice includes

- Recipes with description, price, prep/cook time, dietary tags, multiple ingredients, and preparation instructions
- Confirmed recipe and pantry removal
- A weekly meal plan with earlier-week history, pantry counts, and a grocery list grouped by aisle
- Dietary toggles, including Nut-free, that turn off conflicting meals and change the grocery list
- Print preview, then the printer dialog, for the Week, Recipes, Pantry, and Grocery pages
- Demo Mode as the default: a pre-seeded sample kitchen in its own household row
- Local SQLite persistence behind a data-access boundary that can later point at Azure SQL Database
- Optional Microsoft Foundry hooks for structured recipe URL import, budget-friendly meal suggestions, and pantry photo scan
- The core planner works with AI features disabled

## What 0.1.0 hosts, and what still comes later

GitHub Actions can deploy this slice to Azure Container Apps:

- A **development** app on every push to `main`
- A **production** app when you publish a GitHub release such as `v0.1.0`

This repository still does **not** provision:

- Azure SQL Database
- Microsoft Foundry
- The custom domain `meals.lavallet.net`

SQLite stays inside the container. A restart or scale-to-zero event resets Demo Mode data. That is accepted for 0.1.0. Foundry stays off in both environments (`FOUNDRY_ENABLED=false`).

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

When Foundry is configured, **Take / Upload Photo** opens a choice to use the camera or webcam, or to upload a file. The photo is previewed, **Scan photo** appears under that preview, and Foundry proposes editable pantry fields. **Place in pantry** saves them after review. The Pantry tab camera button opens the same flow. Pantry items keep a price that defaults to $0. **Price all** and the row price buttons set those prices from the saved store, and matching grocery lines then use the pantry unit price. Grocery lines show an approximate cost, and the grocery list warns when that total exceeds the weekly budget. Meal plan history keeps the last five weeks and drops anything older. Store lookup filters a local catalog; this slice does not call a live store autocomplete API.

## Data access and Azure SQL later

Planner routes call repository functions in `backend/app/repositories.py`. This slice uses SQLite through SQLAlchemy.

To point at Azure SQL later, set `DATABASE_URL` to a SQL Server connection string and install a SQL Server driver. Do not change route or grocery-list behavior for that swap. This slice does not create the Azure database.

## Tests

```bash
cd backend
.venv/bin/pytest -q
```

The tests cover demo defaults, aisle grouping, pantry subtraction, meal-plan edits, nut-free and vegetarian toggles changing the grocery list, planner routes with AI disabled, demo reset, demo isolation from the unused family household, and serving the built React app next to `/api`.

Frontend production build:

```bash
cd frontend
npm run build
```

After that build, `uvicorn` can also serve the React files from `frontend/dist` on port 8000. Day-to-day local work still uses the Vite dev server on port 5173.

## Deploy to Azure Container Apps

This section is written for someone coming from Azure DevOps. The GitHub names map like this:

| Azure DevOps | GitHub Actions here |
| --- | --- |
| YAML pipeline | Workflow file under `.github/workflows` |
| Environment with approvals | GitHub Environment (`development`, `production`) |
| Service connection | OpenID Connect login (`azure/login`) using `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and `AZURE_SUBSCRIPTION_ID` |
| ARM / Bicep deploy task | `az deployment group create` against `infra/main.bicep` |
| Azure Container Registry | GitHub Container Registry (`ghcr.io/jlavallet3/meal-planner`) |

Do not put the Azure subscription ID in `.env`. The meal planner never reads it. Deployment reads the GitHub repository secrets. `.env` is gitignored and is only for local Foundry or database overrides.

### What gets created

The Bicep in `infra/` is modular so a later Foundry module can be added without rewriting the apps. One deployment creates or updates:

| Resource | Name |
| --- | --- |
| Log Analytics workspace | `log-meal-planner` |
| Container Apps environment | `cae-meal-planner` |
| Development Container App | `ca-meal-planner-dev` |
| Production Container App | `ca-meal-planner-prod` |

Both apps share `cae-meal-planner` in resource group `rg-lavallet-portfolio` in `eastus2`. Each app uses the Consumption plan, 0.25 vCPU, 0.5 GiB memory, minimum replicas 0, and maximum replicas 1. Maximum replicas stays at 1 so every visitor shares the same in-container SQLite file.

Default URLs follow this pattern. Azure fills in the environment unique ID when `cae-meal-planner` is first created:

- Development: `https://ca-meal-planner-dev.<unique-id>.eastus2.azurecontainerapps.io`
- Production: `https://ca-meal-planner-prod.<unique-id>.eastus2.azurecontainerapps.io`

The production custom domain is **not** bound in this slice. After the first production deploy, add `meals.lavallet.net` and the free managed certificate in the Azure portal, then create the DNS records at the outside registrar.

### Logging cost

The Container Apps environment writes console and system logs to `log-meal-planner`. `Microsoft.OperationalInsights` is already registered, and stored logs are what you query when a revision fails to start. The workspace uses 30-day retention and a **1 GB daily ingestion cap** so a noisy revision cannot run up a surprise bill. Live log streaming in the portal still works if the cap is reached. The environment itself has no hourly charge on Consumption. Scale-to-zero means idle apps cost nothing for compute. Each subscription also has a monthly Container Apps free grant for vCPU-seconds, GiB-seconds, and requests.

### How a change reaches each environment

1. Open a pull request. The **CI** workflow runs backend tests, builds the frontend, builds the production container image, and compiles the Bicep. CI does not deploy.
2. Merge to `main`. The **Deploy development** workflow runs the same tests, builds `ghcr.io/jlavallet3/meal-planner:<commit-sha>`, pushes that tag, and deploys it to `ca-meal-planner-dev`. The `development` environment only allows deployments from `main`.
3. When development looks right, publish a GitHub release whose tag looks like `v0.1.0`. The **Deploy production** workflow takes the commit SHA of that tag and deploys **the same image** that `main` already built. It does not rebuild. The `production` environment requires reviewer `jlavallet3` and only accepts tags that match `v*`.

To cut `v0.1.0`:

1. Confirm the development URL is healthy.
2. On GitHub, open **Releases** → **Draft a new release**.
3. Choose tag `v0.1.0` from `main`.
4. Publish the release.
5. Approve the production deployment when GitHub asks.

Every Azure login job sets `environment: development` or `environment: production`. The federated credential trusts only those two environment names.

### Custom domains survive redeploys

A Container App deployment is a declared goal state. If Bicep omitted `customDomains`, Azure would remove `meals.lavallet.net` and its certificate the next time production deployed. The workflow therefore asks Azure whether the app already exists and passes `containerAppExists=true`. The container app module then copies the current `customDomains` array forward and only changes the image and the settings this slice owns. Environment certificates added later are separate child resources and are left in place by the incremental deployment.

### One-time GHCR visibility step

The first push creates `ghcr.io/jlavallet3/meal-planner` as a **private** package. Container Apps pulls with no registry username or password, so the package must be public.

1. Merge to `main` and let **Deploy development** push the first image.
2. The workflow then checks whether the image is publicly pullable. If it is still private, the job fails **before** Azure is changed and prints this reminder.
3. On GitHub, open your profile → **Packages** → `meal-planner` → **Package settings**.
4. Under **Danger Zone**, choose **Change visibility** → **Public**. Confirm the package name. GitHub does not let you make a public container package private again.
5. Re-run the failed **Deploy development** workflow. The image is already in GHCR; only visibility needed to change.

If a later deploy cannot pull the image, the same check fails with that message.

### Data resets in 0.1.0

Each Container App stores SQLite at `/data/meal_planner.db` inside the replica. Scale-to-zero, a new revision, or a platform restart creates a fresh filesystem, recreates the schema, and seeds Demo Mode again. Azure SQL comes in a later issue.

### First push to `main` after this work merges

1. CI runs on the merge commit.
2. **Deploy development** tests, builds, and pushes `ghcr.io/jlavallet3/meal-planner:<sha>`.
3. That first push creates a private GHCR package, so the public-pull check fails and Azure is left unchanged.
4. Make the package public, then re-run **Deploy development**.
5. The re-run creates `log-meal-planner`, `cae-meal-planner`, and `ca-meal-planner-dev`, then waits for `/api/health`.
6. Production stays undeployed until you publish a `v*` release and approve the `production` environment.
