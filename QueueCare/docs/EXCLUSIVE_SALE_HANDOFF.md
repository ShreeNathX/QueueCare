# QueueCare exclusive source-code handoff

This guide prepares the QueueCare website and API for transfer to one buyer. No patient-facing mobile app is included. Patient check-in and private-ticket API routes remain available for future integrations. This is an implementation handoff, not a purchase agreement or legal assignment.

## Included in the source repository

- React staff website with responsive queue management.
- FastAPI service, PostgreSQL schema migrations, and Redis-backed check-in rate limits.
- Docker Compose setup, Render Blueprint, sample environment files, app icons, and setup documentation.

The website and API integrations share clinic name, clinic ID, and service choices through the public `GET /api/config` endpoint. Configure these values on the API.

Staff browsers and future patient integrations connect to the same API and PostgreSQL database. PostgreSQL assigns each check-in a distinct ticket ID; Redis shares the check-in rate limit across API workers. The staff `Call next` endpoint locks the earliest waiting row and skips rows already claimed by another staff request. `WEB_CONCURRENCY` and the per-worker connection pool bound parallel database work. These settings have not been load-tested and do not guarantee a specific concurrent-user capacity.

## Local setup

Requirements: Docker Desktop and Node.js 22.13 or newer.

From the repository root, copy the backend sample environment file and replace its setup key with a private local value:

```powershell
Copy-Item QueueCare/backend/.env.example QueueCare/backend/.env
```

Start the API, website, PostgreSQL, and Redis:

```powershell
Set-Location QueueCare
docker compose up --build
```

Open `http://localhost:8000`. The local API documentation is available at `http://localhost:8000/docs`.

## Buyer configuration

Set these values in the API environment before deployment:

| Variable | Purpose |
| --- | --- |
| `APP_ENV` | Use `production` for a deployed service. |
| `STAFF_API_TOKEN` | Private one-time key used only to create the first administrator. Production requires at least 32 characters. |
| `DEFAULT_CLINIC_ID` | Stable identifier for this single-clinic installation. |
| `CLINIC_NAME` | Clinic name shown in the website and API configuration. |
| `AVAILABLE_SERVICES` | Comma-separated list of 1–20 patient check-in choices; each item is limited to 80 characters and cannot contain a comma. |
| `CLINIC_TIMEZONE` | IANA timezone used to define the clinic operating day. |
| `DATABASE_URL` | PostgreSQL connection string. |
| `REDIS_URL` | Redis-compatible connection string for shared check-in limits. |
| `CORS_ORIGINS` | Comma-separated HTTPS website origins in production. |
| `WEB_CONCURRENCY` | Number of API worker processes per instance. Defaults to 2. |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | Database connections available per worker; include these in the total capacity budget. |
| `STAFF_LOGIN_ATTEMPT_LIMIT` / `STAFF_LOGIN_WINDOW_SECONDS` | Failed sign-in attempts allowed for one email and IP address within the shared Redis window. Defaults are 5 attempts and 900 seconds. |

The website and future API integrations can read the clinic name, clinic ID, and service choices from `/api/config`. The Render Blueprint contains example values that the buyer must replace for their own installation. On the first visit, create the first administrator with `STAFF_API_TOKEN`; afterward, staff use individual email and password accounts. Administrators can create accounts, assign roles, disable access, and set passwords. Staff sessions expire after 12 hours. The setup key cannot be used to sign in after initial setup.

## Sale and transfer scope

An exclusive transfer should identify the exact repository revision being delivered and state which original source files, designs, and icons transfer. The repository does not include a signed ownership-transfer contract. It also does not transfer the GitHub or Render accounts; domains; secrets; or any patient records.

Third-party libraries are listed in the package manifests and backend requirements. Their owners retain their rights, and their individual license terms continue to apply. Review the dependency licenses and required notices before completing a sale. Have qualified counsel prepare or review the actual ownership-transfer agreement and confirm the scope of any third-party material.

## Product limits the buyer must address

- Password reset is administrator managed; there is no email-based recovery flow.
- Staff changes are not recorded in an audit history.
- Each deployment is configured for one clinic. It is not a multi-clinic SaaS product.
- There is no patient-facing check-in or ticket-status page. Patient API routes require a separately built client integration.
- There is no configurable retention job, appointment booking, or push notification service.
- Concurrent capacity has not been load-tested. The worker and connection-pool settings provide bounded parallel request handling, not a measured user-capacity guarantee.
- The checked-in Render Blueprint uses free resources. Free resources are for evaluation and must use synthetic records only.
- The project has not completed a security, privacy, accessibility, clinical workflow, backup restoration, or load review.
- Do not enter medical details or use the hosted preview for real patient information.

Before using the software in a clinic, the buyer must choose appropriate paid infrastructure, configure durable backups and retention, review applicable privacy requirements, and validate the workflows with the clinic. The current project is source code for a product prototype, not a compliant clinical record system.
