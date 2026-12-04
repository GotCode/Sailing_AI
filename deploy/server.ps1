<#
.SYNOPSIS
  Start / stop / check the Sailing AI server so multiple users can use the app.

.DESCRIPTION
  Runs the full stack in Docker: MongoDB + API + web app (nginx), and optionally Caddy for
  public HTTPS. Creates deploy\.env on first run with a random JWT secret, keeps your other
  settings, waits until the server is healthy, and prints the addresses to share.

  Modes
    LAN (default)  Users on the same network open http://<this-PC-IP>:8080.
                   Accounts with email + password work for everyone. Passkeys only work
                   on this PC (browsers allow passkeys only on HTTPS or localhost).
    HTTPS          -Domain sailing.example.com -> public https://sailing.example.com with a
                   free Let's Encrypt certificate. Passkeys work for everyone, and phone apps
                   can connect from anywhere. Needs DNS for the domain pointing at this
                   machine and ports 80/443 forwarded to it.

.EXAMPLE
  .\deploy\server.ps1                              # start (LAN mode)
  .\deploy\server.ps1 -OpenFirewall                # start + allow port 8080 on private networks (run as Administrator)
  .\deploy\server.ps1 -Domain sailing.example.com  # start in HTTPS mode
  .\deploy\server.ps1 -LanOnly                     # switch back from HTTPS to LAN mode
  .\deploy\server.ps1 status
  .\deploy\server.ps1 logs
  .\deploy\server.ps1 update                       # rebuild after pulling new code
  .\deploy\server.ps1 stop                         # stop (data is kept)
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)]
  [ValidateSet('start', 'stop', 'restart', 'status', 'logs', 'update')]
  [string]$Action = 'start',
  [string]$Domain,
  [switch]$LanOnly,
  [int]$Port = 0,
  [switch]$OpenFirewall
)

$ErrorActionPreference = 'Stop'
$DeployDir = $PSScriptRoot
$EnvFile = Join-Path $DeployDir '.env'

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Write-Note($msg) { Write-Host "    $msg" -ForegroundColor DarkGray }

# ---------------------------------------------------------------- .env helpers
function Get-EnvValue([string]$Key) {
  if (-not (Test-Path $EnvFile)) { return '' }
  $value = ''
  foreach ($line in Get-Content $EnvFile) {
    if ($line -match "^\s*$([regex]::Escape($Key))=(.*)$") { $value = $Matches[1].Trim() }
  }
  return $value
}

function Set-EnvValue([string]$Key, [string]$Value) {
  $lines = @()
  if (Test-Path $EnvFile) { $lines = @(Get-Content $EnvFile) }
  $found = $false
  $out = New-Object System.Collections.Generic.List[string]
  foreach ($line in $lines) {
    if ($line -match "^\s*$([regex]::Escape($Key))=") {
      if (-not $found) { $out.Add("$Key=$Value") }
      $found = $true
    } else {
      $out.Add($line)
    }
  }
  if (-not $found) { $out.Add("$Key=$Value") }
  Set-Content -Path $EnvFile -Value $out -Encoding ASCII
}

function New-Secret {
  $bytes = New-Object byte[] 48
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
}

function Get-LanAddress {
  try {
    $ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
      Where-Object {
        $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and
        $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback|VirtualBox|VMware'
      } |
      Sort-Object -Property @{ Expression = { if ($_.PrefixOrigin -eq 'Dhcp') { 0 } else { 1 } } } |
      Select-Object -First 1 -ExpandProperty IPAddress
    if ($ip) { return $ip }
  } catch { }
  return $env:COMPUTERNAME
}

# ---------------------------------------------------------------- docker helpers
function Assert-Docker {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Docker is not installed. Install Docker Desktop: https://www.docker.com/products/docker-desktop/'
  }
  & docker info *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Docker is installed but not running. Start Docker Desktop and try again.' }
  & docker compose version *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Docker Compose v2 is required (included with Docker Desktop).' }
}

function Get-ComposeFiles {
  $files = @('-f', (Join-Path $DeployDir 'docker-compose.yml'))
  if (Get-EnvValue 'SITE_DOMAIN') { $files += @('-f', (Join-Path $DeployDir 'docker-compose.https.yml')) }
  return $files
}

function Invoke-Compose([string[]]$ComposeArgs) {
  $files = Get-ComposeFiles
  Push-Location $DeployDir
  try {
    & docker compose --env-file $EnvFile @files @ComposeArgs
    if ($LASTEXITCODE -ne 0) { throw "docker compose $($ComposeArgs -join ' ') failed" }
  } finally { Pop-Location }
}

# ---------------------------------------------------------------- configuration
function Initialize-Config {
  if (-not (Test-Path $EnvFile)) {
    Write-Step 'Creating deploy\.env'
    Copy-Item (Join-Path $DeployDir '.env.example') $EnvFile
  }
  if (-not (Get-EnvValue 'JWT_SECRET')) {
    Write-Step 'Generating a random JWT secret'
    Set-EnvValue 'JWT_SECRET' (New-Secret)
  }

  if ($LanOnly) { Set-EnvValue 'SITE_DOMAIN' '' }
  if ($Domain) {
    $clean = $Domain.Trim().ToLower() -replace '^https?://', '' -replace '/.*$', ''
    if ($clean -notmatch '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$') {
      throw "'$Domain' is not a valid domain name (example: sailing.example.com)"
    }
    Set-EnvValue 'SITE_DOMAIN' $clean
  }
  if ($Port -gt 0) { Set-EnvValue 'WEB_PORT' "$Port" }
  if (-not (Get-EnvValue 'WEB_PORT')) { Set-EnvValue 'WEB_PORT' '8080' }

  $site = Get-EnvValue 'SITE_DOMAIN'
  $webPort = Get-EnvValue 'WEB_PORT'
  if ($site) {
    # HTTPS mode: Caddy is the only public entry point; passkeys bound to the domain
    Set-EnvValue 'WEB_BIND' '127.0.0.1'
    Set-EnvValue 'TRUST_PROXY' '2'
    Set-EnvValue 'WEBAUTHN_RP_ID' $site
    Set-EnvValue 'WEBAUTHN_ORIGINS' "https://$site"
  } else {
    # LAN mode: nginx is published on the network; passkeys only on this machine (localhost)
    Set-EnvValue 'WEB_BIND' '0.0.0.0'
    Set-EnvValue 'TRUST_PROXY' '1'
    Set-EnvValue 'WEBAUTHN_RP_ID' 'localhost'
    Set-EnvValue 'WEBAUTHN_ORIGINS' "http://localhost:$webPort"
  }
}

