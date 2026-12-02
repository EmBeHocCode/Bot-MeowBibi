<?php
if(PHP_SAPI!=='cli'||count($argv)!==2)exit(90);
$argv[1]=realpath($argv[1]);
if($argv[1]===false||!is_dir($argv[1]))exit(90);
$source=file_get_contents($argv[1].'/backend/services/ai_finance.php');
// Extract actual pinned pure entry functions without loading provider/bootstrap includes.
function source_function(string $source,string $name):string {
    $tokens=token_get_all($source);$capture=false;$started=false;$depth=0;$code='';
    for($i=0;$i<count($tokens);$i++){
        $token=$tokens[$i];
        if(!$capture && is_array($token) && $token[0]===T_FUNCTION){
            $j=$i+1;while(isset($tokens[$j])&&is_array($tokens[$j])&&$tokens[$j][0]===T_WHITESPACE)$j++;
            if(isset($tokens[$j])&&is_array($tokens[$j])&&$tokens[$j][1]===$name)$capture=true;
        }
        if(!$capture)continue;
        $code.=is_array($token)?$token[1]:$token;
        if($token==='{'){$depth++;$started=true;}elseif($token==='}'){$depth--;if($started&&$depth===0)return $code;}
    }
    throw new RuntimeException('Missing function '.$name);
}
require $argv[1].'/backend/services/admin_permissions.php';
class VynxAiFinanceDenied extends DomainException{}
foreach(['vynx_ai_finance_ready','vynx_ai_finance_actor','vynx_ai_finance_context'] as $name)eval(source_function($source,$name));
final class ContextRecorder {
    public array $queries=[];
    public function __construct(public array $actor,public bool $ready=true){}
    public function get_row_safe($sql,$params=[]){
        $this->queries[]=$sql;
        if(str_starts_with($sql,"SHOW TABLES LIKE 'vynx_ai_finance_"))return $this->ready?['exists'=>1]:null;
        if($sql==='SELECT id,level,banned FROM users WHERE id=?')return $this->actor;
        throw new RuntimeException('Unexpected business/amount query');
    }
}
$checks=0;
function expect($truth,$label){global $checks;$checks++;if(!$truth)throw new RuntimeException($label);}
foreach(['admin','staff','sp_admin','member'] as $role){
    $db=new ContextRecorder(['id'=>101,'level'=>$role,'banned'=>0]);
    $result=vynx_ai_finance_context($db,['id'=>101,'level'=>'admin']);
    $serialized=json_encode($result);
    expect($result['available']===false,'no unverified financial aggregate');
    foreach(['recent_transactions','recent_total','amount','daily_spent','daily_remaining','policy','10000','1510000'] as $forbidden)expect(!str_contains($serialized,$forbidden),'no raw monetary context '.$forbidden);
    expect(count($db->queries)===5,'readiness and identity queries only');
}
$db=new ContextRecorder(['id'=>101,'level'=>'admin','banned'=>0],false);
expect(vynx_ai_finance_context($db,['id'=>101])===['available'=>false],'missing schema');
expect(count($db->queries)===1,'schema failure no identity/business query');
$db=new ContextRecorder(['id'=>101,'level'=>'admin','banned'=>1]);
expect(vynx_ai_finance_context($db,['id'=>101])===['available'=>false],'banned actor');
expect(!str_contains(source_function($source,'vynx_ai_finance_context'),'vynx_ai_finance_view('),'no sample-view dependency');
echo json_encode(['status'=>'PASS','checks'=>$checks,'real_database_calls'=>0,'models'=>0]).PHP_EOL;
