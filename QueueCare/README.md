# QueueCare

QueueCare helps a small clinic keep its walk-in line clear. Staff manage the queue in a web dashboard. Patients check in from a mobile app and keep a private ticket on their phone. Both apps read and update the same API and database.

## Project folders

- `QueueCare/` contains the FastAPI backend, staff website, Docker setup, and project notes.
- `QueueCareMobile/` beside this folder contains the patient app built with Expo and React Native.

## Run the website and API

From this folder, start the app with:

```powershell
docker compose up --build -d
```

Open [http://localhost:8000](http://localhost:8000). The API documentation is at [http://localhost:8000/docs](http://localhost:8000/docs).

To stop the local services:

```powershell
docker compose down
```

The database data remains in a Docker volume after stopping. Set `STAFF_API_TOKEN` in `backend/.env` before using the staff dashboard. A fresh checkout can copy `backend/.env.example` and set a private local token. The fallback token is for a local preview only.

Docker Compose starts PostgreSQL, Redis, and one app container. The app container serves the React website and FastAPI API from the same origin. Database changes are applied with Alembic when the app starts.

## Run the patient mobile app

Open a second terminal in the sibling `QueueCareMobile` folder. Copy its `.env.example` to `.env`, then set `EXPO_PUBLIC_API_URL`.

Use `http://localhost:8000/api` in a simulator on the development computer. For a physical phone, use `http://<computer-lan-address>:8000/api` and keep the phone and computer on the same network. When deployed, use the HTTPS Render URL followed by `/api`.

Install and start Expo:

```powershell
npm install
npx expo start
```

Scan the QR code with Expo Go. The website refreshes queue status every 20 seconds. The patient app refreshes its own ticket every 20 seconds. A patient access token is stored using Expo SecureStore on the phone and only its hash is stored by the API.

## Local staff access

The staff dashboard requires `STAFF_API_TOKEN` from `backend/.env`. Keep this value private and replace the local fallback before sharing the app with anyone. The shared token is a pilot shortcut. Real clinic use needs individual staff accounts, roles, audit history, and a privacy review.

## Deployment

`render.yaml` defines a single Render web service, managed PostgreSQL, and managed Redis in Singapore. It uses paid plans for persistent data and always-on service. I have not created the Render resources yet because that starts a monthly bill. See [deployment notes](docs/DEPLOYMENT.md) for the estimate and required next step.

## Project notes

- [Project plan and scale design](docs/PROJECT_PLAN.md)
- [Change notes](docs/CHANGE_NOTES.md)
- [Deployment notes](docs/DEPLOYMENT.md)

QueueCare stores a display name, service, status, and timestamps. Do not enter medical details. The current project is a portfolio pilot, not a certified clinical system.
