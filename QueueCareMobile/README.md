# QueueCare Patient

The patient app uses the same QueueCare API and PostgreSQL database as the staff website. Multiple patient devices can check in at the same time; each receives its own private ticket token, and staff changes appear when the app refreshes.

## Run locally

1. Install Node.js 22.13 or newer.
2. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the matching QueueCare API.
3. From this folder, run `npm install` and `npx expo start`.
4. Scan the QR code with Expo Go on an Android or iPhone device. Expo Go is for local development. Release build profiles are prepared, but the app has not been linked to an Expo account or submitted to an app store.

For local development, use an address reachable from the device: `http://localhost:8000/api` can work in an iOS simulator, Android emulators may need their host bridge address such as `http://10.0.2.2:8000/api`, and a physical phone needs `http://<computer-lan-address>:8000/api` on the same Wi-Fi network. The API port must be reachable from the phone. The app reads the configured clinic name, ID, and service options from `/api/config`.

## What the app stores

The app stores only the private ticket access token in the device's secure storage. QueueCare sends the visitor name and selected service to the API when a patient checks in. Do not enter medical details. The API stores only a hash of the ticket token.

The current release uses one configured clinic. Clinic selection, appointment booking, and push notifications are not configured.

The patient app reads the clinic name, clinic ID, and service choices from the API's public `/api/config` response. A new installation can be rebranded by setting `CLINIC_NAME`, `DEFAULT_CLINIC_ID`, and `AVAILABLE_SERVICES` in the backend environment.

## Create an Android release

The `production` profile builds a Google Play app bundle. The `installable` profile builds a signed APK for direct installation. Sign in to an Expo account with EAS CLI, then run one of:

```powershell
npx eas-cli login
npm run build:android
```

For a directly installable APK, run `npm run build:android:apk`. Expo will ask to link this app to an Expo project and create Android signing credentials during the first build. Store publication is a separate step.

Before a buyer releases the app, replace the sample Android package ID and iOS bundle ID in `app.json` with IDs owned by that buyer. Expo project ownership, signing credentials, and app-store accounts are not included in the source repository.
