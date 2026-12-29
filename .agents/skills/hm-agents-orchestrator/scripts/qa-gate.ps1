param(
  [string]$LiveUrl = "",
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

# Ensure Node.js is available on Windows even when missing from default PATH
if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) {
  if (Test-Path "C:\Program Files\nodejs\node.exe") {
    $env:Path = "C:\Program Files\nodejs;" + $env:Path
  }
}

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..\..\..")
Push-Location $repoRoot

$results = @()
$overallFailed = $false

function Add-GateResult {
  param(
    [string]$Name,
    [bool]$Passed,
    [string]$Detail
  )
  $status = if ($Passed) { "PASS" } else { "FAIL" }
  $script:results += [PSCustomObject]@{
    Gate   = $Name
    Status = $status
    Detail = $Detail
  }
  if (-not $Passed) {
    $script:overallFailed = $true
  }
}

try {
  Write-Output "=== H.M TRADERS QA Gate ==="
  Write-Output "Root: $repoRoot"

  # 1. Firestore Security Rules ESLint
  Write-Output ""
  Write-Output "[1/5] Checking firestore.rules with ESLint..."
  & npx.cmd eslint firestore.rules
  if ($LASTEXITCODE -eq 0) {
    Add-GateResult -Name "firestore.rules ESLint" -Passed $true -Detail "0 errors"
  } else {
    Add-GateResult -Name "firestore.rules ESLint" -Passed $false -Detail "exit=$LASTEXITCODE"
  }

  # 2. TypeScript Type Check
  Write-Output ""
  Write-Output "[2/5] Running TypeScript lint (tsc --noEmit)..."
  & npm.cmd run lint
  if ($LASTEXITCODE -eq 0) {
    Add-GateResult -Name "TypeScript (tsc --noEmit)" -Passed $true -Detail "0 errors"
  } else {
    Add-GateResult -Name "TypeScript (tsc --noEmit)" -Passed $false -Detail "exit=$LASTEXITCODE"
  }

  # 3. Unit & Regression Tests
  Write-Output ""
  Write-Output "[3/5] Running unit & regression tests..."
  $testFiles = Get-ChildItem -Path "src/utils" -Filter "*.test.ts" | ForEach-Object { $_.FullName }
  $serverTest = Join-Path $repoRoot "server\assistant.test.ts"
  if (Test-Path $serverTest) {
    $testFiles = @($testFiles) + @($serverTest)
  }
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $testOutput = & npx.cmd tsx --test $testFiles 2>&1 | ForEach-Object { "$_" }
  $testExit = $LASTEXITCODE
  $ErrorActionPreference = $prevEap
  $testOutput | Select-Object -Last 12 | ForEach-Object { Write-Output $_ }
  $summaryLine = ($testOutput | Select-String -Pattern "pass\s+\d+|fail\s+\d+" | ForEach-Object { $_.Line.Trim() }) -join ", "
  if (-not $summaryLine) { $summaryLine = "exit=$testExit" }
  Add-GateResult -Name "Unit & Regression Tests" -Passed ($testExit -eq 0) -Detail $summaryLine

  # 4. Production Vite + PWA Build
  if ($SkipBuild) {
    Add-GateResult -Name "Production Build" -Passed $true -Detail "SKIPPED (-SkipBuild)"
  } else {
    Write-Output ""
    Write-Output "[4/5] Running production Vite + PWA build..."
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $buildOutput = & npm.cmd run build 2>&1 | ForEach-Object { "$_" }
    $buildExit = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    $buildOutput | Select-Object -Last 12 | ForEach-Object { Write-Output $_ }
    $distOk = ($buildExit -eq 0) -and (Test-Path "dist/index.html") -and (Test-Path "dist/sw.js")
    $detail = if ($distOk) { "dist/index.html + dist/sw.js generated" } else { "exit=$buildExit" }
    Add-GateResult -Name "Production Build" -Passed $distOk -Detail $detail
  }

  # 5. Optional Live Vercel Production Probe
  if ($LiveUrl) {
    $base = $LiveUrl.TrimEnd("/")
    Write-Output ""
    Write-Output "[5/5] Probing live deployment: $base ..."
    $routeOk = $true
    $routeNotes = @()
    foreach ($ep in @("/", "/dashboard", "/hm-traders-header.jpg", "/sw.js", "/api/health")) {
      try {
        $res = Invoke-WebRequest -Uri "$base$ep" -Method GET -UseBasicParsing -TimeoutSec 15 -ErrorAction Stop
        if ($res.StatusCode -ne 200) {
          $routeOk = $false
          $routeNotes += "$ep=$($res.StatusCode)"
        }
      } catch {
        $routeOk = $false
        $routeNotes += "$ep=ERR"
      }
    }

    # Verify /api/ai/assistant validates empty POST with 400 (not 500 or SPA HTML)
    $aiStatus = 0
    try {
      $aiRes = Invoke-WebRequest -Uri "$base/api/ai/assistant" -Method POST -Body "{}" -ContentType "application/json" -UseBasicParsing -TimeoutSec 15 -ErrorAction Stop
      $aiStatus = $aiRes.StatusCode
    } catch {
      if ($_.Exception.Response) {
        $aiStatus = [int]$_.Exception.Response.StatusCode
      }
    }
    if ($aiStatus -ne 400) {
      $routeOk = $false
      $routeNotes += "/api/ai/assistant=$aiStatus"
    }

    # 5x latency sample on /api/health
    $times = @()
    $fails = 0
    for ($i = 0; $i -lt 5; $i++) {
      $sw = [System.Diagnostics.Stopwatch]::StartNew()
      try {
        $null = Invoke-WebRequest -Uri "$base/api/health" -Method GET -UseBasicParsing -TimeoutSec 10 -ErrorAction Stop
        $sw.Stop()
        $times += $sw.ElapsedMilliseconds
      } catch {
        $sw.Stop()
        $fails++
        $times += 10000
      }
    }
    $sorted = $times | Sort-Object
    $avg = [math]::Round(($times | Measure-Object -Average).Average, 1)
    $p95 = $sorted[[math]::Min($sorted.Count - 1, [math]::Floor($sorted.Count * 0.95))]
    if ($fails -gt 0) { $routeOk = $false }

    $liveDetail = if ($routeOk) {
      "all routes 200, ai=400, avg=${avg}ms, p95=${p95}ms"
    } else {
      "issues: " + ($routeNotes -join "; ") + ", fails=$fails/5"
    }
    Add-GateResult -Name "Live Vercel Probe" -Passed $routeOk -Detail $liveDetail
  } else {
    Add-GateResult -Name "Live Vercel Probe" -Passed $true -Detail "SKIPPED (pass -LiveUrl)"
  }

  Write-Output ""
  Write-Output "=== QA Gate Summary ==="
  $results | Format-Table -AutoSize

  if ($overallFailed) {
    Write-Output "QA GATE RESULT: FAIL"
    exit 1
  } else {
    Write-Output "QA GATE RESULT: PASS"
    exit 0
  }
} finally {
  Pop-Location
}
