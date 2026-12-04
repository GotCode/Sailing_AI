<#
.SYNOPSIS
  Removes the Sailing AI backend service / scheduled task. MongoDB data is not touched.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\installers\backend\uninstall.ps1 [-Purge]
#>
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
  [string]$InstallDir = "$env:ProgramFiles\SailingAI",
  [switch]$Purge
)
$ErrorActionPreference = 'Stop'
$ServiceName = 'SailingAI-API'

if (Get-Command nssm -ErrorAction SilentlyContinue) {
  if (Get-Service $ServiceName -ErrorAction SilentlyContinue) {
    & nssm stop $ServiceName | Out-Null
    & nssm remove $ServiceName confirm | Out-Null
  }
}
if (Get-ScheduledTask -TaskName $ServiceName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $ServiceName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $ServiceName -Confirm:$false
}
Write-Host "Service/task '$ServiceName' removed."

if ($Purge -and (Test-Path $InstallDir)) {
  if ($PSCmdlet.ShouldProcess($InstallDir, 'Delete install directory including .env secrets')) {
    Remove-Item -Recurse -Force $InstallDir
    Write-Host "Removed $InstallDir"
  }
} else {
  Write-Host "Files kept in $InstallDir (use -Purge to delete)."
}
