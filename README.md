# AutoOps Agent

AutoOps is a full-stack customer escalation command center. It includes a FastAPI service, a React/Vite dashboard, seeded enterprise support cases, ticket simulation, bulk AI triage, editable response drafts, dispatch tracking, and an XLSX SLA audit export.

## Run locally

### Backend

```powershell
cd Backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload
```

The API listens on `http://localhost:8000`. Without a `GEMINI_API_KEY`, deterministic keyword-based triage and response drafting are used. To enable Gemini, set `GEMINI_API_KEY` in `Backend/.env`; optionally set `GEMINI_MODEL`. Gemini failures are logged and fall back to the rules engine.

### Frontend

```powershell
cd Frontend
npm install
npm run dev
```

Open the Vite URL printed in the terminal. The development server proxies `/api` requests to `http://localhost:8000`. In production, set `VITE_API_BASE_URL` only when the API is hosted on a different origin; otherwise requests use the relative `/api` path.

## API

- `GET /api/health` — service status and active triage engine
- `GET /api/tickets` — current queue
- `POST /api/tickets` — triage and add an incoming ticket
- `POST /api/triage` — triage without adding to the queue
- `POST /api/tickets/bulk-triage` — re-run triage for selected ticket IDs
- `POST /api/tickets/{ticket_id}/dispatch` — record an approved response
- `GET /api/audit.xlsx` — download the SLA escalation audit workbook

Ticket state is stored in memory and resets when the API process restarts. Configure `CORS_ORIGINS` for the deployed frontend origin when frontend and backend are hosted separately.
