# Backend API Documentation (`server/`)

Express.js + Mongoose REST API for **Shiv Furniture Works Mini ERP**.

---

## Folder Structure

```text
server/
├── .env.example              # Environment template (copied to .env locally)
├── package.json
├── src/
│   ├── app.js                # Express app setup (Helmet, CORS, JSON parser, routes, error handlers)
│   ├── server.js             # Entry point: connects MongoDB and starts HTTP server
│   ├── config/
│   │   ├── env.js            # Zod-validated environment config
│   │   └── db.js             # Mongoose connection, health status & runInTransaction helper
│   ├── constants/
│   │   └── roles.js          # Role presets, module access levels & field-permission matrix
│   ├── middleware/
│   │   ├── auth.middleware.js     # Bearer JWT verification (requireAuth)
│   │   ├── rbac.middleware.js     # requireSystemAdmin & requireModuleAccess
│   │   ├── validate.middleware.js # Zod request validation wrapper
│   │   └── error.middleware.js    # AppError class, notFoundHandler (404), errorHandler
│   ├── models/
│   │   ├── Counter.js        # Sequential ERP reference counter (PROD-, BOM-, PO-, SO-, MO-)
│   │   ├── User.js           # User schema with moduleAccess & fieldPermissions
│   │   ├── Product.js        # Central inventory model (On Hand, Reserved, Free To Use, MTS/MTO)
│   │   ├── StockLedger.js    # Immutable inventory movement history
│   │   ├── WorkCenter.js     # Physical factory locations (Assembly Line, Paint Floor, Packing)
│   │   ├── Bom.js            # Bill of Materials (components, operations, durations)
│   │   ├── Vendor.js             # Supplier directory (VND-XXXXXX)
│   │   ├── PurchaseOrder.js      # PO workflow (Draft -> Confirmed -> Partial/Full Received)
│   │   ├── Customer.js           # Customer directory (CUST-XXXXXX)
│   │   ├── ManufacturingOrder.js # MO + Work Orders schema (populated from BoM / MTO)
│   │   ├── SalesOrder.js         # SO workflow + linked auto-created PO/MO references
│   │   ├── AuditLog.js           # Immutable audit trail (Create/Update/Delete, field diffs)
│   │   └── AiCommandLog.js       # AI Assistant command ledger & WhatsApp idempotency
│   ├── utils/
│   │   └── phone.js              # E.164 WhatsApp phone & vernacular alias normalizers
│   ├── services/
│   │   ├── auth.service.js        # Signup, login, profile updates & staff directory
│   │   ├── user.service.js        # Admin user search, position & permission management
│   │   ├── inventory.service.js   # Atomic adjustOnHand, reserveAvailableStock, release, consume
│   │   ├── product.service.js     # Product CRUD, Procure on Demand validation & ledger queries
│   │   ├── workCenter.service.js  # Work Center CRUD & sequential WC- codes
│   │   ├── bom.service.js         # BoM CRUD, circular-dependency guard & cost/duration totals
│   │   ├── vendor.service.js      # Vendor CRUD & sequential VND- codes
│   │   ├── purchase.service.js    # PO workflow, partial/full receive & StockLedger updates
│   │   ├── customer.service.js      # Customer CRUD & sequential CUST- codes
│   │   ├── procurement.service.js   # MTO shortage engine spawning PO / MO with scaled BoM
│   │   ├── sales.service.js         # SO workflow, impact preview, traceability, reserve, deliver
│   │   ├── manufacturing.service.js    # MO workflow, Work Orders execution, consume & produce
│   │   ├── audit.service.js            # Audit log writer + KPI & filterable query engine
│   │   ├── dashboard.service.js        # Real-time KPIs, All/My breakdowns, Risk Radar & Search
│   │   ├── assistantContext.service.js # Worker phone->RBAC lookup, alias grounding & command logs
│   │   ├── stt.service.js              # Multilingual Speech-to-Text (Gemini audio / pluggable STT)
│   │   ├── aiIntent.service.js         # Zod-validated intent extraction (Gemini + Gujarati/Hindi rules)
│   │   └── assistantExecutor.service.js # 2-step confirmation & transactional ERP command execution
│   ├── controllers/
│   │   ├── auth.controller.js
│   │   ├── user.controller.js
│   │   ├── product.controller.js
│   │   ├── workCenter.controller.js
│   │   ├── bom.controller.js
│   │   ├── vendor.controller.js
│   │   ├── purchase.controller.js
│   │   ├── customer.controller.js
│   │   ├── sales.controller.js
│   │   ├── manufacturing.controller.js
│   │   ├── audit.controller.js
│   │   ├── dashboard.controller.js
│   │   └── assistant.controller.js
│   ├── routes/
│   │   ├── health.routes.js        # GET /api/v1/health
│   │   ├── auth.routes.js          # /api/v1/auth/*
│   │   ├── user.routes.js          # /api/v1/users/* (System Admin only)
│   │   ├── product.routes.js       # /api/v1/products/* (RBAC guarded)
│   │   ├── workCenter.routes.js    # /api/v1/work-centers/*
│   │   ├── bom.routes.js           # /api/v1/boms/*
│   │   ├── vendor.routes.js        # /api/v1/vendors/*
│   │   ├── purchase.routes.js      # /api/v1/purchase-orders/*
│   │   ├── customer.routes.js      # /api/v1/customers/*
│   │   ├── sales.routes.js         # /api/v1/sales-orders/*
│   │   ├── manufacturing.routes.js # /api/v1/manufacturing-orders/*
│   │   ├── audit.routes.js         # /api/v1/audit-logs/*
│   │   ├── dashboard.routes.js     # /api/v1/dashboard/*
│   │   └── assistant.routes.js     # /api/v1/assistant/*
│   └── seed/
│       ├── seedUsers.js         # Seeds sysadmin + sample Sales/Purchase/Manufacturing users
│       ├── seedProducts.js      # Seeds Shiv Furniture Works finished goods & raw materials
│       ├── seedBoms.js          # Seeds Work Centers & Wooden Table / Dining Table BoMs
│       ├── seedPurchases.js     # Seeds Plastofact IN, ORM Metals & sample Purchase Orders
│       ├── seedSales.js         # Seeds Suzuki India, MRF Ltd. & sample MTS/MTO Sales Orders
│       ├── seedManufacturing.js # Seeds sample Manufacturing Orders
│       └── seedAll.js           # Unified master seed script
└── tests/
    ├── health.test.js              # Health & 404 tests
    ├── auth-rbac.test.js           # Signup, login, profile immutability & RBAC matrix tests
    ├── products-inventory.test.js  # Sequential refs, MTS/MTO rules, concurrency & StockLedger tests
    ├── bom-workcenters.test.js     # Work Centers, BoM totals, circular dependency & RBAC tests
    ├── purchases.test.js           # Vendor CRUD, PO state machine, partial/full receive & RBAC tests
    ├── sales-procurement.test.js   # MTS vs MTO (PO/MO auto-creation), impact preview, deliver & cancel
    ├── manufacturing.test.js       # MO BoM scaling, Work Order execution, consume/produce & RBAC tests
    ├── audit-traceability.test.js  # AuditLog KPIs/filters, field diffs & SO traceability tree tests
    ├── dashboard.test.js           # Real-time KPIs, All/My counts, Risk Radar & Ctrl+K RBAC search
    ├── assistant-foundation.test.js # Phone->RBAC binding, Gujarati alias grounding & AiCommandLog tests
    └── assistant-brain.test.js     # Voice STT, Gujarati intent parsing, MO/Stock/PO execution & RBAC tests
```

