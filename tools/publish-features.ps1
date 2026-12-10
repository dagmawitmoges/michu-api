<#
.SYNOPSIS
  Publishes Michu to a separate GitHub repository one feature at a time.

.DESCRIPTION
  Each run copies the files of the NEXT unpublished feature (from tools\features.json)
  into a separate publish folder, commits them as one commit with the git identity you
  give, and pushes. Run it once a day by hand, or register a scheduled task so every
  feature gets its own commit on its own day. Dates are the real run dates.

  Progress is read from the publish repo itself: a feature counts as published when a
  commit with its message exists there. So the script is safe to run again at any time.

.EXAMPLE
  # One feature now (first run creates the repo and remote):
  .\tools\publish-features.ps1 -Target D:\michu-publish -RemoteUrl https://OTHERUSER@github.com/OTHERUSER/michu.git -GitName "Other Name" -GitEmail other@example.com

.EXAMPLE
  # Same, then once a day at 10:00 until all features are out:
  .\tools\publish-features.ps1 ...same args... -RegisterTask -At 10:00

.EXAMPLE
  .\tools\publish-features.ps1 -Target D:\michu-publish -Status
  .\tools\publish-features.ps1 -UnregisterTask
#>
[CmdletBinding()]
param(
  [string]$Source,
  [string]$Target,          # default: a michu-publish folder next to the project
  [string]$RemoteUrl,
  [string]$GitName,
  [string]$GitEmail,
  [string]$Branch = 'main',
  [switch]$NoPush,          # commit locally only (dry run)
  [switch]$Status,          # show what is published and what is next, change nothing
  [switch]$RegisterTask,    # also run this script on a schedule
  [string]$At = '10:00',
  [int]$EveryDays = 1,
  [switch]$UnregisterTask,
  [string]$TaskName = 'Michu publish features'
)

$ErrorActionPreference = 'Stop'
$ScriptPath = $MyInvocation.MyCommand.Path
if (-not $ScriptPath) { $ScriptPath = $PSCommandPath }
if (-not $ScriptPath) { $ScriptPath = Join-Path (Get-Location).Path 'tools\publish-features.ps1' }
$ScriptDir = Split-Path -Parent $ScriptPath
if (-not $Source) { $Source = Split-Path -Parent $ScriptDir }
if (-not $Target) { $Target = Join-Path (Split-Path -Parent $Source) 'michu-publish' }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'Git is not installed. Get it from https://git-scm.com/download/win and open a new PowerShell window.' }
$LogFile = Join-Path $ScriptDir 'publish.log'

function Write-Log([string]$Text) {
  $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Text
  Write-Host $line
  Add-Content -Path $LogFile -Value $line -Encoding utf8
}

function Invoke-Git {
  & git -C $Target @args
  if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed (exit $LASTEXITCODE)" }
}

if ($UnregisterTask) {
  try { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop; Write-Log "Removed scheduled task '$TaskName'." }
  catch { Write-Host "No scheduled task named '$TaskName'." }
  return
}

# Windows PowerShell 5.1 hands a JSON array over as one object: unroll it.
$features = @((Get-Content -Raw -Path (Join-Path $ScriptDir 'features.json') | ConvertFrom-Json) | ForEach-Object { $_ })

# Which features are already in the publish repo?
$done = @()
if (Test-Path (Join-Path $Target '.git')) {
  & git -C $Target rev-parse -q --verify HEAD | Out-Null
  if ($LASTEXITCODE -eq 0) { $done = @(& git -C $Target log --format=%s) }
}
$next = $null
$index = 0
foreach ($f in $features) {
  $index++
  if ($done -notcontains $f.message) { $next = $f; break }
}

if ($Status) {
  $i = 0
  foreach ($f in $features) {
    $i++
    $mark = if ($done -contains $f.message) { 'done' } elseif ($f -eq $next) { 'NEXT' } else { '    ' }
    Write-Host ('[{0}] {1,2}. {2}' -f $mark, $i, $f.message)
  }
  return
}

if ($RegisterTask) {
  if (-not $RemoteUrl -or -not $GitName -or -not $GitEmail) { throw 'RegisterTask needs -RemoteUrl, -GitName and -GitEmail.' }
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$ScriptPath`"",
    '-Source', "`"$Source`"", '-Target', "`"$Target`"", '-RemoteUrl', "`"$RemoteUrl`"",
    '-GitName', "`"$GitName`"", '-GitEmail', "`"$GitEmail`"", '-Branch', $Branch) -join ' '
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $argList
  # First run is $EveryDays days from today, so registering never adds a second commit today.
  $first = [datetime]::Today.AddDays($EveryDays) + [timespan]::Parse($At)
  $trigger = New-ScheduledTaskTrigger -Daily -DaysInterval $EveryDays -At $first
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Write-Log ("Scheduled task '{0}': every {1} day(s) at {2}, first on {3:yyyy-MM-dd}." -f $TaskName, $EveryDays, $At, $first)
  return
}

if (-not $next) {
  Write-Log 'All features are published. Nothing to do.'
  try { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop; Write-Log "Removed scheduled task '$TaskName'." } catch { }
  return
}

# First run: create the publish repo with the other account's identity.
if (-not (Test-Path (Join-Path $Target '.git'))) {
  if (-not $GitName -or -not $GitEmail) { throw 'The first run needs -GitName and -GitEmail.' }
  New-Item -ItemType Directory -Force -Path $Target | Out-Null
  & git init -b $Branch $Target | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'git init failed' }
  & git -C $Target config core.autocrlf false   # keep the files' LF endings
  Write-Log "Created repo $Target"
}
if ($GitName) { Invoke-Git config user.name $GitName }
if ($GitEmail) { Invoke-Git config user.email $GitEmail }
if ($RemoteUrl) {
  $remotes = @(& git -C $Target remote)
  if ($remotes -contains 'origin') { Invoke-Git remote set-url origin $RemoteUrl } else { Invoke-Git remote add origin $RemoteUrl }
}

# Copy this feature's files, exactly as they are in the source.
foreach ($p in $next.paths) {
  $from = Join-Path $Source $p
  if (-not (Test-Path $from -PathType Leaf)) { throw "Missing file in source: $p" }
  $to = Join-Path $Target $p
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to) | Out-Null
  Copy-Item -LiteralPath $from -Destination $to -Force
}

Invoke-Git add -- @($next.paths)
& git -C $Target diff --cached --quiet
if ($LASTEXITCODE -eq 0) {
  Write-Log "Feature $index has no changes to commit: $($next.message)"
  return
}
Invoke-Git commit -q -m $next.message
Write-Log ("Committed feature {0}/{1}: {2}" -f $index, $features.Count, $next.message)

if ($NoPush) { Write-Log 'NoPush: not pushed.'; return }
$remotes = @(& git -C $Target remote)
if ($remotes -notcontains 'origin') { Write-Log 'No remote set (use -RemoteUrl). Not pushed.'; return }
Invoke-Git push -u origin $Branch
Write-Log "Pushed to $((& git -C $Target remote get-url origin))"
