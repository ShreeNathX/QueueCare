# QueueCare

QueueCare is a clinic queue demo. Staff manage a walk-in queue on the web. Patients check in from a phone and see only their own ticket. Both apps use the same API and database.

## Try the demo

- [Open QueueCare](https://queuecare-f8de.onrender.com)
- [Open the demo guide](https://queuecare-f8de.onrender.com/demo.html)
- [Check service readiness](https://queuecare-f8de.onrender.com/health/ready)

The staff dashboard asks for a private `STAFF_API_TOKEN`. Find it in the QueueCare web service's Environment page in Render. Do not publish or share that token.

## Project folders

- `QueueCare/` contains the React staff website, FastAPI backend, Docker setup, and project notes.
- `QueueCareMobile/` contains the Expo and React Native patient app.

## Run locally

From the `QueueCare` folder, start the website, API, PostgreSQL, and Redis with:

```powershell
docker compose up --build -d
```

For patient app setup, use the instructions in [`QueueCare/README.md`](QueueCare/README.md).

To run the patient app on a phone, install Expo Go, open `QueueCareMobile`, run `npm install` and `npx expo start`, then scan the QR code. The app connects to the live API by default.

## Stack

React, FastAPI, PostgreSQL, Redis, Docker Compose, Expo, and React Native.

This is a free portfolio preview. Use synthetic visitor details only. The free database expires after 30 days, and the service may take time to wake after inactivity.
