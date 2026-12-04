# CycloneSafe – Cyclone Disaster Safety and Emergency Platform

CycloneSafe is an India-focused disaster preparedness and emergency coordination project. It includes a responsive web application and a native Android application, with Supabase-backed account and safety data.

## 2. Project Overview and Objectives

CycloneSafe brings practical emergency information and personal safety tools together in one place. It is designed to help people prepare for severe weather and other local emergencies by making key tools—such as live location, nearby emergency services, safety guidance, and family contacts—easier to access.

Project objectives:

- Provide a clear, accessible dashboard for emergency preparedness.
- Support location-aware discovery of emergency places and weather conditions.
- Let signed-in users manage family safety information, share community disaster reports, and record SOS alerts.
- Present emergency helplines and disaster safety guidance relevant to India.
- Make the web experience usable across mobile, tablet, and desktop screens.

Weather information is for situational awareness and does not replace official alerts from authorities such as IMD or NDMA.

## 3. Main Features

- **Account access:** Supabase email verification and passwordless email OTP sign-in, with Google sign-in available when configured.
- **Phone-based family linking:** Registration requires a valid phone number; signed-in users can add or update it in Settings. Local Indian and international formats are normalized before storage and matching.
- **Live location:** GPS location status and location-aware tools, subject to browser or device permission.
- **Emergency map:** Google Maps JavaScript API with browser GPS controls. Nearby hospitals, clinics, emergency/cyclone shelters, police/fire stations, and disaster relief centres are searched through Google Places API (New); no sample or generated locations are added.
- **Directions:** Driving routes are requested from OSRM and drawn on the map.
- **Weather:** Current conditions and hourly and seven-day forecasts from Open-Meteo for the available GPS location.
- **SOS alerts:** Confirm alerts with a cancelable five-second countdown, retry GPS at lower accuracy, fall back to a timestamped last-known location or continue without location, and record alerts in Supabase before attempting Firebase push notifications. Accepted family devices retain their existing notifications; opted-in nearby users can receive privacy-safe community notifications. Authenticated users can view active community alerts, offer or withdraw help, and see responses to their own alerts in real time. Users can prepare manual SMS/WhatsApp shares for selected private emergency contacts; they must review and send each message. A separate Call 112 link opens the device dialer.
- **Disaster reporting:** Submit geotagged incident reports with descriptions and optional photo uploads.
- **Family safety:** Maintain family member information and emergency contacts.
- **Safety information:** View disaster preparedness guidance and Indian emergency service contact information.
- **User settings:** Configure supported emergency-region and alert/location preferences.
- **Localization:** Six supported languages, listed in Section 12.
- **Native Android client:** Android activities provide corresponding sign-in, map, weather, SOS, reporting, family safety, guidelines, and emergency services screens.
- **Health endpoint:** The Express server responds at `/api/health`.

## 4. Technologies and Frameworks

### Web application

- React and TypeScript
- Vite for development and production builds
- Tailwind CSS for styling
- Express and Node.js for the local web server and health endpoint
- Supabase Auth, PostgreSQL, Row Level Security (RLS), and Storage
- Firebase Web Messaging and server-only Firebase Admin SDK for family and nearby community SOS push notifications
- Google Maps JavaScript API via `@vis.gl/react-google-maps`
- Google Places API (New) for nearby emergency-place searches
- OSRM routing service for driving directions
- Open-Meteo weather data
- i18next and react-i18next for localization
- Lucide React for interface icons

### Android application

- Java and Android XML layouts
- Android Gradle Plugin and Gradle
- AndroidX and Material Components
- Google Maps, Places, and location services
- OkHttp and Gson for network and JSON operations

## 5. Project Folder Structure