---

## Environment Variables (`server/.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | `development`, `test`, or `production` |
| `PORT` | `5000` | HTTP port for the Express API |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/shiv_furniture_erp` | MongoDB connection string |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed CORS origin for the Vite client |
| `JWT_SECRET` | *(dev fallback in `env.js`)* | Secret used to sign JWT tokens (Module 1+) |
| `JWT_EXPIRES_IN` | `7d` | JWT expiration window |
| `GEMINI_API_KEY` | `""` *(optional)* | Gemini API key for audio transcription & LLM intent parsing (deterministic parser works without key) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model used for multilingual STT and structured JSON intent parsing |
| `ASSISTANT_AUTO_EXECUTE_READS` | `true` | Auto-execute read-only stock/order status queries without 2-step confirm |
| `ASSISTANT_CONFIRM_TTL_MINUTES` | `15` | Expiry window in minutes for pending voice/WhatsApp confirmation commands |

---

## Key Architectural Helpers

- **`runInTransaction(work)`** (`src/config/db.js`): Runs `work(session)` inside a MongoDB multi-document transaction when connected to a replica set / Atlas, and automatically falls back to direct execution on standalone local MongoDB instances.
- **`AppError(message, statusCode, details)`** (`src/middleware/error.middleware.js`): Standard operational error thrown by services/controllers and serialized into `{ ok: false, message, details? }`.

---

## API Endpoints

Base URL: `/api/v1`

### Health & Diagnostics (Module 0)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | Returns `{ ok, service, db: { state, readyState, name }, timestamp }` |

### Authentication & Profile (Module 1)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/signup` | Public | Register System User (6–12 char unique `loginId`, unique `email`, password >8 chars w/ upper, lower, special) |
| `POST` | `/api/v1/auth/login` | Public | Authenticate by `loginId`, `password`, and optional `loginAs` (`system_user` \| `system_admin`) |
| `GET` | `/api/v1/auth/me` | Bearer JWT | Return current user profile & permissions |
| `GET` | `/api/v1/auth/staff` | Bearer JWT | Return lightweight active staff list for order assignees |
| `PATCH` | `/api/v1/auth/profile` | Bearer JWT | Update `name`, `address`, `mobileNumber`, `avatarDataUrl` (`email` & `position` remain immutable) |

