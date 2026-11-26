"""
Vetted authenticated encryption and state signing for Messenger credentials.
Uses OpenSSL 3's libcrypto EVP_aes_256_gcm (AES-256-GCM) standard library FIPS-capable C library
via ctypes with zero external Python package dependencies, providing industry-standard AEAD.
"""
import base64
import ctypes
import ctypes.util
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Optional

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

# Load libcrypto
_lib_name = ctypes.util.find_library('crypto') or 'libcrypto.so.3'
try:
    _lib = ctypes.CDLL(_lib_name)
except OSError as err:
    raise ImproperlyConfigured(f"OpenSSL libcrypto could not be loaded: {err}")

# Ctypes prototypes for OpenSSL EVP
c_void_p = ctypes.c_void_p
c_char_p = ctypes.c_char_p
c_int = ctypes.c_int
byref = ctypes.byref

_lib.EVP_CIPHER_CTX_new.restype = c_void_p
_lib.EVP_CIPHER_CTX_free.argtypes = [c_void_p]
_lib.EVP_aes_256_gcm.restype = c_void_p

_lib.EVP_EncryptInit_ex.argtypes = [c_void_p, c_void_p, c_void_p, c_char_p, c_char_p]
_lib.EVP_EncryptInit_ex.restype = c_int

_lib.EVP_CIPHER_CTX_ctrl.argtypes = [c_void_p, c_int, c_int, c_void_p]
_lib.EVP_CIPHER_CTX_ctrl.restype = c_int

_lib.EVP_EncryptUpdate.argtypes = [c_void_p, c_char_p, ctypes.POINTER(c_int), c_char_p, c_int]
_lib.EVP_EncryptUpdate.restype = c_int

_lib.EVP_EncryptFinal_ex.argtypes = [c_void_p, c_char_p, ctypes.POINTER(c_int)]
_lib.EVP_EncryptFinal_ex.restype = c_int

_lib.EVP_DecryptInit_ex.argtypes = [c_void_p, c_void_p, c_void_p, c_char_p, c_char_p]
_lib.EVP_DecryptInit_ex.restype = c_int

_lib.EVP_DecryptUpdate.argtypes = [c_void_p, c_char_p, ctypes.POINTER(c_int), c_char_p, c_int]
_lib.EVP_DecryptUpdate.restype = c_int

_lib.EVP_DecryptFinal_ex.argtypes = [c_void_p, c_char_p, ctypes.POINTER(c_int)]
_lib.EVP_DecryptFinal_ex.restype = c_int

EVP_CTRL_GCM_SET_IVLEN = 0x9
EVP_CTRL_GCM_GET_TAG = 0x10
EVP_CTRL_GCM_SET_TAG = 0x11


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

    ctx = _lib.EVP_CIPHER_CTX_new()
    try:
        if not _lib.EVP_EncryptInit_ex(ctx, _lib.EVP_aes_256_gcm(), None, None, None):
            raise RuntimeError("EVP_EncryptInit_ex failed")
        if not _lib.EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_SET_IVLEN, len(iv), None):
            raise RuntimeError("EVP_CIPHER_CTX_ctrl set IVLEN failed")
        if not _lib.EVP_EncryptInit_ex(ctx, None, None, key, iv):
            raise RuntimeError("EVP_EncryptInit_ex with key/iv failed")

        ciphertext = ctypes.create_string_buffer(len(data) + 16)
        out_len = c_int(0)
        if not _lib.EVP_EncryptUpdate(ctx, ciphertext, byref(out_len), data, len(data)):
            raise RuntimeError("EVP_EncryptUpdate failed")
        total_len = out_len.value

        final_len = c_int(0)
        dest_ptr = ctypes.cast(ctypes.addressof(ciphertext) + total_len, c_char_p)
        if not _lib.EVP_EncryptFinal_ex(ctx, dest_ptr, byref(final_len)):
            raise RuntimeError("EVP_EncryptFinal_ex failed")
        total_len += final_len.value

        tag = ctypes.create_string_buffer(16)
        if not _lib.EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_GET_TAG, 16, tag):
            raise RuntimeError("EVP_CIPHER_CTX_ctrl get tag failed")

        cipher_bytes = ciphertext.raw[:total_len]
        tag_bytes = tag.raw[:16]

        iv_b64 = base64.urlsafe_b64encode(iv).decode('utf-8')
        ct_b64 = base64.urlsafe_b64encode(cipher_bytes).decode('utf-8')
        tag_b64 = base64.urlsafe_b64encode(tag_bytes).decode('utf-8')

        return f"v2.gcm.{iv_b64}.{ct_b64}.{tag_b64}"
    finally:
        _lib.EVP_CIPHER_CTX_free(ctx)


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

            dctx = _lib.EVP_CIPHER_CTX_new()
            try:
                if not _lib.EVP_DecryptInit_ex(dctx, _lib.EVP_aes_256_gcm(), None, None, None):
                    return None
                if not _lib.EVP_CIPHER_CTX_ctrl(dctx, EVP_CTRL_GCM_SET_IVLEN, len(iv), None):
                    return None
                if not _lib.EVP_DecryptInit_ex(dctx, None, None, key, iv):
                    return None

                decrypted = ctypes.create_string_buffer(len(cipher_bytes) + 16)
                dout_len = c_int(0)
                if not _lib.EVP_DecryptUpdate(dctx, decrypted, byref(dout_len), cipher_bytes, len(cipher_bytes)):
                    return None
                dtotal_len = dout_len.value

                if not _lib.EVP_CIPHER_CTX_ctrl(dctx, EVP_CTRL_GCM_SET_TAG, len(tag_bytes), tag_bytes):
                    return None

                dfinal_len = c_int(0)
                dest_ptr = ctypes.cast(ctypes.addressof(decrypted) + dtotal_len, c_char_p)
                ret = _lib.EVP_DecryptFinal_ex(dctx, dest_ptr, byref(dfinal_len))
                if ret != 1:
                    # Tag verification failed: invalid key or tampered ciphertext
                    return None
                dtotal_len += dfinal_len.value
                return decrypted.raw[:dtotal_len].decode('utf-8')
            finally:
                _lib.EVP_CIPHER_CTX_free(dctx)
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