```text
Cyclone/
├── android/                     # Native Android application
│   ├── app/src/main/java/       # Application, data, model, and UI code
│   ├── app/src/main/res/        # Layouts, drawables, values, and XML resources
│   ├── app/build.gradle         # Android module configuration
│   └── local.properties.example # Android SDK and integration config template
├── api/
│   ├── health.ts                # Health endpoint source
│   ├── sos.ts                   # Vercel SOS dispatch endpoint
│   └── community-sos.ts         # Vercel community SOS endpoint
├── public/assets/               # Static web assets
├── src/
│   ├── components/              # Web screens and reusable UI components
│   ├── i18n/locales/            # English, Hindi, Kannada, Malayalam, Tamil, Telugu
│   ├── lib/                     # Supabase, location, weather, and storage helpers
│   ├── App.tsx                  # Web application and dashboard
│   ├── index.css                # Global styles
│   └── main.tsx                 # Web application entry point
├── supabase/
│   ├── migrations/              # Incremental Supabase database migrations
│   └── schema.sql               # Database, RLS, and Storage setup
├── .env.example                 # Web environment configuration template
├── package.json                 # Web scripts and dependencies
├── server.ts                    # Express server with Vite development middleware
├── server/
│   ├── sos.ts                   # Shared authenticated SOS handler
│   ├── communitySos.ts          # Community feed, preferences, and helper actions
│   ├── communitySosPush.ts      # Nearby FCM dispatch with deduplication
│   └── communitySosUtils.ts     # Location matching and privacy-safe details
└── vite.config.ts               # Vite and web build configuration
```

## 6. Prerequisites and Software Requirements

### Web application

- Node.js compatible with Vite 8 (Node.js 20.19+ or 22.12+)
- npm
- Git
- Internet access for Supabase, Google Maps/Places, and Open-Meteo integrations
- A Supabase project and Google Maps JavaScript API key for the live map

### Android application

- Android Studio
- JDK 17
- Android SDK 34
- An Android device or emulator; location and Google Maps features require the relevant device services and configuration

## 7. Installation

1. Clone the repository and enter its root directory:

   ```sh
   git clone https://github.com/anunaik184-afk/Cyclone.git
   cd Cyclone
   ```

2. Install the web dependencies:

   ```sh
   npm install
   ```

3. Create a local environment file from the supplied template:

   ```sh
   cp .env.example .env
   ```

   In Windows PowerShell, use:

   ```powershell
   Copy-Item .env.example .env
   ```

4. Configure the local environment variables as described in Section 8.
5. Configure the Supabase backend as described in Section 11.
6. Start the web application as described in Section 9.

The `.env` file is ignored by Git. Keep credentials and key values out of source control and out of shared screenshots or presentations.

## 8. Environment Variables

The web application reads the following variables. Replace the generic placeholders in `.env` with values from your own provider accounts; do not put real values in the README or commit them.

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | URL of the Supabase project used by the web client. |
| `VITE_SUPABASE_ANON_KEY` | Supabase publishable/anonymous client key. Never use a service-role or secret key in the browser. |
| `VITE_GOOGLE_MAPS_API_KEY` | Browser-restricted Google Maps JavaScript API key used to load the web map. |
| `VITE_FIREBASE_API_KEY` | Public Firebase web-app configuration. Restrict its use to the Firebase project and approved web domains. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase web-app auth domain. |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID used by the web client. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase Cloud Messaging sender ID. |
| `VITE_FIREBASE_APP_ID` | Firebase web-app ID. |
| `VITE_FIREBASE_VAPID_KEY` | Public Web Push certificate key generated in Firebase Console. |
| `APP_URL` | Public app URL used to make notification deep links absolute. |
| `SUPABASE_URL` | Server-side Supabase project URL. |
| `SUPABASE_ANON_KEY` | Server-side Supabase publishable/anonymous key used to verify user access tokens. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service-role key used by protected SOS and community endpoints. Never expose it to the browser or commit it. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Server-only Firebase Admin service-account JSON. Never prefix it with `VITE_`, expose it to the browser, or commit a real value. |
| `COMMUNITY_SOS_RADIUS_KM` | Server-only nearby push-matching radius. Defaults to 5 km and is capped at 50 km. |
| `COMMUNITY_SOS_LOCATION_MAX_AGE_MINUTES` | Maximum age for a user's consented location to qualify for nearby notifications. Defaults to 30 minutes. |
| `COMMUNITY_SOS_ALERT_RETENTION_HOURS` | How long active community alerts remain in the active feed and accept helper responses. Defaults to 24 hours; old records remain in the reporter's SOS history. |

