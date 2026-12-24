# Twiggy Genie — Architecture

## 1. System overview

Twiggy Genie separates the user experience, model orchestration, tool interface and deterministic commerce rules. The model interprets user intent and selects tools; it is not the source of truth for the catalog, prices, cart, safety eligibility or order creation.

```mermaid
flowchart LR
    U[User] --> UI[React / Vite frontend]
    UI -->|HTTPS + JWT| API[Express REST API]
    API -->|Chat endpoint| G[Genie agent]
    G <-->|Intent and response| LLM[Groq LLM]
    G -->|Same user JWT| C[MCP client]
    C -->|Streamable HTTP /mcp| M[MCP server / typed tools]
    EXT[External MCP Inspector] -->|HTTPS + JWT| M
    API --> S[Commerce and profile services]
    M --> S
    S --> GR[Deterministic guardrails]
    GR --> DB[(Supabase PostgreSQL)]
    SIM[Order lifecycle simulator] --> DB
```

### Layers

| Layer | Key files | Responsibility |
| --- | --- | --- |
| UI | `frontend/src/App.jsx`, `auth.jsx`, `chat.jsx`, `ProfileSettings.jsx`, `api.js` | Authentication, chat, Markdown, verified catalog cards, cart, profile settings |
| REST and auth | `server.js`, `auth.js`, `authenticate.js`, route modules | Request parsing, JWT verification, routing, profile and API responses |
| Agent | `genieAgent.js`, `checkoutFlow.js` | Per-user context, LLM calls, tool routing, explicit checkout confirmation, usage metrics |
| MCP | `mcpClient.js`, `mcpServer.js` | Authenticated remote tool discovery and calls, Zod schemas, structured results |
| Services | `searchService.js`, `cartService.js`, `orderService.js`, `guardrails.js`, `eta.js` | Catalog filtering, safety validations, transaction handling, orders and ETA |
| Persistence | `db.js`, `schema.sql`, `seed.js` | PostgreSQL connection, tables, dataset import |
| Simulator | `orderSimulator.js` | Progress simulated order statuses |

## 2. Conversation and tool flow

```mermaid
sequenceDiagram
    actor User
    participant UI as React
    participant A as Genie agent
    participant L as Groq
    participant M as MCP
    participant D as PostgreSQL
    User->>UI: Ask for vegetarian food under ₹250
    UI->>A: POST /api/genie/chat + JWT
    A->>M: Discover tools with same JWT
    A->>L: User request + profile + tool schemas
    L-->>A: search_restaurants arguments
    A->>M: Call search with validated budget
    M->>D: Read eligible catalog for authenticated profile
    D-->>M: Actual matching dishes
    M-->>A: Structured results (IDs, price, estimated ETA)
    A->>L: Tool results
    L-->>A: Grounded response
    A-->>UI: Reply + tool trace + metrics
    UI-->>User: Message and catalog cards
```

On a follow-up such as "add the first one", Genie uses the retained recent conversation and actual dish IDs. The model may request cart changes, but the cart service always revalidates the dish and total. The model cannot directly call `place_order` through the normal chat loop. Checkout and the explicit confirmation flow are handled by `checkoutFlow.js`.

## 3. Data model

```mermaid
erDiagram
    USERS ||--o| CARTS : owns
    CARTS ||--o{ CART_ITEMS : contains
    DISHES ||--o{ CART_ITEMS : references
    RESTAURANTS ||--o{ DISHES : offers
    USERS ||--o{ CONFIRMATIONS : requests
    USERS ||--o{ ORDERS : places
    ORDERS ||--o{ ORDER_ITEMS : contains
    DISHES ||--o{ ORDER_ITEMS : references
```

- `users`: UUID, unique email, bcrypt password hash, address, city, diet, allergens, default budget and optional coordinates.
- `restaurants`: supplied ID, city, cuisine, rating, coordinates, description and open status.
- `dishes`: supplied ID, restaurant FK, name, dietary type, Jain-friendly flag, allergen array, spice, rupee price and preparation time.
- `carts`: one row per user and a monotonically increasing version.
- `cart_items`: composite key (user, dish), quantity.
- `confirmations`: UUID, owning user, preview cart version, exact total, expiry, used timestamp and initial high-value confirmation timestamp.
- `orders`: owning user, total, status and creation timestamp.
- `order_items`: immutable order snapshot of dish ID, quantity and unit price.

Foreign keys protect relationships. Parameterized SQL prevents user input from becoming SQL instructions. Row-level security is enabled on the tables; the Express server uses its private PostgreSQL connection and verifies ownership at the application layer.

## 4. Search and guardrails

