# Sailing AI - A Lagoon 440 Sailing Guardian Application   

A comprehensive AI cloud-based mobile application designed for Lagoon 440 catamaran sailing, providing sail configuration recommendations, navigation tracking, route management with real-time wind forecasts, weather monitoring, storm avoidance, and multi-user support.

## 🚀 New Features

### Weather Monitoring & Alerts
- **Configurable Monitoring**: Check weather every X hours, forecast ahead X days
- **Storm Detection**: Automatic detection of storm systems (>40 kts)
- **Squall Alerts**: Identify sudden wind shifts and gusts
- **High Wind/Wave Warnings**: Customizable thresholds
- **Daytime Arrival Planning**: Ensures arrival during daylight hours (6 AM - 6 PM)
- **Route Weather Analysis**: Checks weather at waypoints and intermediate points
- **Push, SMS & WhatsApp Notifications**: Critical alerts via push notifications, SMS and WhatsApp
- **Weather History**: Track and compare forecast accuracy vs actual conditions

### Cloud Backend & User Accounts
- **Azure-Hosted API**: Scalable cloud infrastructure
- **User Authentication**: Secure login system with JWT tokens
- **Password Reset by Email**: *Forgot password?* emails a single-use link (and a code for the phone apps); the new password signs you in at once. Passkeys keep working (see `docs/PASSKEYS.md`)
- **Multi-User Support**: Each user has their own routes and settings
- **Route Sync**: Routes saved to cloud, accessible from any device
- **Profile Management**: Customize notification preferences and monitoring settings

