param([ValidateSet('preflight','install','verify')][string]$Mode='preflight')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$Store='C:\Sites\VynxCloud-secrets\admin-reference'
$Root='C:\Sites\VynxCloud'
$Php='C:\Tools\php82\php.exe'
$TaskName='VynxAdminReferenceRefresh'
$Owner='Vynx approved-source refresh v1; metadata only; no DB/network/model'
$PublisherSha='d011b23797a6661bc12b199c2cbdbdb8a21fa5721d7bf76f95f0a120cca10edc'
function Hash($p){(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
function PrivatePath($p){
    $item=Get-Item -LiteralPath $p -Force
    while($item){
        if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Private path reparse rejected'}
        if($item -is [IO.DirectoryInfo]){$item=$item.Parent}else{$item=$item.Directory}
    }
    $operator=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    foreach($a in (Get-Acl -LiteralPath $p).Access){
        $sid=$a.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
        if($a.AccessControlType -eq 'Allow' -and $sid -notin @('S-1-5-18','S-1-5-32-544',$operator)){throw 'Private ACL rejected'}
    }
}
PrivatePath $Store
PrivatePath (Join-Path $Store 'config.json')
$config=Get-Content -LiteralPath (Join-Path $Store 'config.json') -Raw|ConvertFrom-Json
if($config.enabled -ne $true -or $config.appRoot -ne $Root -or $config.storeRoot -ne $Store -or
    $config.approvedContentDigest -notmatch '^[a-f0-9]{64}$' -or $config.sourceManifestSha256 -notmatch '^[a-f0-9]{64}$' -or
    $config.bundleName -ne ('bundle-'+$config.approvedContentDigest+'.json') -or $config.receiptName -ne 'observation.json'){
    throw 'Active approved configuration required'
}
$Bundle=Join-Path $Store $config.bundleName
$Manifest=Join-Path $Store 'approved-source-manifest.json'
$Publisher=Join-Path $Store 'refresh-reference.php'
foreach($p in @($Bundle,$Manifest,$Publisher)){PrivatePath $p}
if((Hash $Bundle) -ne $config.approvedContentDigest -or (Hash $Manifest) -ne $config.sourceManifestSha256 -or
    (Hash $Publisher) -ne $PublisherSha){throw 'Approved publisher artifacts changed'}
if([TimeZoneInfo]::Local.Id -ne 'UTC'){throw 'Re-review schedule conversion for non-UTC server'}
$arguments='-n -d memory_limit=16M "'+$Publisher+'" "'+$Root+'" "'+$Bundle+'" '+$config.approvedContentDigest+' "'+$Manifest+'" '+$config.sourceManifestSha256+' "'+(Join-Path $Store 'observation.json')+'"'
$existing=Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if($existing -and ($existing.Description -ne $Owner -or $existing.Actions.Count -ne 1 -or
    $existing.Actions[0].Execute -ne $Php -or $existing.Actions[0].Arguments -ne $arguments)){
    throw 'Existing task is not owned by this release'
}
if($Mode -eq 'preflight'){
    [pscustomobject]@{passed=$true;mode=$Mode;existing=[bool]$existing;vietnamTime='03:15';serverUtcTime='20:15';memoryLimitMiB=16;writes=0}|ConvertTo-Json -Compress
    exit 0
}
if($Mode -eq 'install'){
    if($existing){throw 'Task already exists; no overwrite'}
    if((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory -lt 65536){throw 'Insufficient one-shot headroom'}
    $action=New-ScheduledTaskAction -Execute $Php -Argument $arguments -WorkingDirectory $Store
    $trigger=New-ScheduledTaskTrigger -Daily -At '20:15'
    $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Seconds 60) -MultipleInstances IgnoreNew -StartWhenAvailable -Hidden -Priority 7
    $principal=New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description $Owner|Out-Null
    try{
        $started=Get-Date
        Start-ScheduledTask -TaskName $TaskName
        for($i=0;$i -lt 20;$i++){
            Start-Sleep -Seconds 1
            $info=Get-ScheduledTaskInfo -TaskName $TaskName
            $state=(Get-ScheduledTask -TaskName $TaskName).State
            if($info.LastRunTime -ge $started.AddSeconds(-2) -and $state -ne 'Running'){break}
        }
        if($info.LastRunTime -lt $started.AddSeconds(-2) -or $info.LastTaskResult -ne 0 -or $state -eq 'Running'){
            throw 'First scheduled refresh did not complete successfully'
        }
    }catch{
        Disable-ScheduledTask -TaskName $TaskName|Out-Null
        throw
    }
}
$task=Get-ScheduledTask -TaskName $TaskName
$info=Get-ScheduledTaskInfo -TaskName $TaskName
if($task.State -eq 'Disabled' -or $info.LastTaskResult -ne 0 -or
    [Xml.XmlConvert]::ToTimeSpan($task.Settings.ExecutionTimeLimit).TotalSeconds -ne 60 -or
    $task.Settings.MultipleInstances -ne 2){
    throw 'Scheduled refresh acceptance failed'
}
$receipt=Get-Content -LiteralPath (Join-Path $Store 'observation.json') -Raw|ConvertFrom-Json
if($receipt.baseSha256 -ne $config.approvedContentDigest -or $receipt.sourceManifestSha256 -ne $config.sourceManifestSha256){throw 'Receipt binding mismatch'}
[pscustomobject]@{passed=$true;mode=$Mode;task=$TaskName;state=[string]$task.State;lastResult=$info.LastTaskResult;
    nextRunUtc=$info.NextRunTime.ToUniversalTime().ToString('o');vietnamTime='03:15';memoryLimitMiB=16;maxSeconds=60;
    observedAt=$receipt.observedAt;expiresAt=$receipt.expiresAt;models=0;databaseQueries=0}|ConvertTo-Json -Compress