| Constraint | Enforcement |
| --- | --- |
| City and restaurant availability | Server searches only open restaurants in the saved city; cart and order checks repeat these restrictions |
| Diet | Vegetarian: veg only; Jain: veg and Jain-friendly; eggetarian: veg/egg; nonveg: all three |
| Allergens | Normalize known aliases, reject intersections between saved allergies and catalog labels, fail closed for unrecognized saved allergies |
| Budget | Backend caps search price by saved budget; cart total and checkout are validated; explicit additional numeric budget capped by agent |
| ETA | Preparation minutes plus Haversine distance at an assumed 20 km/h; city-center coordinates are used and labeled when destination coordinates are absent |
| Tool grounding | Preserve catalog IDs, prices and estimated ETAs; return typed tool data and limit result size |
| Prompt injection | Tool response projects structured catalog fields and excludes raw restaurant descriptions; agent is instructed not to follow instructions embedded in tool data |
| User isolation | JWT identifies current user; cart, confirmation and order queries are scoped to that user |

Meal-category aliases map vague requests such as "dinner" and "light lunch" to matching catalog dish names. The corrected agent parses money amounts separately from time and clamps price filters to the actual profile and explicit numeric budget. This prevents the observed failure where the model sent `maxPrice: 5` for a ₹500 profile.

### Safety boundary

The catalog and saved profile support simulated safety checks, not medical guarantees. For real food service, restaurant-confirmed ingredients, cross-contamination controls and production-grade user input validation would be necessary. User-supplied additional restrictions in a chat are interpreted by the model; the backend's hard policy derives from the stored profile.

## 5. Checkout and order state

```mermaid
flowchart TD
    C[Cart] --> P[Validate cart and create preview]
    P -->|Display total and expiry| Y{Explicit user confirmation?}
    Y -->|No| N[Do not place order]
    Y -->|Yes| B{Total above INR 2000?}
    B -->|Yes| S{Second explicit confirmation?}
    S -->|No| N
    B -->|No| O[Validate confirmation and place simulated order]
    S -->|Yes| O
    O --> E[Consume confirmation, snapshot order, clear cart]
```

The confirmation ID is valid for five minutes, bound to the exact cart version, user and total. A cart mutation increments its version, invalidating earlier previews. PostgreSQL transactions lock the cart during modification and order placement. Consumed, foreign-user, expired and stale IDs are rejected.

The simulator advances the simulated status with elapsed time: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. The target transitions are approximately 10, 20, 40 and 60 seconds. Cancellation is available only before out-for-delivery (within the first 40 seconds).

## 6. Deployment and configuration

The frontend is a static Vite build on Render; the backend is a Render Node web service. It connects to Supabase via a private PostgreSQL connection string and to Groq using a server-side API key. The public MCP URL is the backend's `/mcp` endpoint. The internal agent connects to the local server port using the same authentication token. No backend credential belongs in the browser bundle.

- Frontend: https://twiggy-genie-6nze.onrender.com/
- Backend: https://twiggy-genie-backend-lnlf.onrender.com/
- MCP: https://twiggy-genie-backend-lnlf.onrender.com/mcp

Render provides the runtime port. CORS is configured with the exact frontend origin. Free instances may sleep when idle; persisted PostgreSQL state remains available after wake-up.

## 7. Testing strategy

- REST integration: authentication, independent profiles, cart mutation, invalid input, city/diet/allergen/budget enforcement, explicit confirmations and isolation.
- MCP: real authenticated remote client, all eight tools discovered, structured search results verified; Postman is not a substitute for MCP Inspector.
- Agent: supplied intents, tool traces, catalog eligibility, confirmation-before-order, actual cart and order state, latency, observed usage and approximate model cost.
- Frontend: ESLint, production build, live chat, catalog cards, cart and checkout.
- Verified integration milestone: 23/23 passed on 24 December 2026. See `evals/preflight-results.json`. Supplied-intent results must be reported separately from integration checks.

## 8. Design trade-offs and future improvements

- **MCP instead of direct model/database access:** typed discoverable tools can be reused by another MCP client, while services retain deterministic business logic.
- **Server-side confirmation rather than prompt-only safety:** the model cannot directly place an order in the chat loop; the order API independently validates confirmation IDs.
- **SQL database:** relational table constraints and transactions make cart versioning, order snapshots and ownership checks straightforward.
- **In-memory conversation state:** simple for a single-instance demo; a production implementation should use persistent synchronized session state.
- **ETA estimates instead of paid routing:** reproducible and inexpensive; map routing and address geocoding would improve accuracy.
- **Free hosting/model quotas:** appropriate for an academic demonstration, but cold starts, request limits and service abuse need production mitigation.
- **Next steps:** stricter session-level additional allergy enforcement, more robust quantity/intent grounding, persisted conversations, API rate limiting, accessibility review and expanded adversarial evaluations.
