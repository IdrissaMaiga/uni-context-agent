# build.ps1: compile the thesis locally with MiKTeX (latexmk + pdflatex + biber)
#
#   .\build.ps1                 compile main.tex
#   .\build.ps1 -Clean          remove build artefacts (keeps the PDF)
#   .\build.ps1 -CleanAll       remove build artefacts including the PDF
#   .\build.ps1 -File other.tex compile another document
#
param(
    [switch]$Clean,
    [switch]$CleanAll,
    [string]$File = "main.tex"
)

$ErrorActionPreference = "Stop"
$miktex = "C:\Program Files\MiKTeX\miktex\bin\x64"
if (Test-Path $miktex) {
    $env:PATH = "$miktex;$env:PATH"
}
if (-not (Get-Command latexmk -ErrorAction SilentlyContinue)) {
    Write-Error "latexmk not found. Install MiKTeX or put its bin directory on PATH."
    exit 1
}
# MiKTeX's latexmk.exe needs a Perl interpreter; Git for Windows ships one in
# <Git>\usr\bin (that is why the build works from Git Bash but not from a
# plain PowerShell prompt). Append it to PATH when no perl is visible.
if (-not (Get-Command perl -ErrorAction SilentlyContinue)) {
    $git = Get-Command git -ErrorAction SilentlyContinue
    if ($git) {
        # git.exe may live in <Git>\cmd, <Git>\bin or <Git>\mingw64\bin: walk up
        $dir = Split-Path $git.Source -Parent
        for ($i = 0; $i -lt 4 -and $dir; $i++) {
            $gitUsrBin = Join-Path $dir "usr\bin"
            if (Test-Path (Join-Path $gitUsrBin "perl.exe")) {
                $env:PATH = "$env:PATH;$gitUsrBin"
                break
            }
            $dir = Split-Path $dir -Parent
        }
    }
}
if (-not (Get-Command perl -ErrorAction SilentlyContinue)) {
    Write-Error "perl not found (needed by latexmk). Install Perl or Git for Windows, or run build.sh from Git Bash."
    exit 1
}

# The script may be started from anywhere (the project root, a parent shell,
# an editor task): a relative -File is taken from the caller's directory when
# it exists there, otherwise from the directory holding this script, which is
# also where the default main.tex lives.
if (Test-Path -LiteralPath $File) {
    $target = (Resolve-Path -LiteralPath $File).Path
} else {
    $target = Join-Path $PSScriptRoot $File
}
if (-not (Test-Path -LiteralPath $target)) {
    Write-Error "No such document: $File"
    exit 1
}

$dir = Split-Path $target -Parent
$name = Split-Path $target -Leaf
$code = 1
Push-Location $dir
try {
    if ($CleanAll) {
        latexmk -C $name
    } elseif ($Clean) {
        latexmk -c $name
    } else {
        # -g forces a full rebuild so that added/removed signed scans (checked
        # with \IfFileExists in thesis.sty) are always picked up
        latexmk -g -pdf -interaction=nonstopmode -halt-on-error $name
    }
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $code
