# @sailing-ai/shared

Code used by both the Sailing AI app (repository root) and the backend (`backend/`), kept in one
place so both apply the same rules:

| Module | What it does |
|--------|--------------|
| `grib` | GRIB1 / GRIB2 decoder (10 m wind, gusts, wave height) for offline weather |
| `noaaGribFilter` | NOAA NOMADS GRIB filter requests for a passage: area, hours, variables, resolution, size |
| `nwsAlerts` | NWS active alerts: which are storm or hurricane warnings, and how often to check |

Import from the package, not from its files:

```ts
import { decodeGrib, planNoaaGrib, stormAlertsFromResponses } from '@sailing-ai/shared';
```

## How each side uses it

- **App** (npm workspace of the repository root): Metro (`metro.config.js`), Jest
  (`jest.config.js`) and `tsc` (`tsconfig.json` `paths`) all use the TypeScript source in `src/`,
  so edits show up straight away with no build.
- **Backend**: depends on `file:../packages/shared` and uses the compiled `dist/`.
  `npm run build:shared` in `backend/` compiles it with the backend's TypeScript, and runs
  automatically before the backend's `build`, `typecheck`, `test` and `dev`.
- **Deploying the backend** (Docker image, Azure workflow): `node scripts/bundle-shared.js` in
  `backend/` replaces the link in `backend/node_modules` with a real copy of `dist/`, because
  those deployments ship `backend/` on its own.

The package has no dependencies. Keep it that way: it runs in the app (web, iOS, Android) and in
Node on the server.
