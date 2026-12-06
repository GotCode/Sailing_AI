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

  Backups
    backup         Saves the whole database (accounts, routes, polars, history) as a gzip
                   mongodump archive in deploy\backups (or -BackupDir), checks it can be read
                   back, and restricts it to Administrators, SYSTEM and you. Copy backups off
                   this PC. Old backups are deleted only when you pass -Keep N.
    restore        Replaces the database with -File <backup>. Asks you to type 'restore'
                   (or pass -Yes), saves a safety backup of the current data first, and stops
                   the API while restoring.

.EXAMPLE
  .\deploy\server.ps1                              # start (LAN mode)
  .\deploy\server.ps1 -OpenFirewall                # start + allow port 8080 on private networks (run as Administrator)
  .\deploy\server.ps1 -Domain sailing.example.com  # start in HTTPS mode
  .\deploy\server.ps1 -LanOnly                     # switch back from HTTPS to LAN mode
  .\deploy\server.ps1 status
  .\deploy\server.ps1 logs
  .\deploy\server.ps1 update                       # rebuild after pulling new code
  .\deploy\server.ps1 stop                         # stop (data is kept)
  .\deploy\server.ps1 backup                       # database backup -> deploy\backups
  .\deploy\server.ps1 backup -Keep 14              # ... and delete all but the newest 14
  .\deploy\server.ps1 restore -File .\deploy\backups\sailing-ai-20261206-120000.archive.gz

.NOTES
  "server.ps1 is not digitally signed"? The execution policy blocks unsigned scripts (files on a
  network drive count as remote). Run it for this time only, without changing any setting:
    powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\server.ps1 backup
  If that is refused too, a Group Policy requires signed scripts: ask your IT team.
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)]
  [ValidateSet('start', 'stop', 'restart', 'status', 'logs', 'update', 'backup', 'restore')]
  [string]$Action = 'start',
  [string]$Domain,
  [switch]$LanOnly,
  [int]$Port = 0,
  [switch]$OpenFirewall,
  # backup / restore
  [string]$BackupDir,
  [ValidateRange(0, 100000)]
  [int]$Keep = 0,
  [string]$File,
  [switch]$Yes
)

$ErrorActionPreference = 'Stop'
$DeployDir = $PSScriptRoot
$EnvFile = Join-Path $DeployDir '.env'
if (-not $BackupDir) { $BackupDir = Join-Path $DeployDir 'backups' }
# Paths on the command line are relative to the current folder, but docker compose runs in
# deploy\ (Push-Location $DeployDir): make them absolute before they are used.
$BackupDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($BackupDir)
if ($File) { $File = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($File) }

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
  # Judge these checks by their exit code only. Under 'Stop', Windows PowerShell 5.1 turns the
  # redirected error text of a failing native command (e.g. Docker Desktop not running) into a
  # NativeCommandError and the friendly messages below are never shown. Local to this function;
  # throw still stops the script.
  $ErrorActionPreference = 'Continue'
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

# ---------------------------------------------------------------- backup / restore
# Archives are copied with `docker compose cp`, never through a PowerShell pipe or redirect,
# which would re-encode the binary data and corrupt it.
$DbName = 'lagoon440'                              # database in MONGODB_URI (docker-compose.yml)
$ContainerTmp = '/tmp/sailing-ai-backup.archive.gz'
$ContainerUpload = '/tmp/sailing-ai-restore.archive.gz'
$BackupPattern = '^sailing-ai-\d{8}-\d{6}\.archive\.gz$'

# Runs docker compose without a console stream of its own: output is captured and shown only
# when the command fails (exit code), so stderr progress lines (e.g. from `cp`) can't stop the
# script under $ErrorActionPreference = 'Stop' in Windows PowerShell 5.1, and nothing leaks into
# a function's return value.
function Invoke-ComposeQuiet([string[]]$ComposeArgs) {
  $files = Get-ComposeFiles
  Push-Location $DeployDir
  try {
    $ErrorActionPreference = 'Continue'
    $out = (& docker compose --env-file $EnvFile @files @ComposeArgs 2>&1 | Out-String)
    $code = $LASTEXITCODE
  } finally { Pop-Location }
  if ($code -ne 0) {
    if ($out.Trim()) { Write-Host $out.Trim() -ForegroundColor DarkGray }
    throw "docker compose $($ComposeArgs -join ' ') failed"
  }
}

function Remove-ContainerFile([string]$Path) {
  try { Invoke-ComposeQuiet @('exec', '-T', 'mongo', 'rm', '-f', $Path) } catch { }
}

function Assert-MongoRunning {
  if (-not (Test-Path $EnvFile)) { throw 'deploy\.env not found. Start the server first: .\deploy\server.ps1' }
  $files = Get-ComposeFiles
  Push-Location $DeployDir
  try {
    $ErrorActionPreference = 'Continue'
    $running = @(& docker compose --env-file $EnvFile @files ps --status running --services 2>$null)
  } finally { Pop-Location }
  if ($running -notcontains 'mongo') { throw 'The database container is not running. Start the server first: .\deploy\server.ps1' }
}

# mongorestore reads the whole archive without writing anything
function Test-ContainerArchive([string]$Path) {
  try {
    Invoke-ComposeQuiet @('exec', '-T', 'mongo', 'mongorestore', '--quiet', "--archive=$Path", '--gzip', "--nsInclude=$DbName.*", '--dryRun')
    return $true
  } catch { return $false }
}

