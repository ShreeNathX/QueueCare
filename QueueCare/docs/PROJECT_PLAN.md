# QueueCare project plan

## Product goal

Help a small clinic reduce uncertainty around walk-in waits. Staff manage one queue on the web. The responsive staff website is the only user interface included in this repository.

## Users and main journeys

- Reception staff see all tickets for the clinic, call the next patient, and update status.
- Future patient-facing integrations can use the API to check in and read a private ticket without access to other visitors' names.

## First release requirements

### Functional

1. The first administrator is created using a one-time setup key. Staff then sign in with individual accounts.
2. Staff can add a visitor and move a ticket through waiting, called, in service, completed, cancelled, and no-show states.
3. The API accepts patient check-ins from future integrations and returns an unguessable ticket token.
4. The API stores only the SHA-256 hash of each patient ticket token.
5. A patient integration can read only its own ticket through an `X-Ticket-Token` header.
6. The staff website refreshes queue data every five seconds while visible and when staff return to the tab.
7. Wait estimates use queue position and the average duration of the 50 most recent completed visits, with a 10-minute default before history exists.
8. The staff queue shows active waiting, called, and in-service tickets. Pages are bounded to at most 100 entries and support cursor pagination.
9. Stale waiting and called tickets are marked no-show after the clinic's operating day ends. Unfinished in-service tickets are closed as cancelled.
10. The clinic operating day uses a configured IANA timezone. The configured clinic defaults to `Asia/Kolkata`.
11. The website and future API integrations can load the clinic name, clinic ID, and allowed services from a public configuration endpoint.

### Quality and security

- Validate input length and accepted state changes at the API boundary and in PostgreSQL.
- Validate patient service choices at the API boundary.
- Use database transactions for staff status changes.
- Rate limit patient check-ins through Redis so limits work across API instances.
- Show staff a per-ticket estimated countdown that ticks locally and re-estimates when the shared queue refreshes. It is a staff dashboard display, not a patient alert.
- Keep credentials and service tokens out of source control and Docker images.
- Store minimal visit details. The form must not collect medical history or free-text symptoms.
- Use HTTPS, individual staff accounts, role-based permissions, audit history, and a privacy review before real clinic use.
- Keep session cookies HTTP-only and short lived, protect state-changing requests with CSRF tokens, rate limit failed sign-ins, and preserve at least one active administrator.
- Set data retention and account recovery rules before entering real patient information.
- Verify capacity in staging with a representative load test before making performance claims.

## API outline

| Method | Route | Purpose | Access |
| --- | --- | --- | --- |
| GET | `/health` | Confirm the app process is running | Public |
| GET | `/health/ready` | Confirm PostgreSQL and Redis are reachable | Public |
| GET | `/api/config` | Read the configured clinic name, ID, and service choices | Public configuration only |
| GET | `/api/auth/bootstrap-status` | Check whether first-admin setup is needed | Public status only |
| POST | `/api/auth/bootstrap` | Create the first administrator with the one-time setup key | One-time setup key |
| POST | `/api/auth/login` | Create an individual staff session | Email and password |
| GET | `/api/auth/session` | Read the signed-in staff account and CSRF token | Staff session |
| POST | `/api/auth/logout` | Revoke the current staff session | Staff session and CSRF token |
| GET | `/api/staff/users` | List staff accounts | Admin session |
| POST | `/api/staff/users` | Create a staff account | Admin session and CSRF token |
| PATCH | `/api/staff/users/{user_id}` | Change a staff role or access state | Admin session and CSRF token |
| POST | `/api/staff/users/{user_id}/password` | Set a staff password and revoke their other sessions | Admin session and CSRF token |
| GET | `/api/queue` | Read a bounded page of active tickets and a queue summary | Staff session |
| POST | `/api/queue` | Add a visitor from the staff dashboard | Staff session and CSRF token |
| POST | `/api/queue/call-next` | Atomically call the earliest waiting visitor, even when multiple staff desks act at once | Staff session and CSRF token |
| PATCH | `/api/queue/{entry_id}` | Advance a ticket status | Staff session and CSRF token |
| POST | `/api/patient/check-in` | Create a patient ticket | Public, rate limited |
| GET | `/api/patient/ticket` | Read one ticket using its private token | Patient token |

