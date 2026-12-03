# Azure Deployment Guide for Lagoon 440 Backend API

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
# Create Cosmos DB account with MongoDB API
az cosmosdb create \
  --name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --kind MongoDB \
  --server-version 4.2 \
  --default-consistency-level Session \
  --locations regionName=westus2 failoverPriority=0 isZoneRedundant=False

# Get connection string
az cosmosdb keys list \
  --name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --type connection-strings \
  --query "connectionStrings[0].connectionString" \
  --output tsv
```

## Step 4: Create App Service Plan

```bash
az appservice plan create \
  --name lagoon440-plan \
  --resource-group lagoon440-rg \
  --location westus2 \
  --sku B1 \
  --is-linux
```

## Step 5: Create Web App

```bash
az webapp create \
  --resource-group lagoon440-rg \
  --plan lagoon440-plan \
  --name lagoon440-api \
  --runtime "NODE:20-lts"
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
    WINDY_API_KEY="<your-windy-api-key>" \
    TWILIO_ACCOUNT_SID="<your-twilio-sid>" \
    TWILIO_AUTH_TOKEN="<your-twilio-token>" \
    TWILIO_PHONE_NUMBER="<your-twilio-number>"
```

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
npm run build
az webapp up \
  --name lagoon440-api \
  --resource-group lagoon440-rg \
  --runtime "NODE:20-lts"
```

**Upgrading an existing Web App from Node 18:** the runtime is a setting on the Web App itself,
so redeploying code does not change it. Switch it once, then restart:

```bash
az webapp config set \
  --resource-group lagoon440-rg \
  --name lagoon440-api \
  --linux-fx-version "NODE|20-lts"
```

```bash
az webapp restart --resource-group lagoon440-rg --name lagoon440-api
```

### Option B: Using GitHub Actions

1. Get publish profile:
```bash
az webapp deployment list-publishing-profiles \
  --name lagoon440-api \
  --resource-group lagoon440-rg \
  --xml
```

2. Add the output as a secret named `AZURE_WEBAPP_PUBLISH_PROFILE` in your GitHub repository

3. The included `.github/workflows/azure-deploy.yml` will automatically deploy on push to main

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

## Cost Optimization

- **Development**: Use B1 tier (~$13/month)
- **Production**: Use P1V2 tier with autoscaling (~$75/month)
- **Cosmos DB**: Start with 400 RU/s (~$24/month)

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
- **Health Check**: `/health`
- **Auth**: `/api/auth/*`
- **Routes**: `/api/routes/*`
- **Weather**: `/api/weather/*`
- **Notifications**: `/api/notifications/*`

## Next Steps

1. Update mobile app API endpoint
2. Configure push notifications (Expo)
3. Set up Twilio for SMS
4. Test all features
5. Monitor usage and costs
