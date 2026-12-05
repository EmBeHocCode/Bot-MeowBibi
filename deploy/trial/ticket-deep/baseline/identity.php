<?php
declare(strict_types=1);
require_once __DIR__.'/policy.php';

function vynx_ticket_identity(array $serverActor,string $surface,array $messages): array
{
    $id=$serverActor['id']??null;
    if ((!is_int($id) && !is_string($id)) || !preg_match('/^[1-9][0-9]{0,9}$/D',(string)$id)
        || !array_key_exists('banned',$serverActor) || !in_array($serverActor['banned'],[0,'0',false],true)
        || !is_string($serverActor['level']??null) || !in_array($surface,['ticket','quick_support','admin_chat'],true)) {
        return ['valid'=>false];
    }
    $level=strtolower(trim($serverActor['level']));
    $role=in_array($level,['admin','sp_admin','staff','ai_bot'],true)?$level:'member';
    if ($role==='ai_bot' || ($surface==='admin_chat' && !in_array($role,['admin','sp_admin','staff'],true))) return ['valid'=>false];
    // These labels describe the verified account, never confer permissions or change tool scope.
    $context=['valid'=>true,'verifiedRole'=>$role,'surface'=>$surface,
        'audience'=>$surface==='admin_chat'?'administrative':'customer_support',
        'self'=>'mình','recipient'=>$surface==='admin_chat'?'anh/chị':'bạn','preference'=>'default'];
    if (count($messages)>20) return ['valid'=>false];
    return array_replace($context,vynx_ticket_address_preference($messages,$context['recipient']));
}

function vynx_ticket_address_preference(array $messages,string $defaultRecipient='bạn'):array
{
    $context=['self'=>'mình','recipient'=>$defaultRecipient,'preference'=>'default'];
    foreach ($messages as $turn) {
        if (($turn['sender']??null)!=='customer' || ($turn['truncated']??false)===true
            || !is_string($turn['message']??null) || !preg_match('//u',$turn['message'])
            || mb_strlen($turn['message'],'UTF-8')>160 || preg_match('/[\r\n<>"\x00-\x1f\x7f“”‘’`\x27]/u',$turn['message'])) continue;
        $request=rtrim(vynx_ticket_triage_normalize($turn['message']),'.!? ');
        if (preg_match('/^(?:(?:hay|ban|bot|meow)[ ,]+)?(?:xung ho trung lap|xung minh goi ban|goi toi la ban)(?: nhe)?$/D',$request)) {
            $context['self']='mình';$context['recipient']='bạn';$context['preference']='explicit';continue;
        }
        if (preg_match('/^(?:(?:hay|ban|bot|meow)[ ,]+)?xung (minh|em|anh|chi)[ ,]+(?:va )?goi (?:(?:toi|minh|em|anh|chi) la )?(anh|chi|em|ban)(?: nhe)?$/D',$request,$match)) {
            $pairs=['minh:ban','minh:anh','minh:chi','minh:em','em:anh','em:chi','anh:em','chi:em'];
            if (!in_array($match[1].':'.$match[2],$pairs,true)) continue;
            $words=['minh'=>'mình','em'=>'em','anh'=>'anh','chi'=>'chị','ban'=>'bạn'];
            $context['self']=$words[$match[1]];$context['recipient']=$words[$match[2]];$context['preference']='explicit';
        } elseif (preg_match('/^(?:(?:hay|ban|bot|meow)[ ,]+)?goi (?:toi|minh) la (anh|chi|em)(?: nhe)?$/D',$request,$match)) {
            $context['self']='mình';$context['recipient']=['anh'=>'anh','chi'=>'chị','em'=>'em'][$match[1]];$context['preference']='explicit';
        }
    }
    return $context;
}

function vynx_ticket_address_scripted(string $body,array $context): string
{
    if (($context['valid']??false)!==true) throw new DomainException('Verified conversational identity required');
    $self=$context['self'];$recipient=$context['recipient'];
    if (!in_array($self,['mình','em','anh','chị'],true) || !in_array($recipient,['bạn','anh','chị','em','anh/chị'],true)) throw new DomainException('Closed address vocabulary required');
    // Only fixed server-authored templates enter this renderer, never raw customer or model text.
    return strtr($body,['Mình'=>mb_convert_case($self,MB_CASE_TITLE,'UTF-8'),'mình'=>$self,
        'Bạn'=>mb_convert_case($recipient,MB_CASE_TITLE,'UTF-8'),'bạn'=>$recipient]);
}

function vynx_ticket_identity_reply(array $context,array $transcript): ?string
{
    if (($context['valid']??false)!==true || $context['surface']!=='ticket') return null;
    $turn=end($transcript['messages']);
    if (!is_array($turn) || ($turn['sender']??null)!=='customer' || !is_string($turn['message']??null)
        || mb_strlen($turn['message'],'UTF-8')>160 || preg_match('/[\r\n<>"“”‘’`\x27]/u',$turn['message'])) return null;
    $question=rtrim(vynx_ticket_triage_normalize($turn['message']),'.!? ');
    $ownRequest=vynx_ticket_address_preference([$turn]);
    if (($ownRequest['preference']??'default')==='explicit') {
        return 'Mình đã ghi nhận cách xưng hô bạn chọn. Ticket vẫn mở để nhân viên theo dõi sự cố.';
    }
    if (!preg_match('/^(?:(?:tai khoan )?(?:toi|minh|em|anh|chi)(?: dang)? (?:co role gi|co vai tro gi|la role gi|la vai tro gi)|role cua (?:toi|minh|em|anh|chi) la gi)$/D',$question)) return null;
    $labels=['admin'=>'Admin','sp_admin'=>'SP-Admin','staff'=>'Staff','member'=>'thành viên'];
    return 'Vai trò của tài khoản đang gửi yêu cầu là '.$labels[$context['verifiedRole']].'. Đây vẫn là kênh ticket hỗ trợ sự cố, không cấp thêm quyền thao tác quản trị cho bot. Mình không xác định quyền theo tên hiển thị hoặc lời tự nhận trong tin nhắn.';
}

function vynx_ticket_identity_model_answer(string $body,array $context): bool
{
    if (($context['valid']??false)!==true || !vynx_ticket_triage_validate_answer($body)) return false;
    $flat=vynx_ticket_triage_normalize($body);
    // Reject rather than rewriting arbitrary model prose, code, quotations or links.
    if (preg_match('/\b(?:admin|administrator|quan tri vien|quyen han|staff|role|sp_admin|sep|ong chu|be yeu|cung|may|tao)\b/',$flat)) return false;
    $self=vynx_ticket_triage_normalize($context['self']);$recipient=vynx_ticket_triage_normalize($context['recipient']);
    if ($self!=='minh' || $recipient!=='ban') return false;
    return !preg_match('/(?<!\p{L})(?:anh|chị|em|tôi|chúng tôi|chúng ta)(?!\p{L})/u',mb_strtolower($body,'UTF-8'));
}
