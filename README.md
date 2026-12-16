# OnCallMind — Incident Response Agent powered by Hindsight

**Domain:** Engineering & DevOps  
**Tagline:** *"When production is down, every minute counts. An agent that recalls exactly how similar incidents were resolved before is invaluable."*

OnCallMind is an SRE Incident Response Agent built with **Hindsight** (by Vectorize) and **Groq** (`openai/gpt-oss-120b` / `qwen/qwen3-32b`). Instead of acting like a stateless chatbot that gives generic advice on every outage, OnCallMind remembers past incidents, root causes, which runbooks **worked vs failed**, MTTR metrics, and on-call engineer preferences—and continuously learns from every post-mortem.

---

## Why Hindsight Memory Is the Star

OnCallMind uses Hindsight's three core cognitive verbs in a visible, inspectable pipeline:

1. **`recall()`** (`server/hindsightService.ts`): When a P1/P2 alert arrives, OnCallMind queries the SRE memory bank (`oncallmind-prod-sre`) using Hindsight's multi-strategy retrieval (semantic, keyword, entity graph, and temporal reasoning) to surface matching historical incidents (e.g. `INC-1042` from 3 weeks ago), runbook outcomes, and engineer preferences.
2. **`reflect()`** (`server/hindsightService.ts`): Hindsight synthesizes recalled facts and observations into a grounded root-cause hypothesis and runbook ranking—explicitly warning against runbooks that previously failed (e.g. `RB-04` caused cascading 504s) and recommending the proven fix (`RB-09`).
3. **`retain()`** (`server/hindsightService.ts`): When the engineer resolves the incident, OnCallMind retains the confirmed root cause, winning/failed runbook, MTTR, and any new engineer preferences into Hindsight (`context: "post-mortem"`), closing the learning loop for the next on-call shift.

---

## Quickstart

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Hindsight Cloud & Groq
Copy `.env.example` to `.env` and fill in your keys (or configure them directly in the UI via **API Keys**):
- **Hindsight Cloud:** Sign up at [https://ui.hindsight.vectorize.io](https://ui.hindsight.vectorize.io) and apply promo code **`MEMHACK1218`** in Billing for **$50 free credits**.
- **Groq:** Get a free API key at [https://groq.com](https://groq.com) (uses `openai/gpt-oss-120b` with automatic fallback to `qwen/qwen3-32b` and `llama-3.3-70b-versatile`).

> **Note:** If you haven't added keys yet, OnCallMind also includes a **Demo Simulation Mode** so you can test the entire UI, comparison view, and learning loop immediately.

### 3. Run the App
```bash
npm run dev
```
- Frontend UI: `http://localhost:5173`
- Backend API: `http://localhost:3001`

---

## 60-Second Judge Demo Script

1. **Seed History:** Click **Seed Production History** in the top bar to retain 5 realistic historical incidents, failed/winning runbook outcomes, and SRE preferences into Hindsight.
2. **Show Before vs. After:** Select the **`P1 · Checkout 504s — HikariPool Exhaustion`** preset and click **Triage Incident** with the *Without Memory* comparison enabled:
   - **Without Memory (Stateless LLM):** Generic advice (*"restart pods, check Grafana, 35–60m MTTR"*).
   - **With Hindsight Memory (OnCallMind):** Recalls `INC-1042` from 21 days ago, warns **AVOID `RB-04`** (previously caused cascading 504s), recommends **`RB-09`** (`~4 min` MTTR), and formats copyable `kubectl` one-liners for on-call engineer Maya Lin.
3. **Inspect Hindsight Live:** Point to the **Hindsight Memory Inspector** on the right showing `1. RECALL`, `2. REFLECT`, and latency in milliseconds.
4. **Close the Learning Loop (`RETAIN`):** Edit the post-mortem form at the bottom (e.g. add a new winning runbook or engineer preference) and click **Resolve & Retain into Hindsight**. Re-run triage to show OnCallMind immediately recalling the newly learned post-mortem.
