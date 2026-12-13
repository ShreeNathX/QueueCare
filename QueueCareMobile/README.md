# QueueCare Patient

The patient app uses the same QueueCare API as the staff website. A patient can join the queue, save a private ticket on their device, and see status and wait estimates as staff update the dashboard.

## Run with Expo Go

1. Install Node.js 22.13 or newer.
2. The app connects to the live QueueCare API by default. To override it, copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL`.
3. From this folder, run `npm install` and `npx expo start`.
4. Scan the QR code with Expo Go on an Android or iPhone device.

For local development, set the API URL to `http://localhost:8000/api` in a simulator, or `http://<computer-lan-address>:8000/api` on a physical phone on the same Wi-Fi network. The API port must be reachable from the phone.

## What the app stores

The app stores only the private ticket access token in the device's secure storage. QueueCare sends the visitor name and selected service to the API when a patient checks in. Do not enter medical details. The API stores only a hash of the ticket token.

The first release uses one demo clinic and a fixed service list. Clinic selection, appointment booking, push notifications, and app-store builds are later steps.
