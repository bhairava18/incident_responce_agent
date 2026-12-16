# OnCallMind — AI Incident Response Agent with Hindsight Memory

**Domain:** Engineering & DevOps  
**Tagline:** *"When production is down, every minute counts. An agent that recalls exactly how similar incidents were resolved before is invaluable."*

OnCallMind is an SRE Incident Response Agent powered by **Hindsight** (`@vectorize-io/hindsight-client`) and **Groq** (`openai/gpt-oss-120b` / `qwen/qwen3-32b`). It is paired with an isolated, production-like **Demo E-Commerce Application** (`demo-commerce/`) that automatically emits real incidents over webhooks when payment or order failures occur.

---

## Architecture

```
demo-commerce/
  ├── frontend/        (Vite + React, Port 5174) — Storefront + Failure Simulator
  ├── order-service/   (Express + SQLite, Port 4001) — Orders, Idempotency, Payment Orchestration
  ├── payment-service/ (Express, Port 4002) — Simulated Payment API + 7 Failure Scenarios
  ├── database/        (SQLite + 001_init.sql) — Persistent Orders, Items, Payments
  └── tests/           (runAllTests.ts) — Full End-to-End Integration & Evaluation Suite

OnCallMind (root)/
  ├── server/          (Express, Port 3001) — Hindsight RECALL/REFLECT/RETAIN, Webhook Ingest,
  │                                           Allowlisted Remediation Executor, Recovery Verification
  └── src/             (Vite + React, Port 5173) — Live Incident Inbox, Stateless vs Hindsight UI,
                                                  Human Approval Workflow, Hindsight Memory Inspector
```

---

## Hindsight Memory Integration (RECALL · REFLECT · RETAIN)

1. **`RECALL` (`client.recall`)**: When an incident arrives via `POST /api/incidents/ingest` (or manual triage), OnCallMind retrieves matching historical incidents, failed vs. winning runbooks, and team preferences.
2. **`REFLECT` (`client.reflect`)**: Synthesizes recalled history with current error codes, logs, health status, and non-secret config to produce:
   - Likely root cause (explicitly separating **confirmed facts** from **hypotheses**)
   - Supporting evidence & confidence level
   - **Allowlisted** remediation proposal (`restore_good_config`, `disable_failure_scenario`, `reset_connection_pool`, `restart_service`, `restore_db_pool`)
   - Potential risks & recovery verification steps
3. **`RETAIN` (`client.retain` / `retainBatch`)**:
   - **Synthetic Seed Data**: `POST /api/seed` seeds **16 clearly labeled synthetic historical records** (`[SYNTHETIC HISTORICAL EXAMPLE]`, `is_synthetic: true`, `origin: synthetic-seed`).
   - **Live Verified Incidents**: `POST /api/incidents/:id/verify` calls `retainVerifiedIncident()` **only after** human approval, remediation execution, `/api/health` checks, and a controlled test payment all succeed (`origin: live-incident`, `verified: true`).

---

## Quickstart (Local)

### 1. Install & Configure OnCallMind
```bash
npm install
cp .env.example .env
# Add HINDSIGHT_API_KEY (promo code MEMHACK1218 for $50 credits) and GROQ_API_KEY
npm run dev
```
- OnCallMind UI: `http://localhost:5173`
- OnCallMind API: `http://localhost:3001`

### 2. Install & Run `demo-commerce` (in a second terminal)
```bash
cd demo-commerce
npm install
cp .env.example .env
npm run dev
```
- E-Commerce Storefront: `http://localhost:5174`
- Order Service: `http://localhost:4001`
- Payment Service: `http://localhost:4002`

### 3. Run Automated End-to-End Tests
```bash
cd demo-commerce
npm test
```

---

## 5-Minute Hackathon Demo Walkthrough

1. **Seed Memory (0:30)**: Open OnCallMind (`http://localhost:5173`) and click **Seed Production History** to load the 16 synthetic historical incidents into Hindsight.
2. **Healthy Baseline (1:00)**: Open `demo-commerce` (`http://localhost:5174`), add an item to cart, and place an order. Payment succeeds (`PAID`).
3. **Incident 1 — Bad Payment Config (2:30)**:
   - Click **Bad Payment Config** in the `demo-commerce` simulator bar and place an order.
   - `payment-service` fails with `PAYMENT_CONFIG_ERROR` and automatically emits a webhook to OnCallMind.
   - In OnCallMind's **Live Incidents** tab, show **Stateless** (`restart_service`, Low confidence) vs. **Hindsight** (`restore_good_config`, High confidence—recalling `SYN-INC-1055` where restarting failed!).
   - Click **Approve & Execute** (as Maya Lin) -> status becomes `REMEDIATED_UNVERIFIED`.
   - Click **Verify Recovery & Retain to Hindsight** -> runs `/api/health` + controlled test payment -> `RESOLVED_VERIFIED` -> `RETAIN`ed to Hindsight.
4. **Incident 2 — Related Payment Timeout (4:00)**:
   - Click **Payment Timeout** in `demo-commerce` and place an order.
   - OnCallMind ingests `ORDER_TO_PAYMENT_TIMEOUT`, recalls past experience, and adapts its recommendation to `disable_failure_scenario` (instead of blindly repeating `restore_good_config`).
   - Approve, verify recovery, and retain.
5. **Show Evaluation & Memory Inspector (5:00)**: Point to `GET /api/evaluation` and the **Hindsight Memory Inspector** sidebar showing live `RECALL`, `REFLECT`, and `RETAIN` traces.

---

## Deployment Guide

Each component is independently deployable:
- **OnCallMind Backend (`server/index.ts`)** → Render / Railway / Fly.io (Node 24, `npx tsx server/index.ts`, set `HINDSIGHT_API_KEY`, `GROQ_API_KEY`, `ORDER_SERVICE_URL`, `PAYMENT_SERVICE_URL`).
- **OnCallMind Frontend (`src/`)** → Vercel (`npm run build`, output `dist/`).
- **Payment Service (`demo-commerce/payment-service/index.ts`)** → Render (`npx tsx payment-service/index.ts`, set `ONCALLMIND_WEBHOOK_URL`).
- **Order Service (`demo-commerce/order-service/index.ts`)** → Render (`npx tsx order-service/index.ts`, set `PAYMENT_SERVICE_URL`, `ONCALLMIND_WEBHOOK_URL`, persistent disk for `COMMERCE_DB_PATH`).
- **E-Commerce Frontend (`demo-commerce/frontend/`)** → Vercel (`npm run build:frontend`, output `frontend/dist/`).
