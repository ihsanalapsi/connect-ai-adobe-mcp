# One-command install on Windows: powershell -ExecutionPolicy Bypass -File install.ps1
# Without this repository, from any PowerShell prompt: npx.cmd connect-ai-adobe-mcp install
# (npx.cmd, not npx: PowerShell's default policy refuses npx.ps1.)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Node.js 20+ is needed: https://nodejs.org'
  exit 1
}
node bin/cli.js install @args
