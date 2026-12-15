# QueueCare source-code package

## Clinic walk-in queue website and API

QueueCare is a source-code package for a clinic walk-in queue. Reception staff manage visitors in a responsive website. Its API also includes rate-limited patient check-in and private-ticket routes for future client integrations; this package does not include a patient-facing mobile app or check-in page.

### Included

- Responsive React staff website for current queue, visitor check-in, search, status filters, and queue actions.
- Per-ticket estimated countdowns, five-second queue refresh while the browser tab is visible, and clear reconnect and conflict states.
- First-admin setup and individual Admin/Staff accounts with password reset and access controls.
- FastAPI backend with PostgreSQL, Redis-backed check-in limits, private patient tickets, and database migrations.
- Docker Compose setup, Render deployment blueprint, environment examples, and buyer setup guide.

### Technology

React, FastAPI, PostgreSQL, Redis, and Docker.

### Buyer setup

The buyer configures the clinic name, single-clinic ID, services, timezone, one-time administrator setup key, database, and cache. The buyer supplies hosting and a domain. A separate patient-facing client would need to be built against the included patient API routes.

### Current scope

This is a single-clinic product prototype. It includes individual staff accounts, Admin and Staff roles, password management, and a one-time administrator setup key. There is no patient-facing check-in or ticket-status interface, audit history, retention job, appointment system, or completed clinic security and privacy review. The included free Render preview is for synthetic data only. Do not advertise it as ready for real patient records or regulatory compliance.

### Exclusive transfer

The source package is intended for an exclusive sale to one buyer. Define the exact files and rights in a separate signed agreement. Third-party libraries remain subject to their respective licenses; no exclusive rights in those dependencies are included. This listing is product information, not the transfer agreement.
