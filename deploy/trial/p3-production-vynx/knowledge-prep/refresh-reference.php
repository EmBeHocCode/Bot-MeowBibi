<?php
// Operator CLI only, no bootstrap, SQL, network, scheduler or model access.
if(PHP_SAPI!=='cli')exit(90);
if(count($argv)!==7){fwrite(STDERR,"Usage: refresh-reference.php ROOT BUNDLE BUNDLE_SHA MANIFEST MANIFEST_SHA RECEIPT\n");exit(90);}
[$script,$root,$bundleFile,$bundlePin,$manifestFile,$manifestPin,$receiptFile]=$argv;
function refresh_fail(string $reason):never {fwrite(STDERR,$reason."\n");exit(1);}
$root=realpath($root);
if(!$root || !preg_match('/^[a-f0-9]{64}$/D',$bundlePin) || !preg_match('/^[a-f0-9]{64}$/D',$manifestPin))refresh_fail('Invalid trusted input');
$private=realpath(dirname($receiptFile));
if(!$private || str_starts_with(strtolower($private).DIRECTORY_SEPARATOR,strtolower($root).DIRECTORY_SEPARATOR)
    || is_link($receiptFile))refresh_fail('Receipt directory must be existing private storage outside webroot');
foreach([[$bundleFile,$bundlePin],[$manifestFile,$manifestPin]] as [$path,$pin]){
    if(!is_file($path)||is_link($path)||filesize($path)>524288||!hash_equals($pin,hash_file('sha256',$path)))refresh_fail('Approved artifact hash mismatch');
}
$bundle=json_decode((string)file_get_contents($bundleFile),true);
$manifest=json_decode((string)file_get_contents($manifestFile),true);
if(!is_array($bundle)||!is_array($manifest)||($manifest['approved'] ?? false)!==true
    ||($bundle['audience'] ?? '')!=='admin'||($manifest['schemaVersion'] ?? null)!==1
    ||($manifest['publisherRevision'] ?? '')!==($bundle['publisherRevision'] ?? null)
    ||!is_array($manifest['files'] ?? null)||!$manifest['files']||count($manifest['files'])>200)refresh_fail('Source manifest not explicitly approved');
$pins=[];
foreach($manifest['files'] as $entry){
    if(!is_array($entry)||!preg_match('~^(?:backend/(?:services|controllers/admin)|frontend/(?:pages/admin|layouts/admin)|scripts)/[A-Za-z0-9_./-]+\.php$~D',(string)($entry['path'] ?? ''))
        ||str_contains($entry['path'],'..')||!preg_match('/^[a-f0-9]{64}$/D',(string)($entry['sha256'] ?? ''))
        ||isset($pins[$entry['path']]))refresh_fail('Invalid source allowlist');
    $pins[$entry['path']]=$entry['sha256'];
}
// The approved manifest must cover every source referenced by approved guidance.
foreach($bundle['records'] ?? [] as $record)foreach($record['sourceFiles'] ?? [] as $source){
    $entry=null;
    foreach($manifest['files'] as $candidate)if($candidate['path']===($source['path'] ?? '')){$entry=$candidate;break;}
    if(!$entry || !in_array($source['sha256'] ?? null,[$entry['sha256'],$entry['evidenceSha256'] ?? null],true))refresh_fail('Incomplete source coverage');
}
$changed=[];
foreach($pins as $path=>$pin){
    $file=$root.DIRECTORY_SEPARATOR.str_replace('/',DIRECTORY_SEPARATOR,$path);
    $resolved=realpath($file);
    if(!$resolved || is_link($file) || !str_starts_with(strtolower($resolved),strtolower($root).DIRECTORY_SEPARATOR)
        ||!is_file($file)||filesize($file)>2097152||!hash_equals($pin,hash_file('sha256',$file)))$changed[]=$path;
}
if($changed){
    $pending=$private.DIRECTORY_SEPARATOR.'pending-'.gmdate('YmdHis').'-'.bin2hex(random_bytes(4)).'.json';
    file_put_contents($pending,json_encode(['status'=>'REVIEW_REQUIRED','changedPaths'=>$changed,'contentExported'=>false],JSON_THROW_ON_ERROR),LOCK_EX);
    refresh_fail('Source changed: review queued; receipt not renewed');
}
$observed=gmdate('Y-m-d\TH:i:s\Z');
$receipt=['schemaVersion'=>1,'baseSha256'=>$bundlePin,'sourceManifestSha256'=>$manifestPin,
    'publisherRevision'=>$bundle['publisherRevision'],'observedAt'=>$observed,'expiresAt'=>gmdate('Y-m-d\TH:i:s\Z',time()+172800)];
$temp=$private.DIRECTORY_SEPARATOR.'.receipt-'.bin2hex(random_bytes(8));
if(file_put_contents($temp,json_encode($receipt,JSON_THROW_ON_ERROR|JSON_PRETTY_PRINT)."\n",LOCK_EX)===false)refresh_fail('Receipt write failed');
@chmod($temp,0600);
if(!rename($temp,$receiptFile))refresh_fail('Atomic receipt replacement failed; original retained');
echo json_encode(['status'=>'UNCHANGED_APPROVED_SOURCE','filesVerified'=>count($pins),'peakBytes'=>memory_get_peak_usage(true),'schedulerInstalled'=>false])."\n";
