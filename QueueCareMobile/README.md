# QueueCare Patient

The patient app uses the same QueueCare API as the staff website. A patient can join the queue, save a private ticket on their device, and see status and wait estimates as staff update the dashboard.

## Run locally

1. Install Node.js 22.13 or newer.
2. The app connects to the live QueueCare API by default. To override it, copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL`.
3. From this folder, run `npm install` and `npx expo start`.
4. Scan the QR code with Expo Go on an Android or iPhone device. Expo Go is for local development. Release build profiles are prepared, but the app has not been linked to an Expo account or submitted to an app store.

For local development, set the API URL to `http://localhost:8000/api` in a simulator, or `http://<computer-lan-address>:8000/api` on a physical phone on the same Wi-Fi network. The API port must be reachable from the phone.

## What the app stores

The app stores only the private ticket access token in the device's secure storage. QueueCare sends the visitor name and selected service to the API when a patient checks in. Do not enter medical details. The API stores only a hash of the ticket token.

The current release uses one configured clinic and a fixed service list. Clinic selection, appointment booking, and push notifications are not configured.

## Create an Android release

The `production` profile builds a Google Play app bundle. The `installable` profile builds a signed APK for direct installation. Sign in to an Expo account with EAS CLI, then run one of:

```powershell
npx eas-cli login
npm run build:android
```

For a directly installable APK, run `npm run build:android:apk`. Expo will ask to link this app to an Expo project and create Android signing credentials during the first build. Store publication is a separate step.
