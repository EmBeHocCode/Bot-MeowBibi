"""Pure navigation decisions; no settings, database, network or provider import."""
import pytest
from services.vynx_navigation import enabled_for_agent, finalize_reply, reply_locale, shortcut_link, validate_links


@pytest.mark.parametrize('locale', ['vi-VN', 'en-US'])
def test_policy_shortcut_is_rendered_from_reviewed_registry(locale):
    reply = finalize_reply('Open [[vynx:payment-refund]].', locale)
    assert reply.blocked is False
    assert 'https://vynxcloud.me/policies/payment-refund' in reply.text
    assert ('Payment and refund policy' if locale == 'en-US' else 'Thanh toán và hoàn tiền') in reply.text
    assert '[[vynx:' not in reply.text


@pytest.mark.parametrize('reply', [
    '[Policy](https://vynxcloud.me/policies/payment-payment-refund)',
    '[Admin](https://vynxcloud.me/cpanel)', '[Help](https://evil.example/)',
    '[Account](https://vynxcloud.me/customer/profile?role=admin)',
    '[Login] (javascript:alert(1))', '[Action](/model/reboot)',
    '[A](https://vynxcloud.me/customer/../cpanel)', '[A](https://vynxcloud.me/%63panel)',
    '[A](https://vynxcloud.me/customer/profile#unexpected)',
    '[A](https://vynxcloud.me/customer/profile?)',
    '[A](https://vynxcloud.me/customer/profile "title")',
    'https://vynxcloud.me/customer/profile', 'www.evil.example',
    '<a href="https://evil.example">Help</a>', '[[vynx:admin]]', '[[VYNX:UNKNOWN]]',
    '[[vynx:payment-refund', '[Bad][ref]\n[ref]: https://evil.example',
    '![pixel](https://vynxcloud.me/customer/profile)', '你好', 'Bảo m\ufffdt',
])
def test_unverified_output_is_replaced_not_guessed_or_partly_delivered(reply):
    result = finalize_reply(reply, 'vi-VN')
    assert result.blocked is True
    assert result.text == 'Mình chưa xác minh được đường dẫn trong câu trả lời này. Bạn có thể mở ' + shortcut_link('support', 'vi') + ' để gửi yêu cầu nhé.'
    validate_links(result.text)


@pytest.mark.parametrize('reply', [
    'Bạn mở [Bảo mật](https://vynxcloud.me/customer/security#account-password) nhé.',
    'Bạn xem [Gói VPS](https://vynxcloud.me/home?tab=vps) để chọn cấu hình.',
    'Ngân sách bạn đã nói là 200.000 đồng/tháng. Mình chưa có giá đã duyệt để chốt gói.',
    'Metadata: only reviewed information is available.',
])
def test_verified_answer_preserves_every_character(reply):
    assert finalize_reply(reply, 'vi').text == reply
    assert finalize_reply(reply, 'vi').blocked is False


def test_guard_is_opt_in_per_server_selected_agent_not_role_or_prompt():
    agent = 'agt_123456789abc'
    assert enabled_for_agent('', agent) is False
    assert enabled_for_agent(agent, agent) is True
    assert enabled_for_agent(agent, 'agt_aaaaaaaaaaaa') is False
    assert enabled_for_agent(agent + ', agt_aaaaaaaaaaaa', 'agt_aaaaaaaaaaaa') is True
    with pytest.raises(ValueError):
        enabled_for_agent('admin,*', agent)


@pytest.mark.parametrize('message,declared,expected', [
    ('Please answer in English.', 'vi-VN', 'en-US'),
    ('Trả lời tiếng Việt nhé.', 'en-US', 'vi-VN'),
    ('Nói bằng tiếng Anh nhé.', 'vi', 'en-US'),
    ('Tạo ticket ở đâu?', 'vi-VN', 'vi-VN'),
    ('Where can I find support?', 'en-US', 'en-US'),
])
def test_explicit_reply_language_wins_over_console_locale(message, declared, expected):
    assert reply_locale(message, declared) == expected


def test_invalid_server_agent_configuration_fails_before_any_key_file_write(tmp_path):
    from config import Settings
    with pytest.raises(ValueError, match='Invalid Vynx navigation agent list'):
        Settings(_env_file=None, vynx_customer_navigation_agent_ids='*',
                 secret_key_file=str(tmp_path / 'should-not-exist.key'),
                 agent_id_file=str(tmp_path / 'should-not-exist.agent'))
    assert not list(tmp_path.iterdir())
