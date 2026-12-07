<#
.SYNOPSIS
  Builds installable Sailing AI mobile apps with EAS Build.
.EXAMPLE
  .\installers\frontend\build-mobile.ps1 -Target android-apk   # sideloadable .apk for testers
  .\installers\frontend\build-mobile.ps1 -Target android       # Play Store .aab
  .\installers\frontend\build-mobile.ps1 -Target ios           # App Store / TestFlight .ipa
  .\installers\frontend\build-mobile.ps1 -Target dev           # development client
.NOTES
  One-time setup: npm install -g eas-cli; eas login; eas init
  Store keys as EAS environment variables (never in the repo), e.g.:
    eas env:create --environment production --name GOOGLE_MAPS_ANDROID_API_KEY --value <key> --visibility secret
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('android-apk', 'android', 'ios', 'dev')]
  [string]$Target
)
$ErrorActionPreference = 'Stop'
Set-Location (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

if (-not (Get-Command eas -ErrorAction SilentlyContinue)) { throw 'Install EAS CLI first: npm install -g eas-cli' }
# Judge the login check by its exit code only: under 'Stop', Windows PowerShell 5.1 turns the
# redirected error text of a failing native command into a NativeCommandError.
$ErrorActionPreference = 'Continue'
& eas whoami *> $null
$loggedIn = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = 'Stop'
if (-not $loggedIn) { throw 'Log in first: eas login' }

switch ($Target) {
  'android-apk' { & eas build --platform android --profile preview }
  'android'     { & eas build --platform android --profile production }
  'ios'         { & eas build --platform ios --profile production }
  'dev'         { & eas build --platform all --profile development }
}
if ($LASTEXITCODE -ne 0) { throw 'EAS build failed' }
