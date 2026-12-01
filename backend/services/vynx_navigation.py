"""Opt-in Vynx reply presentation; no role decisions, network or database access."""
import json
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from services.vynx_catalog import CustomerCatalog

_REGISTRY = json.loads(Path(__file__).with_suffix('.json').read_text(encoding='utf-8'))
_ORIGIN = _REGISTRY['origin']
_PATHS = frozenset(_REGISTRY['paths'])
_SHORTCUTS = _REGISTRY['shortcuts']
_INLINE_LINK = re.compile(r'(!?)\[([^\]]*)\]\s*\(([^)]*)\)')
_REFERENCE = re.compile(r'^\s*\[[^\]]+\]:', re.MULTILINE)
_SHORTCUT = re.compile(r'\[\[vynx:([a-z0-9-]+)\]\]')
_URL = re.compile(r'(?:https?://|www\.)[^\s)\]>]+', re.IGNORECASE)
_UNSAFE_FORMAT = re.compile(r'<\/?[A-Za-z]|\ufffd|[\u3400-\u9fff]|#source-\d|\[Source \d+\]|\b(?:javascript|vbscript|data):', re.IGNORECASE)


def enabled_for_agent(configured_ids: str, agent_id: str) -> bool:
    """The list is server configuration, never an HTTP field or model output."""
    if not isinstance(configured_ids, str):
        raise ValueError('Invalid Vynx navigation agent list')
    ids = [value.strip() for value in configured_ids.split(',') if value.strip()]
    if any(not re.fullmatch(r'agt_[0-9a-f]{12}', value) for value in ids):
        raise ValueError('Invalid Vynx navigation agent list')
    return agent_id in ids


def _language(locale: str | None) -> str:
    return 'en' if (locale or '').lower().startswith('en') else 'vi'


def reply_locale(message: str, declared_locale: str | None) -> str:
    folded = ''.join(char for char in unicodedata.normalize('NFD', message.lower()) if not unicodedata.combining(char))
    if re.search(r'\btieng viet\b', folded):
        return 'vi-VN'
    if re.search(r'\b(?:english|tieng anh)\b', folded):
        return 'en-US'
    if re.search(r'^(?:please\b|where\b|how\b|what\b|which\b|can you\b|could you\b|i (?:am|need|want|have)\b|my\b)', folded.strip()):
        return 'en-US'
    return 'en-US' if _language(declared_locale) == 'en' else 'vi-VN'


def shortcut_link(key: str, locale: str | None) -> str:
    item = _SHORTCUTS[key]
    if item['path'] not in _PATHS:
        raise ValueError('Unreviewed navigation shortcut')
    return f"[{item[_language(locale)]}]({_ORIGIN}{item['path']})"


def build_navigation_guidance() -> str:
    names = ', '.join(f'{key}: [[vynx:{key}]]' for key in _SHORTCUTS)
    return (
        '\n\nFor customer navigation, prefer these exact shortcut tokens instead of spelling a URL. '
        'The server renders them as localized named links: ' + names + '. '
        'Use only a relevant shortcut; do not print an unknown token or invent a URL. '
        'The payment-refund policy page is public; support tickets and owned VPS lists require sign-in. '
        'Reply directly and briefly, with one useful link per destination; do not repeat the same link. '
        'These shortcuts are navigation, not proof of an action, realtime state or permission.'
    )


def validate_links(reply: str) -> None:
    if _UNSAFE_FORMAT.search(reply) or _REFERENCE.search(reply) or '[[vynx:' in reply.lower():
        raise ValueError('Unverified reply navigation')
    ranges = []
    for match in _INLINE_LINK.finditer(reply):
        image, label, target = match.groups()
        if image or not label.strip() or not target.startswith(_ORIGIN + '/'):
            raise ValueError('Unverified reply navigation')
        parsed = urlsplit(target)
        destination = parsed.path + (('?' + parsed.query) if parsed.query else '') + (('#' + parsed.fragment) if parsed.fragment else '')
        if parsed.scheme != 'https' or parsed.netloc != 'vynxcloud.me' or destination not in _PATHS:
            raise ValueError('Unverified reply navigation')
        # Exact byte-equivalent route: reject escapes, credentials, dot-segments,
        # whitespace, optional titles and empty query/fragment suffixes.
        if target != _ORIGIN + destination:
            raise ValueError('Unverified reply navigation')
        ranges.append(match.span())
    for match in _URL.finditer(reply):
        if not any(start <= match.start() and match.end() <= end for start, end in ranges):
            raise ValueError('Unverified reply navigation')


@dataclass(frozen=True)
class ReplyDecision:
    text: str
    blocked: bool = False


def finalize_reply(reply: str, locale: str | None, catalog: "CustomerCatalog | None" = None) -> ReplyDecision:
    if catalog is not None and catalog.available and not catalog.is_current():
        if _language(locale) == 'en':
            return ReplyDecision('The catalog changed or expired while I was answering. I cannot confirm a plan or price from that snapshot; please check ' + shortcut_link('vps-plans', locale) + ' or ' + shortcut_link('hosting-plans', locale) + '.', True)
        return ReplyDecision('Thông tin gói vừa hết hiệu lực trong lúc mình trả lời nên mình chưa thể chốt gói hoặc giá từ bản đó. Bạn kiểm tra lại ' + shortcut_link('vps-plans', locale) + ' hoặc ' + shortcut_link('hosting-plans', locale) + ' nhé.', True)
    try:
        rendered = _SHORTCUT.sub(lambda match: shortcut_link(match[1], locale), reply)
        validate_links(rendered)
        return ReplyDecision(rendered)
    except (KeyError, ValueError):
        link = shortcut_link('support', locale)
        if _language(locale) == 'en':
            return ReplyDecision('I could not verify the links in this answer. You can open ' + link + ' to request help.', True)
        return ReplyDecision('Mình chưa xác minh được đường dẫn trong câu trả lời này. Bạn có thể mở ' + link + ' để gửi yêu cầu nhé.', True)
