# CycloneSafe – Cyclone Disaster Safety and Emergency Platform

CycloneSafe is an India-focused disaster preparedness and emergency coordination project. It includes a responsive web application and a native Android application, with Supabase-backed account and safety data.

## 2. Project Overview and Objectives

CycloneSafe brings practical emergency information and personal safety tools together in one place. It is designed to help people prepare for severe weather and other local emergencies by making key tools—such as live location, nearby emergency services, safety guidance, and family contacts—easier to access.

Project objectives:

- Provide a clear, accessible dashboard for emergency preparedness.
- Support location-aware discovery of emergency places and weather conditions.
- Let signed-in users manage family safety information, submit disaster reports, and record SOS alerts.
- Present emergency helplines and disaster safety guidance relevant to India.
- Make the web experience usable across mobile, tablet, and desktop screens.

Weather information is for situational awareness and does not replace official alerts from authorities such as IMD or NDMA.

## 3. Main Features

- **Account access:** Supabase email verification and passwordless email OTP sign-in, with Google sign-in available when configured.
- **Live location:** GPS location status and location-aware tools, subject to browser or device permission.
- **Emergency map:** Google Maps JavaScript API with browser GPS controls. Nearby hospitals, clinics, emergency/cyclone shelters, police/fire stations, and disaster relief centres are searched through Google Places API (New); no sample or generated locations are added.
- **Directions:** Driving routes are requested from OSRM and drawn on the map.
- **Weather:** Current conditions and hourly and seven-day forecasts from Open-Meteo for the available GPS location.
- **SOS alerts:** Submit and review account-associated emergency alerts, including emergency details and location.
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
│   └── health.ts                # Health endpoint source
├── public/assets/               # Static web assets
├── src/
│   ├── components/              # Web screens and reusable UI components
│   ├── i18n/locales/            # English, Hindi, Kannada, Malayalam, Tamil, Telugu
│   ├── lib/                     # Supabase, location, weather, and storage helpers
│   ├── App.tsx                  # Web application and dashboard
│   ├── index.css                # Global styles
│   └── main.tsx                 # Web application entry point
├── supabase/
│   └── schema.sql               # Database, RLS, and Storage setup
├── .env.example                 # Web environment configuration template
├── package.json                 # Web scripts and dependencies
├── server.ts                    # Express server with Vite development middleware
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
| `APP_URL` | Deployment URL reference included in the example template; the web client does not read this variable. Development auth callbacks use the current browser origin. |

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
3. In the Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql). The script creates or updates the application's tables, applies authenticated-user RLS policies, configures the private `disaster-reports` Storage bucket and its policies, and reloads the PostgREST schema.
4. In Supabase Authentication, configure email verification/OTP delivery. Configure custom SMTP if required by your project so verification messages can be delivered reliably.
5. If Google sign-in is desired, enable and configure the Google provider in Supabase Authentication. Register the local and deployed callback URLs in the Supabase redirect allowlist and the Google OAuth configuration.
6. Enable the Google Maps JavaScript API and Places API (New), configure billing and allowed website origins, and supply a browser-restricted key as `VITE_GOOGLE_MAPS_API_KEY`. The separate native Android client continues to use its Android Maps/Places configuration.

The schema includes `profiles`, `family_members`, `emergency_contacts`, `sos_alerts`, `disaster_reports`, and `user_settings`. The data policies scope access to the authenticated user. Disaster report photos are stored in the private `disaster-reports` bucket under user-scoped paths.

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
