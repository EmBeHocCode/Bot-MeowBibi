<?php
declare(strict_types=1);

function vynx_grounded_evaluation_claim(string $directory,string $case,?callable $sync=null):int
{
    $cases=['delivery_vps','delivery_hosting','technical_vps'];
    if(!in_array($case,$cases,true)||!is_dir($directory)||is_link($directory))throw new DomainException('Closed evaluation scope required');
    $sync??=static fn($handle):bool=>function_exists('fsync')&&fsync($handle);
    $lock=fopen($directory.'/budget.lock','c+b');
    if(!$lock||!flock($lock,LOCK_EX))throw new RuntimeException('Budget unavailable');
    try {
        $used=0;
        foreach($cases as $existing){
            $path=$directory.'/'.$existing.'-attempt.json';
            if(!file_exists($path))continue;
            if(!is_file($path)||is_link($path)||filesize($path)>1024)throw new RuntimeException('Budget evidence invalid');
            $record=json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR);
            if($record!==['scope'=>'ticket_grounded_20261206','maximum'=>3,'case'=>$existing,'charged'=>true])throw new RuntimeException('Budget evidence invalid');
            $used++;
        }
        if($used>=3||file_exists($directory.'/'.$case.'-attempt.json'))throw new OverflowException('Evaluation already charged');
        // Exclusive, immutable marker survives later HTTP/evidence failure. Never reset it.
        $out=fopen($directory.'/'.$case.'-attempt.json','x+b');
        if(!$out)throw new RuntimeException('Budget already claimed');
        try {
            $bytes=json_encode(['scope'=>'ticket_grounded_20261206','maximum'=>3,'case'=>$case,'charged'=>true],JSON_THROW_ON_ERROR);
            if(fwrite($out,$bytes)!==strlen($bytes)||!fflush($out)||$sync($out)!==true)throw new RuntimeException('Budget durability unproven');
        } finally {fclose($out);}
        return $used+1;
    } finally {flock($lock,LOCK_UN);fclose($lock);}
}
