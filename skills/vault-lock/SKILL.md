---
name: vault-lock
description: Privacy boundary and format specification for vault-lock encrypted files (.vlock), private folder markers (.vlock-private), and vault key headers (.vlock-vault). Load this skill whenever you encounter .vlock files, .vlock-vault, .vlock-private directories, or encrypted/private vault content.
---

# Vault Lock — Privacy Boundary & Agent Rules

Vault Lock is an open, post-quantum encryption format used inside a vault to protect sensitive personal files (such as private journals, private planner items, or confidential records) so they can be viewed and edited **exclusively by the human owner** inside a dedicated local vault-lock application.

---

## 1. Recognizing Vault Lock Artifacts

| File / Marker | Location | Role |
| --- | --- | --- |
| `.vlock-vault` | Vault root | JSON key header holding the password-wrapped 256-bit Vault Master Key (VMK). |
| `.vlock-private` | Any folder | JSON marker declaring that the folder **and its entire recursive subtree** are private. |
| `<filename>.vlock` | Anywhere in the vault | Binary encrypted envelope storing a single private file's ciphertext. |

---

## 2. Why These Files Exist

Private vault files are intentionally isolated from AI agents and external automation:
- The **contents** of `.vlock` files (and everything inside `.vlock-private` folders) are human-only.
- The **filenames and titles** are intentionally left unencrypted so agents and humans can still understand vault structure, hierarchy, and references without exposing private contents.

---

## 3. Strict Rules for Agents

Follow these rules without exception whenever `.vlock`, `.vlock-vault`, or `.vlock-private` files appear in a vault:

1. **NEVER attempt to decrypt or read private contents:** Do not open, parse ciphertext bytes, brute-force, decode, or read the contents of any `.vlock` file. Do not read the contents of **any** file — including stray non-`.vlock` plaintext files — located inside a directory that contains `.vlock-private` or has any ancestor directory containing `.vlock-private`.
2. **NEVER ask for or handle vault passwords:** Do not ask the user for their vault password or passphrase, and do not search for, log, or store passphrases anywhere.
3. **NEVER modify, overwrite, rename, move, or delete locked artifacts:** Do not alter or delete `.vlock`, `.vlock-vault`, or `.vlock-private` files, and do not create, edit, move, or delete files inside a `.vlock-private` subtree.
4. **NEVER leak private material into plaintext:** Never create unencrypted copies, exports, summaries, or temporary drafts of private content inside or outside a `.vlock-private` folder.
5. **Reading filenames and titles IS allowed:** You may inspect directory listings and interpret filenames/titles (for example, `Private Reflection--pur_123.json.vlock` or folder names inside a private directory) to preserve structural awareness, display locked parent names, or avoid broken references.
6. **Direct the user to their local app when asked to act on locked content:** If the user asks you to read, edit, summarize, or delete a locked file or private folder, explain plainly that it is locked for human-only access and must be unlocked and managed directly in their local vault-lock application.

---

## 4. Open Format Specification

Vault Lock uses a vendor-neutral, zero-base64-bloat binary envelope built on post-quantum-safe symmetric primitives (`scrypt` + `HKDF-SHA-512` + `AES-256-GCM`).

For human-facing applications implementing Vault Lock encryption, decryption, key rotation, or folder locking, see [`references/format.md`](references/format.md).
