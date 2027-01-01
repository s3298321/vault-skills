---
name: vault-lock
description: Privacy boundary and format specification for vault-lock encrypted files (.vlock), private folder markers (.vlock-private), and vault key headers (.vlock-vault). Load this skill whenever you encounter .vlock files, .vlock-vault, .vlock-private directories, or encrypted/private vault content.
---

# Vault Lock — Privacy Boundary & Agent Rules

Vault Lock is an open, post-quantum encryption format used inside a vault to protect sensitive personal files (such as private journals, private organizer items, or confidential records) so they can be viewed and edited **exclusively by the human owner** inside an application that supports decrypting the .vlock files, loading their content into memory and displaying it.

---

## 1. Recognizing Vault Lock Artifacts

| File / Marker | Location | Role |
| --- | --- | --- |
| `.vlock-vault` | Vault root | JSON key header holding the password-wrapped 256-bit Vault Master Key (VMK). |
| `.vlock-private` | Any folder | JSON marker indicating that the folder **and its recursive subtree** default to private. It does not mean the entire folder is encrypted (only individual files are encrypted in `.vlock` format): compliant apps treat it as a signal that newly created files in the subtree should be locked by default, and locking a folder acts as a shortcut to recursively lock its existing files. A `.vlock-private` folder can legitimately contain both locked (`.vlock`) and public (non-`.vlock`) files — public files inside it are fine for agents to access. |
| `<filename>.vlock` | Anywhere in the vault | Binary encrypted envelope storing a single private file's ciphertext. |

---

## 2. Why These Files Exist

Private vault files are intentionally isolated from AI agents and external automation:
- The **contents** of `.vlock` files are for human viewing and editing only.
- The **filenames and titles** are intentionally left unencrypted so agents and humans can still understand vault structure, hierarchy, and references without exposing private contents.

---

## 3. Strict Rules for Agents

Follow these rules without exception whenever `.vlock`, `.vlock-vault`, or `.vlock-private` files appear in a vault:

1. **NEVER attempt to decrypt or read locked contents:** Do not open, parse ciphertext bytes, brute-force, decode, or read the contents of any `.vlock` file.
2. **NEVER ask for or handle vault passwords:** Do not ask the user for their vault password or passphrase, and do not search for, log, or store passphrases anywhere.
3. **NEVER modify, overwrite, rename, move, or delete locked artifacts:** Do not alter or delete `.vlock`, `.vlock-vault`, or `.vlock-private` files.
4. **Public (non-`.vlock`) files and locked filenames ARE allowed:** Plaintext (non-`.vlock`) files inside a `.vlock-private` folder are normal files that agents may read and edit as usual. For locked `.vlock` files, you may inspect directory listings and interpret filenames/titles (for example, `Private Reflection--pur_123.json.vlock`) to preserve structural awareness, display locked parent names, or avoid broken references.
5. **Direct the user to their local app when asked to act on locked content:** If the user asks you to read, edit, summarize, lock, unlock, or delete a `.vlock` file (or change a folder's `.vlock-private` state), explain plainly that locked content is for human-only access and must be unlocked and managed directly in a vault-lock supporting application.

---

## 4. Open Format Specification

Vault Lock uses a vendor-neutral, zero-base64-bloat binary envelope built on post-quantum-safe symmetric primitives (`scrypt` + `HKDF-SHA-512` + `AES-256-GCM`).

For human-facing applications implementing Vault Lock encryption, decryption, key rotation, or folder locking, see [`references/format.md`](references/format.md).
