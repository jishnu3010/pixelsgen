<#
.SYNOPSIS
    Read-only pre-deployment sanity check for PIXELSGEN (free tier).
.DESCRIPTION
    Verifies local tooling, required config/doc files, .gitignore secret rules,
    valid vercel.json, and absence of obvious secrets in tracked templates.
    Never creates cloud resources or calls paid APIs.
.PARAMETER CheckVercel
    Also run `npx vercel whoami` (requires interactive login by Agent 0).
.PARAMETER RunChecks
    Also run npm typecheck, lint, test and build.
#>
[CmdletBinding()]
param(
    [switch]$CheckVercel,
    [switch]$RunChecks
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$script:failures = 0
$script:warnings = 0

function Write-Check {
    param([string]$Status, [string]$Message)
    $color = switch ($Status) {
        "PASS" { "Green" }
        "WARN" { "Yellow" }
        "FAIL" { "Red" }
        default { "Gray" }
    }
    Write-Host "[$Status] $Message" -ForegroundColor $color
    if ($Status -eq "FAIL") { $script:failures++ }
    if ($Status -eq "WARN") { $script:warnings++ }
}

Write-Host "PIXELSGEN deployment check - $root" -ForegroundColor Cyan

# Tooling
foreach ($tool in @("node", "npm", "python", "git")) {
    $cmd = Get-Command $tool -ErrorAction SilentlyContinue
    if ($null -eq $cmd) {
        Write-Check "FAIL" "$tool not found on PATH"
    } else {
        $version = & $tool --version 2>&1 | Select-Object -First 1
        Write-Check "PASS" "${tool}: $version"
    }
}

# Required files
$required = @(
    "next.config.ts",
    "vercel.json",
    ".env.example",
    ".gitignore",
    "README.md",
    "DEPLOYMENT.md",
    "PROJECT_EXECUTION.md",
    "CONTRACTS.md",
    ".github/workflows/ci.yml",
    "package.json"
)
foreach ($file in $required) {
    if (Test-Path -LiteralPath $file) {
        Write-Check "PASS" "Found $file"
    } else {
        Write-Check "FAIL" "Missing $file"
    }
}

if (Test-Path -LiteralPath "package-lock.json") {
    Write-Check "PASS" "package-lock.json present (npm ci / CI ready)"
} else {
    Write-Check "FAIL" "package-lock.json missing - run 'npm install' and commit it"
}

# vercel.json syntax + conservative settings
if (Test-Path -LiteralPath "vercel.json") {
    try {
        $vercel = Get-Content -LiteralPath "vercel.json" -Raw | ConvertFrom-Json
        Write-Check "PASS" "vercel.json parses; framework=$($vercel.framework), regions=$($vercel.regions -join ',')"
        if ($vercel.framework -ne "nextjs") { Write-Check "WARN" "vercel.json framework is not 'nextjs'" }
    } catch {
        Write-Check "FAIL" "vercel.json is invalid JSON: $($_.Exception.Message)"
    }
}

# .gitignore secret rules
$ignoreLines = @(Get-Content -LiteralPath ".gitignore")
foreach ($pattern in @("storage/", ".env", "!.env.example", ".vercel/", "coverage/", ".next/", "inference/__pycache__/")) {
    if ($ignoreLines -contains $pattern) {
        Write-Check "PASS" ".gitignore includes '$pattern'"
    } else {
        Write-Check "WARN" ".gitignore missing exact pattern '$pattern'"
    }
}

# Tracked file secret sanity
$tracked = @(git ls-files)
foreach ($secretFile in @(".env", ".env.local", ".env.production")) {
    if ($tracked -contains $secretFile) {
        Write-Check "FAIL" "$secretFile is tracked by git - remove with 'git rm --cached $secretFile'"
    }
}
$envExample = @(Get-Content -LiteralPath ".env.example")
foreach ($line in $envExample) {
    if ($line -match "^\s*(AUTH_SECRET|OPENAI_API_KEY|HF_TOKEN|DATABASE_URL|BLOB_READ_WRITE_TOKEN)\s*=\s*\S+") {
        Write-Check "FAIL" ".env.example contains a non-empty value for a secret field: $($Matches[1])"
    }
}
Write-Check "PASS" ".env.example template contains no literal secrets"

# Optional checks
if ($CheckVercel) {
    Write-Host "`nRunning Vercel identity check..." -ForegroundColor Cyan
    npx --yes vercel whoami
    if ($LASTEXITCODE -ne 0) { Write-Check "WARN" "Vercel CLI not authenticated - Agent 0 must run 'npx vercel login'" }
    else { Write-Check "PASS" "Vercel CLI authenticated" }
}

if ($RunChecks) {
    foreach ($scriptName in @("typecheck", "lint", "test", "build")) {
        Write-Host "`nRunning npm run $scriptName..." -ForegroundColor Cyan
        npm run $scriptName
        if ($LASTEXITCODE -ne 0) { Write-Check "FAIL" "npm run $scriptName failed" }
        else { Write-Check "PASS" "npm run $scriptName succeeded" }
    }
    Write-Host "`nRunning Python contract test..." -ForegroundColor Cyan
    python -m unittest inference.test_inference_contract -v
    if ($LASTEXITCODE -ne 0) { Write-Check "FAIL" "Python inference contract test failed" }
    else { Write-Check "PASS" "Python inference contract test succeeded" }
}

Write-Host "`nSummary: $script:failures failure(s), $script:warnings warning(s)." -ForegroundColor Cyan
if ($script:failures -gt 0) { exit 1 }
exit 0
