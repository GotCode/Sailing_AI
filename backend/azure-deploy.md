# Azure Deployment Guide for Lagoon 440 Backend API

**Version:** 3.1.4 (matches `package.json`, `app.json`, `backend/package.json` and `packages/shared/package.json`) · **Last updated:** 2026-12-09 · [Change history](#change-history)

This guide covers the backend on Azure in detail. For the whole deployment in order (backend,
Web app, CI secret, seeding), or for Docker and local host instead, see **Deployment options**
in `DEPLOYMENT.md` (Option A: Azure, Option B: Docker, Option C: local host).

## Prerequisites

1. **Azure CLI**: Install from https://docs.microsoft.com/en-us/cli/azure/install-azure-cli
2. **Azure Account**: Sign up at https://azure.microsoft.com/
3. **Node.js 20 LTS+**: Installed on your local machine

## Step 1: Azure Login and Register Resource Providers

```bash
az login
```

Register the Azure resource providers this guide uses. A subscription must register each
provider once before it can create that kind of resource; otherwise commands fail with
`MissingSubscriptionRegistration`. Registering is free and safe to re-run. It needs a role that
can register providers on the subscription (Owner or Contributor).

```bash
for ns in Microsoft.DocumentDB Microsoft.Web Microsoft.Insights Microsoft.OperationalInsights; do
  az provider register --namespace "$ns" --wait
done

# Check: each line should end in "Registered"
for ns in Microsoft.DocumentDB Microsoft.Web Microsoft.Insights Microsoft.OperationalInsights; do
  echo "$ns: $(az provider show --namespace "$ns" --query registrationState -o tsv)"
done
```

| Provider | Needed for |
|----------|-----------|
| `Microsoft.DocumentDB` | Cosmos DB (MongoDB API) |
| `Microsoft.Web` | App Service (backend) and Static Web Apps (Web frontend) |
| `Microsoft.Insights`, `Microsoft.OperationalInsights` | Application Insights and alerts |

## Step 2: Create Resource Group

```bash
az group create --name lagoon440-rg --location westus2
```

> **Region:** this guide uses **West US 2 (`westus2`)** for every resource, so the API runs in the
> same region as its database. Cosmos DB is often out of capacity for new accounts in East US.
> If you already created `lagoon440-rg` in another region, keep it and don't recreate it: a resource
> group's region only says where its metadata is stored, and each command below sets its own location.

## Step 3: Create MongoDB (Azure Cosmos DB)

```bash
# Create Cosmos DB account with MongoDB API (free tier)
az cosmosdb create \
  --name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --kind MongoDB \
  --server-version 4.2 \
  --default-consistency-level Session \
  --enable-free-tier true \
  --locations regionName=westus2 failoverPriority=0 isZoneRedundant=False

# Create the app's database with shared throughput. All collections then share the free
# 1000 RU/s; collections created without it would each get their own throughput, billed
# separately (the app has 4 collections).
az cosmosdb mongodb database create \
  --account-name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --name lagoon440 \
  --throughput 1000

# Get connection string
az cosmosdb keys list \
  --name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --type connection-strings \
  --query "connectionStrings[0].connectionString" \
  --output tsv
```

> **Free tier (testing).** `--enable-free-tier true` makes the first 1000 RU/s and 25 GB free for
> the life of the account. It can only be set when the account is created, and only one account
> per subscription can have it (creation fails if another already does). An account created
> without it can't be switched: if it is still empty, delete it (`az cosmosdb delete --name
> lagoon440-cosmos --resource-group lagoon440-rg --yes`) and run the commands above again.
>
> **Add the database name to the connection string.** The string from `keys list` has no database,
> so the app would write to a database called `test` instead of the shared-throughput one. Insert
> `lagoon440` after the port when you set `MONGODB_URI`:
> `mongodb://lagoon440-cosmos:<key>@lagoon440-cosmos.mongo.cosmos.azure.com:10255/lagoon440?ssl=true&replicaSet=globaldb&...`
>
> To move off the free tier later, see **Upgrading from the free tiers**.

## Step 4: Create App Service Plan (free tier)

```bash
az appservice plan create \
  --name lagoon440-plan \
  --resource-group lagoon440-rg \
  --location westus2 \
  --sku F1 \
  --is-linux
```

> **Free tier (testing).** `F1` costs nothing but: the app unloads after about 20 idle minutes,
> so the next request takes several seconds (no Always On); it has 60 CPU minutes per day, after
> which the app is stopped until the next day; it runs on shared hardware with 1 GB memory; and a
> subscription can have only one free Linux plan per region. Fine for a handful of testers; move
> to `B1` when these get in the way (see **Upgrading from the free tiers**).

## Step 5: Create Web App

```bash
az webapp create \
  --resource-group lagoon440-rg \
  --plan lagoon440-plan \
  --name lagoon440-api \
  --runtime "NODE:22-lts"
```

## Step 6: Configure Environment Variables

```bash
az webapp config appsettings set \
  --resource-group lagoon440-rg \
  --name lagoon440-api \
  --settings \
    NODE_ENV=production \
    TRUST_PROXY=1 \
    MONGODB_URI="<your-cosmos-db-connection-string>" \
    JWT_SECRET="<generate-strong-secret>" \
    ZERNIO_API_KEY="<your-zernio-api-key>" \
    ZERNIO_SMS_FROM="<your-zernio-sms-number>" \
    ZERNIO_WHATSAPP_ACCOUNT_ID="<your-zernio-whatsapp-account-id>" \
    META_WHATSAPP_PHONE_NUMBER_ID="<your-meta-phone-number-id>" \
    META_WHATSAPP_ACCESS_TOKEN="<your-meta-system-user-token>" \
    APP_WEB_URL="https://<your-web-app-host>"
```

**Password reset by email (2.8.0)** needs the SMTP settings (`SMTP_URL` or `SMTP_*`, and
`MAIL_FROM`; see Part 1 of `DEPLOYMENT.md`). Without them the reset request answers 503 and the app
tells the user it is unavailable. `APP_WEB_URL` is the Web app's address used in the emailed link
(default: the first http(s) `WEBAUTHN_ORIGINS` entry). Optional: `PASSWORD_RESET_TTL_MINUTES`
(default 30) and `PASSWORD_RESET_RATE_LIMIT_MAX` (default 10 per IP per 15 minutes).

**SMS and WhatsApp are optional.** Leave out the `ZERNIO_*` settings to run without them; set
`ZERNIO_SMS_FROM` only for SMS or `ZERNIO_WHATSAPP_ACCOUNT_ID` only for WhatsApp. If they are set
but unusable, the app starts with that channel off and the log stream shows `SMS disabled: ...`,
`WhatsApp disabled: ...` or `SMS and WhatsApp disabled: ...` with the reason. Keep the Zernio API
key in App Settings (or Key Vault) only. Setting up Zernio, the SMS number and the
`weather_alert` WhatsApp template is described in Part 5 of `DEPLOYMENT.md`. If you upgraded from an
earlier version, remove the old `TWILIO_*` App Settings; they are no longer used.

**WhatsApp through Meta (optional, primary).** Set `META_WHATSAPP_PHONE_NUMBER_ID` and
`META_WHATSAPP_ACCESS_TOKEN` (a secret) to send WhatsApp through Meta's WhatsApp Cloud API. With
Zernio WhatsApp also set, Meta is tried first and Zernio is the backup if Meta fails. Unusable
values log `Meta WhatsApp disabled: ...` and leave Zernio in use. The Phone Number ID is under
your Meta app → WhatsApp → API Setup; the token is a System User's permanent access token (not the
24-hour temporary token). Every setting, with each provider's own term and where to find it, is in
the "Configuration reference" in Part 5 of `DEPLOYMENT.md`. See "WhatsApp through Meta
(primary channel)" in Part 5 of `DEPLOYMENT.md`.

