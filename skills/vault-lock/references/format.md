# Vault Lock v1 — Binary & Metadata Format Specification

This document defines the normative, vendor-neutral **Vault Lock v1** on-disk specification for compliant human-facing local applications.

> **Agent Notice:** This specification exists for interoperability across independent human-facing tools. AI agents must **never** implement or run decryption against a user's vault; follow [`../SKILL.md`](../SKILL.md).

---

## 1. Cryptographic Stack (NIST CNSA 2.0 Symmetric & KDF)

Vault Lock v1 uses strictly symmetric primitives and memory-hard/SHA-512 key derivation (zero RSA, zero ECC):

| Stage | Primitive | Parameters |
| --- | --- | --- |
| Password KDF (KEK) | `scrypt` | Default `N = 131072` ($2^{17}$, ~128 MiB), `r = 8`, `p = 1`, `dkLen = 32`, random 32-byte salt |
| Master Key Wrap | `AES-256-GCM` | Wraps random 32-byte Vault Master Key (VMK); 12-byte IV, 16-byte auth tag |
| Per-File Key Derivation (DEK) | `HKDF-SHA-512` | `ikm = VMK` (32B), `salt =` random 32B per file, `info = "vlock:file:v1"`, `len = 32` |
| File Encryption | `AES-256-GCM` | Fresh 12-byte IV, 16-byte auth tag, `AAD = headerAad` |

### Valid `scrypt` Parameter Bounds
Implementations MUST reject `.vlock-vault` headers outside these bounds:
- `N`: integer power of two, `1024 <= N <= 1048576` ($2^{10} \dots 2^{20}$)
- `r`: integer, `1 <= r <= 32`
- `p`: integer, `1 <= p <= 8`
- `dkLen`: strictly `32`

Memory allocation limit when invoking `scrypt`: `maxmem = max(256 MiB, 2 * 128 * N * r)`.

---

## 2. Vault Key Header (`.vlock-vault`)

Located at the root of the vault as `<vault>/.vlock-vault` (UTF-8 JSON):

```json
{
  "format": "vlock-vault",
  "version": 1,
  "kdf": {
    "alg": "scrypt",
    "N": 131072,
    "r": 8,
    "p": 1,
    "dkLen": 32,
    "salt": "<base64-encoded 32 bytes>"
  },
  "keyWrap": {
    "alg": "aes-256-gcm",
    "iv": "<base64-encoded 12 bytes>",
    "ciphertext": "<base64-encoded 32 bytes>",
    "tag": "<base64-encoded 16 bytes>"
  }
}
```

### Key-Wrap AAD
When wrapping or unwrapping the 32-byte VMK with `KEK`:
```text
AAD = UTF-8("vlock-vault:v1:scrypt:" + N + ":" + r + ":" + p + ":" + saltBase64)
```
Where `saltBase64` is the exact string stored in `kdf.salt`.

### Password Rotation
Changing the vault password unwraps the existing 32-byte VMK using the current password, then re-wraps the same VMK using a fresh 32-byte `scrypt` salt and fresh 12-byte GCM IV. Existing `.vlock` files do not need to be re-encrypted.

---

## 3. Private Folder Marker (`.vlock-private`)

Placed inside any private directory as `<dir>/.vlock-private` (UTF-8 JSON):

```json
{
  "format": "vlock-folder",
  "version": 1
}
```

### Inheritance Semantics
- **Default-private inheritance:** A `.vlock-private` marker applies recursively to its directory and descendant subdirectories as a default-private signal for compliant applications: newly created files in the subtree SHOULD be encrypted as `.vlock` by default, and marking a folder private serves as a shortcut to recursively lock existing files in the subtree at that time.
- **Per-file privacy boundary:** Encryption is strictly per-file (`.vlock`). A `.vlock-private` directory MAY legitimately contain both `.vlock` (locked, human-only) and non-`.vlock` (public/plaintext) files — for example, when the user permanently unlocks a specific file inside a private folder. Non-`.vlock` files remain ordinary plaintext files accessible to agents.
- **Self-describing subfolders:** When a compliant application creates nested subdirectories inside a private folder, it SHOULD also write `.vlock-private` into each new subdirectory so subfolders remain self-describing if inspected independently.

---

## 4. Encrypted File Envelope (`<filename>.vlock`)

Files are stored in place with the `.vlock` suffix appended to the logical filename (e.g., `notes.md.vlock`, `Run a 10K--sg_1.json.vlock`). The binary format carries **0% base64 payload bloat** (`ciphertext.length === plaintext.length`):

```text
Offset                 Length       Field
-------------------------------------------------------------------------
0                      8 bytes      Magic bytes: "VLOCK\x00\x00\x01"
                                    Hex: 56 4C 4F 43 4B 00 00 01
8                      4 bytes      uint32BE headerLen (1 <= headerLen <= 65536)
12                     headerLen    UTF-8 JSON header (no trailing NUL)
12 + headerLen         16 bytes     AES-256-GCM authentication tag
28 + headerLen         remaining    Raw AES-256-GCM ciphertext bytes
```

### JSON Envelope Header
```json
{
  "v": 1,
  "alg": "aes-256-gcm",
  "hkdf": "sha512",
  "salt": "<base64-encoded 32 bytes>",
  "iv": "<base64-encoded 12 bytes>"
}
```

### Key Derivation & AAD
1. Decode `salt` (must be exactly 32 bytes) and `iv` (must be exactly 12 bytes).
2. Derive the 32-byte per-file DEK:
   ```text
   DEK = HKDF-SHA-512(ikm = VMK, salt = salt, info = UTF-8("vlock:file:v1"), length = 32)
   ```
3. Construct `headerAad` as the exact byte slice `[0 .. 12 + headerLen)` (magic + `uint32BE(headerLen)` + raw UTF-8 header bytes).
4. Encrypt or decrypt using `AES-256-GCM(key = DEK, iv = iv, aad = headerAad)`.
   - **Normative AAD rule:** Standard Vault Lock v1 files MUST bind `AAD = headerAad` only — do **not** bind file paths or external metadata into AAD, so `.vlock` files remain safely renameable and movable without re-encryption.
5. Every write MUST generate a fresh random 32-byte `salt` and a fresh random 12-byte `iv`. Never reuse `(DEK, iv)` pairs.

---

## 5. Required Implementation Security Invariants

Compliant human-facing applications MUST enforce:
1. **In-memory decryption only:** Never write decrypted plaintext to temporary files or disk caches.
2. **Zero sensitive key material:** Overwrite `KEK`, `DEK`, and `VMK` buffers with zeros (`buf.fill(0)`) immediately after use (`KEK`, `DEK`) and on vault lock, switch, or app exit (`VMK`).
3. **Atomic file writes:** Write `.vlock` and `.vlock-vault` payloads to a sibling temporary file and atomically rename into place.
4. **Canonical path & symlink containment:** Canonicalize vault paths and reject symlinks or traversal sequences escaping the vault root.
