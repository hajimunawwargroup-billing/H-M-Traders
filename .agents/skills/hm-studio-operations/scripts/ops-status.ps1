param(
  [string]$LiveUrl = ""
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

$summary = @()
$invariantFailed = $false

function Add-OpsRow {
  param(
    [string]$Check,
    [string]$Status,
    [string]$Detail
  )
  $script:summary += [PSCustomObject]@{
    Check  = $Check
    Status = $Status
    Detail = $Detail
  }
}

try {
  Write-Output "=== H.M TRADERS Studio Operations Status ==="
  Write-Output "Root: $repoRoot"
  Write-Output "Time: $(Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK')"

  # 1. Task Backlog (project-tasks/hm-traders-tasklist.md)
  $taskListPath = Join-Path $repoRoot "project-tasks\hm-traders-tasklist.md"
  $openTasks = @()
  $doneCount = 0
  if (Test-Path $taskListPath) {
    $lines = Get-Content -Path $taskListPath
    foreach ($line in $lines) {
      if ($line -match '^\s*###\s*\[x\]') {
        $doneCount++
      } elseif ($line -match '^\s*###\s*\[\s\]\s*(.+)$') {
        $openTasks += $matches[1].Trim()
      }
    }
    $openCount = $openTasks.Count
    $backlogStatus = if ($openCount -eq 0) { "CLEAR" } else { "ACTIVE" }
    Add-OpsRow -Check "Task Backlog" -Status $backlogStatus -Detail "$doneCount completed, $openCount open"
  } else {
    Add-OpsRow -Check "Task Backlog" -Status "MISSING" -Detail "project-tasks/hm-traders-tasklist.md not found"
  }

  # 2. Git Hygiene
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $branchOut = & git branch --show-current 2>&1 | ForEach-Object { "$_" }
  $gitBranchExit = $LASTEXITCODE
  $statusOut = & git status --short 2>&1 | ForEach-Object { "$_" }
  $gitStatusExit = $LASTEXITCODE
  $logOut = & git log -n 5 --oneline 2>&1 | ForEach-Object { "$_" }
  $gitLogExit = $LASTEXITCODE
  $ErrorActionPreference = $prevEap

  if ($gitBranchExit -eq 0 -and $gitStatusExit -eq 0) {
    $branchName = ($branchOut | Select-Object -First 1).Trim()
    $dirtyLines = @($statusOut | Where-Object { $_.Trim().Length -gt 0 })
    $gitState = if ($dirtyLines.Count -eq 0) { "CLEAN" } else { "DIRTY" }
    $gitDetail = "branch=$branchName, modified=$($dirtyLines.Count)"
    Add-OpsRow -Check "Git Hygiene" -Status $gitState -Detail $gitDetail
  } else {
    Add-OpsRow -Check "Git Hygiene" -Status "WARN" -Detail "git command exited non-zero"
  }

  # 3. Test Suite Footprint
  $srcTests = @()
  if (Test-Path "src\utils") {
    $srcTests = @(Get-ChildItem -Path "src\utils" -Filter "*.test.ts" -ErrorAction SilentlyContinue)
  }
  $serverTests = @()
  if (Test-Path "server") {
    $serverTests = @(Get-ChildItem -Path "server" -Filter "*.test.ts" -ErrorAction SilentlyContinue)
  }
  $totalTestFiles = $srcTests.Count + $serverTests.Count
  Add-OpsRow -Check "Test Footprint" -Status "OK" -Detail "$totalTestFiles test files ($($srcTests.Count) src/utils, $($serverTests.Count) server)"

  # 4. Bundle Efficiency (dist/)
  $distAssets = Join-Path $repoRoot "dist\assets"
  $swPath = Join-Path $repoRoot "dist\sw.js"
  $swExists = Test-Path $swPath
  if (Test-Path $distAssets) {
    $jsFiles = @(Get-ChildItem -Path $distAssets -Filter "*.js" -ErrorAction SilentlyContinue | Sort-Object Length -Descending)
    if ($jsFiles.Count -gt 0) {
      $largest = $jsFiles[0]
      $sizeKB = [math]::Round($largest.Length / 1KB, 1)
      $sizeMB = [math]::Round($largest.Length / 1MB, 2)
      $bundleStatus = if ($sizeKB -gt 1500) { "OPTIMIZE" } else { "OK" }
      $swLabel = if ($swExists) { "sw.js present" } else { "sw.js MISSING" }
      Add-OpsRow -Check "Bundle Efficiency" -Status $bundleStatus -Detail "$($largest.Name): ${sizeKB} KB (${sizeMB} MB), $swLabel"
    } else {
      Add-OpsRow -Check "Bundle Efficiency" -Status "NOT BUILT" -Detail "No .js files in dist/assets"
    }
  } else {
    Add-OpsRow -Check "Bundle Efficiency" -Status "NOT BUILT" -Detail "dist/assets directory not found"
  }

  # 5. Security & Config Invariants
  # 5a. Ensure asi@industry.com is absent from runtime src/ (excluding *.test.ts) and firestore.rules
  $asiHits = @()
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  if (Test-Path "src") {
    $srcHits = @(Get-ChildItem -Path "src" -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike "*.test.ts" } | Select-String -Pattern "asi@industry\.com" -SimpleMatch:$false -ErrorAction SilentlyContinue)
    $asiHits += $srcHits
  }
  if (Test-Path "firestore.rules") {
    $ruleHits = @(Select-String -Path "firestore.rules" -Pattern "asi@industry\.com" -ErrorAction SilentlyContinue)
    $asiHits += $ruleHits
  }
  $ErrorActionPreference = $prevEap

  if ($asiHits.Count -eq 0) {
    Add-OpsRow -Check "Invariant: No Legacy Email" -Status "PASS" -Detail "asi@industry.com absent from runtime src/ and firestore.rules"
  } else {
    Add-OpsRow -Check "Invariant: No Legacy Email" -Status "FAIL" -Detail "Found $($asiHits.Count) occurrence(s) of asi@industry.com"
    $invariantFailed = $true
  }

  # 5b. Ensure vercel.json excludes /api/ in SPA rewrite
  $vercelPath = Join-Path $repoRoot "vercel.json"
  $vercelOk = $false
  if (Test-Path $vercelPath) {
    $vercelRaw = Get-Content -Path $vercelPath -Raw
    if ($vercelRaw -match '/\(\(\?!api/\)\.\*\)') {
      $vercelOk = $true
    }
  }
  if ($vercelOk) {
    Add-OpsRow -Check "Invariant: Vercel /api/" -Status "PASS" -Detail "SPA rewrite excludes /api/"
  } else {
    Add-OpsRow -Check "Invariant: Vercel /api/" -Status "FAIL" -Detail "Missing /((?!api/).*) rewrite exclusion in vercel.json"
    $invariantFailed = $true
  }

  # 5c. Ensure both whitelisted admin emails exist in src/utils/adminWhitelist.ts
  $whitelistPath = Join-Path $repoRoot "src\utils\adminWhitelist.ts"
  $hasPrimary = $false
  $hasSub = $false
  if (Test-Path $whitelistPath) {
    $wlRaw = Get-Content -Path $whitelistPath -Raw
    $hasPrimary = $wlRaw -match 'hajimunawwargroup@gmail\.com'
    $hasSub = $wlRaw -match 'mustafaischoolpakistan@gmail\.com'
  }
  if ($hasPrimary -and $hasSub) {
    Add-OpsRow -Check "Invariant: Admin Whitelist" -Status "PASS" -Detail "Primary & Sub-Admin present"
  } else {
    $missing = @()
    if (-not $hasPrimary) { $missing += "hajimunawwargroup@gmail.com" }
    if (-not $hasSub) { $missing += "mustafaischoolpakistan@gmail.com" }
    Add-OpsRow -Check "Invariant: Admin Whitelist" -Status "FAIL" -Detail ("Missing: " + ($missing -join ", "))
    $invariantFailed = $true
  }

  # 6. Optional Live Health Probe (-LiveUrl)
  if ($LiveUrl) {
    $base = $LiveUrl.TrimEnd("/")
    $times = @()
    $fails = 0
    $lastStatus = 0
    for ($i = 0; $i -lt 3; $i++) {
      $sw = [System.Diagnostics.Stopwatch]::StartNew()
      try {
        $res = Invoke-WebRequest -Uri "$base/api/health" -Method GET -UseBasicParsing -TimeoutSec 10 -ErrorAction Stop
        $sw.Stop()
        $lastStatus = $res.StatusCode
        if ($res.StatusCode -ne 200) { $fails++ }
        $times += $sw.ElapsedMilliseconds
      } catch {
        $sw.Stop()
        $fails++
        $times += 10000
      }
    }
    $avg = [math]::Round(($times | Measure-Object -Average).Average, 1)
    $liveStatus = if ($fails -eq 0 -and $lastStatus -eq 200) { "PASS" } else { "WARN" }
    Add-OpsRow -Check "Live /api/health" -Status $liveStatus -Detail "status=$lastStatus, fails=$fails/3, avg=${avg}ms"
  } else {
    Add-OpsRow -Check "Live /api/health" -Status "SKIPPED" -Detail "Pass -LiveUrl to probe production"
  }

  Write-Output ""
  Write-Output "=== Operations Snapshot ==="
  $summary | Format-Table -AutoSize

  if ($openTasks.Count -gt 0) {
    Write-Output "=== Open Backlog Tasks ==="
    foreach ($t in $openTasks) {
      Write-Output " - [ ] $t"
    }
    Write-Output ""
  }

  if ($gitLogExit -eq 0 -and $logOut) {
    Write-Output "=== Recent Commits (Last 5) ==="
    foreach ($c in $logOut) {
      Write-Output " $c"
    }
    Write-Output ""
  }

  if ($invariantFailed) {
    Write-Output "OPS STATUS RESULT: INVARIANT FAIL"
    exit 1
  } else {
    Write-Output "OPS STATUS RESULT: OK"
    exit 0
  }
} finally {
  Pop-Location
}
