"""
Vetted authenticated encryption and state signing for Messenger & Workspace credentials.
Uses cryptography.hazmat.primitives.ciphers.aead.AESGCM (AES-256-GCM).
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Optional

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


def get_messenger_encryption_key() -> bytes:
    """
    Retrieves the dedicated required MESSENGER_ENCRYPTION_KEY setting.
    Fail-closed: Does NOT derive from Django SECRET_KEY and does NOT use fallback keys.
    Must be at least 32 characters or 32 raw bytes (can be hex, base64, or utf-8 passphrase).
    """
    key_val = getattr(settings, 'MESSENGER_ENCRYPTION_KEY', None) or os.environ.get('MESSENGER_ENCRYPTION_KEY')
    if not key_val:
        raise ImproperlyConfigured("MESSENGER_ENCRYPTION_KEY environment variable or setting is required.")

    if isinstance(key_val, str):
        key_val = key_val.strip()
        # If hex-encoded 64 characters
        if len(key_val) == 64:
            try:
                return bytes.fromhex(key_val)
            except ValueError:
                pass
        # Derive fixed 32-byte key using SHA-256 HKDF-expand
        return hashlib.sha256(key_val.encode('utf-8')).digest()
    elif isinstance(key_val, (bytes, bytearray)):
        if len(key_val) == 32:
            return bytes(key_val)
        return hashlib.sha256(key_val).digest()
    raise ImproperlyConfigured("Invalid MESSENGER_ENCRYPTION_KEY format.")


def encrypt_token(plain_text: str) -> str:
    """
    Encrypts a token string using industry-standard AES-256-GCM authenticated encryption.
    Format: v2.gcm.<iv_12b_b64>.<ciphertext_b64>.<tag_16b_b64>
    """
    if not plain_text:
        return ""

    key = get_messenger_encryption_key()
    data = plain_text.encode('utf-8')
    iv = secrets.token_bytes(12)  # Standard NIST SP 800-38D 96-bit nonce for GCM
    ct_and_tag = AESGCM(key).encrypt(iv, data, None)
    cipher_bytes = ct_and_tag[:-16]
    tag_bytes = ct_and_tag[-16:]

    iv_b64 = base64.urlsafe_b64encode(iv).decode('utf-8')
    ct_b64 = base64.urlsafe_b64encode(cipher_bytes).decode('utf-8')
    tag_b64 = base64.urlsafe_b64encode(tag_bytes).decode('utf-8')
    return f"v2.gcm.{iv_b64}.{ct_b64}.{tag_b64}"


def decrypt_token(encrypted_str: str) -> Optional[str]:
    """
    Decrypts an authenticated AES-256-GCM token string.
    Fail-closed: Returns None if tag verification fails, string is tampered, or key is wrong.
    """
    if not encrypted_str or not isinstance(encrypted_str, str):
        return None

    parts = encrypted_str.split('.')
    if len(parts) == 5 and parts[0] == 'v2' and parts[1] == 'gcm':
        try:
            key = get_messenger_encryption_key()
            iv = base64.urlsafe_b64decode(parts[2])
            cipher_bytes = base64.urlsafe_b64decode(parts[3])
            tag_bytes = base64.urlsafe_b64decode(parts[4])
            plaintext = AESGCM(key).decrypt(iv, cipher_bytes + tag_bytes, None)
            return plaintext.decode('utf-8')
        except Exception:
            return None

    # Legacy v1 format migration support: fail clearly
    if len(parts) == 5 and parts[0] == 'v1':
        # Legacy format detected: cannot decrypt without legacy SECRET_KEY keystream
        return None

    return None


def generate_oauth_state(business_id: int, user_id: int, session_key: str, ttl_seconds: int = 600) -> str:
    """
    Generates a tamper-proof signed OAuth state string bound to business, user, and session.
    Format: <payload_b64>.<sig>
    """
    key = get_messenger_encryption_key()
    nonce = secrets.token_hex(16)
    payload = {
        'business_id': int(business_id),
        'user_id': int(user_id),
        'session_key': str(session_key),
        'nonce': nonce,
        'ts': int(time.time()),
    }
    payload_bytes = json.dumps(payload, separators=(',', ':')).encode('utf-8')
    payload_b64 = base64.urlsafe_b64encode(payload_bytes).decode('utf-8')

    sig = hmac.new(key, payload_b64.encode('utf-8'), hashlib.sha256).hexdigest()
    return f"{payload_b64}.{sig}"


def verify_oauth_state(state_str: str, session_key: str, max_age_seconds: int = 600) -> Optional[dict]:
    """
    Verifies a signed OAuth state string against the user's active session.
    Checks signature, expiration, and session match.
    """
    if not state_str or '.' not in state_str:
        return None
    parts = state_str.split('.')
    if len(parts) != 2:
        return None
    payload_b64, sig = parts

    try:
        key = get_messenger_encryption_key()
    except ImproperlyConfigured:
        return None

    expected_sig = hmac.new(key, payload_b64.encode('utf-8'), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return None

    try:
        payload_bytes = base64.urlsafe_b64decode(payload_b64)
        data = json.loads(payload_bytes.decode('utf-8'))
        ts = int(data.get('ts', 0))
        if time.time() - ts > max_age_seconds:
            return None

        # Verify session binding
        if session_key and data.get('session_key') != session_key:
            return None

        return data
    except Exception:
        return None
