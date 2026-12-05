<?php
declare(strict_types=1);
require __DIR__.'/evaluation-budget.php';
$root=__DIR__.'/artifacts/budget-fixture-'.bin2hex(random_bytes(6));mkdir($root,0700);
$checks=0;$http=0;
$check=static function(bool $ok)use(&$checks):void{$checks++;if(!$ok)throw new RuntimeException('Synthetic budget assertion failed');};
$turn=static function(string $dir,string $case,?callable $sync=null)use(&$http):int{
    $used=vynx_grounded_evaluation_claim($dir,$case,$sync);$http++;return $used;
};
$ok=$root.'/ok';mkdir($ok);
$check($turn($ok,'delivery_vps')===1);$check($http===1);
$before=$http;try{$turn($ok,'delivery_vps');throw new LogicException('Repeated attempt accepted');}catch(OverflowException $e){}$check($http===$before);
$check($turn($ok,'delivery_hosting')===2);$check($turn($ok,'technical_vps')===3);
$before=$http;try{$turn($ok,'delivery_hosting');throw new LogicException('Cap ignored');}catch(OverflowException $e){}$check($http===$before);
$sync=$root.'/sync';mkdir($sync);$before=$http;
try{$turn($sync,'delivery_vps',static fn()=>false);throw new LogicException('Durability ignored');}catch(RuntimeException $e){}$check($http===$before);
$check(is_file($sync.'/delivery_vps-attempt.json'));
try{$turn($sync,'delivery_vps');throw new LogicException('Ambiguous marker retried');}catch(OverflowException $e){}$check($http===$before);
$bad=$root.'/bad';mkdir($bad);file_put_contents($bad.'/delivery_vps-attempt.json','');$before=$http;
try{$turn($bad,'delivery_hosting');throw new LogicException('Corrupt budget ignored');}catch(JsonException $e){}$check($http===$before);
try{$turn($bad,'other');throw new LogicException('Unknown case accepted');}catch(DomainException $e){}$check($http===$before);
echo json_encode(['status'=>'PASS','checks'=>$checks,'actualHttpCalls'=>0,'fakeHttpCalls'=>$http,'fixturesRetained'=>$root]).PHP_EOL;
