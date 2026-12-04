<#
.SYNOPSIS
  Builds the Sailing AI web front-end on Windows.
.EXAMPLE
  .\installers\frontend\build-web.ps1            # static site in dist-web\
  .\installers\frontend\build-web.ps1 -Docker    # nginx image sailing-ai-web
.NOTES
  Reads EXPO_PUBLIC_* settings from the environment or the root .env file.
#>
[CmdletBinding()]
param([switch]$Docker)
$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $RepoRoot
if (-not $env:EXPO_PUBLIC_DEMO_MODE) { $env:EXPO_PUBLIC_DEMO_MODE = 'false' }

if ($Docker) {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker Desktop is required for -Docker' }
  $apiUrl = if ($env:EXPO_PUBLIC_API_URL) { $env:EXPO_PUBLIC_API_URL } else { '/api' }
  & docker build -f deploy/web.Dockerfile `
    --build-arg "EXPO_PUBLIC_API_URL=$apiUrl" `
    --build-arg "EXPO_PUBLIC_DEMO_MODE=$($env:EXPO_PUBLIC_DEMO_MODE)" `
    --build-arg "EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=$($env:EXPO_PUBLIC_GOOGLE_MAPS_API_KEY)" `
    --build-arg "EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID=$($env:EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID)" `
    -t sailing-ai-web:latest .
  if ($LASTEXITCODE -ne 0) { throw 'docker build failed' }
  Write-Host 'Built image sailing-ai-web:latest (full stack: cd deploy; docker compose up -d)'
  exit 0
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js 22.13+ is required: https://nodejs.org (or: winget install OpenJS.NodeJS.LTS)' }
$nodeOk = & node -p "const [a,b]=process.versions.node.split('.').map(Number); a>22||(a===22&&b>=13)"
if ($nodeOk -ne 'true') { throw "Node.js 22.13+ is required (found $(& node -v))." }
& npm ci --legacy-peer-deps --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { & npm install --legacy-peer-deps --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw 'npm install failed' } }
& npx expo export --platform web --output-dir dist-web
if ($LASTEXITCODE -ne 0) { throw 'expo export failed' }
Write-Host "Web build ready in $RepoRoot\dist-web"