**`JWT_SECRET` is required.** Without it, or with the example value from `.env.example` while
`NODE_ENV=production`, the app stops at startup and the log stream shows
`Cannot start server: configuration problem(s)` with the reason.

**`TRUST_PROXY=1` is required on App Service.** Requests reach the app through the App Service
front end, which appends the client's address to `X-Forwarded-For`. Without this setting Express
reports the front end's address as `req.ip`, so every user shares one login rate-limit bucket
(5 attempts per 15 minutes) and a few failed logins lock everyone out. Use a hop count, not
`true` (which the server refuses): `1` for App Service alone, plus one for each extra proxy you
put in front, such as Azure Front Door or Application Gateway. Leave it unset for local
development. The limiter also strips any `:port` the front end includes with the address.

## Step 7: Deploy Application

### Option A: Using Azure CLI (from backend directory)

```bash
cd backend
npm ci
npm run build                           # also builds packages/shared
npm prune --omit=dev
node scripts/bundle-shared.js --deploy  # puts the shared package inside backend/
az webapp up \
  --name lagoon440-api \
  --resource-group lagoon440-rg \
  --runtime "NODE:22-lts"
# Put the working copy back (bundle-shared changed package.json and package-lock.json)
git checkout -- package.json package-lock.json
npm ci
```

