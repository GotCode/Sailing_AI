<#
.SYNOPSIS
  Sailing AI backend installer for Windows.

.DESCRIPTION
  Builds the API and registers it to start automatically:
    - as a Windows service when NSSM (https://nssm.cc, `winget install nssm`) is available, or
    - as a Scheduled Task that runs at startup under the SYSTEM account otherwise.
  Re-running upgrades the code in place and keeps the existing .env (secrets).

.EXAMPLE
  # From the repository root, in an elevated PowerShell:
  powershell -ExecutionPolicy Bypass -File .\installers\backend\install.ps1
  powershell -ExecutionPolicy Bypass -File .\installers\backend\install.ps1 -Port 3000 -MongoUri "mongodb://localhost:27017/lagoon440"
#>
[CmdletBinding()]
param(
  [string]$InstallDir = "$env:ProgramFiles\SailingAI",
  [int]$Port = 3000,
  [string]$MongoUri = "mongodb://localhost:27017/lagoon440",
  [switch]$NoSeed
)

$ErrorActionPreference = 'Stop'
$ServiceName = 'SailingAI-API'

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

# --- Preconditions -----------------------------------------------------------
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Run this script from an elevated (Administrator) PowerShell.'
}
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not (Test-Path (Join-Path $RepoRoot 'backend\package.json'))) { throw 'Run from a checkout of the Sailing_AI repository.' }
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js 22+ is required: https://nodejs.org (or: winget install OpenJS.NodeJS.LTS)' }
$nodeMajor = [int]((& node -p "process.versions.node.split('.')[0]").Trim())
if ($nodeMajor -lt 22) { throw "Node.js 22+ is required (found $(& node -v))." }

# --- Copy application --------------------------------------------------------
Write-Step "Copying application to $InstallDir"
$AppDir = Join-Path $InstallDir 'app'
New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
$exclude = @('node_modules', 'dist', 'dist-seed', 'coverage', 'vendor')
# The API uses the shared package packages\shared (built by npm run build)
foreach ($rel in @('backend', 'packages\shared', 'src\data', 'src\types')) {
  $src = Join-Path $RepoRoot $rel
  $dst = Join-Path $AppDir $rel
  New-Item -ItemType Directory -Force -Path $dst | Out-Null
  # robocopy exit codes < 8 are success
  robocopy $src $dst /MIR /XD $exclude /XF '.env' /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copy failed for $rel (robocopy exit $LASTEXITCODE)" }
}

# --- Build -------------------------------------------------------------------
Write-Step 'Installing dependencies and building'
$BackendDir = Join-Path $AppDir 'backend'
Push-Location $BackendDir
try {
  $env:MONGOMS_DISABLE_POSTINSTALL = '1'
  & npm ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) {
    Write-Step 'package-lock.json out of sync - falling back to npm install'
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }
  }
  & npm run build;      if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
  & npm run build:seed; if ($LASTEXITCODE -ne 0) { throw 'Seed build failed' }
  & npm prune --omit=dev --no-audit --no-fund | Out-Null
} finally { Pop-Location }

