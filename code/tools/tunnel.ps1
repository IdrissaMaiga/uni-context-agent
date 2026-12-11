# Opens the SSH tunnel to the database on the server (deploy/README.md) in the background:
# local port 5433 forwards to the database container, which binds to localhost on the server.
# With -Web, local port 3100 also forwards to the web application (http://localhost:3100).
#   .\tools\tunnel.ps1          start (no-op when the port is already forwarded)
#   .\tools\tunnel.ps1 -Web     start the database tunnel and the web application tunnel
#   .\tools\tunnel.ps1 -Stop    stop the tunnels started here
param([switch]$Stop, [switch]$Web)

$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
$serverHost = (Select-String -Path $envFile -Pattern '^SERVER_HOST=(.+)$').Matches[0].Groups[1].Value.Trim()
$user = (Select-String -Path $envFile -Pattern '^SERVER_USER=(.+)$').Matches[0].Groups[1].Value.Trim()
$keySetting = (Select-String -Path $envFile -Pattern '^SERVER_SSH_KEY=(.+)$').Matches[0].Groups[1].Value.Trim()
$key = if ([IO.Path]::IsPathRooted($keySetting)) { $keySetting } else { Join-Path $root $keySetting }
$pidFile = Join-Path $root "tools\.tunnel.pid"
$webPidFile = Join-Path $root "tools\.tunnel-web.pid"

if ($Stop) {
    foreach ($file in @($pidFile, $webPidFile)) {
        if (Test-Path $file) {
            # Only an ssh process is stopped: a stale file may name a pid another process has since taken
            $process = Get-Process -Id (Get-Content $file) -ErrorAction SilentlyContinue
            if ($process -and $process.ProcessName -eq 'ssh') { Stop-Process -Id $process.Id -ErrorAction SilentlyContinue }
            Remove-Item $file
            Write-Host "Tunnel stopped ($(Split-Path -Leaf $file))."
        }
    }
    exit 0
}

# Starts one forward of a local port to the same port on the server's loopback, unless it is open
function Open-Forward([int]$port, [string]$file, [string]$label) {
    $listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if ($listening) {
        Write-Host "Port $port is already forwarded."
        return $true
    }
    $process = Start-Process -FilePath ssh -ArgumentList @("-i", $key, "-N", "-L", "${port}:127.0.0.1:${port}", "-o", "ServerAliveInterval=60", "-o", "ExitOnForwardFailure=yes", "$user@$serverHost") -WindowStyle Hidden -PassThru
    Set-Content -Path $file -Value $process.Id
    Start-Sleep -Seconds 2
    if ($process.HasExited) {
        Write-Host "The tunnel did not start (exit code $($process.ExitCode))." -ForegroundColor Red
        Remove-Item $file -ErrorAction SilentlyContinue
        return $false
    }
    Write-Host "Tunnel open: 127.0.0.1:$port -> server $label (process $($process.Id))."
    return $true
}

if (-not (Open-Forward 5433 $pidFile 'database')) { exit 1 }
if ($Web -and -not (Open-Forward 3100 $webPidFile 'web application')) { exit 1 }
