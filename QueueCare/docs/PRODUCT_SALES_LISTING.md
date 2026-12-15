# QueueCare source-code package

## Clinic walk-in queue website and patient mobile app

QueueCare is a source-code package for a clinic walk-in queue. Reception staff manage visitors in a responsive website. Patients check in with a mobile app and follow a private ticket while the shared API updates wait estimates and visit status.

### Included

- Responsive React staff website for current queue, visitor check-in, search, status filters, and queue actions.
- Per-ticket estimated countdowns in the staff queue, refreshed with queue data.
- Expo and React Native patient app for Android and iOS development, including secure local ticket storage.
- FastAPI backend with PostgreSQL, Redis-backed check-in limits, private patient tickets, and database migrations.
- Docker Compose setup, Render deployment blueprint, app icons, environment examples, and buyer setup guide.

### Technology

React, FastAPI, PostgreSQL, Redis, Docker, Expo, and React Native.

### Buyer setup

The buyer configures the clinic name, single-clinic ID, services, timezone, staff credential, database, and cache. The source includes Android EAS build profiles. The buyer supplies the Expo account, app signing credentials, app-store accounts, hosting, and domain.

### Current scope

This is a single-clinic product prototype. Staff access uses one shared token. The project does not include individual staff accounts, roles, audit history, retention jobs, appointments, push notifications, or a completed clinic security and privacy review. The included free Render preview is for synthetic data only. Do not advertise it as ready for real patient records or regulatory compliance.

### Exclusive transfer

The source package is intended for an exclusive sale to one buyer. Define the exact files and rights in a separate signed agreement. Third-party libraries remain subject to their respective licenses; no exclusive rights in those dependencies are included. This listing is product information, not the transfer agreement.