## Delivery notes

### Built in this workspace

- Staff website in React, served by FastAPI in the Docker app container.
- First-admin setup and individual Admin/Staff accounts with password management.
- HTTP-only 12-hour staff sessions, CSRF checks on changes, and Redis-backed failed-login limits.
- FastAPI API using SQLAlchemy and Alembic.
- PostgreSQL as the source of truth and Redis for shared check-in limits.
- Local Compose stack and a Render Blueprint.
- Production-mode API configuration checks, disabled API schema routes, privacy-oriented response headers, and a single-clinic access boundary.
- Runtime clinic branding and service configuration exposed to the website and API integrations.
- Interface color and accessibility notes based on the NHS design guidance below.

### Next product steps

1. Add audit history for administrator and queue changes.
2. Add service duration settings and clinic opening hours.
3. Add retention jobs and account recovery controls.
4. Add a responsive patient check-in and ticket-status page if self-service is needed.
5. Test the staff workflow with reception staff before a clinic pilot.
6. Run accessibility review, load tests, backup restore practice, and security review before production use.

## Capacity and scale design

The starter includes the basics that keep work bounded: short API requests, cursor-based pages, database indexes, Redis-backed limits, multiple Uvicorn workers, and a stateless app container. The call-next operation uses a database row lock with `SKIP LOCKED` so concurrent staff requests claim separate tickets. It has not been load tested. A first staging target is 100 concurrent users and p95 below 300 ms for common reads. These are planning goals, not measured results.

The next scale steps are:

1. Serve the website as static assets through a CDN when traffic justifies splitting it from the API.
2. Run multiple stateless API instances behind Render's load balancer.
3. Keep the database connection budget bounded by `(pool size + overflow) × workers × API instances`. Use a managed PostgreSQL pooler as replicas increase.
4. Keep Redis for shared rate limits. Add cache entries only after measurements show repeat reads are a bottleneck.
5. Move messages and other slow work to a job queue.
6. Add structured logs, request IDs, error monitoring, database pool metrics, backups, alerts, and restore drills.
7. Re-run the same load profile after query, schema, or infrastructure changes.

```mermaid
flowchart LR
    FuturePatient[Future patient integration] -. optional API .-> API[FastAPI app and React staff site]
    Staff[Staff browser] --> API
    API --> DB[(PostgreSQL)]
    API --> Redis[(Redis rate limits)]
    API -. later .-> Jobs[Background jobs]
    Jobs -. later .-> Messages[Email or push provider]
```

## Interface design notes

The website uses a pale blue-gray page and panel palette (`#F4F8F9`, `#E7F0F3`) with the existing green action color (`#28D69C`) and dark green text. Status is shown with text as well as color. The design takes usability cues from the [NHS App design system](https://design-system.nhsapp.service.nhs.uk/), which covers web, iOS, and Android, and the [NHS digital service manual colour guidance](https://service-manual.nhs.uk/design-system/styles/colour). The NHS guidance recommends WCAG 2.2 AA contrast ratios of at least 4.5:1 for small text and 3:1 for large text and interface components.

## Known limits

- The one-time bootstrap key is still stored in service configuration. Keep it private; the API accepts it only until the first administrator exists.
- Password recovery is administrator managed; there is no email delivery flow.
- The current deployment manifest uses a single configured clinic and timezone. Multi-clinic use needs separate account memberships and verified data access boundaries.
- Wait estimates are approximate and may change while a patient is waiting.
- There is no patient-facing check-in or ticket-status page in this repository. Patient API routes are available for future integrations.
- The 100-user and 300 ms targets are not verified.
- The Render Blueprint uses free resources. Free web instances sleep, free Key Value loses data on restart, and free PostgreSQL expires after 30 days without managed backups. Do not use this deployment for clinic records.
