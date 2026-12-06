# Starts everything on Windows. Double-click start.cmd (it runs this file).
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Write-Host "Docker is not installed. Install Docker Desktop from https://www.docker.com/products/docker-desktop/" -ForegroundColor Red
  Read-Host "Press Enter to close"; exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Docker Desktop is not running. Open it, wait until it says 'Engine running', and try again." -ForegroundColor Red
  Read-Host "Press Enter to close"; exit 1
}

if (-not (Test-Path ".env")) {
  function New-Secret { -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | ForEach-Object { [char]$_ }) }
  $content = Get-Content ".env.example" -Raw -Encoding UTF8
  $content = $content -replace "(?m)^AUTH_SECRET=.*$", "AUTH_SECRET=$(New-Secret)"
  $content = $content -replace "(?m)^LIVEKIT_API_SECRET=.*$", "LIVEKIT_API_SECRET=$(New-Secret)"
  [System.IO.File]::WriteAllText("$PSScriptRoot\.env", $content, (New-Object System.Text.UTF8Encoding $false))
  Write-Host "Created .env with random secrets"
}

docker compose up -d --build
if ($LASTEXITCODE -ne 0) { Write-Host "Build failed. See the messages above." -ForegroundColor Red; Read-Host "Press Enter to close"; exit 1 }

Write-Host "Waiting for the app to start..."
for ($i = 0; $i -lt 90; $i++) {
  try {
    Invoke-WebRequest -UseBasicParsing "http://localhost:3000/api/health" -TimeoutSec 2 | Out-Null
    Write-Host "Ready! Opening http://localhost:3000" -ForegroundColor Green
    Start-Process "http://localhost:3000"
    exit 0
  } catch { Start-Sleep -Seconds 2 }
}
Write-Host "The app did not answer yet. Run: docker compose logs web" -ForegroundColor Yellow
Read-Host "Press Enter to close"
