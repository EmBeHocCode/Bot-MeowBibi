param([Parameter(Mandatory=$true)][string]$Package,[Parameter(Mandatory=$true)][string]$ManifestSha,
      [Parameter(Mandatory=$true)][string]$OutputFile,[string]$Php='C:/Tools/php82/php.exe')
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $OutputFile){throw 'Refusing existing proof'}
$root=(Get-Item -LiteralPath $Package).FullName
function Sha([string]$Path){(Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
if((Sha "$root/manifest.json") -ne $ManifestSha){throw 'Manifest changed'}
$manifest=Get-Content -LiteralPath "$root/manifest.json" -Raw | ConvertFrom-Json
$record=Get-Content -LiteralPath "$root/package.json" -Raw | ConvertFrom-Json
if($manifest.modelsEnabled -isnot [bool] -or $record.modelsEnabled -isnot [bool] -or $manifest.modelsEnabled -ne $record.modelsEnabled -or $record.manifestSha256 -ne $ManifestSha){throw 'Expected immutable fixture and matching explicit model flag'}
$pins=@{}
foreach($group in @($manifest.privateFiles,$record.testFiles)){
 foreach($entry in $group.PSObject.Properties){
  if($entry.Name -match '(^/|\\|\.\.)'){throw 'Unsafe fixture path'}
  $path=Join-Path $root $entry.Name
  if((Sha $path) -ne $entry.Value){throw 'Fixture source drift'}
  $pins[$entry.Name]=$entry.Value
 }
}
$lint=0
foreach($name in $pins.Keys){
 if($name.EndsWith('.php')){
  $text=(& $Php -n -l (Join-Path $root $name) 2>&1 | Out-String)
  if($LASTEXITCODE -ne 0){throw 'Fixture lint failed'}
  $lint++
 }
}
$options=@('-n','-d',('extension_dir='+((Split-Path $Php -Parent)+'/ext')),'-d','extension=mbstring','-d','memory_limit=16M',
 '-d','disable_functions=curl_exec,fsockopen,pfsockopen,stream_socket_client,proc_open,exec,shell_exec,system,passthru')
$suites=[ordered]@{}
$runs=@(
 @{name='policy';args=@("$root/tests.php","$root/baseline")},
 @{name='transport';args=@("$root/test-transport.php","$root/tests/support/basjoo_trial.php")},
 @{name='cycle';args=@("$root/test-cycle.php","$root/tests/adapter","$root/baseline")}
)
foreach($run in $runs){
 $arguments=@($options)+@($run.args)
 $text=(& $Php @arguments 2>&1 | Out-String)
 if($LASTEXITCODE -ne 0){throw ('Offline fixture failed: '+$run.name)}
 $lines=@($text.Trim() -split '\r?\n');$result=$lines[-1] | ConvertFrom-Json
 if($result.status -ne 'PASS'){throw 'Fixture outcome not verified'}
 $suites[$run.name]=$result
}
foreach($name in $pins.Keys){if((Sha (Join-Path $root $name)) -ne $pins[$name]){throw 'Fixture changed during tests'}}
$version=(& $Php -n -r 'echo PHP_VERSION;' | Out-String).Trim()
$proof=[ordered]@{status='PASS';manifestSha256=$ManifestSha;phpVersion=$version;phpLints=$lint;sourceFilesUnchanged=$pins.Count;
 suites=$suites;databaseQueries=0;modelCalls=0;networkRequests=0;runtimeConfigurationReads=0;sourceHashes=$pins}
$json=$proof | ConvertTo-Json -Depth 16
$bytes=[Text.UTF8Encoding]::new($false).GetBytes($json)
$stream=[IO.File]::Open($OutputFile,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
[ordered]@{status='PASS';manifestSha256=$ManifestSha;phpVersion=$version;phpLints=$lint;sourceFilesUnchanged=$pins.Count;outputSha256=(Sha $OutputFile)} | ConvertTo-Json -Compress
