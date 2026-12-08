# Daily maintenance for Global Asset Watch:
#   1. pull, 2. fetch data + analytics (+ journal entry), 3. health check,
#   4. commit & push (GitHub Pages rebuilds on push), 5. verify the live site.
# Run by Windows Task Scheduler (task "global-asset-watch update"), Tue-Sat 07:30 Taipei,
# i.e. after the US close. Logs: logs\update-YYYY-MM.log, last status: logs\status.json
$ErrorActionPreference = 'Continue'
$repo   = Split-Path -Parent $PSScriptRoot
$python = 'C:\Users\liuch\AppData\Local\Programs\Python\Python313\python.exe'
$git    = 'C:\Program Files\Git\cmd\git.exe'
$logDir = Join-Path $repo 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("update-{0:yyyy-MM}.log" -f (Get-Date))
$status = [ordered]@{ started = (Get-Date).ToString('s'); ok = $false; problems = @() }

function Write-Log($msg) { "{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $msg | Out-File $log -Append -Encoding utf8 }

Set-Location $repo
$env:PYTHONIOENCODING = 'utf-8'
Write-Log '--- start'

& $git pull --rebase --quiet origin main 2>&1 | ForEach-Object { Write-Log "git pull: $_" }

$out = & $python scripts\fetch.py 2>&1
$code = $LASTEXITCODE
$out | Select-Object -Last 10 | ForEach-Object { Write-Log "fetch: $_" }
Write-Log "fetch exit $code"
if ($code -ne 0) { $status.problems += "fetch exit $code" }

# ---- health check: JSON parses, enough assets, S&P 500 data not stale
try {
  $d = Get-Content (Join-Path $repo 'data\watch.json') -Raw -Encoding utf8 | ConvertFrom-Json
  $spx = $d.assets | Where-Object { $_.id -eq '^GSPC' }
  $age = ((Get-Date) - [datetime]$spx.last_date).TotalDays
  $status.assets = $d.assets.Count
  $status.failed = @($d.failed)
  $status.data_date = $spx.last_date
  if ($d.assets.Count -lt 35) { $status.problems += "only $($d.assets.Count) assets" }
  if ($age -gt 5) { $status.problems += "S&P 500 data is $([math]::Round($age)) days old" }
  if (@($d.failed).Count -gt 0) { $status.problems += "failed: $($d.failed -join ', ')" }
  if (-not $d.alloc) { $status.problems += 'alloc block missing (一億美元配置)' }
} catch { $status.problems += "watch.json unreadable: $_" }

& $git add data
& $git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
  $msg = "data: update {0:yyyy-MM-dd HH:mm}" -f (Get-Date)
  & $git commit --quiet -m $msg 2>&1 | ForEach-Object { Write-Log "git commit: $_" }
  & $git push --quiet origin main 2>&1 | ForEach-Object { Write-Log "git push: $_" }
  Write-Log "push exit $LASTEXITCODE"
  if ($LASTEXITCODE -ne 0) { $status.problems += 'git push failed' }
} else { Write-Log 'no data changes' }

# ---- verify the live site answers (Pages may take a minute to rebuild)
try {
  Start-Sleep -Seconds 60
  $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 30 'https://a.moneyflow.tw/data/journal.json'
  $status.live_http = $r.StatusCode
} catch { $status.problems += "live site check failed: $_" }

$status.ok = ($status.problems.Count -eq 0)
$status.finished = (Get-Date).ToString('s')
$status | ConvertTo-Json -Depth 4 | Out-File (Join-Path $logDir 'status.json') -Encoding utf8
Write-Log ("status ok={0} problems={1}" -f $status.ok, ($status.problems -join '; '))
Write-Log '--- end'
exit $code
