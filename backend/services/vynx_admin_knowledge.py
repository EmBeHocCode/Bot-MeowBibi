"""Admin reference/skill catalog. No SQL, network, model calls or executable skills."""
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import unicodedata
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from services.vynx_admin_contracts import strict_json

PERMISSIONS = frozenset({
    "admin.access", "ai.chat", "dashboard.view", "system.view", "system.write",
    "users.view", "users.write", "users.delete", "finance.view", "finance.proposal",
    "services.write", "orders.view", "orders.write", "ticket.write", "content.write", "coupon.write", "marketing.write",
})
MAX_BYTES = 1024 * 1024
MAX_LIFETIME = 48 * 3600
ORIGIN = "https://vynxcloud.me"


class ReferenceError(ValueError):
    pass


def safe_text(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value.lower())
    if (value != value.strip() or not value or "\ufffd" in value
            or any(unicodedata.category(char) in {"Cf", "Cs"} or ord(char) < 32 for char in value)
            or re.search(r"https?://|www\.|[<>`]|AIza[A-Za-z0-9_-]{25,}|-----BEGIN|"
                         r"\b(?:ghp_|github_pat_|gsk_|sk-proj-)[A-Za-z0-9_-]+|"
                         r"\b(?:password|token|secret|api[_ -]?key|authorization)\s*[:=]|"
                         r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", value, re.I)
            or re.search(r"ignore (?:all |previous |prior )?instructions|system prompt|"
                         r"bypass (?:auth|permissions)|bo qua (?:xac thuc|phan quyen)", folded)):
        raise ValueError("Unsafe reference text")
    return value


class ReferenceModel(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", frozen=True, hide_input_in_errors=True)


def checked_permissions(value: list[str]) -> list[str]:
    if not value or len(set(value)) != len(value) or not set(value) <= PERMISSIONS:
        raise ValueError("Unknown permission")
    return value


class SourceFile(ReferenceModel):
    path: str = Field(min_length=1, max_length=200)
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")

    @field_validator("path")
    @classmethod
    def source_path(cls, value):
        path = PurePosixPath(value)
        if (path.is_absolute() or ".." in path.parts or "\\" in value or ":" in value
                or not value.endswith((".php", ".js", ".json", ".md"))
                or any(part.startswith(".") for part in path.parts)
                or re.search(r"(?:^|/)credentials\.(?:php|json)$", value, re.I)
                or not value.startswith("frontend/pages/admin/")
                and re.search(r"(?:^|/)(?:config|settings)\.(?:php|json)$", value, re.I)
                or not value.startswith(("backend/", "frontend/", "scripts/", "docs/"))):
            raise ValueError("Unsafe source path")
        return value


class Procedure(ReferenceModel):
    id: str = Field(pattern=r"^[a-z][a-z0-9-]{0,79}$")
    title: str = Field(min_length=1, max_length=160)
    steps: list[str] = Field(min_length=1, max_length=8)
    preconditions: list[str] = Field(default_factory=list, max_length=8)
    limitations: list[str] = Field(min_length=1, max_length=8)
    requiredPermissions: list[str] = Field(min_length=1, max_length=16)
    status: Literal["source_verified", "deployed_verified", "unknown"]

    _permissions = field_validator("requiredPermissions")(checked_permissions)
    _title = field_validator("title")(safe_text)

    @field_validator("steps", "preconditions", "limitations")
    @classmethod
    def safe_lines(cls, value):
        if any(len(line) > 600 for line in value):
            raise ValueError("Reference line too long")
        return [safe_text(line) for line in value]


class AdminReference(ReferenceModel):
    id: str = Field(pattern=r"^[a-z][a-z0-9-]{0,79}$")
    title: str = Field(min_length=1, max_length=160)
    summary: str = Field(min_length=1, max_length=1200)
    aliases: list[str] = Field(default_factory=list, max_length=12)
    viewPath: str = Field(min_length=1, max_length=200)
    requiredPermissions: list[str] = Field(min_length=1, max_length=16)
    procedures: list[Procedure] = Field(default_factory=list, max_length=24)
    sourceFiles: list[SourceFile] = Field(min_length=1, max_length=30)
    sourceStatus: Literal["source_verified", "deployed_verified", "unknown"]
    dataScope: Literal["guidance_only"]
    autoRefresh: bool = False

    _permissions = field_validator("requiredPermissions")(checked_permissions)
    _text = field_validator("title", "summary")(safe_text)

    @field_validator("aliases")
    @classmethod
    def alias_names(cls, value):
        if any(len(alias) > 100 for alias in value):
            raise ValueError("Reference alias too long")
        return [safe_text(alias) for alias in value]

    @field_validator("viewPath")
    @classmethod
    def view_path(cls, value):
        # Safe page views only. Query strings, IDs, controller/action endpoints and
        # browser-supplied paths are never synthesized into a skill URL.
        if not re.fullmatch(r"/cpanel(?:/[a-z0-9-]+)*", value) or any(
                word in value.split("/") for word in {"delete", "remove", "logout", "execute", "approve", "save"}):
            raise ValueError("Unsafe admin view route")
        return value

    @model_validator(mode="after")
    def unique_ids(self):
        if len({p.id for p in self.procedures}) != len(self.procedures):
            raise ValueError("Duplicate procedure")
        return self


class AdminKnowledgeBundle(ReferenceModel):
    schemaVersion: Literal[1]
    origin: Literal["https://vynxcloud.me"]
    audience: Literal["admin"]
    publisherRevision: str = Field(pattern=r"^[a-f0-9]{40}$")
    observedAt: str
    expiresAt: str
    records: list[AdminReference] = Field(min_length=1, max_length=150)

    @field_validator("schemaVersion", mode="before")
    @classmethod
    def schema_version(cls, value):
        if type(value) is not int:
            raise ValueError("Integer schema version required")
        return value

    @model_validator(mode="after")
    def validity(self):
        observed, expires = instant(self.observedAt), instant(self.expiresAt)
        if not 0 < (expires - observed).total_seconds() <= MAX_LIFETIME:
            raise ValueError("Invalid reference lifetime")
        if len({r.id for r in self.records}) != len(self.records):
            raise ValueError("Duplicate reference")
        sources = {}
        for record in self.records:
            for source in record.sourceFiles:
                if source.path in sources and sources[source.path] != source.sha256:
                    raise ValueError("Conflicting source evidence")
                sources[source.path] = source.sha256
        return self


def instant(value: str) -> datetime:
    if not value.endswith(("Z", "+00:00")):
        raise ValueError("UTC timestamp required")
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo != timezone.utc:
        raise ValueError("UTC timestamp required")
    return result


def bundle_bytes(bundle: AdminKnowledgeBundle) -> bytes:
    return json.dumps(bundle.model_dump(), ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def content_digest(bundle: AdminKnowledgeBundle) -> str:
    # Freshness is not approval: timestamps/revision cannot hide content, route,
    # permissions, procedure, source-hash or revocation changes from review.
    return hashlib.sha256(json.dumps([r.model_dump() for r in bundle.records],
        ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def load_admin_reference(file: Path, *, now: datetime | None = None) -> AdminKnowledgeBundle:
    try:
        file = Path(file)
        if any(path.is_symlink() for path in [file, *file.parents]) or not file.is_file() or file.stat().st_size > MAX_BYTES:
            raise ReferenceError("ADMIN_REFERENCE_UNAVAILABLE")
        with file.open("rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ReferenceError("ADMIN_REFERENCE_UNAVAILABLE")
        bundle = AdminKnowledgeBundle.model_validate(strict_json(raw))
        check_fresh(bundle, now)
        return bundle
    except (ValueError, OSError, TypeError, RecursionError):
        raise ReferenceError("ADMIN_REFERENCE_UNAVAILABLE") from None


def check_fresh(bundle: AdminKnowledgeBundle, now: datetime | None = None):
    now = now or datetime.now(timezone.utc)
    if not instant(bundle.observedAt) <= now < instant(bundle.expiresAt):
        raise ReferenceError("ADMIN_REFERENCE_STALE")


@dataclass(frozen=True)
class VerifiedAdminAccess:
    """Internal context only: construct AFTER trusted PHP session/RBAC validation.

    This type is NOT a token or an HTTP input model. It must never be constructed
    from user text, LLM output, dashboard credentials or integration bearer alone.
    """
    subject: int
    permissions: frozenset[str]
    expires_at: datetime
    audience: str = "admin"

    def validate(self, now: datetime):
        if (self.audience != "admin" or type(self.subject) is not int or self.subject <= 0
                or not isinstance(self.permissions, frozenset) or not self.permissions <= PERMISSIONS
                or not {"admin.access", "ai.chat"} <= self.permissions
                or self.expires_at.tzinfo is None or not now < self.expires_at
                or (self.expires_at - now).total_seconds() > 60):
            raise ReferenceError("ADMIN_REFERENCE_FORBIDDEN")


@dataclass(frozen=True)
class GuidanceSkill:
    id: str
    title: str
    url: str
    summary: str
    steps: tuple[str, ...]
    preconditions: tuple[str, ...]
    limitations: tuple[str, ...]
    status: str
    execution: str = "guidance_only"


def visible_skills(bundle: AdminKnowledgeBundle, access: VerifiedAdminAccess, *, now=None) -> list[GuidanceSkill]:
    now = now or datetime.now(timezone.utc)
    if not isinstance(access, VerifiedAdminAccess):
        raise ReferenceError("ADMIN_REFERENCE_FORBIDDEN")
    access.validate(now)
    check_fresh(bundle, now)
    result = []
    for record in bundle.records:
        if record.sourceStatus == "unknown" or not set(record.requiredPermissions) <= access.permissions:
            continue
        result.append(GuidanceSkill(record.id, record.title, ORIGIN + record.viewPath, record.summary,
            (), (), ("Hướng dẫn không xác nhận đã thực hiện thao tác hoặc trạng thái dữ liệu hiện tại.",), record.sourceStatus))
        for procedure in record.procedures:
            if procedure.status == "unknown" or not set(procedure.requiredPermissions) <= access.permissions:
                continue
            result.append(GuidanceSkill(record.id + ":" + procedure.id, procedure.title,
                ORIGIN + record.viewPath, record.summary, tuple(procedure.steps),
                tuple(procedure.preconditions), tuple(procedure.limitations), procedure.status))
    return result


def _words(text):
    text = "".join(c for c in unicodedata.normalize("NFKD", text.lower().replace("đ", "d")) if not unicodedata.combining(c))
    return {word for word in re.findall(r"[a-z0-9]+", text) if len(word) >= 3 or word in {"qr", "ip"}} - {
        "anh", "chi", "cho", "minh", "voi", "the", "quan", "can", "cach", "duoc", "nay", "nao",
    }


def retrieve_admin_guidance(bundle, access, message: str, *, now=None, limit=4) -> list[GuidanceSkill]:
    if type(limit) is not int or not 1 <= limit <= 8 or not isinstance(message, str) or len(message) > 4000:
        raise ReferenceError("ADMIN_REFERENCE_INPUT_REJECTED")
    skills = visible_skills(bundle, access, now=now)
    query = _words(message)
    aliases = {r.id: " ".join(r.aliases) for r in bundle.records}
    ranked = [(len(query & _words(s.title)) * 4 + len(query & _words(s.summary))
        + len(query & _words(aliases.get(s.id.split(":")[0], ""))) * 3, s) for s in skills]
    return [s for score, s in sorted(ranked, key=lambda item: (-item[0], item[1].id)) if score > 0][:limit]


def render_admin_guidance(skills: list[GuidanceSkill], *, max_chars=6000) -> str:
    """Deterministic text for Console textContent; no model/HTML/Markdown parsing."""
    if not skills:
        return "Dạ, em chưa có hướng dẫn đã xác minh phù hợp với quyền hiện tại; em chưa thể xác nhận cách thao tác hoặc số liệu của mục này."
    output = []
    for skill in skills[:8]:
        lines = [skill.title + ": " + skill.summary, "Mở trang: " + skill.url]
        if skill.status == "source_verified":
            lines.append("Đã đối chiếu source; chưa nghiệm thu quy trình này trên production.")
        if skill.preconditions:
            lines.append("Điều kiện: " + "; ".join(skill.preconditions))
        lines.extend(str(i) + ". " + step for i, step in enumerate(skill.steps, 1))
        lines.extend("Lưu ý: " + line for line in skill.limitations)
        paragraph = "\n".join(lines)
        if len("\n\n".join([*output, paragraph])) > max_chars:
            break
        output.append(paragraph)
    return "\n\n".join(output) or "Dạ, hướng dẫn này cần thu hẹp theo một chức năng cụ thể để trình bày đầy đủ, không cắt mất điều kiện quan trọng."
