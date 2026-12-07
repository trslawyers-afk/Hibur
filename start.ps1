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
  $content = $content -replace "(?m)^S3_SECRET_KEY=.*$", "S3_SECRET_KEY=$(New-Secret)"
  [System.IO.File]::WriteAllText("$PSScriptRoot\.env", $content, (New-Object System.Text.UTF8Encoding $false))
  Write-Host "Created .env with random secrets"
}

# Upgrade an older .env with settings added in later stages
if (-not (Select-String -Path ".env" -Pattern "^OWNER_EMAILS=" -Quiet)) {
  [System.IO.File]::AppendAllText("$PSScriptRoot\.env", "`n# Emails that get everything free and unlimited (comma-separated)`nOWNER_EMAILS=`n", (New-Object System.Text.UTF8Encoding $false))
}
if (-not (Select-String -Path ".env" -Pattern "^S3_SECRET_KEY=" -Quiet)) {
  $s3 = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | ForEach-Object { [char]$_ })
  [System.IO.File]::AppendAllText("$PSScriptRoot\.env", "`nS3_ACCESS_KEY=hibur`nS3_SECRET_KEY=$s3`nAPP_URL=http://localhost:3000`n", (New-Object System.Text.UTF8Encoding $false))
}

# The media server must announce an IP that both your browser and the recorder can reach:
# the computer's own network IP. Detected on every start unless set in .env
$nodeIp = ((Select-String -Path ".env" -Pattern "^LIVEKIT_NODE_IP=(.*)$").Matches | Select-Object -First 1).Groups[1].Value
if ($nodeIp) { $nodeIp = $nodeIp.Trim() }
if (-not $nodeIp -or $nodeIp -eq "auto" -or $nodeIp -eq "127.0.0.1") {
  $nodeIp = (Get-NetIPConfiguration -ErrorAction SilentlyContinue |
    Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq "Up" } |
    Select-Object -First 1).IPv4Address.IPAddress
  if (-not $nodeIp) { $nodeIp = "127.0.0.1"; Write-Host "Could not detect network IP; recording will not work" -ForegroundColor Yellow }
}
$env:LIVEKIT_NODE_IP = $nodeIp
Write-Host "Media server IP: $nodeIp"

docker compose up -d --build
if ($LASTEXITCODE -ne 0) {
  Write-Host "Build failed. See the messages above." -ForegroundColor Red
  Write-Host "If the error says 'ports are not available': double-click fix-ports.cmd, then start.cmd again." -ForegroundColor Yellow
  Read-Host "Press Enter to close"; exit 1
}

Write-Host "Waiting for the app to start..."
for ($i = 0; $i -lt 90; $i++) {
  try {
    Invoke-WebRequest -UseBasicParsing "http://localhost:3000/api/health" -TimeoutSec 2 | Out-Null
    Write-Host "Ready! Opening http://localhost:3000" -ForegroundColor Green
    if ($nodeIp -ne "127.0.0.1") {
      Write-Host ""
      Write-Host "From a phone or another computer on the same Wi-Fi: https://${nodeIp}:8443" -ForegroundColor Cyan
      Write-Host "  (first time on that device, install the certificate: http://${nodeIp}:8080/hibur-ca.crt)"
    }
    Start-Process "http://localhost:3000"
    exit 0
  } catch { Start-Sleep -Seconds 2 }
}
Write-Host "The app did not answer yet. Run: docker compose logs web" -ForegroundColor Yellow
Read-Host "Press Enter to close"
