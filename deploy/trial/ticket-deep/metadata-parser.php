<?php
declare(strict_types=1);
function literal_value($token): string {
    if (!is_array($token) || $token[0]!==T_CONSTANT_ENCAPSED_STRING) throw new RuntimeException('CONFIG_NOT_LITERAL');
    $text=$token[1];$quote=$text[0];$body=substr($text,1,-1);
    if ($quote==='"') {
        if (str_contains($body,'\\') || str_contains($body,'$')) throw new RuntimeException('CONFIG_LITERAL_UNSUPPORTED');
        return $body;
    }
    $result='';
    for ($i=0;$i<strlen($body);$i++) {
        if ($body[$i]==='\\' && $i+1<strlen($body) && in_array($body[$i+1],["'",'\\'],true))$i++;
        $result.=$body[$i];
    }
    return $result;
}
function connection_constants(string $path,int $depth=0,array $seen=[]): array {
    $canonical=realpath($path);
    if ($depth>4 || $canonical===false || isset($seen[strtolower($canonical)]))throw new RuntimeException('CONFIG_INCLUDE_NOT_BOUNDED');
    $seen[strtolower($canonical)]=true;
    if (!is_file($path) || filesize($path)>262144)throw new RuntimeException('CONFIG_NOT_BOUNDED');
    $tokens=array_values(array_filter(token_get_all(file_get_contents($path)),static fn($t)=>!is_array($t)||!in_array($t[0],[T_WHITESPACE,T_COMMENT,T_DOC_COMMENT],true)));
    $values=[];
    for ($i=0;$i<count($tokens)-6;$i++) {
        if (!is_array($tokens[$i]) || !in_array($tokens[$i][0],[T_STRING,T_NAME_FULLY_QUALIFIED],true) || strtolower(ltrim($tokens[$i][1],'\\'))!=='define' || $tokens[$i+1]!=='(')continue;
        if (!is_array($tokens[$i+2]) || $tokens[$i+2][0]!==T_CONSTANT_ENCAPSED_STRING)continue;
        $name=literal_value($tokens[$i+2]);if (!in_array($name,['username','password','database'],true))continue;
        if (isset($values[$name]) || $tokens[$i+3]!==',' || $tokens[$i+5]!==')')throw new RuntimeException('CONFIG_DEFINITION_NOT_CLOSED');
        $values[$name]=literal_value($tokens[$i+4]);
    }
    if (count($values)!==3) {
        for ($i=0;$i<count($tokens)-2;$i++) {
            if (!is_array($tokens[$i]) || !in_array($tokens[$i][0],[T_REQUIRE,T_REQUIRE_ONCE,T_INCLUDE,T_INCLUDE_ONCE],true))continue;
            $next=$i+1;if ($tokens[$next]==='(')$next++;
            if (!is_array($tokens[$next]) || $tokens[$next][0]!==T_CONSTANT_ENCAPSED_STRING)throw new RuntimeException('CONFIG_INCLUDE_NOT_LITERAL');
            $end=$next+1;if ($tokens[$end]===')')$end++;if ($tokens[$end]!==';')throw new RuntimeException('CONFIG_INCLUDE_NOT_LITERAL');
            $target=realpath(literal_value($tokens[$next]));
            if ($target===false || !str_starts_with(strtolower(str_replace('\\','/',$target)),'c:/sites/vynxcloud-secrets/'))throw new RuntimeException('CONFIG_INCLUDE_OUTSIDE_ALLOWED_ROOT');
            foreach (connection_constants($target,$depth+1,$seen) as $name=>$value) { if(isset($values[$name]))throw new RuntimeException('CONFIG_DEFINITION_NOT_CLOSED');$values[$name]=$value; }
            if(count($values)===3)break;
        }
    }
    if(count($values)!==3)throw new RuntimeException('CONFIG_CONNECTION_NOT_IDENTIFIED');return $values;
}
