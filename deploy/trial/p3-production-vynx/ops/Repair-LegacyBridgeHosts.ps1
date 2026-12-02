# Approved one-host legacy transport repair; no worker/config/key changes.
$ProgressPreference='SilentlyContinue'
$ErrorActionPreference='Stop'
$expected='220f5e5c7e2c04fd4022b1c9dca966c2f3cea48c6ba5bf498fb916fc8d45dfb2'
$hosts='C:\Windows\System32\drivers\etc\hosts'
$parent='C:\Sites\VynxCloud-secrets'
function HashBytes([byte[]]$value){
    $sha=[Security.Cryptography.SHA256]::Create()
    try{return ([BitConverter]::ToString($sha.ComputeHash($value))).Replace('-','').ToLowerInvariant()}
    finally{$sha.Dispose()}
}
$values=@{}
foreach($line in [IO.File]::ReadAllLines((Join-Path $parent 'meow-env.cmd'))){
    $m=[regex]::Match($line,'(?i)^\s*@?set\s+"?(VYNX_MEOW_API_URL|VYNX_MEOW_API_KEY)=(.*?)"?\s*$')
    if($m.Success){$values[$m.Groups[1].Value.ToUpperInvariant()]=$m.Groups[2].Value}
}
if($values['VYNX_MEOW_API_URL'] -ne 'https://ai.vynxcloud.me/api/web-chat' -or !$values['VYNX_MEOW_API_KEY']){
    throw 'Approved bridge configuration projection changed; no mutation.'
}
if((Get-Item -LiteralPath $hosts).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Hosts reparse rejected.'}
$aclBefore=(Get-Acl -LiteralPath $hosts).Sddl
$allowed=@('NT AUTHORITY\SYSTEM','BUILTIN\Administrators','digital-shop-se\azureuser')
foreach($ace in (Get-Acl -LiteralPath $parent).Access){
    if($ace.AccessControlType -eq 'Allow' -and $ace.IdentityReference.Value -notin $allowed){throw 'Backup parent ACL rejected.'}
}
$beforeProcesses=@(Get-Process php,node,caddy,mysqld -ErrorAction SilentlyContinue|ForEach-Object{$_.Id}|Sort-Object)
$backup=Join-Path $parent ('legacy-cpanel-tailscale-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
$stream=$null
$original=$null
$afterHash=$null
$installed=$false
try{
    $stream=[IO.File]::Open($hosts,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
    $original=New-Object byte[] ([int]$stream.Length)
    $read=$stream.Read($original,0,$original.Length)
    if($read -ne $original.Length -or (HashBytes $original) -ne $expected){throw 'Hosts baseline changed.'}
    if($original.Length -ge 2 -and (($original[0] -eq 255 -and $original[1] -eq 254) -or ($original[0] -eq 254 -and $original[1] -eq 255))){throw 'Unsupported encoding.'}
    $text=[Text.Encoding]::UTF8.GetString($original)
    foreach($line in ($text -split "`r?`n")){
        $parts=(($line -split '#',2)[0].Trim()) -split '\s+'
        if($parts.Count -ge 2 -and $parts[1..($parts.Count-1)] -contains 'ai.vynxcloud.me'){throw 'Hosts collision.'}
    }
    [IO.Directory]::CreateDirectory($backup)|Out-Null
    foreach($ace in (Get-Acl -LiteralPath $backup).Access){
        if($ace.AccessControlType -eq 'Allow' -and $ace.IdentityReference.Value -notin $allowed){throw 'Backup ACL rejected.'}
    }
    [IO.File]::WriteAllBytes((Join-Path $backup 'hosts.before'),$original)
    if((Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $backup 'hosts.before')).Hash.ToLowerInvariant() -ne $expected){throw 'Backup mismatch.'}
    $suffix=[Text.Encoding]::ASCII.GetBytes("`r`n100.116.247.49 ai.vynxcloud.me`r`n")
    $combined=New-Object byte[] ($original.Length+$suffix.Length)
    [Array]::Copy($original,0,$combined,0,$original.Length)
    [Array]::Copy($suffix,0,$combined,$original.Length,$suffix.Length)
    $afterHash=HashBytes $combined
    $stream.Position=$original.Length
    $installed=$true
    $stream.Write($suffix,0,$suffix.Length)
    $stream.Flush($true)
    $stream.Dispose()
    $stream=$null
    if((Get-FileHash -Algorithm SHA256 -LiteralPath $hosts).Hash.ToLowerInvariant() -ne $afterHash -or (Get-Acl -LiteralPath $hosts).Sddl -ne $aclBefore){throw 'Hosts integrity failed.'}
    $addresses=@([Net.Dns]::GetHostAddresses('ai.vynxcloud.me')|ForEach-Object{$_.IPAddressToString})
    if($addresses.Count -ne 1 -or $addresses[0] -ne '100.116.247.49'){throw 'Normal resolution failed.'}
    $probe=& 'C:\Windows\System32\curl.exe' --silent --output NUL --connect-timeout 5 --max-time 8 --write-out '%{http_code}|%{ssl_verify_result}' 'https://ai.vynxcloud.me/api/web-chat/capabilities'
    if($LASTEXITCODE -ne 0 -or $probe -ne '401|0'){throw 'Standard strict TLS failed.'}
    $request=[Net.HttpWebRequest]::Create('https://ai.vynxcloud.me/api/web-chat/capabilities')
    $request.Method='GET'
    $request.AllowAutoRedirect=$false
    $request.Timeout=8000
    $request.ReadWriteTimeout=8000
    $request.Proxy=$null
    $request.Headers['Authorization']='Bearer '+$values['VYNX_MEOW_API_KEY']
    $response=$null
    $reader=$null
    try{
        $response=$request.GetResponse()
        if([int]$response.StatusCode -ne 200){throw 'Capability status mismatch.'}
        $reader=New-Object IO.StreamReader($response.GetResponseStream())
        $buffer=New-Object char[] 4096
        $content=New-Object Text.StringBuilder
        while(($n=$reader.Read($buffer,0,$buffer.Length)) -gt 0){
            [void]$content.Append($buffer,0,$n)
            if($content.Length -gt 65536){throw 'Capability response too large.'}
        }
        $result=$content.ToString()|ConvertFrom-Json
        if($result.success -ne $true -or $result.data.service -ne 'Meow-AI' -or @($result.data.integrations) -notcontains 'vynx_admin_v1' -or $result.data.actionsEnabled -ne $false){throw 'Capability envelope mismatch.'}
    }finally{
        if($reader){$reader.Dispose()}
        if($response){$response.Dispose()}
        $request.Headers.Remove('Authorization')
        $values.Clear()
    }
    $afterProcesses=@(Get-Process php,node,caddy,mysqld -ErrorAction SilentlyContinue|ForEach-Object{$_.Id}|Sort-Object)
    $evidence=[pscustomobject]@{
        applied=$true;hosts_before_sha256=$expected;hosts_after_sha256=$afterHash
        original_prefix_bytes_preserved=$true;added_entry='100.116.247.49 ai.vynxcloud.me'
        backup_directory=$backup;hosts_acl_unchanged=$true;resolved_addresses=$addresses
        standard_unauthenticated_status=401;strict_tls_verified=$true;authenticated_capability_status=200
        legacy_service_valid=$true;vynx_admin_v1_present=$true;actions_disabled=$true
        process_ids_unchanged=(($beforeProcesses -join ',') -eq ($afterProcesses -join ','))
        models_called=0;services_restarted=0;db_accessed=$false
    }
    $json=$evidence|ConvertTo-Json -Depth 4 -Compress
    [IO.File]::WriteAllText((Join-Path $backup 'result.json'),$json,(New-Object Text.UTF8Encoding($false)))
    $json
}catch{
    if($stream){$stream.Dispose();$stream=$null}
    $rolledBack=$false
    if($installed -and $original){
        $rollback=[IO.File]::Open($hosts,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
        try{
            $current=New-Object byte[] ([int]$rollback.Length)
            [void]$rollback.Read($current,0,$current.Length)
            if((HashBytes $current) -eq $afterHash){
                $rollback.Position=0;$rollback.Write($original,0,$original.Length)
                $rollback.SetLength($original.Length);$rollback.Flush($true);$rolledBack=$true
            }
        }finally{$rollback.Dispose()}
    }
    [pscustomobject]@{applied=$false;rollback_applied=$rolledBack;backup_directory=$backup;failure_type=$_.Exception.GetType().Name;secrets_disclosed=$false;services_restarted=0}|ConvertTo-Json -Compress
    exit 1
}finally{if($stream){$stream.Dispose()}}