### User Management & RBAC (Module 1 — System Administrator Only)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/users` | System Admin | List/search users (`?search=`) |
| `GET` | `/api/v1/users/:id` | System Admin | Fetch single user details & permissions |
| `PATCH` | `/api/v1/users/:id` | System Admin | Update user `position`, `roleType`, `moduleAccess`, and `fieldPermissions` |
| `GET` | `/api/v1/users/meta/roles` | System Admin | Retrieve role presets, module keys & default field permission matrix |

### Products & Stock Ledger (Module 2 — RBAC `product`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/products` | `product:view` | List/search products (`?search=&strategy=MTS\|MTO`) |
| `GET` | `/api/v1/products/:id` | `product:view` | Fetch product with virtual `freeToUseQty` & `procurementStrategy` |
| `POST` | `/api/v1/products` | `product:create` | Create product, auto-generate `PROD-XXXXXX`, log `OPENING_STOCK` |
| `PATCH` | `/api/v1/products/:id` | `product:edit` | Update product details / MTO config / On-Hand (logged to Stock Ledger) |
| `POST` | `/api/v1/products/:id/adjust-stock` | `product:edit` | Manual `+`/`-` stock adjustment with reason note |
| `GET` | `/api/v1/products/:id/ledger` | `product:view` | Fetch product's Stock Ledger movement history |
| `GET` | `/api/v1/products/ledger/recent` | `product:view` | Fetch latest 50 stock movements across all products |
| `DELETE` | `/api/v1/products/:id` | `product:delete` | Soft-delete product (blocked if `reservedQty > 0`) |