function Protect-BackupPath([string]$Path) {
  # Administrators, SYSTEM and the current user only (backups hold accounts and password hashes)
  $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  & icacls $Path /inheritance:r /grant:r "*${me}:(OI)(CI)F" '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' | Out-Null
}

function Invoke-Backup([int]$KeepCount) {
  Assert-MongoRunning
  if (-not (Test-Path $BackupDir)) { New-Item -ItemType Directory -Path $BackupDir | Out-Null }
  Protect-BackupPath $BackupDir
  $name = 'sailing-ai-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss') + '.archive.gz'
  # One backup per second at most, so a name is never reused (e.g. the safety backup of a restore)
  while (Test-Path (Join-Path $BackupDir $name)) {
    Start-Sleep -Seconds 1
    $name = 'sailing-ai-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss') + '.archive.gz'
  }
  $target = Join-Path $BackupDir $name
  $partial = Join-Path $BackupDir ".$name.partial"

  Write-Step "Backing up database '$DbName'"
  Remove-ContainerFile $ContainerTmp
  try {
    Invoke-ComposeQuiet @('exec', '-T', 'mongo', 'mongodump', '--quiet', "--db=$DbName", "--archive=$ContainerTmp", '--gzip')
  } catch {
    Remove-ContainerFile $ContainerTmp
    throw 'mongodump failed; no backup was written'
  }
  if (-not (Test-ContainerArchive $ContainerTmp)) {
    Remove-ContainerFile $ContainerTmp
    throw 'The new backup could not be read back; no backup was written'
  }
  try {
    Invoke-ComposeQuiet @('cp', "mongo:$ContainerTmp", $partial)
  } catch {
    Remove-Item $partial -Force -ErrorAction SilentlyContinue
    Remove-ContainerFile $ContainerTmp
    throw 'Could not copy the backup out of the database container; no backup was written'
  }
  Remove-ContainerFile $ContainerTmp
  if (-not (Test-Path $partial) -or (Get-Item $partial).Length -eq 0) {
    Remove-Item $partial -Force -ErrorAction SilentlyContinue
    throw 'The backup file is empty; no backup was written'
  }
  Move-Item $partial $target
  Write-Note ("Saved $target ({0:N0} KB)" -f [math]::Ceiling((Get-Item $target).Length / 1KB))
  Write-Note 'Keep a copy off this PC (another disk or cloud storage).'

  if ($KeepCount -gt 0) {
    Get-ChildItem -Path $BackupDir -File |
      Where-Object { $_.Name -match $BackupPattern } |
      Sort-Object Name -Descending |
      Select-Object -Skip $KeepCount |
      ForEach-Object {
        Remove-Item $_.FullName -Force
        Write-Note "Removed old backup $($_.Name) (-Keep $KeepCount)"
      }
  }
  return $target
}

function Invoke-Restore {
  if (-not $File) { throw 'Name the backup to restore: .\deploy\server.ps1 restore -File .\deploy\backups\<file>.archive.gz' }
  if (-not (Test-Path $File -PathType Leaf) -or (Get-Item $File).Length -eq 0) { throw "Backup file not found or empty: $File" }
  $source = (Resolve-Path $File).Path
  Assert-MongoRunning

  Write-Step "Checking $File"
  try { Invoke-ComposeQuiet @('cp', $source, "mongo:$ContainerUpload") } catch { throw "Could not copy $File into the database container" }
  if (-not (Test-ContainerArchive $ContainerUpload)) {
    Remove-ContainerFile $ContainerUpload
    throw "$File is not a readable Sailing AI backup; nothing was changed"
  }
  Write-Host ''
  Write-Host '  This replaces ALL accounts, routes, polars and history with the backup.' -ForegroundColor Yellow
  if (-not $Yes) {
    $answer = Read-Host "  Type 'restore' to continue"
    if ($answer -ne 'restore') {
      Remove-ContainerFile $ContainerUpload
      throw 'Restore cancelled; nothing was changed'
    }
  }

  # Safety copy of the current data, so the restore itself can be undone
  $safety = Invoke-Backup 0
  Write-Note "Safety backup of the current data: $safety"
  Write-Step 'Stopping the API during the restore'
  Invoke-ComposeQuiet @('stop', 'api')
  Write-Step "Restoring database '$DbName'"
  try {
    Invoke-ComposeQuiet @('exec', '-T', 'mongo', 'mongorestore', '--quiet', "--archive=$ContainerUpload", '--gzip', "--nsInclude=$DbName.*", '--drop')
  } catch {
    Remove-ContainerFile $ContainerUpload
    try { Invoke-ComposeQuiet @('start', 'api') } catch { }
    throw "mongorestore failed. Undo with: .\deploy\server.ps1 restore -File $safety"
  }
  Remove-ContainerFile $ContainerUpload
  Invoke-ComposeQuiet @('start', 'api')
  if (Wait-Healthy ([int](Get-EnvValue 'WEB_PORT'))) {
    Write-Note "Restored from $File"
  } else {
    throw 'Restored, but the API did not report healthy; check: .\deploy\server.ps1 logs'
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
  'backup' {
    Invoke-Backup $Keep | Out-Null
  }
  'restore' {
    Invoke-Restore
  }
}
