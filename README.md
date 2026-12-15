# QueueCare

QueueCare is a responsive website and API for managing a clinic's walk-in queue. Staff add visitors, call the next person, and update visit status from the dashboard. The API retains patient check-in and private-ticket endpoints for future integrations, but this repository does not include a patient-facing mobile app.

The staff dashboard supports queue search, status filters, one-tap calling of the next waiting visitor, visit status updates, and per-ticket estimated countdowns. Its queue changes to compact visitor cards on small screens.

## Owner preview

- [Open the website](https://queuecare-f8de.onrender.com)
- [Check service status](https://queuecare-f8de.onrender.com/health/ready)

This free preview is for evaluation with synthetic records. Hosting and service accounts are not included in the source-code sale.

Staff access uses a private `STAFF_API_TOKEN` configured in Render. Never publish or share that token.

## Project folders

- `QueueCare/` contains the React staff website, FastAPI backend, Docker setup, and project notes.

## Source-code sale handoff

The website, API, and buyer setup notes are maintained together in this repository. For an exclusive transfer to one buyer, use the [source sale handoff guide](QueueCare/docs/EXCLUSIVE_SALE_HANDOFF.md). It identifies what the repository contains and what the buyer must configure.

For a ready-to-adapt product description, see the [sales listing draft](QueueCare/docs/PRODUCT_SALES_LISTING.md).

## Run locally

From the `QueueCare` folder, start the website, API, PostgreSQL, and Redis with:

```powershell
docker compose up --build -d
```

## Stack

React, FastAPI, PostgreSQL, Redis, and Docker Compose.

The hosted services use Render's free plan. They are for evaluation and must not store real patient information. Render says its free services are not for production, free databases expire after 30 days, and free databases do not have managed backups. See [Render's free service limits](https://render.com/docs/free).

The included Render deployment is an evaluation preview, not a clinic-ready service. A buyer must configure durable hosting and backups and complete the account, privacy, security, accessibility, and clinic workflow work described in the handoff guide before entering real clinic information.
