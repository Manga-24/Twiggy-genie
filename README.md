# Twiggy Genie

**India AI Open – Round 2 | AI Engineer (Build)**

Twiggy Genie is a conversational food-ordering assistant for a simulated Indian restaurant marketplace. It combines a React interface, a real language model, an authenticated Model Context Protocol (MCP) server and a PostgreSQL commerce API. Users discover food, update a cart, confirm an order and track it in natural language. All orders are simulated; no payment or real food delivery takes place.

## Live demo

- Frontend: https://twiggy-genie-6nze.onrender.com/
- Backend: https://twiggy-genie-backend-lnlf.onrender.com/
- Remote MCP endpoint: https://twiggy-genie-backend-lnlf.onrender.com/mcp
- Repository: https://github.com/Manga-24/Twiggy-genie

Use the Signup screen to create an independent test profile. Select a supported city, diet, allergies and budget. For a quick demo choose Bengaluru, vegetarian, peanut allergy and a ₹500 budget. Use a synthetic email and a new test password, not personal or reused credentials.

The hosted backend may take a minute to wake after inactivity. The frontend and backend were deployed from commit `fde0657`; the public website, catalog API, CORS configuration, authenticated search and a real hosted Groq/MCP chat response were verified on 24 December 2026.

## Features

- **Account and profile:** signup, login, signed JWT authentication, city, dietary preferences, recorded allergens, address and budget. Profile settings can be changed when the cart is empty.
- **Food discovery:** catalog-grounded searches by city, dish, cuisine, dietary restrictions, budget, rating, spice level and estimated delivery time.
- **Commerce:** add, update and remove cart items; preview totals; explicit confirmation before simulated placement; track and cancel eligible orders.
- **Safety:** backend checks enforce saved diet, allergens, open restaurants, city and budget. Confirmation IDs are tied to the user, cart version, total and expiry. Orders over ₹2,000 require a second confirmation.
- **MCP:** eight typed, authenticated tools are exposed through a remote Streamable HTTP endpoint. The Genie agent discovers and calls the tools using the current user's token.
- **React UI:** conversational chat, quick prompts, catalog-backed dish cards, budget meter, cart controls, profile settings and visible MCP call traces.

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React, Vite, JavaScript, CSS, react-markdown |
| Backend | Node.js, Express, REST API |
| Database | Supabase PostgreSQL, pg connection pool |
| Authentication | bcryptjs password hashing, JWT |
| AI | Groq API, `openai/gpt-oss-120b` |
| MCP | Model Context Protocol SDK, Zod, Streamable HTTP |
| Hosting | Render web service and static site |
| Verification | Node.js evaluation scripts, Postman, MCP Inspector, ESLint |

## Dataset

The supplied Twiggy Genie v1 dataset contains 120 restaurants, 3,000 dishes and 40 sample intents across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Original restaurant and dish IDs are preserved. Data is loaded into PostgreSQL from the JSON files in `dataset/twiggy_genie_v1/`.

## Run locally

Prerequisites: Node.js 22 or newer, npm, a PostgreSQL database (Supabase works with its session pooler connection string), and a Groq API key.

1. Clone the repository.

   ```bash
   git clone https://github.com/Manga-24/Twiggy-genie.git
   cd Twiggy-genie
   ```

2. Create `backend/.env` using the root `.env.example` placeholder template. Replace placeholders with your own credentials. Do not commit this file. For local development use port 5000.

3. Execute `backend/schema.sql` using the PostgreSQL SQL editor. For Supabase, run the SQL in the project's SQL Editor.

4. Install and seed the backend, then start it.

   ```bash
   cd backend
   npm ci
   node seed.js
   npm start
   ```

   The backend should be listening on http://localhost:5000. Visit its root URL to check the process is running.

5. In a second terminal, start the frontend.

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

   Navigate to http://localhost:5173. The frontend defaults to the local backend. To use a different backend, set `VITE_API_URL` in `frontend/.env.local` before starting or building.

### Environment variables

| Key | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string; backend only |
| `JWT_SECRET` | Long random JWT signing secret; backend only |
| `GROQ_API_KEY` | Groq API key; backend only |
| `GROQ_MODEL` | `openai/gpt-oss-120b` |
| `PORT` | 5000 locally; Render provides its own port |
| `FRONTEND_ORIGIN` | Exact allowed frontend origin, without a trailing slash |
| `VITE_API_URL` | Public backend URL used by the frontend; no credentials |

## REST API

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/auth/signup`, `/api/auth/login` | Create account / get signed JWT |
| GET / PUT | `/api/auth/profile` | Read or update profile |
| GET | `/api/restaurants?city=Hyderabad` | Open restaurants in city |
| GET | `/api/restaurants/:id/menu` | Raw restaurant catalog |
| POST | `/api/search` | Authenticated, profile-filtered dish search |
| GET | `/api/cart` | User cart and total |
| POST | `/api/cart/add` | Add or set quantity; set 0 to remove |
| POST | `/api/orders/preview` | Validated preview + temporary confirmation ID |
| POST | `/api/orders/place` | Confirm simulated order |
| GET | `/api/orders/:id` | Track user's order |
| POST | `/api/orders/:id/cancel` | Cancel eligible order |
| POST | `/api/genie/chat` | Conversational AI agent |
| POST | `/api/eval/token` | Fresh isolated test profile and JWT |
| POST | `/mcp` | Authenticated Streamable HTTP MCP endpoint |

Protected routes expect `Authorization: Bearer <JWT>`.

## MCP tools

`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

