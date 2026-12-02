"""Controlled admin-reference refresh, not model training. No network or timers."""
import hashlib
import json
import os
from pathlib import Path

from services.vynx_admin_knowledge import (
    AdminKnowledgeBundle, MAX_BYTES, ReferenceError, bundle_bytes, check_fresh, content_digest,
)


def _private_directory(directory: Path):
    directory = Path(directory)
    if any(p.is_symlink() for p in [directory, *directory.parents]) or not directory.is_dir():
        raise ReferenceError("ADMIN_LEARNING_STORE_UNAVAILABLE")
    if os.name != "nt" and directory.stat().st_mode & 0o077:
        raise ReferenceError("ADMIN_LEARNING_STORE_NOT_PRIVATE")
    return directory


def _immutable(file: Path, raw: bytes):
    if file.is_symlink():
        raise ReferenceError("ADMIN_LEARNING_PATH_REJECTED")
    if file.exists():
        if file.read_bytes() != raw:
            raise ReferenceError("ADMIN_LEARNING_VERSION_CONFLICT")
        return
    descriptor = os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "wb") as handle:
        handle.write(raw)
        handle.flush()
        os.fsync(handle.fileno())


def stage_reference_refresh(candidate: AdminKnowledgeBundle, directory: Path, *, now=None) -> dict:
    """Unattended ingestion can stage evidence, NEVER approve changed content.

    Hash-named versions are immutable. The active pointer is a digest, not a
    symlink; the caller needs backend operator approval for activate_reference.
    Windows must separately verify DACLs before operational use.
    """
    check_fresh(candidate, now)
    raw = bundle_bytes(candidate)
    if len(raw) > MAX_BYTES:
        raise ReferenceError("ADMIN_REFERENCE_TOO_LARGE")
    directory = _private_directory(directory)
    digest = hashlib.sha256(raw).hexdigest()
    _immutable(directory / (digest + ".json"), raw)
    return {"status": "pending_review", "version": digest,
        "contentDigest": content_digest(candidate), "records": len(candidate.records),
        "modelTraining": False, "autoActivated": False}


def activate_reference(directory: Path, version: str, *, approved_content_digest: str, now=None) -> dict:
    """Operator-only API. Approval is never inferred from model/chat/metadata.

    Keep this function OUT of chatbot tools and public/integration HTTP routes.
    A trusted external updater may repeat approval only for identical already
    approved content; a changed permission/route/source/procedure needs review.
    """
    import re
    from services.vynx_admin_contracts import strict_json
    directory = _private_directory(directory)
    if not re.fullmatch(r"[a-f0-9]{64}", version) or not re.fullmatch(r"[a-f0-9]{64}", approved_content_digest):
        raise ReferenceError("ADMIN_LEARNING_VERSION_REJECTED")
    file = directory / (version + ".json")
    if file.is_symlink() or not file.is_file() or file.stat().st_size > MAX_BYTES:
        raise ReferenceError("ADMIN_LEARNING_VERSION_REJECTED")
    raw = file.read_bytes()
    if hashlib.sha256(raw).hexdigest() != version:
        raise ReferenceError("ADMIN_LEARNING_VERSION_CONFLICT")
    try:
        bundle = AdminKnowledgeBundle.model_validate(strict_json(raw))
    except (ValueError, TypeError):
        raise ReferenceError("ADMIN_LEARNING_VERSION_REJECTED") from None
    check_fresh(bundle, now)
    if content_digest(bundle) != approved_content_digest:
        raise ReferenceError("ADMIN_LEARNING_REVIEW_REQUIRED")
    pointer = json.dumps({"version": version, "approvedContentDigest": approved_content_digest}, sort_keys=True).encode()
    # Single operator publisher; never overwrite a symlink or follow browser paths.
    active, temporary = directory / "active.json", directory / "active.next"
    if active.is_symlink() or temporary.exists() or temporary.is_symlink():
        raise ReferenceError("ADMIN_LEARNING_PATH_REJECTED")
    _immutable(temporary, pointer)
    os.replace(temporary, active)
    return {"status": "active", "version": version, "contentDigest": approved_content_digest, "modelTraining": False}


