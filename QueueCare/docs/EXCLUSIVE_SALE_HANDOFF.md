# QueueCare exclusive source-code handoff

This guide prepares the QueueCare website, API, and patient app for transfer to one buyer. It is an implementation handoff, not a purchase agreement or legal assignment.

## Included in the source repository

- React staff website with responsive queue management.
- FastAPI service, PostgreSQL schema migrations, and Redis-backed check-in rate limits.
- Expo and React Native patient app with secure ticket storage.
- Docker Compose setup, Render Blueprint, sample environment files, app icons, and setup documentation.

The website, API, and patient app share their clinic name, clinic ID, and service options through the public `GET /api/config` endpoint. Configure these values on the API rather than editing them separately in both clients.

Patient devices and staff browsers connect to the same API and PostgreSQL database. PostgreSQL assigns each check-in a distinct ticket ID; Redis shares the check-in rate limit across API workers. The staff `Call next` endpoint locks the earliest waiting row and skips rows already claimed by another staff request. `WEB_CONCURRENCY` and the per-worker connection pool bound parallel database work. These settings have not been load-tested and do not guarantee a specific concurrent-user capacity.

## Local setup

Requirements: Docker Desktop, Node.js 22.13 or newer, and Expo Go for mobile preview.

From the repository root, copy the backend sample environment file and set a private local staff token:

```powershell
Copy-Item QueueCare/backend/.env.example QueueCare/backend/.env
```

Start the API, website, PostgreSQL, and Redis:

```powershell
Set-Location QueueCare
docker compose up --build
```

Open `http://localhost:8000`. The local API documentation is available at `http://localhost:8000/docs`.

For the patient app, open another terminal:

```powershell
Set-Location QueueCareMobile
Copy-Item .env.example .env
npm install
npx expo start
```

The sample `.env` leaves `EXPO_PUBLIC_API_URL` blank so the app does not send visitor details to the hosted preview by mistake. Set it to an API address reachable from the device. `http://localhost:8000/api` can work in an iOS simulator, Android emulators may need a host bridge address such as `http://10.0.2.2:8000/api`, and a physical phone needs `http://<computer-lan-address>:8000/api` on the same network.

## Buyer configuration

Set these values in the API environment before deployment:

| Variable | Purpose |
| --- | --- |
| `APP_ENV` | Use `production` for a deployed service. |
| `STAFF_API_TOKEN` | Private shared staff credential; production requires at least 32 characters. |
| `DEFAULT_CLINIC_ID` | Stable identifier for this single-clinic installation. |
| `CLINIC_NAME` | Clinic name shown in the website and mobile app. |
| `AVAILABLE_SERVICES` | Comma-separated list of 1–20 patient check-in choices; each item is limited to 80 characters and cannot contain a comma. |
| `CLINIC_TIMEZONE` | IANA timezone used to define the clinic operating day. |
| `DATABASE_URL` | PostgreSQL connection string. |
| `REDIS_URL` | Redis-compatible connection string for shared check-in limits. |
| `CORS_ORIGINS` | Comma-separated HTTPS website origins in production. |
| `WEB_CONCURRENCY` | Number of API worker processes per instance. Defaults to 2. |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | Database connections available per worker; include these in the total capacity budget. |

The clients read the clinic name, clinic ID, and service choices from `/api/config`. The Render Blueprint contains example values that the buyer must replace for their own installation.

Before building the mobile app for a buyer, change the Expo slug, Android package ID, iOS bundle ID, display name, and app icons in `QueueCareMobile/app.json`. Link the app to the buyer's Expo account, create signing credentials, and build through EAS. The repository does not include an Expo account, signing keys, Play Console or App Store Connect accounts, or a published store listing.

## Sale and transfer scope

An exclusive transfer should identify the exact repository revision being delivered and state which original source files, designs, and icons transfer. The repository does not include a signed ownership-transfer contract. It also does not transfer the GitHub, Render, Expo, Apple, or Google accounts; domains; secrets; signing credentials; or any patient records.

Third-party libraries are listed in the package manifests and backend requirements. Their owners retain their rights, and their individual license terms continue to apply. Review the dependency licenses and required notices before completing a sale. Have qualified counsel prepare or review the actual ownership-transfer agreement and confirm the scope of any third-party material.

## Product limits the buyer must address

- Staff access still uses one shared token. It does not provide individual accounts, roles, or account recovery.
- Each deployment is configured for one clinic. It is not a multi-clinic SaaS product.
- There is no audit trail, configurable retention job, appointment booking, or push notification service.
- Concurrent capacity has not been load-tested. The worker and connection-pool settings provide bounded parallel request handling, not a measured user-capacity guarantee.
- The checked-in Render Blueprint uses free resources. Free resources are for evaluation and must use synthetic records only.
- The project has not completed a security, privacy, accessibility, clinical workflow, backup restoration, or load review.
- Do not enter medical details or use the hosted preview for real patient information.

Before using the software in a clinic, the buyer must choose appropriate paid infrastructure, configure durable backups and retention, replace shared staff credentials with individual accounts, review applicable privacy requirements, and validate the workflows with the clinic. The current project is source code for a product prototype, not a compliant clinical record system.

## Release profiles

`QueueCareMobile/eas.json` defines an Android app bundle profile and an installable APK profile. The buyer must connect an Expo project and signing account before using them. Publishing to an app store, purchasing hosting, configuring a custom domain, and transferring any service accounts are separate tasks.