### Notifications
- **Push Notifications**: Real-time alerts via Expo notifications
- **SMS & WhatsApp Alerts**: Critical weather alerts by SMS and/or WhatsApp through [Zernio](https://zernio.com); WhatsApp can also go through Meta's WhatsApp Cloud API as the primary channel, with Zernio as the backup (WhatsApp uses an approved message template)
- **Configurable**: Each user picks push, SMS and/or WhatsApp; phone number and test messages in Weather Monitor
- **Smart Routing**: Only sends critical alerts via SMS/WhatsApp to save costs

## Features

### Sailing Tab
- **GPS Integration**: Automatic GPS coordinate tracking
- **Wind Data**:
  - Manual wind speed and true wind angle input
  - Integration with Windy.com API for real-time wind forecasts
  - Wave height information
  - Wind gust data
- **Sail Configuration Recommendations**:
  - Main Sail
  - Jib
  - Asymmetrical Spinnaker
  - Spinnaker
  - Code Zero
  - Storm Jib
- **Speed Calculations**: Based on Lagoon 440 polar diagrams
- **Sailing Modes**: Choose between Speed or Comfort sailing
- **Tide/Current Input**: Enter tide speed and direction for accurate course planning
- **Navigation Recommendations**: Real-time guidance to next waypoint including:
  - Distance to waypoint
  - Bearing and recommended heading
  - Estimated time of arrival
  - Sail configuration changes

### Route Tab
- **Waypoint Management**:
  - Add waypoints manually with latitude/longitude
  - Edit existing waypoints
  - Delete waypoints
  - Reorder waypoints (move up/down)
- **GPX File Support**:
  - Import routes from GPX files
  - Export routes to GPX format
- **Route Activation**: Activate routes for navigation tracking
- **Waypoint Tracking**: Automatic detection of waypoint arrival

### Polar Diagram Tab
- **Comprehensive Lagoon 440 Polar Data**:
  - 6 sail configurations (Main+Jib, Main+Genoa, Main+Spinnaker, Asymmetrical, Code Zero, Storm)
  - 8+ wind speed curves per configuration
  - Full TWA range (40-180 degrees)
  - VMG (Velocity Made Good) calculations
- **Performance Tracking**:
  - Real-time target speed vs actual speed
  - Performance percentage display
  - Optimal angle recommendations
- **Boat Specifications**:
  - Complete technical details
  - Sail area information
  - Displacement and dimensions
- **Multiple Formats**:
  - Tabular view of polar data
  - JSON and CSV export
  - Import custom polar diagrams
- **Cloud Storage**:
  - Save custom polars to user account
  - Browse public polar diagrams
  - Clone and customize existing polars

## Installation

### Prerequisites
- Node.js 22 LTS (22.13 or newer) or Node 24 (24.3 or newer), and npm. Expo SDK 58 (React Native 0.88) requires these versions; the project standardizes on 22.
- MongoDB — only needed to run the backend against a real database (local `mongod`, MongoDB Atlas or Azure Cosmos DB)
- A modern browser for the **Web app (default)**
- Optional, native only: Expo Go on a phone, Xcode + iOS Simulator (Mac), or Android Studio + Android Emulator

No global Expo CLI install is needed — the scripts use the project's local `expo` via `npx`.

### Setup Steps

1. **Clone the repository**:
```bash
git clone https://github.com/GotCode/Sailing_AI.git
```

```bash
cd Sailing_AI
```

2. **Install, build and test (frontend + backend) in one command**:
```bash
npm run ci
```
This runs `npm run setup` (installs frontend and backend dependencies), `npm run test:gpx`, the front-end tests (`npm test`), `npm run build:backend` and `npm run test:backend`. The backend tests do not need a running MongoDB (the acceptance tests download an in-memory MongoDB on first run, or use `MONGODB_URI_TEST`). Acceptance tests for the key features are described in [docs/ACCEPTANCE_TESTS.md](docs/ACCEPTANCE_TESTS.md).

   To run the steps individually instead:
```bash
npm run setup
```

   To install without the internet later (on a boat, behind a firewall), run `npm run setup:pack` once while online: it saves every package for both projects in `setup/` (about 260 MB, not kept in git), and `npm run setup` then installs from there. Releases from 2.7.0 carry the pack as a download (`sailing-ai-<version>-setup-pack.zip`). See `setup/README.md`.

```bash
npm run build:backend
```

```bash
npm run test:backend
```

3. **Configure the backend**:
```bash
cp backend/.env.example backend/.env
```
   Edit `backend/.env` and set at least `MONGODB_URI` and `JWT_SECRET` (use a long random value). The `ZERNIO_*` (and optional `META_WHATSAPP_*`) settings are only needed for SMS/WhatsApp alerts. See [DEPLOYMENT.md](DEPLOYMENT.md#part-1-backend-server) for all variables.

4. **Start the backend** (terminal 1):
```bash
cd backend && npm run dev
```
   Check it at http://localhost:3000/api/health.

5. **Start the Web app — default** (terminal 2, repo root):
```bash
npm run web
```
   Expo starts in web mode and opens your browser (normally http://localhost:8081). The app uses `http://localhost:3000/api` by default; set `EXPO_PUBLIC_API_URL` to point elsewhere (see [DEPLOYMENT.md](DEPLOYMENT.md#21-shared-configuration-all-platforms)).

6. **Configure Windy.com (optional but recommended)**:
   - Get a free API key at https://api.windy.com/keys
   - In the app, open the **Settings** tab, enter the key and validate it. The key is saved on the device; no code changes are needed.

7. **(Optional) Run on iOS or Android**:
```bash
npm run ios
```

```bash
npm run android
```
   Or run `npm start` and scan the QR code with Expo Go. On the Android Emulator set `EXPO_PUBLIC_API_URL=http://10.0.2.2:3000/api`; on a physical phone use your computer's LAN IP. Push notifications are only available on iOS/Android.

For production deployment of the backend and the Web, iOS and Android apps, see [DEPLOYMENT.md](DEPLOYMENT.md).

## Usage

### Getting Started with Sailing

1. **Open the Sailing Tab**
2. **Enable Location**: Grant location permissions when prompted
3. **Update Location**: Tap "Update Location" to get current GPS coordinates
4. **Enter Sailing Data**:
   - Wind speed (in knots)
   - True wind angle (0-360 degrees)
   - Boat heading and speed (auto-filled from GPS if available)
5. **Optional - Get Wind Forecast**:
   - Tap "Get Wind Forecast from Windy.com"
   - View wind speed, direction, gusts, and wave height
6. **Optional - Enter Tide Data**:
   - Input tide/current speed and direction
7. **Select Sailing Mode**:
   - Toggle between Comfort and Speed mode
8. **View Recommendations**:
   - See recommended sail configuration
   - View expected speed based on conditions

### Creating and Using Routes

1. **Open the Route Tab**
2. **Create a Route**:
   - Enter a route name
   - Add waypoints manually by tapping "+ Add Waypoint"
   - Or import from a GPX file using "Import GPX"
3. **Manage Waypoints**:
   - Edit: Tap the ✎ icon
   - Delete: Tap the ✕ icon
   - Reorder: Use ↑ and ↓ buttons
4. **Activate Route**:
   - Tap "Activate Route for Navigation"
5. **Navigate**:
   - Switch to Sailing tab
   - View navigation recommendations to next waypoint
   - App automatically tracks waypoint arrivals

### Importing/Exporting GPX Files

**Import GPX**:
1. Tap "Import GPX" in Route tab
2. Select a GPX file from your device
3. Waypoints will be loaded automatically

**Export GPX**:
1. Create or load a route with waypoints
2. Tap "Export GPX"
3. File will be saved to your device's documents directory
4. Share the file using your device's file manager

## Technical Details

### Sail Configuration Logic

The app uses Lagoon 440 polar diagram data to recommend sail configurations based on:
- Wind speed and angle
- Sailing mode (speed vs comfort)
- Sea conditions

**Configuration Rules**:
- **Storm Conditions (>35 kts)**: Deep reefed main + storm jib
- **Heavy Wind (25-35 kts)**: Reefed main + reefed jib
- **Moderate Wind (15-25 kts)**: Full main + jib, asymmetrical/spinnaker downwind
- **Light Wind (8-15 kts)**: Full main + jib, or asymmetrical downwind
- **Very Light Wind (<8 kts)**: Code Zero

### Speed Calculations

Speed estimates are based on:
1. Lagoon 440 polar diagram interpolation
2. Sail configuration adjustments
3. Sailing mode multipliers
4. Tide/current calculations (when provided)

### Navigation Tracking

The app tracks:
- Distance traveled
- Average speed
- Waypoint arrivals (within 0.1 nautical miles)
- Course to next waypoint
- ETA based on current conditions

## Project Structure

```
lagoon440-sailing-app/
├── App.tsx                          # Main app entry point with 3 tabs
├── src/
│   ├── screens/
│   │   ├── SailingScreen.tsx       # Main sailing screen
│   │   ├── RouteScreen.tsx         # Route management screen
│   │   └── PolarScreen.tsx         # Polar diagram viewer/editor
│   ├── components/
│   │   ├── ErrorPanel.tsx          # Error message display
│   │   ├── SailConfigDisplay.tsx   # Sail configuration display
│   │   └── PolarChart.tsx          # Polar diagram visualization
│   ├── services/
│   │   ├── windyService.ts         # Windy.com API integration
│   │   ├── navigationService.ts    # Navigation tracking logic
│   │   └── weatherMonitoringService.ts # Weather monitoring
│   ├── utils/
│   │   ├── sailingCalculations.ts  # Sailing math and recommendations
│   │   ├── gpxHandler.ts           # GPX file parsing and generation
│   │   └── polarImportExport.ts    # Polar diagram import/export
│   ├── types/
│   │   ├── sailing.ts              # TypeScript type definitions
│   │   └── polar.ts                # Polar diagram types
│   ├── data/
│   │   └── lagoon440Polar.ts       # Complete Lagoon 440 polar data
│   └── config/
│       └── api.ts                  # Backend API configuration
├── backend/
│   ├── src/
│   │   ├── server.ts               # Express server
│   │   ├── models/
│   │   │   ├── User.ts
│   │   │   ├── Route.ts
│   │   │   ├── WeatherHistory.ts
│   │   │   └── PolarDiagram.ts     # Polar storage model
│   │   ├── routes/
│   │   │   ├── auth.ts
│   │   │   ├── routes.ts
│   │   │   ├── weather.ts
│   │   │   ├── notifications.ts
│   │   │   └── polars.ts           # Polar API endpoints
│   │   └── middleware/
│   │       └── auth.ts
│   └── package.json
├── DEPLOYMENT.md                    # Deployment guide (backend + Web/iOS/Android)
├── POLAR_GUIDE.md                   # Polar diagram documentation
└── README.md
```

## Dependencies

- **React Native & Expo**: Mobile app framework
- **expo-location**: GPS and location services
- **expo-sensors**: Device sensors (compass, accelerometer)
- **expo-document-picker**: File selection
- **expo-file-system**: File I/O operations
- **@react-navigation**: Tab navigation
- **axios**: HTTP requests for Windy.com API
- **fast-xml-parser**: GPX file parsing and generation (pure JS, works on Web, iOS and Android)

## API Configuration

### Windy.com API

The app integrates with Windy.com for weather forecasts. To configure:

1. Get API key from https://api.windy.com/api-key
2. Edit `src/services/windyService.ts`:
```typescript
export function getWindyService(apiKey?: string): WindyService {
  if (!windyServiceInstance || apiKey) {
    windyServiceInstance = new WindyService({
      apiKey: apiKey || 'YOUR_API_KEY_HERE', // Replace with your key
    });
  }
  return windyServiceInstance;
}
```

**Note**: Without a valid API key, the app will show an error message when attempting to fetch wind forecasts, but all other features will work normally.

## Troubleshooting

### Location Not Working
- Ensure location permissions are granted in device settings
- Check that location services are enabled on your device
- Try restarting the app

### GPX Import Fails
- Ensure the file is valid GPX format (XML)
- Check that the file contains waypoint, route, or track data
- Try a different GPX file

### Wind Forecast Errors
- Verify your Windy.com API key is configured correctly
- Check internet connection
- Ensure GPS coordinates are valid (not 0, 0)

### App Won't Start
- Clear Expo cache: `npx expo start --web -c`
- Reinstall dependencies (frontend + backend): `rm -rf node_modules backend/node_modules && npm run setup`
- Align Expo package versions with the installed SDK: `npx expo install --check`

### Backend Won't Start
- Check `backend/.env` exists and `MONGODB_URI` points to a running MongoDB
- Confirm the health check responds: `curl http://localhost:3000/api/health`

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system diagram, components, dependent services and technology
- [docs/INSTALLATION.md](docs/INSTALLATION.md) — server deployment (Docker Compose / HTTPS), installers, front-end builds
- [docs/GOOGLE_MAPS_SETUP.md](docs/GOOGLE_MAPS_SETUP.md) — Google Maps keys (default map)
- [docs/PASSKEYS.md](docs/PASSKEYS.md) — passkey sign-in setup
- [docs/ACCEPTANCE_TESTS.md](docs/ACCEPTANCE_TESTS.md) — acceptance test catalogue
- [docs/FEATURE_GAP_REVIEW.md](docs/FEATURE_GAP_REVIEW.md) — README feature review and gap status
- [docs/TRACK.md](docs/TRACK.md) — implementation progress: releases, pull requests, branches, open work
- [DEPLOYMENT.md](DEPLOYMENT.md) — full deployment guide (backend, Web, iOS, Android)

## Future Enhancements

Potential features for future versions:
- Weather routing optimization
- Anchor alarm
- Logbook functionality
- Bluetooth integration with marine instruments
- AIS vessel tracking
- Offline maps and weather data
- Multi-day route planning
- Crew management features

## License

This application is provided as-is for personal use. Ensure compliance with marine safety regulations and always use proper navigation equipment when sailing.

## Disclaimer

This application is intended as a supplementary navigation aid. Always use proper marine navigation equipment, charts, and safety procedures when sailing. The sail recommendations are based on general Lagoon 440 performance data and should be adjusted based on actual boat condition, crew experience, and sea state.

## Support

For issues or questions:
1. Check the Troubleshooting section above
2. Review Expo documentation: https://docs.expo.dev
3. Consult React Native documentation: https://reactnative.dev

## Credits

- Lagoon 440 polar diagram data: Based on a published performance specifications
- Wind data: Powered by Windy.com API
- Built with React Native and Expo