The backend uses the shared package `packages/shared` (`@sailing-ai/shared`, outside `backend/`).
`az webapp up` uploads `backend/` only, so `bundle-shared.js` first copies the built package into
`backend/vendor/shared` and `backend/node_modules`, and points `package.json` at it. It changes
`package.json` and `package-lock.json`, so put them back after deploying, as above.
`npm run deploy` no longer deploys: it points here.

**Upgrading an existing Web App to Node 22** (from Node 18 or 20): the runtime is a setting on
the Web App itself, so redeploying code does not change it. Switch it once, then restart:

```bash
az webapp config set \
  --resource-group lagoon440-rg \
  --name lagoon440-api \
  --linux-fx-version "NODE|22-lts"
```

Check it took effect (should print `NODE|22-lts`):

```bash
az webapp config show --resource-group lagoon440-rg --name lagoon440-api --query linuxFxVersion -o tsv
```

```bash
az webapp restart --resource-group lagoon440-rg --name lagoon440-api
```

### Option B: Using GitHub Actions

`.github/workflows/azure-deploy.yml` builds and tests the backend on every push to `main`
(docs-only changes included) and deploys it when the repository variable `AZURE_DEPLOY` is
`true` (off by default). One-time setup, after the Web App exists (Step 5):

1. Allow publish-profile authentication. New Web Apps have publish-profile (basic) authentication turned off, and the workflow can't
deploy without it: the run fails at *Deploy to Azure Web App* with `No credentials found` or a
401. Turn it on for the deployment (SCM) endpoint only:
```bash
az resource update \
  --resource-group lagoon440-rg \
  --name scm \
  --namespace Microsoft.Web \
  --resource-type basicPublishingCredentialsPolicies \
  --parent sites/lagoon440-api \
  --set properties.allow=true
```

2. Get the publish profile:
```bash
az webapp deployment list-publishing-profiles \
  --name lagoon440-api \
  --resource-group lagoon440-rg \
  --xml
```

3. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, name
   `AZURE_WEBAPP_PUBLISH_PROFILE`, value: the whole XML output from step 2.

4. Turn the deploy on: **Settings → Secrets and variables → Actions → Variables → New repository variable**, name
   `AZURE_DEPLOY`, value `true`. The deploy runs only while this variable is `true`; unset or
   `false` (the default), the workflow still builds and tests the backend and skips the deploy
   step (a notice in the run says so). Set it back to `false` to pause deployments.

5. Re-run the *Deploy to Azure* workflow from the Actions tab, or push to `main`.

The publish profile contains deployment credentials: store it only as a GitHub secret, never
commit it or share it. If it leaks, reset it in the Azure portal (Web App → *Overview → Reset
publish profile*), then save the new profile as the secret again.

## Step 8: Enable CORS

```bash
az webapp cors add \
  --resource-group lagoon440-rg \
  --name lagoon440-api \
  --allowed-origins "*"
```

For production, replace `"*"` with your specific domain.

## Step 9: Verify Deployment

```bash
# Check if app is running
curl https://lagoon440-api.azurewebsites.net/health

# View logs
az webapp log tail \
  --name lagoon440-api \
  --resource-group lagoon440-rg
```

## Optional: Set up Custom Domain

```bash
# Add custom domain
az webapp config hostname add \
  --webapp-name lagoon440-api \
  --resource-group lagoon440-rg \
  --hostname api.yourdomain.com

# Enable HTTPS
az webapp config ssl bind \
  --certificate-thumbprint <thumbprint> \
  --ssl-type SNI \
  --name lagoon440-api \
  --resource-group lagoon440-rg
```

## Monitoring and Logging

### Enable Application Insights

