# QueueCare

QueueCare helps a small clinic manage its walk-in line. Staff use the web dashboard. Patients check in from the mobile app and follow their own ticket through the shared API.

## Hosted website

- [Open the staff website](https://queuecare-f8de.onrender.com)
- [Check service readiness](https://queuecare-f8de.onrender.com/health/ready)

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

Open a second terminal in the sibling `QueueCareMobile` folder. The app connects to the hosted QueueCare API by default. To override it, copy `.env.example` to `.env` and change `EXPO_PUBLIC_API_URL`.

For local development, use `http://localhost:8000/api` in a simulator on the development computer. For a physical phone, use `http://<computer-lan-address>:8000/api` and keep the phone and computer on the same network.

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