Set web Firebase configuration in the local `.env` and Vercel build environment. Set `FIREBASE_SERVICE_ACCOUNT_JSON` and the Supabase server variables only in the local server environment and Vercel server environment. The Firebase web-app config and VAPID key are public client configuration; the Admin service account and Supabase service-role key are secrets. The web client sends the current Supabase access token; the server verifies it before registering devices or creating alerts.

The browser calls `/api/sos` and `/api/community-sos` on the same origin as the app. Locally, `npm run dev` serves these through Express; on Vercel, `api/sos.ts` and `api/community-sos.ts` expose the handlers. Same-origin requests do not require CORS configuration. SOS recording never calls Twilio, opens the dialer, or automatically sends SMS/WhatsApp messages. The separate `tel:112` action only opens the device dialer. Firebase push runs only after a successful database write; missing Firebase configuration or a failed push does not undo the recorded alert. The database enforces a one-minute per-user alert cooldown to guard against accidental repeat submissions.

### Firebase Cloud Messaging setup

1. Create a Firebase project and register a Web App. Enable Firebase Cloud Messaging and generate a Web Push certificate key pair in **Project settings → Cloud Messaging**.
2. Set the six `VITE_FIREBASE_*` variables above from the Firebase Web App configuration and copy the VAPID public key into `VITE_FIREBASE_VAPID_KEY`. These values are public Firebase client configuration, not Admin credentials.
3. Create a Firebase service account with permission to send FCM messages. Store the downloaded JSON as the server-only `FIREBASE_SERVICE_ACCOUNT_JSON` variable in `.env` and Vercel. Do not commit the JSON file or put it in a `VITE_` variable. The server accepts standard service-account JSON and converts escaped newlines in `private_key`.
4. Apply `supabase/migrations/20261203150000_firebase_push_notifications.sql`, `supabase/migrations/20261203160000_service_role_profile_select.sql`, and `supabase/migrations/20261204180000_community_sos_alerts.sql` to the Supabase project, in that order. The profile migration grants `SELECT` on `profiles` only to `service_role` for trusted backend display-name lookups; it does not change RLS policies. The community migration adds the private location/preferences table, sanitized community SOS projection, owner/helper response policies, status/count triggers, and Realtime publication entries. It also adds a separate community device preference and channel-aware push delivery deduplication. No migration is applied automatically.
5. Test using separate authenticated accounts. Accepted family links continue to receive family SOS pushes. For nearby community pushes, each recipient must enable community notifications and grant browser notification and location permissions. Web Push requires HTTPS in production; localhost is suitable for local testing. If permission is denied, the recipient must change it in browser settings.

SOS push attempts are recorded once per alert/device pair. A Firebase accepted response means the provider accepted the request; it does not prove that the browser displayed it or that a user saw it. The browser never receives FCM tokens from SOS responses. Background notification handling is provided by `public/firebase-messaging-sw.js`; foreground messages are shown in the app.

The web app uses Firebase modular packages `@firebase/app` and `@firebase/messaging`; the service worker uses the matching Firebase compat SDK and `onBackgroundMessage`. Browser registration errors identify whether service-worker registration or push subscription failed and retain the provider's error. A push-service rejection alone does not establish that the VAPID key is wrong; verify the deployed worker activation, HTTPS, browser push-service availability, Firebase web configuration, and VAPID/project pairing in the browser's developer console.

### Community SOS alerts

