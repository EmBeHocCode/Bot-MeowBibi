<?php
require_once __DIR__ . '/staging-readiness.php';

// Caller has already authenticated/authorized the actor through original helpers.
function p3_staging_state_payload($db, array $actor): array
{
    $settings = vynx_ai_settings($db);
    $manage = vynx_ai_can($actor, 'system.write');
    $result = ['status'=>'success', 'can_manage'=>$manage,
        'settings'=>$manage ? $settings : array_intersect_key($settings, array_flip(['enabled','max_message'])),
        'configured'=>p3_staging_configuration_ready(),
        'storage_ready'=>vynx_ai_storage_ready($db),
        'participants'=>vynx_ai_participants($db, $actor)];
    if ($manage) $result['duty'] = vynx_support_duty($db, (int)$actor['id']);
    return $result;
}