# --- Configuration (.env with a random JWT secret) ---------------------------
$EnvFile = Join-Path $BackendDir '.env'
$KeptEnv = Join-Path $InstallDir '.env'
if (Test-Path $KeptEnv) {
  Write-Step "Keeping existing configuration $KeptEnv"
} else {
  Write-Step "Generating $KeptEnv with a random JWT secret"
  $bytes = New-Object byte[] 48
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  @"
NODE_ENV=production
PORT=$Port
MONGODB_URI=$MongoUri
JWT_SECRET=$secret
# TRUST_PROXY=1
# CORS_ORIGINS=https://sailing.example.com
# Passkeys (docs/PASSKEYS.md) - set to your public HTTPS domain
WEBAUTHN_RP_ID=localhost
WEBAUTHN_RP_NAME=Sailing AI
WEBAUTHN_ORIGINS=http://localhost:8081
ANDROID_CERT_SHA256=
APPLE_TEAM_ID=
# ANDROID_PACKAGE=com.sailing.lagoon440
# IOS_BUNDLE_ID=com.sailing.lagoon440
# Sign-in rate limits per client IP (defaults: 5 logins / 15 min, 3 registrations / hour,
# 20 passkey requests / 15 min)
# AUTH_RATE_LIMIT_MAX=5
# REGISTER_RATE_LIMIT_MAX=3
# PASSKEY_RATE_LIMIT_MAX=20
# SMS and WhatsApp alerts through Zernio (DEPLOYMENT.md, Part 5)
ZERNIO_API_KEY=
ZERNIO_SMS_FROM=
ZERNIO_WHATSAPP_ACCOUNT_ID=
ZERNIO_WHATSAPP_TEMPLATE=
# ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE=en_US
# ZERNIO_API_URL=https://zernio.com/api
# WhatsApp through Meta's Cloud API (primary WhatsApp channel)
META_WHATSAPP_PHONE_NUMBER_ID=
META_WHATSAPP_ACCESS_TOKEN=
META_WHATSAPP_TEMPLATE=
# META_WHATSAPP_TEMPLATE_LANGUAGE=en_US
# Email weather alerts (high and critical) - either SMTP_URL, or the SMTP_* fields
# SMTP_URL=smtps://user:password@smtp.example.com:465
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_SECURE=false
# MAIL_FROM=Sailing AI <alerts@example.com>
# Password reset by email (needs SMTP): address of the Web app the emailed link opens
# (default: the first WEBAUTHN_ORIGINS entry), link lifetime and requests per IP per 15 minutes
# APP_WEB_URL=https://sailing.example.com
# PASSWORD_RESET_TTL_MINUTES=30
# PASSWORD_RESET_RATE_LIMIT_MAX=10
"@ | Set-Content -Path $KeptEnv -Encoding ASCII
  # Restrict the secrets file to Administrators and SYSTEM
  & icacls $KeptEnv /inheritance:r /grant:r '*S-1-5-32-544:F' '*S-1-5-18:F' | Out-Null
}
# dotenv reads .env from the working directory
Copy-Item $KeptEnv $EnvFile -Force
& icacls $EnvFile /inheritance:r /grant:r '*S-1-5-32-544:F' '*S-1-5-18:F' | Out-Null

# --- Register auto-start -----------------------------------------------------
$nodePath = $node.Source
$nssm = Get-Command nssm -ErrorAction SilentlyContinue
if ($nssm) {
  Write-Step "Registering Windows service '$ServiceName' via NSSM"
  if (Get-Service $ServiceName -ErrorAction SilentlyContinue) { & nssm stop $ServiceName | Out-Null; & nssm remove $ServiceName confirm | Out-Null }
  & nssm install $ServiceName $nodePath 'dist\index.js' | Out-Null
  & nssm set $ServiceName AppDirectory $BackendDir | Out-Null
  & nssm set $ServiceName Start SERVICE_AUTO_START | Out-Null
  & nssm set $ServiceName AppStdout (Join-Path $InstallDir 'api.log') | Out-Null
  & nssm set $ServiceName AppStderr (Join-Path $InstallDir 'api.log') | Out-Null
  & nssm set $ServiceName AppRotateFiles 1 | Out-Null
  & nssm start $ServiceName | Out-Null
} else {
  Write-Step "NSSM not found - registering Scheduled Task '$ServiceName' (runs at startup as SYSTEM)"
  $action = New-ScheduledTaskAction -Execute $nodePath -Argument 'dist\index.js' -WorkingDirectory $BackendDir
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
  $principalTask = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  Unregister-ScheduledTask -TaskName $ServiceName -Confirm:$false -ErrorAction SilentlyContinue
  Register-ScheduledTask -TaskName $ServiceName -Action $action -Trigger $trigger -Settings $settings -Principal $principalTask | Out-Null
  Start-ScheduledTask -TaskName $ServiceName
}

# --- Seed default polar ------------------------------------------------------
if (-not $NoSeed) {
  Write-Step 'Seeding factory Lagoon 440 polar (idempotent)'
  Push-Location $BackendDir
  try { & node 'dist-seed\backend\scripts\seed-default-polar.js' } catch { Write-Warning "Seeding failed - is MongoDB reachable at $MongoUri ?" }
  finally { Pop-Location }
}

# --- Health check ------------------------------------------------------------
Write-Step 'Waiting for health check'
for ($i = 0; $i -lt 20; $i++) {
  try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
    Write-Host ($health | ConvertTo-Json -Compress)
    Write-Step "Sailing AI API is running on port $Port"
    exit 0
  } catch { Start-Sleep -Seconds 1 }
}
throw "API did not become healthy. Check $InstallDir\api.log (NSSM) or Task Scheduler history."