The **Community SOS Alerts** page provides an authenticated alert list and protected details with a map and directions. Its API reads a minimal `community_sos_alerts` projection; it never broadens direct read access to `sos_alerts`, which retains exact coordinates under its existing owner-only RLS. Exact coordinates are returned through the authenticated API only to the reporter or a currently opted-in user with a fresh location within the configured radius. A reporter may explicitly opt in to sharing the free-text emergency description with authenticated users. The server redacts common phone, email, and coordinate patterns; users should not enter exact addresses or contact information. Display names only are returned. Helpers can offer or withdraw help; only the reporter can see responder names and resolve or cancel an alert.

Nearby notification consent is independent from existing family push consent. Enabling it requests browser location and notification permission, registers the browser token, and stores the location in a server-only table. Locations older than `COMMUNITY_SOS_LOCATION_MAX_AGE_MINUTES` are ignored; users can manually refresh or disable the setting. Users can review registered device names, community opt-in status, and last-active time without exposing FCM tokens. The default 5 km radius is configurable with `COMMUNITY_SOS_RADIUS_KM` (maximum 50 km). Targeted push data contains the SOS ID, sender ID, coordinates, emergency type, timestamp, and an in-app alert link; it is sent only to fresh, opted-in recipients in range. The notification click opens the corresponding authenticated community SOS details. Exact coordinates are returned by the details API only to the reporter or a currently opted-in user whose saved location is within the configured radius; the details page includes a map and Google Maps directions when the Maps key is configured. Private contact details are not included. A per-device delivery record prevents duplicate notifications through family and nearby paths. Expired FCM tokens are disabled for both community and family push. Active alerts stop appearing and accepting responses after `COMMUNITY_SOS_ALERT_RETENTION_HOURS`; their canonical SOS records are preserved.

The migration [`supabase/migrations/20261204180000_community_sos_alerts.sql`](./supabase/migrations/20261204180000_community_sos_alerts.sql) is not applied automatically. Run it manually in the Supabase SQL Editor only after the existing Firebase push and service-role profile migrations. Configure `APP_URL`, `COMMUNITY_SOS_RADIUS_KM`, `COMMUNITY_SOS_LOCATION_MAX_AGE_MINUTES`, and `COMMUNITY_SOS_ALERT_RETENTION_HOURS` in the local server and Vercel server environments. Firebase Admin and Supabase service-role credentials remain server-only; do not put them in any `VITE_` variable.

The **Share SOS with Emergency Contacts** controls use the private emergency contacts saved by the signed-in user, independently of accepted family account links. SMS and WhatsApp links open user-controlled composers; the user must review and send. Multi-recipient SMS depends on device support. WhatsApp opens the contact picker for multiple selected recipients. Opening a composer is not delivery confirmation. Emergency helpline 112 is excluded from manual SMS sharing.

For deployments that need an explicit production authentication callback URL, the application also recognizes `VITE_PUBLIC_SITE_URL`. Set it through the deployment environment when needed and add the corresponding URL to the Supabase Auth redirect allowlist.

The supplied `.env.example` contains placeholders only. Do not publish the contents of your local `.env` file. The web map uses Google Maps and Google Places API (New); nearby results are searched around the current GPS location and browser location works through the device's geolocation permission. Places that are not returned by the API are not substituted with sample data.

## 9. Run the Project Locally

From the repository root, run:

```sh
npm run dev
```

The Express server starts the Vite development middleware and serves the application at `http://localhost:3000` by default. Set `PORT` in the process environment to use a different port. The health endpoint is available at `/api/health`.

To run the TypeScript check:

```sh
npm run lint
```

To run all mocked unit tests:

```sh
npm test
```

### Optional: Android client setup

1. Open the `android/` directory in Android Studio.
2. Copy `android/local.properties.example` to `android/local.properties`.
3. Set `sdk.dir`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `MAPS_API_KEY` in that local file, using your own SDK path and provider configuration.
4. Configure Supabase Auth and Google Maps/Places for the native Android client as needed, then select an emulator or device and run the app from Android Studio.

Do not put a Supabase service-role key in the Android application. Client applications should use only the appropriate publishable/anonymous key and rely on the configured RLS policies.

## 10. Build the Project

Build the web application for production with:

```sh
npm run build
```

Vite writes the production web assets to `dist/`. To serve the built web assets using Vite's preview server:

