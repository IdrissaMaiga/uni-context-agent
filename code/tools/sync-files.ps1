# Copies the data volume of the laptop to the data volume of the server (deploy/README.md): the files
# under FILES_DIR of code/.env (original documents, block files and the BM25 index files that
# register-snapshot and the builds wrote on the laptop) go into the named volume `files` of the Compose
# project, which the web and worker containers mount at /data/files. Files already on the server are
# overwritten by the copy; nothing is deleted there. Nothing goes to any other host.
#   .\tools\sync-files.ps1
param()
$ErrorActionPreference = 'Continue'

$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
$value = { param($name) (Select-String -Path $envFile -Pattern "^$name=(.+)$").Matches[0].Groups[1].Value.Trim() }
$serverHost = & $value 'SERVER_HOST'
$user = & $value 'SERVER_USER'
$filesDir = & $value 'FILES_DIR'
$keySetting = (Select-String -Path $envFile -Pattern '^SERVER_SSH_KEY=(.+)$').Matches[0].Groups[1].Value.Trim()
$key = if ([IO.Path]::IsPathRooted($keySetting)) { $keySetting } else { Join-Path $root $keySetting }
$target = "$user@$serverHost"
$dir = '/opt/rag-assistant'

if (-not (Test-Path $filesDir)) { throw "FILES_DIR ($filesDir) does not exist" }

$work = Join-Path ([IO.Path]::GetTempPath()) "rag-files-$PID"
New-Item -ItemType Directory -Force $work | Out-Null
try {
    $archive = Join-Path $work 'files.tar.gz'
    tar -czf $archive -C $filesDir .
    if ($LASTEXITCODE -ne 0) { throw 'tar failed' }
    Write-Host "Sending $([math]::Round((Get-Item $archive).Length / 1MB, 1)) MiB of $filesDir to the files volume on the server."
    scp -i $key -q $archive "${target}:$dir/files.tar.gz"
    if ($LASTEXITCODE -ne 0) { throw 'scp failed' }
    # The volume is unpacked by a throwaway container that mounts it; the files belong to the node user
    # (uid 1000) of the application images
    $remote = "cd $dir && docker run --rm -v rag-assistant_files:/data/files -v ${dir}:/src:ro alpine:3.20 sh -c 'tar -xzf /src/files.tar.gz -C /data/files && chown -R 1000:1000 /data/files && du -sh /data/files' && rm files.tar.gz"
    ssh -i $key $target $remote
    if ($LASTEXITCODE -ne 0) { throw "the copy failed on the server (exit $LASTEXITCODE)" }
} finally {
    Remove-Item -Recurse -Force $work
}
