param([Parameter(Mandatory=$true)][string]$Payload,[Parameter(Mandatory=$true)][string]$AppRoot)
$ErrorActionPreference='Stop'
$manifest=Get-Content -Raw -LiteralPath (Join-Path $Payload 'manifest.json') | ConvertFrom-Json
$root=(Resolve-Path -LiteralPath $AppRoot).Path
foreach($entry in $manifest.production_baseline.PSObject.Properties){
    $path=Join-Path $root $entry.Name
    if(!(Test-Path -LiteralPath $path -PathType Leaf) -or (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant() -ne $entry.Value){throw 'Deployed baseline changed; re-audit before installation.'}
}
foreach($entry in $manifest.overlay){
    $source=Join-Path (Join-Path $Payload 'overlay') $entry.path
    if((Get-FileHash -Algorithm SHA256 -LiteralPath $source).Hash.ToLowerInvariant() -ne $entry.sha256){throw 'Payload checksum mismatch.'}
    if(!$manifest.production_baseline.PSObject.Properties[$entry.path]){
        $target=Join-Path $root $entry.path
        if((Test-Path -LiteralPath $target) -and (Get-FileHash -Algorithm SHA256 -LiteralPath $target).Hash.ToLowerInvariant() -ne $entry.sha256){throw 'New-file collision; do not overwrite an existing helper.'}
    }
}
foreach($entry in $manifest.auxiliary){
    $source=Join-Path $Payload $entry.path
    if((Get-FileHash -Algorithm SHA256 -LiteralPath $source).Hash.ToLowerInvariant() -ne $entry.sha256){throw 'Entry/template checksum mismatch.'}
}
'PASS read-only baseline/payload checks. No file, process, config or database changed.'