```sh
npm run preview
```

The Android client can be built from Android Studio using the project's Gradle configuration.

## 11. Supabase Backend Configuration

1. Create or select a Supabase project.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the local `.env` file. Use the project's publishable/anonymous key only; never use a service-role key in a client app.
3. For a new project, run [`supabase/schema.sql`](./supabase/schema.sql), then apply [`supabase/migrations/20261202230000_family_direct_consent_realtime.sql`](./supabase/migrations/20261202230000_family_direct_consent_realtime.sql), [`supabase/migrations/20261203000000_family_phone_normalization.sql`](./supabase/migrations/20261203000000_family_phone_normalization.sql), [`supabase/migrations/20261203150000_firebase_push_notifications.sql`](./supabase/migrations/20261203150000_firebase_push_notifications.sql), [`supabase/migrations/20261203160000_service_role_profile_select.sql`](./supabase/migrations/20261203160000_service_role_profile_select.sql), and [`supabase/migrations/20261203170000_community_disaster_reports.sql`](./supabase/migrations/20261203170000_community_disaster_reports.sql) in the Supabase SQL Editor. For existing projects, apply only migrations not already installed, respecting the family migration order. The community report migration shares report reads and linked photos with authenticated users, exposes only reporter display names through a restricted RPC, and adds disaster reports to Realtime; it preserves owner-scoped report writes.
4. Family status sharing is limited to authenticated users who accept an in-app link request. Each accepted account pair shares status directly; accepting a request never merges or moves existing family-group members. Pending requests do not grant access. Status changes use Supabase database writes and Realtime only; this feature sends no SMS, email, OTP, or phone text notifications. Existing manually saved family contacts remain private to their owner and are not account links.
5. In Supabase Authentication, configure the sign-in methods already used by the application. This family status feature does not introduce another OTP or notification flow.
6. If Google sign-in is desired, enable and configure the Google provider in Supabase Authentication. Register the local and deployed callback URLs in the Supabase redirect allowlist and the Google OAuth configuration.
7. Enable the Google Maps JavaScript API and Places API (New), configure billing and allowed website origins, and supply a browser-restricted key as `VITE_GOOGLE_MAPS_API_KEY`. The separate native Android client continues to use its Android Maps/Places configuration.

The updated schema also creates service-role-only SOS delivery and rate-limit tables, plus a database trigger that atomically enforces one alert per user per minute across insert paths. The SOS endpoint is served locally by Express at `/api/sos` and on Vercel as the `api/sos.ts` function.

The SOS endpoint records the alert before attempting push notifications. It targets enabled devices belonging only to accepted linked family accounts, excluding the sender, and stores per-device delivery results with duplicate protection. It does not call Twilio, send SMS automatically, or place calls to saved contacts. Manual SMS/WhatsApp sharing is separate and user-controlled. The separate Call 112 button uses `tel:112` to open the device dialer; opening the dialer does not mean a call was completed. When both GPS attempts fail, the saved last-known location is marked with its timestamp, or the alert is recorded with location unavailable.

The schema includes `profiles`, `family_members`, `emergency_contacts`, `sos_alerts`, legacy `sos_notification_deliveries`, service-role-only `sos_push_notification_deliveries`, owner-scoped `push_devices`, `sos_alert_rate_limits`, `disaster_reports`, and `user_settings`. Disaster report photos remain in the private `disaster-reports` bucket under user-scoped paths; authenticated users can read photos linked to community reports, while uploads and modifications remain owner-scoped.

## 12. Supported Languages

CycloneSafe supports:

- English
- Hindi
- Kannada
- Malayalam
- Tamil
- Telugu

## Additional Notes for Demonstrations

- GPS, Google Maps and Places API results, Supabase authentication, and photo storage depend on permissions, provider configuration, network access, and valid project credentials.
- Forecasts are informational and should not be presented as official disaster warnings.
- Never include actual passwords, publishable keys, OAuth secrets, or other credentials in a public presentation or repository.
