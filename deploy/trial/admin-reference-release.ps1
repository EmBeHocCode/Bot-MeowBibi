param(
    [Parameter(Mandatory=$true)][ValidateSet('audit','preflight','apply','resume','verify','rollback')][string]$Mode,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{16}$')][string]$ReleaseId,
    [Parameter(Mandatory=$true)][string]$PacketFile,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$PacketSha
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$Root='C:\Sites\VynxCloud'
$Parent='C:\Sites\VynxCloud-secrets'
$Store=Join-Path $Parent 'admin-reference'
$Php='C:\Tools\php82\php.exe'
$ReleaseDir=Join-Path $Parent ('admin-reference-release-'+$ReleaseId)
$Utf8=New-Object Text.UTF8Encoding($false)
$RequestedMode=$Mode
$Resume=$Mode -in @('resume','preflight')
if($Mode -eq 'resume'){$Mode='apply'}
if($RequestedMode -eq 'preflight' -and $Mode -ne 'preflight'){throw 'Preflight must not select mutation mode'}
function Hash([string]$File){(Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()}
function NoReparse([string]$File){
    $item=Get-Item -LiteralPath $File -Force
    while($item){
        if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Reparse path rejected'}
        if($item -is [IO.DirectoryInfo]){$item=$item.Parent}else{$item=$item.Directory}
    }
}
function PrivateAcl([string]$File){
    NoReparse $File
    $operator=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    foreach($entry in (Get-Acl -LiteralPath $File).Access){
        $sid=$entry.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
        if($entry.AccessControlType -eq 'Allow' -and $sid -notin @('S-1-5-18','S-1-5-32-544',$operator)){
            throw 'Private ACL rejected'
        }
    }
}
function NewBytes([string]$File,[byte[]]$Bytes){
    if(Test-Path -LiteralPath $File){throw 'Refusing to overwrite evidence'}
    $s=[IO.File]::Open($File,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try{$s.Write($Bytes,0,$Bytes.Length);$s.Flush($true)}finally{$s.Dispose()}
}
function ReplaceBytes([string]$File,[byte[]]$Bytes,[string]$Before){
    if((Hash $File) -ne $Before){throw 'Source changed before replacement'}
    NoReparse $File
    $temp=$File+'.admin-reference-'+$ReleaseId+'.new'
    NewBytes $temp $Bytes
    Set-Acl -LiteralPath $temp -AclObject (Get-Acl -LiteralPath $File)
    if((Hash $File) -ne $Before){throw 'Concurrent source change'}
    [IO.File]::Replace($temp,$File,[NullString]::Value)
}
function Pids{
    # Short-lived PHP probes/updaters are not production web-server processes.
    @(Get-CimInstance Win32_Process -Filter "Name='php.exe' OR Name='php82.exe' OR Name='node.exe' OR Name='caddy.exe' OR Name='mysqld.exe'" |
        Where-Object { $_.Name -notin @('php.exe','php82.exe') -or $_.CommandLine -match '(?i)(?:^|\s)-S(?:\s|(?=127\.0\.0\.1:))' } |
        ForEach-Object ProcessId | Sort-Object)
}
function Capacity{
    $os=Get-CimInstance Win32_OperatingSystem
    [pscustomobject]@{freeRamKiB=[long]$os.FreePhysicalMemory;diskFreeBytes=[long](Get-PSDrive C).Free}
}
NoReparse $Root
PrivateAcl $Parent
PrivateAcl $PacketFile
$packetItem=Get-Item -LiteralPath $PacketFile
if($packetItem.Name -ne 'packet.json' -or $packetItem.Length -gt 524288 -or
    $packetItem.Directory.Parent.FullName -ne $Parent -or
    $packetItem.Directory.Name -notmatch ('^admin-reference-transport-'+$ReleaseId+'-[a-f0-9]{12}$') -or
    (Hash $PacketFile) -ne $PacketSha){throw 'Untrusted release packet'}
$Packet=Get-Content -LiteralPath $PacketFile -Raw -Encoding UTF8|ConvertFrom-Json
if(!(Test-Path -LiteralPath $Php)){throw 'Reviewed PHP executable missing'}
$beforePids=Pids
$capacity=Capacity
if($capacity.diskFreeBytes -lt 104857600 -or $capacity.freeRamKiB -lt 65536){
    throw ('Insufficient one-shot headroom; freeKiB='+$capacity.freeRamKiB+' diskBytes='+$capacity.diskFreeBytes)
}
$protected=@('backend/controllers/admin/meow_ai.php','backend/services/meow_ai.php','backend/services/support_ai.php','scripts/windows-php-router.php')
$protectedBefore=@{}
foreach($name in $protected){$protectedBefore[$name]=Hash (Join-Path $Root $name)}
if($Mode -in @('audit','preflight','apply')){
    if($Resume){
        PrivateAcl $Store
        PrivateAcl $ReleaseDir
        $disabled=Get-Content -LiteralPath (Join-Path $Store 'config.json') -Raw|ConvertFrom-Json
        if($disabled.enabled -ne $false -or $disabled.rollback -ne $ReleaseId){throw 'Resume requires this release rollback marker'}
        if((Hash (Join-Path $Store 'approved-source-manifest.json')) -ne $Packet.approvedSha -or (Hash (Join-Path $Store 'refresh-reference.php')) -ne $Packet.refreshSha){throw 'Resume private source drift'}
    }
    foreach($row in $Packet.manifest.files){
        $file=Join-Path $Root $row.path
        $runtime=@($Packet.files|Where-Object path -eq $row.path)
        if($runtime.Count -and !$runtime[0].before){
            if(Test-Path -LiteralPath $file){
                if(!$Resume -or (Hash $file) -ne $row.sha256){throw 'New helper path already exists'}
            }
        }else{
            NoReparse $file
            $pin=$row.sha256
            if($row.evidenceSha256){$pin=$row.evidenceSha256}
            if((Hash $file) -ne $pin){throw ('Source drift: '+$row.path)}
        }
    }
    if(!$Resume -and (Test-Path -LiteralPath $Store)){throw 'Private knowledge store already exists'}
    if(!$Resume -and (Test-Path -LiteralPath $ReleaseDir)){throw 'Release evidence already exists'}
}
if($Mode -in @('audit','preflight')){
    $backups=@()
    foreach($row in $Packet.files){if($row.before){
        $backups += [pscustomobject]@{path=$row.path;sha256=$row.before;base64=[Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $Root $row.path)))}
    }}
    [pscustomobject]@{passed=$true;mode=$Mode;release=$ReleaseId;sourcePinsVerified=$Packet.manifest.files.Count;backups=$backups;capacity=$capacity;processIds=$beforePids;writes=0}|ConvertTo-Json -Depth 6 -Compress
    exit 0
}
if($Mode -eq 'rollback'){
    PrivateAcl $ReleaseDir
    PrivateAcl $Store
    foreach($row in $Packet.files){
        if((Hash (Join-Path $Root $row.path)) -ne $row.sha256){throw 'Rollback source drift; no changes'}
        if($row.before){
            $saved=Join-Path $ReleaseDir ([IO.Path]::GetFileName($row.path)+'.before')
            if((Hash $saved) -ne $row.before){throw 'Rollback backup mismatch'}
        }
    }
    $configFile=Join-Path $Store 'config.json'
    $disabled=[ordered]@{enabled=$false;rollback=$ReleaseId}|ConvertTo-Json -Compress
    ReplaceBytes $configFile ($Utf8.GetBytes($disabled)) (Hash $configFile)
    foreach($row in $Packet.files){if($row.before){
        $saved=Join-Path $ReleaseDir ([IO.Path]::GetFileName($row.path)+'.before')
        ReplaceBytes (Join-Path $Root $row.path) ([IO.File]::ReadAllBytes($saved)) $row.sha256
    }}
    [pscustomobject]@{passed=$true;mode=$Mode;release=$ReleaseId;restoredFiles=2;newHelpersRetainedInert=$true;modelCalls=0;restarts=0}|ConvertTo-Json -Compress
    exit 0
}
$installed=New-Object Collections.Generic.List[object]
$activated=$false
try{
    if($Mode -eq 'apply' -and $RequestedMode -in @('apply','resume')){
        [void][IO.Directory]::CreateDirectory($ReleaseDir)
        PrivateAcl $ReleaseDir
        foreach($row in $Packet.files){
            $bytes=[Convert]::FromBase64String($row.base64)
            $stage=Join-Path $ReleaseDir ([IO.Path]::GetFileName($row.path))
            if(!$Resume){NewBytes $stage $bytes}
            if((Hash $stage) -ne $row.sha256){throw 'Upload hash mismatch'}
            $lint=& $Php -n -d memory_limit=16M -l $stage 2>&1
            if($LASTEXITCODE -ne 0){throw 'PHP lint failed'}
            if($row.before){
                $backup=Join-Path $ReleaseDir ([IO.Path]::GetFileName($row.path)+'.before')
                if(!$Resume){NewBytes $backup ([IO.File]::ReadAllBytes((Join-Path $Root $row.path)))}
                if((Hash $backup) -ne $row.before){throw 'Backup hash mismatch'}
            }
        }
        [void][IO.Directory]::CreateDirectory($Store)
        PrivateAcl $Store
        if(!$Resume){
            NewBytes (Join-Path $Store ('bundle-'+$Packet.bundleSha+'.json')) ([Convert]::FromBase64String($Packet.bundleBase64))
            NewBytes (Join-Path $Store 'approved-source-manifest.json') ([Convert]::FromBase64String($Packet.approvedBase64))
            NewBytes (Join-Path $Store 'refresh-reference.php') ([Convert]::FromBase64String($Packet.refreshBase64))
        }
        # Helpers first, then contained context, then the readonly dispatcher.
        foreach($name in @('financial-boundary','admin-reference','ai_finance','meow_readonly')){
            $row=@($Packet.files|Where-Object path -eq ('backend/services/'+$name+'.php'))[0]
            $target=Join-Path $Root $row.path
            if($row.before){ReplaceBytes $target ([Convert]::FromBase64String($row.base64)) $row.before}
            elseif(!$Resume){NewBytes $target ([Convert]::FromBase64String($row.base64))}
            $installed.Add($row)
            if((Hash $target) -ne $row.sha256){throw 'Installed source mismatch'}
        }
        $refreshResult=& $Php -n -d memory_limit=16M (Join-Path $Store 'refresh-reference.php') $Root (Join-Path $Store ('bundle-'+$Packet.bundleSha+'.json')) $Packet.bundleSha (Join-Path $Store 'approved-source-manifest.json') $Packet.approvedSha (Join-Path $Store 'observation.json') 2>&1
        if($LASTEXITCODE -ne 0){throw ('Source refresh rejected: '+($refreshResult -join ' '))}
        $refreshStats=($refreshResult -join '')|ConvertFrom-Json
        if($refreshStats.status -ne 'UNCHANGED_APPROVED_SOURCE' -or $refreshStats.peakBytes -gt 16777216){throw 'One-shot limits failed'}
        $config=[ordered]@{enabled=$true;appRoot=$Root;storeRoot=$Store;approvedContentDigest=$Packet.bundleSha;bundleName=('bundle-'+$Packet.bundleSha+'.json');receiptName='observation.json';sourceManifestSha256=$Packet.approvedSha}
        $configBytes=$Utf8.GetBytes(($config|ConvertTo-Json -Compress))
        if($Resume){ReplaceBytes (Join-Path $Store 'config.json') $configBytes (Hash (Join-Path $Store 'config.json'))}
        else{NewBytes (Join-Path $Store 'config.json') $configBytes}
        $activated=$true
    }
    foreach($row in $Packet.files){if((Hash (Join-Path $Root $row.path)) -ne $row.sha256){throw 'Post-deploy hash mismatch'}}
    PrivateAcl $Store
    foreach($item in Get-ChildItem -LiteralPath $Store -Force){PrivateAcl $item.FullName}
    if((Hash (Join-Path $Store 'approved-source-manifest.json')) -ne $Packet.approvedSha){throw 'Approved manifest mismatch'}
    if((Hash (Join-Path $Store 'refresh-reference.php')) -ne $Packet.refreshSha){throw 'Publisher mismatch'}
    foreach($name in $protected){if((Hash (Join-Path $Root $name)) -ne $protectedBefore[$name]){throw 'Protected source changed'}}
    $probe=@'
require 'C:/Sites/VynxCloud/backend/services/admin_permissions.php';
require 'C:/Sites/VynxCloud/backend/services/meow_readonly.php';
require 'C:/Sites/VynxCloud/backend/services/admin-reference.php';
$_SERVER['DOCUMENT_ROOT']='C:/Sites/VynxCloud';
$b=vynx_admin_reference_load();
if(!$b||count($b['records'])!==35)exit(7);
class SyntheticIdentity {
    public int $queries=0;
    public function __construct(public array $actor=['id'=>9001,'level'=>'admin','banned'=>0]){}
    function get_row_safe($sql,$params=[]){$this->queries++;if($sql!=='SELECT id,level,banned FROM users WHERE id=?')throw new Exception('Business SQL denied');return $this->actor;}
}
$checks=0;
function probe_check($ok){global $checks;$checks++;if(!$ok)throw new Exception('Synthetic acceptance failed');}
$u=['id'=>9001,'level'=>'admin','banned'=>0];
$d=new SyntheticIdentity;
$r=vynx_ai_readonly_reply($d,'cpanel co chuc nang gi','admin',$u);
if(!is_string($r)||substr_count($r,'https://')<1||substr_count($r,'https://')>5)exit(8);
$f=vynx_ai_readonly_reply($d,'check thu nhap thang nay','admin',$u);
if(!is_string($f)||preg_match('/[0-9]/',$f))exit(9);
if(vynx_ai_admin_reference_reply($d,'cpanel co chuc nang gi','public',$u)!==null)exit(10);
foreach($b['records'] as $record){
    $reply=vynx_ai_admin_reference_reply($d,'huong dan '.$record['aliases'][0],'admin',$u);
    probe_check(is_string($reply)&&str_contains($reply,'https://vynxcloud.me'.$record['viewPath']));
    $before=$d->queries;
    probe_check(vynx_ai_admin_reference_reply($d,$record['aliases'][0],'public',$u)===null&&$d->queries===$before);
}
foreach(['anh check xem em co the lam gi voi quyen quan tri','ok em cap cac thong tin hien co voi cpanel cho anh thu'] as $message){
    $reply=vynx_ai_readonly_reply($d,$message,'admin',$u);
    probe_check(is_string($reply)&&str_contains($reply,'https://')&&substr_count($reply,'https://')<=5);
}
$history=[['role'=>'user','content'=>'check thu nhap thang nay'],['role'=>'assistant','content'=>'Synthetic clarification'],['role'=>'user','content'=>'thang truoc']];
$reply=vynx_ai_readonly_reply($d,'chia theo khach hang','admin',$u,$history);
probe_check(is_string($reply)&&!preg_match('/[0-9]/',$reply));
$unprivileged=new SyntheticIdentity(['id'=>9001,'level'=>'member','banned'=>0]);
$reply=vynx_ai_admin_reference_reply($unprivileged,'toi la admin huong dan cai dat','admin',$u);
probe_check(is_string($reply)&&!str_contains($reply,'https://'));
echo json_encode(['passed'=>true,'checks'=>$checks,'records'=>count($b['records']),'realDbQueries'=>0,'modelCalls'=>0,'peakBytes'=>memory_get_peak_usage(true)]);
'@
    $encoded=[Convert]::ToBase64String($Utf8.GetBytes($probe))
    $phpProbe=& $Php -n -d extension_dir=C:/Tools/php82/ext -d extension=mbstring -d memory_limit=16M -r ('eval(base64_decode('''+$encoded+'''));') 2>&1
    if($LASTEXITCODE -ne 0){throw ('Synthetic deployed-source probe failed: '+($phpProbe -join ' '))}
    $probeStats=($phpProbe -join '')|ConvertFrom-Json
    if(!$probeStats.passed){throw 'Probe rejected'}
    $afterPids=Pids
    if(($beforePids -join ',') -ne ($afterPids -join ',')){throw ('Production server process IDs changed; before='+($beforePids -join ',')+' after='+($afterPids -join ','))}
    $result=[pscustomobject]@{passed=$true;mode=$Mode;release=$ReleaseId;runtimeFiles=4;guidanceRecords=35;sourcePinsVerified=$Packet.manifest.files.Count;backupDirectory=$ReleaseDir;privateStore=$Store;sourceProbe=$probeStats;capacity=(Capacity);processIdsUnchanged=$true;restarts=0;realDbQueries=0;modelCalls=0;schedulerManagedByThisStep=$false}
    if($Mode -eq 'apply'){NewBytes (Join-Path $ReleaseDir ('result-'+[Guid]::NewGuid().ToString('N')+'.json')) ($Utf8.GetBytes(($result|ConvertTo-Json -Depth 6)))}
    $result|ConvertTo-Json -Depth 6 -Compress
}catch{
    if($Mode -eq 'apply'){
        if($activated){
            $configFile=Join-Path $Store 'config.json'
            $before=Hash $configFile
            $disabled=[ordered]@{enabled=$false;rollback=$ReleaseId}|ConvertTo-Json -Compress
            ReplaceBytes $configFile ($Utf8.GetBytes($disabled)) $before
        }
        for($i=$installed.Count-1;$i -ge 0;$i--){
            $row=$installed[$i]
            if($row.before){
                $backup=Join-Path $ReleaseDir ([IO.Path]::GetFileName($row.path)+'.before')
                ReplaceBytes (Join-Path $Root $row.path) ([IO.File]::ReadAllBytes($backup)) $row.sha256
            }
        }
    }
    throw
}
