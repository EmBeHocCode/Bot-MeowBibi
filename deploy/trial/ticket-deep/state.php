<?php
declare(strict_types=1);
function vynx_ticket_all_save_cursor(string $path,string $before,array $next):void
{
    if(basename($path)!=='cursor.json'||!is_file($path)||is_link($path)||is_link(dirname($path))||(lstat($path)['nlink']??0)!==1
        ||!hash_equals(hash('sha256',$before),hash_file('sha256',$path)))throw new RuntimeException('Concurrent cursor writer');
    $raw=json_encode($next,JSON_THROW_ON_ERROR);$temp=dirname($path).'/cursor-'.bin2hex(random_bytes(8)).'.new';
    $stream=fopen($temp,'x+b');if(!$stream)throw new RuntimeException('Cannot save cursor');
    try{if(fwrite($stream,$raw)!==strlen($raw)||!fflush($stream)||!fsync($stream))throw new RuntimeException('Cursor flush failed');}finally{fclose($stream);}
    if(!hash_equals(hash('sha256',$before),hash_file('sha256',$path))||!rename($temp,$path))throw new RuntimeException('Cursor atomic update failed');
    if(!hash_equals(hash('sha256',$raw),hash_file('sha256',$path)))throw new RuntimeException('Cursor readback failed');
}