```bash
az monitor app-insights component create \
  --app lagoon440-insights \
  --location westus2 \
  --resource-group lagoon440-rg \
  --application-type web

# Get instrumentation key
az monitor app-insights component show \
  --app lagoon440-insights \
  --resource-group lagoon440-rg \
  --query instrumentationKey \
  --output tsv
```

### View Logs

```bash
# Stream logs
az webapp log tail --name lagoon440-api --resource-group lagoon440-rg

# Download logs
az webapp log download --name lagoon440-api --resource-group lagoon440-rg
```

## Scaling

### Scale up (vertical scaling)
```bash
az appservice plan update \
  --name lagoon440-plan \
  --resource-group lagoon440-rg \
  --sku P1V2
```

### Scale out (horizontal scaling)
```bash
az webapp scale \
  --name lagoon440-api \
  --resource-group lagoon440-rg \
  --instance-count 3
```

## Upgrading from the free tiers

The deployment starts on free tiers for testing. Upgrade when you see these signs:

| Sign | Cause | Upgrade |
|------|-------|---------|
| First request after a quiet spell takes several seconds | F1 unloads idle apps | App Service → `B1` + Always On |
| App returns 403 "site stopped" / "quota exceeded" | F1 daily 60 CPU-minute quota used up | App Service → `B1` |
| API errors with Cosmos DB `16500` / "Request rate is large" (HTTP 429) | Database needs more than 1000 RU/s | Raise Cosmos DB throughput |

**App Service: F1 → B1** (about $13/month; no redeploy, same URL and settings):
```bash
az appservice plan update --name lagoon440-plan --resource-group lagoon440-rg --sku B1
az webapp config set --name lagoon440-api --resource-group lagoon440-rg --always-on true
```
For production, use `P1V2` instead (see the scaling section). To go back to free:
`az webapp config set --name lagoon440-api --resource-group lagoon440-rg --always-on false`, then `az appservice plan update ... --sku F1`.