### Work Centers & Bill of Materials (Module 3 — RBAC `bom`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/work-centers` | `bom\|manufacturing\|product:view` | List/search Work Centers |
| `POST` | `/api/v1/work-centers` | `bom:create` | Create Work Center (`WC-XXXXXX`) |
| `PATCH` | `/api/v1/work-centers/:id` | `bom:edit` | Update Work Center details |
| `DELETE` | `/api/v1/work-centers/:id` | `bom:delete` | Soft-delete Work Center |
| `GET` | `/api/v1/boms` | `bom\|manufacturing\|product:view` | List/search BoMs with computed duration & cost |
| `GET` | `/api/v1/boms/:id` | `bom\|manufacturing\|product:view` | Fetch populated BoM details |
| `POST` | `/api/v1/boms` | `bom:create` | Create BoM (`BOM-XXXXXX`, `<=8` char ref, circular check) |
| `PATCH` | `/api/v1/boms/:id` | `bom:edit` | Update BoM components/operations |
| `DELETE` | `/api/v1/boms/:id` | `bom:delete` | Soft-delete BoM |

### Vendors & Purchase Orders (Module 4 — RBAC `purchase`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/vendors` | `purchase\|product\|sales:view` | List/search active vendors |
| `POST` | `/api/v1/vendors` | `purchase:create` | Create Vendor (`VND-XXXXXX`) |
| `PATCH` | `/api/v1/vendors/:id` | `purchase:edit` | Update Vendor details |
| `DELETE` | `/api/v1/vendors/:id` | `purchase:delete` | Soft-delete Vendor |
| `GET` | `/api/v1/purchase-orders` | `purchase:view` | List/search POs (`?status=&mine=true`) |
| `GET` | `/api/v1/purchase-orders/:id` | `purchase:view` | Fetch populated PO details |
| `POST` | `/api/v1/purchase-orders` | `purchase:create` | Create `Draft` PO (`PO-XXXXXX`) |
| `PATCH` | `/api/v1/purchase-orders/:id` | `purchase:edit` | Edit `Draft` PO |
| `POST` | `/api/v1/purchase-orders/:id/confirm` | `purchase:approve` | Confirm PO (`Draft -> Confirmed`) |
| `POST` | `/api/v1/purchase-orders/:id/receive` | `purchase:edit` | Receive partial/full goods (`+OnHand` & `PURCHASE_RECEIVE` ledger) |
| `POST` | `/api/v1/purchase-orders/:id/cancel` | `purchase:approve` | Cancel `Draft` or `Confirmed` PO |

### Customers, Sales Orders & MTO Automation (Module 5 — RBAC `sales`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/customers` | `sales:view` | List/search active customers |
| `POST` | `/api/v1/customers` | `sales:create` | Create Customer (`CUST-XXXXXX`) |
| `PATCH` | `/api/v1/customers/:id` | `sales:edit` | Update Customer details |
| `DELETE` | `/api/v1/customers/:id` | `sales:delete` | Soft-delete Customer |
| `GET` | `/api/v1/sales-orders` | `sales:view` | List/search SOs (`?status=&mine=true`) |
| `GET` | `/api/v1/sales-orders/:id` | `sales:view` | Fetch populated SO + linked auto-created POs/MOs |
| `GET` | `/api/v1/sales-orders/:id/preview-impact` | `sales:view` | Pre-confirm Impact Simulator (reservation + MTO shortage preview) |
| `GET` | `/api/v1/sales-orders/:id/traceability` | `sales:view` | Full Demand-to-Delivery tree (`SO → MO/PO → StockLedger → Audit`) |
| `POST` | `/api/v1/sales-orders` | `sales:create` | Create `Draft` SO (`SO-XXXXXX`) |
| `PATCH` | `/api/v1/sales-orders/:id` | `sales:edit` | Edit `Draft` SO |
| `POST` | `/api/v1/sales-orders/:id/confirm` | `sales:approve` | Reserve available stock & auto-spawn PO/MO for MTO shortages |
| `POST` | `/api/v1/sales-orders/:id/deliver` | `sales:edit` | Deliver partial/full goods (`-OnHand`, `-Reserved` & `SALES_DELIVER` ledger) |
| `POST` | `/api/v1/sales-orders/:id/cancel` | `sales:approve` | Cancel `Draft`/`Confirmed` SO & release reserved stock |

