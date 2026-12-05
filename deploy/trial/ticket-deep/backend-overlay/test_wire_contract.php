<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli' || count($argv)!==2)exit(90);
require $argv[1];
$cases=json_decode(stream_get_contents(STDIN),true,16,JSON_THROW_ON_ERROR);
$messages=[];
foreach($cases as $facts)$messages[]=vynx_ticket_deep_provider_request($facts);
echo json_encode($messages,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