**Cosmos DB: above 1000 RU/s.** The free-tier discount stays on the account, so you only pay for
throughput above the first 1000 RU/s (roughly $6/month per extra 100 RU/s):
```bash
az cosmosdb mongodb database throughput update \
  --account-name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --name lagoon440 \
  --throughput 2000
```
Check current pricing with the [Azure pricing calculator](https://azure.microsoft.com/pricing/calculator/)
before upgrading.

## Cost Optimization

- **Testing**: App Service `F1` + Cosmos DB free tier (1000 RU/s shared database): ~$0/month
- **Development**: App Service `B1` (~$13/month); Cosmos DB stays free up to 1000 RU/s
- **Production**: App Service `P1V2` with autoscaling (~$75/month); Cosmos DB throughput above 1000 RU/s is billed

## Security Best Practices

1. **Never commit secrets** - Use Azure Key Vault
2. **Enable Authentication** - Azure AD B2C for user management
3. **Use HTTPS only** - Enforce SSL/TLS
4. **Regular updates** - Keep dependencies updated
5. **Monitor logs** - Set up alerts for errors

## Troubleshooting

### App not starting
```bash
az webapp log tail --name lagoon440-api --resource-group lagoon440-rg
```

### `MissingSubscriptionRegistration` ("The subscription is not registered to use namespace ...")
The subscription hasn't registered that resource provider yet. Register the namespace named in the
error, wait for it to finish, then re-run the failed command:
```bash
az provider register --namespace Microsoft.DocumentDB --wait
az provider show --namespace Microsoft.DocumentDB --query registrationState -o tsv   # Registered
```
See the provider list under the Azure login step for the namespaces this guide uses.

### Cosmos DB create fails: "DatabaseAccount ... is in a failed provisioning state"
An earlier `az cosmosdb create` failed (for example with `MissingSubscriptionRegistration`) and
left an empty account behind in the `Failed` state. Azure won't create the account again until
the failed one is deleted. Check that it really is the failed, empty account, delete it, then re-run
the create command:
```bash
az cosmosdb show --name lagoon440-cosmos --resource-group lagoon440-rg --query provisioningState -o tsv   # Failed
az cosmosdb delete --name lagoon440-cosmos --resource-group lagoon440-rg --yes   # can take 5-15 minutes
az cosmosdb check-name-exists --name lagoon440-cosmos   # wait until this prints false
```
Only delete an account whose state is `Failed`; deleting a working account deletes its data.

### Cosmos DB create fails: "ServiceUnavailable ... experiencing high demand in <region>"
That region has no Cosmos DB capacity for new accounts right now. The failed attempt usually
leaves a `Failed` account behind, so first delete it (see the entry above), then re-run
`az cosmosdb create` with another region in `--locations regionName=...`, e.g. `westus3` or `centralus`. Alternatively, request
region access for your subscription via https://aka.ms/cosmosdbquota and retry later.

### GitHub Actions deploy fails: "No credentials found" or 401
If the run says *Azure deploy skipped*, set the repository variable `AZURE_DEPLOY` to `true`.
Otherwise the `AZURE_WEBAPP_PUBLISH_PROFILE` secret is missing, or publish-profile authentication is off on
the Web App. Follow **Step 7, Option B** (enable basic auth for SCM, then save the publish
profile as the secret), and re-run the workflow.

### Database connection issues
- Check connection string in app settings
- Verify Cosmos DB firewall rules
- Ensure MongoDB compatibility mode is enabled

### High memory usage
- Check for memory leaks
- Increase app service plan tier
- Optimize database queries

## Cleanup (Delete All Resources)

```bash
az group delete --name lagoon440-rg --yes --no-wait
```

## API Endpoints

Once deployed, your API will be available at:
- **Base URL**: `https://lagoon440-api.azurewebsites.net`
- **Health Check**: `/api/health`
- **Auth**: `/api/auth/*` (login 5 / 15 min, register 3 / hour, password reset 10 / 15 min, per client IP; needs `TRUST_PROXY=1`; reset emails 3 / hour per account)
- **Routes**: `/api/routes/*`
- **Weather**: `/api/weather/*`
- **Notifications**: `/api/notifications/*` (signed in; 30 requests / 15 min per user; SMS/WhatsApp
  budget 5 / hour per user, shared by `/sms`, `/whatsapp` and critical weather alerts)

Weather monitoring itself runs in the app, which sends alerts to `/api/notifications/weather-alert`;
see "How weather monitoring works: app vs backend" in `DEPLOYMENT.md` (Part 3).

## Next Steps

1. Update mobile app API endpoint
2. Configure push notifications (Expo)
3. Set up SMS/WhatsApp alerts through Zernio (Part 5 of `DEPLOYMENT.md`)
4. Test all features
5. Monitor usage and costs

## Change history

Dates are when the change reached `main`. Full history (backend and frontend): `DEPLOYMENT.md`.

| Version | Date | Backend changes |
|---------|------|-----------------|
| 3.1.4 | 2026-12-09 | Version only (app: magnetic variation range 0.0–180.0°; Sailing Conditions and waypoint forecasts in Route Review & Edit); no backend, setting or data changes. |
| 3.1.3 | 2026-12-09 | Passage agent: tracking starts at the passage's departure. `PUT /api/agent/passage` with a future `departure` sets `nextGribAt` to it (no NOAA download before then); re-registering a passage that has not started yet moves the start to the new departure; a passage already departed is checked on the next pass as before. `GET /api/agent/status` adds `departure` and `waitingForDeparture`. No setting or data changes. |
| 3.1.2 | 2026-12-08 | The passage agent's NWS storm and hurricane warnings are removed: no more calls to api.weather.gov. The agent keeps the 24-hour NOAA GRIB check and its forecast-update notification. `PUT /api/agent/passage` ignores `stormAlerts` and `stormCheckHours`; `GET /api/agent/status` no longer returns `alerts`, `lastStormCheckAt`, `nextStormCheckAt`, `hurricaneMode` or `stormCheckHours`. Storm fields already stored in `agentpassages` are ignored (no migration). `packages/shared` no longer has the NWS rules. |
| 3.1.1 | 2026-12-08 | The GRIB decoder, NOAA GRIB filter and NWS alert rules moved from `backend/src/shared/` to the shared package `packages/shared` (`@sailing-ai/shared`, also used by the app), a `file:../packages/shared` dependency. `npm run build`, `typecheck`, `test` and `dev` build it first (`npm run build:shared`). Deployments that ship `backend/` alone run `node scripts/bundle-shared.js --deploy` after pruning, which copies the package into `backend/` (the Docker image and the Azure workflow do this). Manual `az webapp up`: see Step 7, Option A; `npm run deploy` now only points there. Installers copy `packages/shared` too. No API or setting changes. |
| 3.1.0 | 2026-12-08 | `GET /api/weather/gfs-grib` takes `res` (`0p25`, `0p50`, `1p00`) and `vars` (`wind,gust,pressure,rain,cape,waves`) for the NOAA GRIB filter, with up to 384 h; requests without `res` behave as before. New passage agent: `PUT/DELETE /api/agent/passage`, `GET /api/agent/status`, `POST /api/agent/grib-update/ack` (signed-in users, 120 per 15 min), MongoDB collection `agentpassages`. A scheduler inside the API process runs every 5 minutes: NWS active alerts for the watched route every `stormCheckHours` (default 12, hourly with a hurricane warning) and a new NOAA GRIB every 24 h, with push notifications. The App Service needs outbound HTTPS to `api.weather.gov` (new) and `nomads.ncep.noaa.gov` (allowed by default); keep one instance (or Always On) so the scheduler runs; no new App Settings. |
| 3.0.0 | 2026-12-06 | No backend changes: version bumped to stay in sync with the v3.0 app. |
| 2.9.0 | 2026-12-06 | New `GET /api/weather/gfs-grib?south&north&west&east&hours&waves`: downloads NOAA GFS 1° 10 m wind and surface gusts and GFS-Wave 0.25° significant wave height for the area (up to 40° × 60°, up to 168 h) from the NOMADS filter service and returns one GRIB2 file (`X-GFS-Cycle`, `X-GFS-Steps`, `X-GFS-Wave-Steps` headers); falls back to the previous cycle when the newest isn't published; 400 for a bad area, 502 when NOAA has nothing. Signed-in users only, 10 per user per hour, results cached 1 hour in memory. The App Service needs outbound HTTPS to `nomads.ncep.noaa.gov` (allowed by default); no new App Settings. Routes: new optional `passagePlan` (departure, ETA, buffer, latest arrival, weather sources, up to 10 Plan B ports) and `checklist` (up to 50 items) fields, validated on create, upsert and update; existing routes are unaffected. |
| 2.8.2 | 2026-12-06 | No backend changes (version bumped to stay in sync): the Windows Docker server script `deploy\server.ps1` and `installers\frontend\build-mobile.ps1` now show their own error messages, see `DEPLOYMENT.md`. |
| 2.8.1 | 2026-12-06 | No backend code changes. `PASSKEY_RATE_LIMIT_MAX` (default 20 passkey requests per 15 minutes per IP) is now documented in `backend/.env.example` with the other rate limits; like them it can be set as an App Setting. The Docker stack and native installers pass through every setting the API reads (see `DEPLOYMENT.md`). `WINDY_API_KEY` and `AZURE_STORAGE_CONNECTION_STRING` removed from the examples and from Step 6: the API never read them. If they are set as App Settings, they are ignored and can be deleted. |
| 2.8.0 | 2026-12-06 | Password reset by email: `POST /api/auth/password/forgot` (same reply for every address; 503 without SMTP), `POST /api/auth/password/reset/verify`, `POST /api/auth/password/reset` (sets the password and returns a session). Single-use links, valid 30 minutes, stored as SHA-256 hashes in the new `passwordresets` collection (TTL index removes them a day after expiry). A reset sets `User.passwordChangedAt`, and the auth middleware refuses tokens issued before it. New App Settings (optional): `APP_WEB_URL`, `PASSWORD_RESET_TTL_MINUTES`, `PASSWORD_RESET_RATE_LIMIT_MAX`; reset needs the SMTP settings. |
| 2.7.0 | 2026-12-06 | Development only: `npm run dev` first checks the backend's dependencies (`predev`, using `scripts/setup.js` from the repo root) and installs them when missing or out of date, from the offline pack in `setup/` when it matches. `npm start`, the Azure deploy and the Docker image are unchanged; the check is skipped when the backend is deployed without the rest of the repo. |
| 2.6.1 | 2026-12-04 | No backend code or setting changes; version bumped to stay in sync with the app (weather monitoring wave heights, position tracking and daylight check, and the route planner's daylight check, all in the app). Deploy workflow: deploys only when the repository variable `AZURE_DEPLOY` is `true` (off by default; build and tests still run); fails with a clear message if it is on but `AZURE_WEBAPP_PUBLISH_PROFILE` is not set. |
| 2.6.0 | 2026-12-04 | Docs: points to the step-by-step deployment options (Azure, Docker, local host) in `DEPLOYMENT.md`. Deploy workflow fixed: it failed at startup because job-level `env` used the `runner` context (PR #13). |
| 2.6.0 | 2026-12-04 | Passkey (WebAuthn) routes under `/api/auth/passkeys` and `/.well-known` app-association files; 12-character minimum for new passwords; email weather alerts (nodemailer); `DeviceNotRegistered` push tokens pruned; profile sync of monitoring thresholds and alert email; route sync, cloud polars and weather history endpoints extended; `CORS_ORIGINS`. New App Settings (optional): `CORS_ORIGINS`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGINS`, `WEBAUTHN_RP_NAME`, `APPLE_TEAM_ID`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `ANDROID_CERT_SHA256`, `SMTP_*`, `MAIL_FROM`. Seed the default polar once: `npm run build:seed && npm run seed`. Before release: `backend/package-lock.json` updated so `npm ci` works; the deploy workflow now runs the backend tests before deploying and prunes dev dependencies; installers require Node.js 22; backend tests reconciled with 2.5.0. |
| 2.5.0 | 2026-12-04 | Docs: App Settings notes for Meta WhatsApp name the Phone Number ID location and the System User permanent access token, and point to the new Zernio/Meta configuration reference in `DEPLOYMENT.md` Part 5. No code changes. |
| 2.5.0 | 2026-12-04 | WhatsApp through Meta's WhatsApp Cloud API (`services/metaWhatsApp.ts`, built-in `fetch`, 10 s timeout, no new dependency) as the **primary** WhatsApp channel; Zernio WhatsApp kept as the **secondary** channel, used when Meta isn't configured or a Meta send fails (one message in the budget either way). New optional App Settings `META_WHATSAPP_PHONE_NUMBER_ID`, `META_WHATSAPP_ACCESS_TOKEN` (secret), `META_WHATSAPP_TEMPLATE`, `META_WHATSAPP_TEMPLATE_LANGUAGE`. Replies include `provider`. SMS unchanged (Zernio). |
| 2.4.0 | 2026-12-04 | **Zernio replaces Twilio**: critical weather alerts go by SMS and/or WhatsApp (approved template) through Zernio (`ZERNIO_API_KEY`, `ZERNIO_SMS_FROM`, `ZERNIO_WHATSAPP_ACCOUNT_ID`, optional `ZERNIO_WHATSAPP_TEMPLATE` / `_TEMPLATE_LANGUAGE` / `ZERNIO_API_URL`); `twilio` package and `TWILIO_*` settings removed. `/api/notifications/sms` kept, `/api/notifications/whatsapp` added; the 5 / hour budget is shared by both. Unusable `ZERNIO_*` settings turn the channel off with a `... disabled: ...` log line instead of failing (also fixes the 2.3.0 startup crash with the Twilio placeholders). Profile updates validate the number (E.164) and merge notification preferences. |
| 2.3.0 | 2026-12-04 | Startup configuration check: the app refuses to start without `JWT_SECRET` (or with the `.env.example` secret when `NODE_ENV=production`); see the log line `Cannot start server: configuration problem(s)`. Sign-up issues the token before saving the user. Duplicate `email` index declaration removed. API errors are always JSON with a readable `error` message. No backend dependency changes for the app's Expo SDK 58 upgrade (the backend doesn't use Expo or React Native; it stays on `engines: >=22`). |
| 2.2.1 | 2026-12-04 | No backend changes (app fixes: version display, Settings screen crash). |
| 2.2.0 | 2026-12-03 | Node.js 22 LTS (App Service `NODE:22-lts`, CI, `engines: >=22`, `@types/node` 22). The app now logs in through the backend by default (demo mode off). |
| 2.1.0 | 2026-12-03 | `TRUST_PROXY` setting, so login/register rate limits are per client behind Azure. Notification routes rate-limited per user; SMS budget 5/hour per user; weather-alert payload validated. Guide: resource-provider registration, failed Cosmos DB recovery, `westus2`, free tiers (F1, Cosmos DB free tier) with upgrade path, GitHub Actions publish-profile setup. |
| 2.0.0 | 2026-12-02 | Node.js 20 LTS (App Service, CI, `engines: >=20`); CI actions v4. |
| 1.0.0 | 2025-11-10 – 2026-04-03 | Initial backend: auth, routes, weather history, polars, push/SMS notifications. |
