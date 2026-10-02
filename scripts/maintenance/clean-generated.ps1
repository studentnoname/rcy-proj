param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..')).TrimEnd('\')
$prefix = $workspace + '\'
$artifactRoot = Join-Path $workspace 'artifacts'
$reportRoot = Join-Path $artifactRoot 'security-cleanup'
New-Item -ItemType Directory -Path $reportRoot -Force | Out-Null

# Explicit, regenerable output directories only. Source, credentials, Java used
# by the local emulators, current production release and all exports are excluded.
$relativeTargets = @(
  '.vite', 'coverage', 'dist-firebase',
  'artifacts/npm-cache', 'artifacts/emulator-cache',
  'artifacts/release-verification', 'artifacts/releases',
  'artifacts/deployment-tests', 'artifacts/free-check-dist',
  'artifacts/test-results', 'artifacts/free-browser-results',
  'artifacts/catalog-update/previous-e2e.spec.ts.txt',
  'artifacts/firebase-release.json'
)
$protected = @(
  'artifacts/security-cleanup', 'artifacts/free-deployment',
  'artifacts/supabase-backups', 'artifacts/local-data',
  'artifacts/firebase-config', 'artifacts/java'
) | ForEach-Object { [IO.Path]::GetFullPath((Join-Path $workspace $_)).TrimEnd('\') }
function Is-Protected([string]$path) {
  foreach ($dir in $protected) {
    if ($path -eq $dir -or $path.StartsWith($dir + '\', [StringComparison]::OrdinalIgnoreCase)) { return $true }
  }
  return $path -match '\\(firebase-export-[^\\]+|before-export)(\\|$)'
}
function Assert-Contained([string]$path) {
  if (-not $path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Cleanup path escaped workspace' }
  $item = Get-Item -LiteralPath $path -Force
  while ($item.FullName -ne $workspace) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Cleanup refuses links or junctions' }
    $item = Get-Item -LiteralPath (Split-Path -Parent $item.FullName) -Force
  }
}
$targets = @($relativeTargets | ForEach-Object {
  $resolved = [IO.Path]::GetFullPath((Join-Path $workspace $_))
  if (Test-Path -LiteralPath $resolved) { $resolved }
})
# Historical logs, screenshots and one-off helper scripts are not build inputs.
# Never descend into an export/backup or credential directory for deletion.
$oldFiles = @(Get-ChildItem -LiteralPath $artifactRoot -File -Recurse -Force | Where-Object {
  -not (Is-Protected $_.FullName) -and $_.Extension -in @('.log', '.png', '.mjs')
})
$targets += $oldFiles.FullName
$targets = @($targets | Sort-Object -Unique | Where-Object { -not (Is-Protected $_) })
$selected = @()
foreach ($target in $targets) {
  if (-not ($selected | Where-Object { $target.StartsWith($_ + '\', [StringComparison]::OrdinalIgnoreCase) })) { $selected += $target }
}
$files = @()
foreach ($target in $selected) {
  Assert-Contained $target
  $item = Get-Item -LiteralPath $target -Force
  if ($item.PSIsContainer) {
    $children = @(Get-ChildItem -LiteralPath $target -Recurse -Force)
    if ($children | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) { throw 'Cleanup refuses linked descendants' }
    $files += @($children | Where-Object { -not $_.PSIsContainer })
  } else { $files += $item }
}
$manifest = @($files | ForEach-Object { [pscustomobject]@{ path=$_.FullName.Substring($prefix.Length); bytes=$_.Length } })
$report = [ordered]@{ at=[DateTime]::UtcNow.ToString('o'); applied=[bool]$Apply; fileCount=$files.Count; bytes=($files | Measure-Object Length -Sum).Sum; files=$manifest }
$report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $reportRoot 'cleanup-manifest.json') -Encoding utf8
if ($Apply) {
  foreach ($target in $selected) {
    Assert-Contained $target
    Remove-Item -LiteralPath $target -Recurse -Force
  }
}
[pscustomobject]@{ applied=[bool]$Apply; files=$files.Count; MiB=[math]::Round($report.bytes/1MB,2); manifest='artifacts/security-cleanup/cleanup-manifest.json' } | ConvertTo-Json
