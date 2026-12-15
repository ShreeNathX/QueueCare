# QueueCare

QueueCare is a responsive website and API for a small clinic's walk-in queue. Staff add visitors, call the next person, update visit status, and track estimated waits from the web dashboard. Patient check-in and private-ticket API routes remain available for future integrations, but this repository does not include a patient-facing app or check-in page.

The staff dashboard shows an estimated countdown for each waiting visitor. It ticks locally each second and recalculates when the queue refreshes; it does not send a patient notification.

## Owner preview

- [Open the staff website](https://queuecare-f8de.onrender.com)
- [Check service readiness](https://queuecare-f8de.onrender.com/health/ready)

This free preview is for evaluation with synthetic records. Hosting and service accounts are not included in the source-code sale.

## Project folders

- `QueueCare/` contains the FastAPI backend, staff website, Docker setup, and project notes.

## Run the website and API

From this folder, start the app with:

```powershell
docker compose up --build -d
```

Open [http://localhost:8000](http://localhost:8000). The local development API documentation is at [http://localhost:8000/docs](http://localhost:8000/docs). It is disabled on the hosted production-mode service.

To stop the local services:

```powershell
docker compose down
```

The database data remains in a Docker volume after stopping. Set a private `STAFF_API_TOKEN` in `backend/.env` before opening the dashboard. A fresh checkout can copy `backend/.env.example` and replace the sample value with a private local setup key.

Docker Compose starts PostgreSQL, Redis, and one app container. The app serves the React website and FastAPI API from the same origin. Database changes are applied with Alembic when the app starts.

## Staff access

On first visit, create the clinic administrator with the one-time `STAFF_API_TOKEN` configured for the service. In Render, find it under the QueueCare web service’s environment settings. The key must stay private and is only accepted until the first administrator is created. Use a password of at least 12 characters.

After setup, staff sign in with individual email and password accounts. Administrators can add staff, assign Admin or Staff roles, disable access, and set a new password. Staff accounts receive a 12-hour browser session. Password reset is handled by an administrator; this project does not send password reset email.

The dashboard refreshes every five seconds while its tab is visible and refreshes when staff return to it. Concurrent `Call next` requests claim different waiting visitors in PostgreSQL. If another computer changes a ticket first, QueueCare reports the conflict and refreshes the queue. The app still needs audit history, retention controls, and privacy, security, accessibility, backup, and load reviews before a real clinic rollout.

## Deployment

`render.yaml` defines the hosted website, PostgreSQL database, and Redis-compatible Key Value in Singapore. The current services use Render's free plan and are not suitable for clinic operations or real patient information. The free database expires after 30 days and does not include managed backups. See [deployment notes](docs/DEPLOYMENT.md) before changing hosting.

## Project notes

- [Project plan and scale design](docs/PROJECT_PLAN.md)
- [Change notes](docs/CHANGE_NOTES.md)
- [Deployment notes](docs/DEPLOYMENT.md)

QueueCare stores a display name, service, status, and timestamps. Do not enter medical details or real patient information in the current hosted service.