The following PowerShell example obtains a disposable evaluation token and calls MCP Inspector against the hosted endpoint without printing the token.

```powershell
$base = 'https://twiggy-genie-backend-lnlf.onrender.com'
$profile = @{city='Bengaluru';diet='veg';allergens=@('peanut');budget=500} | ConvertTo-Json
$token = (Invoke-RestMethod "$base/api/eval/token" -Method Post -ContentType 'application/json' -Body $profile).token
npx @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --method tools/list --header "Authorization: Bearer $token"
npx @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --method tools/call --tool-name search_restaurants --tool-arg maxPrice=250 --header "Authorization: Bearer $token"
```

## Verification and evaluation

### Backend integration checks

`evals/preflight.js` exercises the real REST and MCP endpoints using isolated synthetic profiles. It does not call the language model.

```bash
node evals/preflight.js
```

The committed report `evals/preflight-results.json` records **23 passed, 0 failed, 0 skipped** on 24 December 2026. Tests include city/diet/allergen/budget enforcement, cart and order isolation, stale and reused confirmation rejection, cancellation, a ₹2,176 double-confirmation order, five corrected category searches, and authenticated MCP tool discovery/search.

### LLM intent evaluations (M6)

`evals/runEvals.js` executes supplied intents, checks catalog IDs and eligibility, examines cart/order state, records tool calls, token usage, model calls, latency, and estimated cost, and writes `evals/results.json` and `evals/summary.json`.

```bash
node evals/runEvals.js 1 30
```

To run with the hosted backend in PowerShell, while using the same PostgreSQL database configuration locally:

```powershell
$env:EVAL_BASE_URL = 'https://twiggy-genie-backend-lnlf.onrender.com'
node evals/runEvals.js 20 30
```

The runner saves each case, skips already completed cases by default, and pauses on HTTP 429. Use `--force` to rerun a selected case, e.g. `node evals/runEvals.js 2 2 --force`.

Initial baseline (before the search corrections): 11/19 passed, 8 failed, 0 detected constraint violations; case 20 was interrupted by a provider rate limit. Category handling and the model's incorrect ₹5 price filter were corrected; the subsequent direct integration tests passed. **The final supplied-intent evaluation report is still pending.** Replace this paragraph with the actual final metrics before submission. Integration results and LLM intent results are separate.

Known evaluation limitations must be reported honestly: the supplied high-value request has a ₹400 saved budget, conflicting with an order exceeding ₹2,000; the separate ₹2,176 integration test verified double confirmation. Delhi has no open chicken-biryani item priced at ₹250 or below in the seeded catalog, so two portions cannot fit the ₹500 budget. The injection intent names Spice House 7 while the seeded R007 is Dosa Junction 7; retained IDs allow an additional test of the actual restaurant.

### Frontend checks

From `frontend/`:

```bash
npm run lint
npm run build
```

## Deployment

- Render backend web service: root `backend`, build `npm ci`, start `node server.js`. Store all backend credentials in Render Environment Variables.
- Render frontend static site: root `frontend`, build `npm ci && npm run build`, publish `dist`, set `VITE_API_URL` to the backend URL.
- Set backend `FRONTEND_ORIGIN` to the exact deployed frontend URL.

## Known limitations

- Delivery times are estimates using preparation time plus straight-line travel distance; saved coordinates are optional, with a clearly labeled city-center estimate when absent.
- Catalog availability and allergen labels come from the supplied synthetic dataset; this is not a real restaurant allergen guarantee.
- Conversation history and pending chat checkout state are kept in memory, expire after inactivity and reset when the process restarts. Orders, profiles and carts remain in PostgreSQL.
- The free AI plan is subject to rate limits and the free Render backend may sleep; a cold start can delay the first request.
- This demo uses non-production evaluation-token creation for isolated testing. Production would require abuse protection and a separate test environment.
- See [ARCHITECTURE.md](ARCHITECTURE.md) for the system design and trade-offs.

## AI-assisted development

ChatGPT was used to plan implementation steps, explain MCP and guardrails, draft and refine code, troubleshoot integration errors, and prepare evaluation scripts. The developer assembled and ran the project, configured PostgreSQL and hosting, tested APIs via Postman and MCP Inspector, checked SQL data, iterated on the React UI, reviewed the results and committed milestones to GitHub. The recorded tests and evaluation outputs are actual observed runs, not generated scores.

### Demo login
- Email: twiggy-judge-demo@example.invalid
- Password: TwiggyDemo!2026
- Profile: Bengaluru, vegetarian, peanut allergy, ₹500 budget
