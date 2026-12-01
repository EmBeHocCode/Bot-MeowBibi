param([string]$Directory=$PSScriptRoot)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'

function Invoke-CatalogProcess([string]$Executable,[string]$Arguments,[byte[]]$InputBytes=$null) {
    $info=[Diagnostics.ProcessStartInfo]::new()
    $info.FileName=$Executable
    $info.Arguments=$Arguments
    $info.UseShellExecute=$false
    $info.CreateNoWindow=$true
    $info.RedirectStandardInput=$true
    $info.RedirectStandardOutput=$true
    $info.RedirectStandardError=$true
    $info.StandardOutputEncoding=[Text.UTF8Encoding]::new($false,$true)
    $process=[Diagnostics.Process]::new()
    $process.StartInfo=$info
    try {
        [void]$process.Start()
        $stdout=$process.StandardOutput.ReadToEndAsync()
        $stderr=$process.StandardError.ReadToEndAsync()
        if($null -ne $InputBytes){$process.StandardInput.BaseStream.Write($InputBytes,0,$InputBytes.Length)}
        $process.StandardInput.Close()
        if(!$process.WaitForExit(45000)){
            $process.Kill()
            throw 'CATALOG_PROCESS_TIMEOUT'
        }
        $text=$stdout.GetAwaiter().GetResult()
        [void]$stderr.GetAwaiter().GetResult()
        if($process.ExitCode -ne 0){throw 'CATALOG_PROCESS_REJECTED'}
        return $text
    } finally {$process.Dispose()}
}

function Test-CatalogEnvelope([string]$Text,$Binding) {
    $bytes=[Text.UTF8Encoding]::new($false,$true).GetBytes($Text)
    if($bytes.Length -eq 0 -or $bytes.Length -gt 262144){throw 'CATALOG_SIZE_INVALID'}
    $doc=$Text|ConvertFrom-Json
    if($doc.source -ne 'vynx_public_catalog_v1' -or $doc.purpose -ne 'public_reference' -or
        $doc.audience -ne 'public' -or $doc.agent_id -cne $Binding.agent_id -or
        $doc.workspace_id -ne $Binding.workspace_id){throw 'CATALOG_ENVELOPE_INVALID'}
    return [pscustomobject]@{Bytes=$bytes;Document=$doc}
}

function Write-CatalogStatus([string]$Root,$Value) {
    $path=Join-Path $Root 'latest-status.json'
    $next=$path+'.new'
    [IO.File]::WriteAllText($next,($Value|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
    if(Test-Path -LiteralPath $path){[IO.File]::Replace($next,$path,[NullString]::Value)}
    else{[IO.File]::Move($next,$path)}
}

if($MyInvocation.InvocationName -eq '.'){return}
try {
    $root=[IO.Path]::GetFullPath($Directory).TrimEnd('\')
    if($root -ne 'C:\ProgramData\VynxCatalogSync'){throw 'CATALOG_DIRECTORY_INVALID'}
    $binding=Get-Content -LiteralPath (Join-Path $root 'binding.json') -Raw -Encoding UTF8|ConvertFrom-Json
    if($binding.agent_id -cnotmatch '^agt_[a-f0-9]{12}$' -or $binding.workspace_id -lt 1){throw 'CATALOG_BINDING_INVALID'}
    $php='-d display_errors=0 -d log_errors=0 -d memory_limit=64M -d max_execution_time=30 "'+$root+'\catalog_producer.php"'
    $text=Invoke-CatalogProcess 'C:\Tools\php82\php.exe' $php
    $envelope=Test-CatalogEnvelope $text $binding
    $ssh='-F "'+$root+'\empty.conf" -T -o BatchMode=yes -o IdentitiesOnly=yes -o IdentityAgent=none -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 -o ServerAliveCountMax=2 -o UserKnownHostsFile="'+$root+'\known_hosts" -o GlobalKnownHostsFile="'+$root+'\empty.conf" -i "'+$root+'\catalog_ed25519" ubuntu@100.116.247.49 catalog-v1'
    $ack=Invoke-CatalogProcess 'C:\Windows\System32\OpenSSH\ssh.exe' $ssh $envelope.Bytes|ConvertFrom-Json
    if($ack.accepted -ne $true -or $ack.revision -cne $envelope.Document.revision -or
        $ack.plans -ne @($envelope.Document.plans).Count){throw 'CATALOG_ACK_INVALID'}
    $status=[ordered]@{success=$true;at=[DateTime]::UtcNow.ToString('o');plans=$ack.plans;revision=$ack.revision;valid_until=$ack.valid_until}
    Write-CatalogStatus $root $status
    $status|ConvertTo-Json -Compress
    exit 0
} catch {
    $status=[ordered]@{success=$false;at=[DateTime]::UtcNow.ToString('o');error='PUBLIC_CATALOG_SYNC_FAILED'}
    if($null -ne $root -and $root -eq 'C:\ProgramData\VynxCatalogSync'){Write-CatalogStatus $root $status}
    $status|ConvertTo-Json -Compress
    exit 1
}