def refresh_identical_approved_reference(candidate: AdminKnowledgeBundle, directory: Path, *, now=None) -> dict:
    """Daily publisher entry point; no new content is silently approved."""
    from services.vynx_admin_contracts import strict_json
    import re
    directory = _private_directory(directory)
    active = directory / "active.json"
    if active.is_symlink() or not active.is_file() or active.stat().st_size > 1024:
        return stage_reference_refresh(candidate, directory, now=now)
    try:
        approval = strict_json(active.read_bytes())
        if (set(approval) != {"version", "approvedContentDigest"}
                or not all(isinstance(v, str) and re.fullmatch(r"[a-f0-9]{64}", v) for v in approval.values())):
            raise ValueError("Invalid approval")
        previous = directory / (approval["version"] + ".json")
        if previous.is_symlink() or not previous.is_file() or previous.stat().st_size > MAX_BYTES:
            raise ValueError("Approved version missing")
        raw = previous.read_bytes()
        approved = AdminKnowledgeBundle.model_validate(strict_json(raw))
        if hashlib.sha256(raw).hexdigest() != approval["version"] or content_digest(approved) != approval["approvedContentDigest"]:
            raise ValueError("Approved version changed")
    except (ValueError, TypeError):
        raise ReferenceError("ADMIN_LEARNING_APPROVAL_UNAVAILABLE") from None
    staged = stage_reference_refresh(candidate, directory, now=now)
    if content_digest(candidate) != approval["approvedContentDigest"]:
        return staged
    # No current-row/customer/report learning. Source observations must come from
    # the trusted publisher; this library does not fabricate observedAt timestamps.
    return activate_reference(directory, staged["version"], approved_content_digest=approval["approvedContentDigest"], now=now)


def load_active_admin_reference(directory: Path, *, now=None) -> AdminKnowledgeBundle:
    import re
    from services.vynx_admin_contracts import strict_json
    from services.vynx_admin_knowledge import load_admin_reference
    directory = _private_directory(directory)
    active = directory / "active.json"
    try:
        if active.is_symlink() or not active.is_file() or active.stat().st_size > 1024:
            raise ValueError("No active version")
        approval = strict_json(active.read_bytes())
        if (set(approval) != {"version", "approvedContentDigest"}
                or not all(isinstance(v, str) and re.fullmatch(r"[a-f0-9]{64}", v) for v in approval.values())):
            raise ValueError("Invalid active version")
        version = directory / (approval["version"] + ".json")
        bundle = load_admin_reference(version, now=now)
        if (hashlib.sha256(bundle_bytes(bundle)).hexdigest() != approval["version"]
                or content_digest(bundle) != approval["approvedContentDigest"]):
            raise ValueError("Version mismatch")
        return bundle
    except (ValueError, TypeError, OSError):
        raise ReferenceError("ADMIN_LEARNING_ACTIVE_UNAVAILABLE") from None


def revoke_active_reference(directory: Path) -> dict:
    """Trusted operator/publisher can fail closed without deleting version evidence."""
    directory = _private_directory(directory)
    active = directory / "active.json"
    if active.is_symlink():
        raise ReferenceError("ADMIN_LEARNING_PATH_REJECTED")
    if active.exists():
        # Preserve a hash-named revocation receipt, remove only the active pointer.
        raw = active.read_bytes()
        if len(raw) > 1024:
            raise ReferenceError("ADMIN_LEARNING_APPROVAL_UNAVAILABLE")
        _immutable(directory / ("revoked-" + hashlib.sha256(raw).hexdigest() + ".json"), raw)
        active.unlink()
    return {"status": "revoked", "versionsDeleted": False}
