$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'catalog_push.ps1')
$binding=[pscustomobject]@{agent_id='agt_000000000001';workspace_id=2}
$checks=0
function Check([bool]$Okay){if(!$Okay){throw 'Catalog sender fixture failed'}; $script:checks++}
$valid=[ordered]@{source='vynx_public_catalog_v1';purpose='public_reference';audience='public';agent_id=$binding.agent_id;workspace_id=2;plans=@();name='Gói thử nghiệm'}
$text=$valid|ConvertTo-Json -Compress
$result=Test-CatalogEnvelope $text $binding
Check ([Text.Encoding]::UTF8.GetString($result.Bytes) -ceq $text)
foreach($key in @('source','purpose','audience','agent_id','workspace_id')){
    $bad=[ordered]@{}
    foreach($k in $valid.Keys){$bad[$k]=$valid[$k]}
    $bad[$key]=if($key -eq 'workspace_id'){1}else{'invalid'}
    $rejected=$false
    try{Test-CatalogEnvelope ($bad|ConvertTo-Json -Compress) $binding|Out-Null}catch{$rejected=$true}
    Check $rejected
}
foreach($bad in @('',('x'*262145),'not json')){
    $rejected=$false
    try{Test-CatalogEnvelope $bad $binding|Out-Null}catch{$rejected=$true}
    Check $rejected
}
$scratch=Join-Path ([IO.Path]::GetTempPath()) ('catalog-status-test-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch|Out-Null
try{
    Write-CatalogStatus $scratch @{success=$true;revision='one'}
    Write-CatalogStatus $scratch @{success=$true;revision='two'}
    $status=Get-Content -LiteralPath (Join-Path $scratch 'latest-status.json') -Raw|ConvertFrom-Json
    Check ($status.revision -eq 'two')
    Check (!(Test-Path -LiteralPath (Join-Path $scratch 'latest-status.json.new')))
}finally{
    Remove-Item -LiteralPath (Join-Path $scratch 'latest-status.json')
    Remove-Item -LiteralPath $scratch
}
Write-Output "PASS: $checks isolated sender checks; no network, config, key or provider access"
