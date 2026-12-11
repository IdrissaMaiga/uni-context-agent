# Deploys the web application and the ingestion worker to the server (deploy/README.md). It packs the workspace sources the
# image needs (the files git tracks or would track under the paths below, so nothing ignored, such
# as .env, the key, the corpus or node_modules, is sent), copies them with the Compose file and
# the server scripts to /opt/rag-assistant, and runs deploy/update-web.sh there, which builds the two
# images and replaces the web and worker containers only. The database container is not recreated
# (--no-deps), and nothing goes to any other host.
#   .\tools\deploy-web.ps1
param()
# Native commands are checked by their exit codes: under 'Stop', Windows PowerShell would turn the
# progress lines docker writes to standard error into terminating errors
$ErrorActionPreference = 'Continue'

$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
$serverHost = (Select-String -Path $envFile -Pattern '^SERVER_HOST=(.+)$').Matches[0].Groups[1].Value.Trim()
$user = (Select-String -Path $envFile -Pattern '^SERVER_USER=(.+)$').Matches[0].Groups[1].Value.Trim()
$keySetting = (Select-String -Path $envFile -Pattern '^SERVER_SSH_KEY=(.+)$').Matches[0].Groups[1].Value.Trim()
$key = if ([IO.Path]::IsPathRooted($keySetting)) { $keySetting } else { Join-Path $root $keySetting }
$target = "$user@$serverHost"
$dir = '/opt/rag-assistant'

$paths = @('package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', '.dockerignore', 'tsconfig.base.json', 'apps/web', 'apps/worker', 'packages')
$files = git -C $root ls-files --cached --others --exclude-standard -- $paths | Where-Object { Test-Path -LiteralPath (Join-Path $root $_) }
if (-not $files) { throw 'no files to send' }

$work = Join-Path ([IO.Path]::GetTempPath()) "rag-deploy-$PID"
New-Item -ItemType Directory -Force $work | Out-Null
try {
    $list = Join-Path $work 'files.txt'
    $archive = Join-Path $work 'src.tar.gz'
    # LF line ends and no byte-order mark, which tar's file list needs
    [IO.File]::WriteAllText($list, (($files -join "`n") + "`n"))
    tar -czf $archive -C $root -T $list
    if ($LASTEXITCODE -ne 0) { throw 'tar failed' }
    Write-Host "Sending $($files.Count) files ($([math]::Round((Get-Item $archive).Length / 1KB)) KiB) to $dir/src."

    scp -i $key -q $archive (Join-Path $root 'deploy/compose.yaml') (Join-Path $root 'deploy/backup.sh') (Join-Path $root 'deploy/update-web.sh') "${target}:$dir/"
    if ($LASTEXITCODE -ne 0) { throw 'scp failed' }
    ssh -i $key $target "sh $dir/update-web.sh"
    if ($LASTEXITCODE -ne 0) { throw "the deployment failed on the server (exit $LASTEXITCODE)" }
} finally {
    Remove-Item -Recurse -Force $work
}
