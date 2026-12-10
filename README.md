# DMVault

**DMVault: A Cryptography-Based Security Implementation in a Web-Based Intellectual Property Management System for DMV IP Consultancy**

CS Thesis, Bachelor of Science in Computer Science, STI College Novaliches (December 2026)

**Proponents:**
- John Patrick J. Del Prado
- Gabrielle Vivien B. Francisco
- Jaycee Mark M. Ong
- John Lawrence P. Sedillo

**Adviser:**
John Robert B. Soriano 

DMVault is an employee-only intellectual property management platform and zero-knowledge encrypted file vault built for DMV IP Consultancy. Sensitive client documents are encrypted and decrypted in the browser using a Rust WebAssembly module (AES-256-GCM, X25519 key exchange, and Argon2id key derivation), backed by SHA-256 integrity verification, TOTP two-factor authentication, role-based access control, and tamper-evident audit logging on SvelteKit and Supabase.

## Repository layout 

```text
DMVault/
  CS_THESIS_Project.txt              project details, stack, how to run
  CS_THESIS_Project_Manuscript.pdf   full thesis manuscript (162 pages)
  Source_Code/
    src/                SvelteKit 2 / Svelte 5 web app and unit tests
    rust/               Rust WebAssembly cryptography module
    supabase/schema.sql consolidated PostgreSQL schema, RLS, views, RPCs
    scripts/            WASM build, root bootstrap, and integrity scan scripts
    .github/workflows/  backup, restore, integrity scan, and reminder workflows (disabled by default)
```

## Setup

See `DMVault/CS_THESIS_Project.txt` and `DMVault/Source_Code/README.md` for full setup steps. Secrets are not included; copy `DMVault/Source_Code/.env.example` to `.env` and fill in your own credentials.
