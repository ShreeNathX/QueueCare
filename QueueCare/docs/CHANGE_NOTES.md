# QueueCare change notes

## 2026-12-15

### Website countdown and colors

- Replaced the beige dashboard surface with a pale blue-gray palette while keeping the existing green action color.
- Added a per-ticket countdown to the staff queue. It ticks every second and updates its estimated target when the shared queue refreshes.
- Locked website dependency versions and changed the container build to use `npm ci` for repeatable installs.
- Removed a Docker copy step for an empty, untracked `public` directory that blocked the hosted build.
- Kept patient API routes unchanged. The countdown is staff-facing and does not send messages to patients.

### Website-only repository

- Removed the Expo and React Native patient app source from the repository.
- Kept patient check-in and private-ticket API endpoints for future integrations, and clarified that no patient-facing screen is included.
- Updated repository, deployment, project, and sale documentation to describe the website and API only.
- Renamed the GitHub repository to `QueueCare`.

### Individual access and live queue workflow

- Added a one-time first-administrator setup, individual email and password accounts, Admin and Staff roles, account disable controls, and administrator-managed password resets.
- Added 12-hour HTTP-only staff sessions, CSRF checks for changes, hashed passwords, protection for the last active administrator, and Redis limits for repeated failed sign-ins.
- Updated staff accounts and session tables through a new Alembic migration.
- Changed queue refresh to every five seconds while the tab is visible and on return to the tab; the dashboard explains when it is reconnecting and shows the last successful update.
- Clarified that an estimate reaching zero is not confirmation that a visitor is next, and show a conflict message when another computer changed a ticket first.
- Updated setup, deployment, project, and buyer documentation for individual staff accounts and the one-time setup key.

## 2026-12-13

### Concurrent queue operations

- Added a staff API action that claims the earliest waiting ticket under a PostgreSQL row lock with `SKIP LOCKED`, so concurrent front desks can call different visitors without selecting the same ticket.
- Configured multiple Uvicorn workers and explicit per-worker database pool settings for simultaneous API requests.
- Documented the total database connection budget and kept the concurrent-user capacity target explicitly unmeasured.

### Exclusive source-sale preparation

- Added a buyer handoff guide for the website, API, and patient app, including setup, deployment inputs, release profiles, and scope boundaries for an exclusive transfer.
- Added a public API configuration endpoint so both clients can read one clinic's name, ID, and service list from the backend.
- Made patient service choices configurable and validated them against the API's configured list.
- Changed the mobile app development example to use the buyer's local API instead of sending check-ins to the hosted preview by default.

### Responsive queue workflow

- Reworked the staff dashboard styling for desktop, tablet, and phone widths, with touch-sized controls and a compact card layout for the queue on narrow screens.
- Added queue search by ticket, visitor, or service, plus active-status filters and a one-tap action to call the next waiting visitor.
- Restricted staff service entry to the same choices patients can select in the mobile app.
- Showed the last successful dashboard refresh and an interrupted connection state instead of presenting stale data as current.
- Added a patient-side reconnecting state and a clear note when a ticket may be out of date.
- Updated the project overview to distinguish a sellable product prototype from a clinic-ready service and list the work needed before real clinic use.

### Production safeguards

- Added production startup checks for private staff credentials, remote datastores, and explicit HTTPS CORS origins.
- Disabled interactive API documentation in production mode and added security and no-cache headers.
- Restricted API requests to the configured clinic and ended patient ticket access after the clinic day.
- Renamed the initial clinic key through a reversible migration while preserving queue records.
- Added Android release and directly installable APK build profiles.
- Removed the public guide page and updated project instructions to describe the current hosting limits accurately.

### Public demo guide

- Added a responsive demo guide at `/demo.html` with staff, patient, and queue update steps, and included it in the deployed image.
- Linked the guide from the staff website footer and both project readmes.
- Documented the mobile app API URL and the free hosting limits without exposing the staff token.
- Set the patient app's default API URL to the live QueueCare service while keeping local development overrides.

## 2026-12-12

### Project layout

- Moved the website, API, Docker files, and planning documents into `QueueCare/`.
- Added the patient app as a sibling project in `QueueCareMobile/`.
- Added a root `.gitignore` that covers local secrets, generated files, and mobile build outputs in both folders.

### Patient check-in

- Added a React Native app using Expo for patients.
- Patients can choose a service, join the clinic queue, and see their own ticket status and estimated wait.
- The mobile app and staff website use the same API and database, so updates from either side show up in both apps.
- Added private patient ticket tokens. The API stores a hash of each token, and the app keeps the original token in platform secure storage.
- Added Redis-backed limits to reduce automated check-in abuse.

### Staff website and API

- Combined the built React website and FastAPI API into one deployable container.
- Added database readiness checks and schema migration on app startup.
- Added bounded queue pages, status transition checks, and clinic-local operating day handling.
- Updated interface colors, spacing, focus outlines, and status labels. Important states use text as well as color.

### QA fixes

- The dashboard now lists active tickets only and refreshes every page staff have loaded without dropping later pages.
- Old in-service tickets are closed as cancelled at the clinic-day boundary, so patient tickets can recover.
- A missing patient ticket clears its stale device token and returns to check-in. Network failures show a retry action.
- Patient check-in now rejects service names outside the mobile app's offered choices.
- Updated the web and mobile palette to match the supplied form colors, using dark text and outlines for readability.
- Aligned Expo and React Native versions, added a dependency lockfile, and overrode the vulnerable transitive `minimatch` version.

### Local development and deployment

- Simplified local startup and shutdown to one Docker Compose command each.
- Added a Render Blueprint for the web app, PostgreSQL, and Redis-compatible Key Value service.
- Set the Blueprint to free service plans after the project owner requested a zero-cost deployment. Those services are not suitable for clinic hosting.
- Added deployment and project planning notes with current limits and next steps.

## Current limits

- The shared staff token is only a portfolio pilot shortcut. It must be replaced with individual staff sign-in and role checks before a clinic pilot.
- The project has not been load-tested, security-reviewed, or validated for clinical use.
- QueueCare stores only a display name and chosen service. Do not enter symptoms, diagnoses, or other medical details.
- Mobile app store publishing is not included. The current mobile delivery is an Expo Go preview.