function Open-FirewallPort([int]$WebPort, [bool]$Https) {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Warning 'Run PowerShell as Administrator to use -OpenFirewall. Skipping firewall change.'
    return
  }
  $ports = if ($Https) { @(80, 443) } else { @($WebPort) }
  $fwProfile = if ($Https) { 'Any' } else { 'Private' }  # LAN mode: home/work networks only, never public Wi-Fi
  foreach ($p in $ports) {
    $name = "Sailing AI (TCP $p)"
    if (-not (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue)) {
      New-NetFirewallRule -DisplayName $name -Direction Inbound -Protocol TCP -LocalPort $p -Action Allow -Profile $fwProfile | Out-Null
      Write-Step "Firewall: allowed inbound TCP $p ($fwProfile networks)"
    }
  }
}

function Wait-Healthy([int]$WebPort) {
  Write-Step 'Waiting for the server to become healthy'
  for ($i = 0; $i -lt 90; $i++) {
    try {
      $h = Invoke-RestMethod -Uri "http://127.0.0.1:$WebPort/api/health" -TimeoutSec 3
      if ($h.status -eq 'healthy') { return $true }
    } catch { }
    Start-Sleep -Seconds 2
  }
  return $false
}

function Show-Access {
  $site = Get-EnvValue 'SITE_DOMAIN'
  $webPort = Get-EnvValue 'WEB_PORT'
  Write-Host ''
  Write-Host '  Sailing AI server is running' -ForegroundColor Green
  Write-Host '  ---------------------------------------------------------------'
  if ($site) {
    Write-Host "  Share with users (web):     https://$site"
    Write-Host "  Phone app API URL:          https://$site/api"
    Write-Host '  Passkeys:                   enabled for all users'
    Write-Note "If https://$site doesn't load yet, check DNS and that ports 80/443 reach this machine."
    Write-Note 'The certificate is issued automatically on the first request (can take ~1 minute).'
  } else {
    $ip = Get-LanAddress
    Write-Host "  Share with users (web):     http://${ip}:$webPort"
    Write-Host "  On this PC:                 http://localhost:$webPort"
    Write-Host "  Phone app API URL:          http://${ip}:$webPort/api"
    Write-Host "  Passkeys:                   only at http://localhost:$webPort on this PC"
    Write-Note 'Other users: email + password sign-in (12+ character passwords).'
    Write-Note 'Can''t connect from another device? Re-run as Administrator with -OpenFirewall.'
    Write-Note 'For internet access and passkeys for everyone, use -Domain <your-domain>.'
  }
  Write-Host "  Health check:               http://localhost:$webPort/api/health"
  Write-Host '  Stop:                       .\deploy\server.ps1 stop'
  Write-Host '  ---------------------------------------------------------------'
}

# ---------------------------------------------------------------- actions
Assert-Docker

switch ($Action) {
  'start' {
    Initialize-Config
    $webPort = [int](Get-EnvValue 'WEB_PORT')
    $https = [bool](Get-EnvValue 'SITE_DOMAIN')
    if ($OpenFirewall) { Open-FirewallPort $webPort $https }
    Write-Step ('Starting Sailing AI (' + $(if ($https) { 'HTTPS mode' } else { 'LAN mode' }) + ') - the first build takes several minutes')
    # Remove a Caddy container left over from a previous HTTPS run when switching to LAN mode
    Invoke-Compose @('up', '-d', '--build', '--remove-orphans')
    if (-not (Wait-Healthy $webPort)) {
      Write-Warning 'The server did not report healthy in time. Recent logs:'
      Invoke-Compose @('logs', '--tail', '60', 'api')
      exit 1
    }
    Show-Access
  }
  'update' {
    Initialize-Config
    Write-Step 'Rebuilding images from the current code and restarting'
    Invoke-Compose @('up', '-d', '--build', '--remove-orphans')
    if (Wait-Healthy ([int](Get-EnvValue 'WEB_PORT'))) { Show-Access } else { exit 1 }
  }
  'restart' {
    Invoke-Compose @('restart')
    if (Wait-Healthy ([int](Get-EnvValue 'WEB_PORT'))) { Show-Access } else { exit 1 }
  }
  'stop' {
    Write-Step 'Stopping Sailing AI (accounts, routes and other data are kept)'
    Invoke-Compose @('down')
  }
  'status' {
    Invoke-Compose @('ps')
    try {
      $h = Invoke-RestMethod -Uri "http://127.0.0.1:$(Get-EnvValue 'WEB_PORT')/api/health" -TimeoutSec 3
      Write-Host "Health: $($h.status) (database connected: $($h.database.connected))"
      Show-Access
    } catch { Write-Warning 'Server is not responding.' }
  }
  'logs' {
    Invoke-Compose @('logs', '-f', '--tail', '100')
  }
}
