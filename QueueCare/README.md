# QueueCare

QueueCare helps a small clinic manage its walk-in line. Staff use the web dashboard. Patients check in from the mobile app and follow their own ticket through the shared API.

The staff dashboard shows an estimated countdown for each waiting visitor. It ticks locally each second and recalculates when the queue refreshes; it does not send a patient notification.

## Owner preview

- [Open the staff website](https://queuecare-f8de.onrender.com)
- [Check service readiness](https://queuecare-f8de.onrender.com/health/ready)

This free preview is for evaluation with synthetic records. Hosting and service accounts are not included in the source-code sale.

## Project folders

- `QueueCare/` contains the FastAPI backend, staff website, Docker setup, and project notes.
- `QueueCareMobile/` beside this folder contains the Expo and React Native patient app.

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

The database data remains in a Docker volume after stopping. Set a private `STAFF_API_TOKEN` in `backend/.env` before using the staff dashboard. A fresh checkout can copy `backend/.env.example` and set a local token.

Docker Compose starts PostgreSQL, Redis, and one app container. The app serves the React website and FastAPI API from the same origin. Database changes are applied with Alembic when the app starts.

## Run the patient app

Open a second terminal in the sibling `QueueCareMobile` folder. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the API origin and `/api` path for this installation. The sample leaves it blank so the app cannot send visitors to the hosted preview by mistake.

For local development, use an address reachable from the device: `http://localhost:8000/api` can work in an iOS simulator, Android emulators may need their host bridge address such as `http://10.0.2.2:8000/api`, and a physical phone needs `http://<computer-lan-address>:8000/api` on the same network. The app reads the clinic name, clinic ID, and service options from the API, so configure those once in `backend/.env`.

Install and start Expo:

```powershell
npm install
npx expo start
```

Scan the QR code with Expo Go. The website and patient app refresh queue data every 20 seconds. A patient access token is stored using Expo SecureStore on the phone; the API stores only its hash.

## Staff access

The staff dashboard uses the `STAFF_API_TOKEN` configured for the service. Keep it private. Production mode requires at least 32 characters. This build still uses a shared staff token. A clinic rollout needs individual staff accounts and roles, an audit trail, retention controls, and a privacy and security review.

## Deployment

`render.yaml` defines the hosted website, PostgreSQL database, and Redis-compatible Key Value in Singapore. The current services use Render's free plan and are not suitable for clinic operations or real patient information. The free database expires after 30 days and does not include managed backups. See [deployment notes](docs/DEPLOYMENT.md) before changing hosting.

## Project notes

- [Project plan and scale design](docs/PROJECT_PLAN.md)
- [Change notes](docs/CHANGE_NOTES.md)
- [Deployment notes](docs/DEPLOYMENT.md)

QueueCare stores a display name, service, status, and timestamps. Do not enter medical details or real patient information in the current hosted service.