### Manufacturing Orders & Work Orders (Module 6 — RBAC `manufacturing`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/manufacturing-orders` | `manufacturing:view` | List/search MOs (`?status=&mine=true`) with live `componentStatus` |
| `GET` | `/api/v1/manufacturing-orders/:id` | `manufacturing:view` | Fetch populated MO with component availability & work orders |
| `POST` | `/api/v1/manufacturing-orders` | `manufacturing:create` | Create `Draft` MO (`MO-XXXXXX`, auto-scales BoM if selected) |
| `PATCH` | `/api/v1/manufacturing-orders/:id` | `manufacturing:edit` | Edit MO (header in Draft; consumed qty / work orders in active states) |
| `POST` | `/api/v1/manufacturing-orders/:id/confirm` | `manufacturing:edit` | Reserve components (`MO_RESERVE`) & set `Confirmed` |
| `POST` | `/api/v1/manufacturing-orders/:id/start` | `manufacturing:edit` | Start production (`In-Progress`) |
| `POST` | `/api/v1/manufacturing-orders/:id/work-orders/:woId/start` | `manufacturing:edit` | Start specific shop-floor Work Order |
| `POST` | `/api/v1/manufacturing-orders/:id/work-orders/:woId/complete` | `manufacturing:edit` | Complete Work Order & log `realDurationMinutes` (`To Close` when all done) |
| `POST` | `/api/v1/manufacturing-orders/:id/produce` | `manufacturing:edit` | Deduct consumed components (`MO_CONSUME`) & add finished goods (`MO_PRODUCE`) |
| `POST` | `/api/v1/manufacturing-orders/:id/cancel` | `manufacturing:edit` | Cancel MO & release component reservations (`MO_RELEASE`) |

### Audit Logs (Module 7 — RBAC `auditLogs`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/audit-logs` | `auditLogs:view` | Filterable, paginated audit trail + KPI counts (`?fromDate=&toDate=&userId=&module=&action=&search=&page=`) |

### Real-Time Dashboard & Global Search (Module 8)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/dashboard/summary` | Bearer JWT | Real-time KPIs, RBAC-filtered `All`/`My` order breakdowns, Risk Radar & low-stock alerts |
| `GET` | `/api/v1/dashboard/search` | Bearer JWT | RBAC-filtered global search (`?q=`) powering the `Ctrl+K` Command Palette |

### AI Worker Assistant Foundation & Brain (Modules 9.1–9.2)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/assistant/context` | Bearer JWT | Grounded ERP snapshot (SO/MO/PO/Product/WorkCenter alias matching) + worker's permitted intents |
| `POST` | `/api/v1/assistant/resolve-worker` | System Admin | Resolve E.164 WhatsApp/mobile phone to active user and validate intent RBAC permission |
| `POST` | `/api/v1/assistant/interpret` | Bearer JWT | Transcribe voice/text, parse intent against live ERP context, auto-run queries or stage 2-step confirmation |
| `POST` | `/api/v1/assistant/confirm/:id` | Bearer JWT | Confirm, cancel (`confirm: false`), or disambiguate (`selectedCandidateId`) and execute transactionally |
| `GET` | `/api/v1/assistant/logs` | Bearer JWT | Filterable `AiCommandLog` history + KPIs (workers see own logs; Admins/`auditLogs:view` see all) |
| `GET` | `/api/v1/assistant/logs/:id` | Bearer JWT | Fetch single `AiCommandLog` entry (scoped to owner or supervisor) |

---

## Scripts & Testing

```bash
npm --prefix server run dev                 # Start server with Node --watch
npm --prefix server start                   # Start server in production mode
npm --prefix server run seed:all            # Seed complete Shiv Furniture Works dataset
npm --prefix server test                    # Run Vitest + Supertest suite
```
