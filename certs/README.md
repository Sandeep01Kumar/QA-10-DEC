# TLS Certificates Directory

This directory holds TLS certificate material consumed by the HTTPS listener in
`server.js` when the environment variable `HTTPS_ENABLED=true`. **Only this
`README.md` is committed to version control** — all actual certificate material
(`*.key`, `*.crt`, `*.pem`, `*.csr`, `*.p12`, `*.pfx`) is excluded by the
repository's `.gitignore` and must be generated locally (for development) or
supplied by the operator (for production).

> This documentation is part of the security-hardened build of
> `hao-backprop-test`. See [`../SECURITY.md`](../SECURITY.md) for the full
> security architecture and [`../README.md`](../README.md) for project run
> commands and the environment-variable reference.

---

## Overview

The HTTPS listener expects to read two PEM-encoded files at startup. The
defaults (which match the env-var defaults in [`../.env.example`](../.env.example))
are:

| Default Path           | Purpose                              | Configured by env var |
|------------------------|--------------------------------------|------------------------|
| `./certs/server.key`   | TLS private key (PEM-encoded)        | `HTTPS_KEY_PATH`       |
| `./certs/server.crt`   | TLS certificate (PEM-encoded)        | `HTTPS_CERT_PATH`      |

Both paths can be overridden via `.env` (or via the shell environment).

HTTPS is **opt-in**:

- The plain-HTTP listener on `127.0.0.1:3000` **always** starts (it preserves
  the backward-compatible `GET /` → `Hello, World!\n` contract).
- The HTTPS listener on `127.0.0.1:3443` (by default) **only** starts when
  `HTTPS_ENABLED=true`.

If you do not need HTTPS, you can ignore this directory entirely — leave
`HTTPS_ENABLED=false` (the default) and no TLS material is required.

---

## Generating a Development Certificate

For local development, generate a self-signed certificate by running the
following command **from the repository root** (so the relative `certs/`
paths resolve correctly):

```bash
openssl req -x509 -newkey rsa:4096 -nodes \
  -keyout certs/server.key -out certs/server.crt \
  -days 365 -subj "/CN=localhost"
```

### What each flag does

- `-x509` — output a self-signed X.509 certificate directly (rather than a
  certificate signing request / CSR).
- `-newkey rsa:4096` — generate a new 4096-bit RSA private key alongside the
  certificate.
- `-nodes` — do **not** encrypt (passphrase-protect) the private key, so the
  Node.js process can read it at startup non-interactively. (The flag name is a
  historical contraction of "no DES".)
- `-keyout certs/server.key` — write the generated private key to
  `certs/server.key`.
- `-out certs/server.crt` — write the generated certificate to
  `certs/server.crt`.
- `-days 365` — set the certificate validity period to one year. Regenerate
  before expiry, or pass a different value to suit your workflow.
- `-subj "/CN=localhost"` — set the certificate subject (Common Name) to
  `localhost`, suppressing the interactive distinguished-name prompt that
  `openssl req` would otherwise emit. Adjust the CN if you bind the HTTPS
  listener to a different hostname via `HTTPS_HOST`.

### Result

The command writes two files into `certs/`:

- `certs/server.key` — the 4096-bit RSA private key (PEM-encoded, **not**
  passphrase-protected).
- `certs/server.crt` — the self-signed X.509 certificate (PEM-encoded,
  one-year validity, CN=localhost).

Both filenames match the default `HTTPS_KEY_PATH` and `HTTPS_CERT_PATH` values
in [`../.env.example`](../.env.example), so they will be loaded automatically
when `HTTPS_ENABLED=true`. Both filenames also match patterns in the
repository's `.gitignore` (see [Gitignore Reminder](#gitignore-reminder) below)
and will therefore **not** be committed.

---

## Browser and Client Trust

Self-signed certificates are **not trusted by default** by browsers and HTTP
clients. The first time you navigate to `https://localhost:3443/` with a
browser, expect a warning such as:

- "Your connection is not private"
- `NET::ERR_CERT_AUTHORITY_INVALID` (Chrome / Chromium / Edge)
- `SEC_ERROR_UNKNOWN_ISSUER` (Firefox)
- "This Connection Is Not Private" (Safari)

This is **expected and correct behavior** for self-signed certificates and
does **not** indicate a misconfiguration of the server.

### Working around the warning during development

- **Browsers:** click through the advanced / proceed-anyway option to accept
  the certificate for the current session. Development only — never train
  users to do this on production-grade systems.
- **curl:** add the `-k` (or `--insecure`) flag, e.g.

  ```bash
  curl -k https://localhost:3443/
  ```

  This skips certificate-chain verification.
- **Node.js HTTP clients (in your local toolchain):** set
  `NODE_TLS_REJECT_UNAUTHORIZED=0` in the environment of the **client**
  process. For example:

  ```bash
  NODE_TLS_REJECT_UNAUTHORIZED=0 node my-test-client.js
  ```

  Use this **only** for local testing against the dev cert. **Never** set
  this for production traffic — it disables TLS verification entirely and
  exposes the client to man-in-the-middle attacks.

### Trusting the dev cert system-wide (advanced)

If you prefer not to bypass certificate verification, you can import
`certs/server.crt` into your operating system or browser trust store. The
exact procedure varies by OS — consult your OS documentation. This is purely
optional and primarily useful when running automated browser-based tests that
do not expose a "proceed anyway" option.

---

## Production Certificate Provisioning

For production deployments, the operator MUST supply real certificates issued
by a trusted Certificate Authority — for example:

- A free, automated CA such as Let's Encrypt
- A commercial CA
- An internal organizational PKI

The certificate paths are configured via two environment variables, both of
which accept **any filesystem path** the Node.js process can read:

| Env Var            | Default                | Purpose                                       |
|--------------------|------------------------|-----------------------------------------------|
| `HTTPS_KEY_PATH`   | `./certs/server.key`   | Path to the PEM-encoded TLS private key       |
| `HTTPS_CERT_PATH`  | `./certs/server.crt`   | Path to the PEM-encoded TLS certificate       |

Production certificate material does **not** need to live inside this
`certs/` directory. The env vars accept absolute or relative paths — point
them wherever your deployment automation places the operator-provisioned
files (for example, `/etc/ssl/private/...` or a mount provided by your
orchestrator).

### Fail-fast behavior

When `HTTPS_ENABLED=true`, the server reads both files **synchronously at
startup** via `fs.readFileSync`. If either file cannot be read (missing,
unreadable, permission-denied, or malformed), the process **exits with a
non-zero status** and writes a descriptive error to `stderr`.

Silent fall-through to HTTP-only is intentionally **not supported** — a
misconfigured HTTPS deployment must surface immediately, not degrade
quietly to plaintext.

### Operator responsibilities

The following are the operator's responsibility and are not handled by this
fixture:

- **Certificate acquisition.** Obtain the certificate from the CA of your
  choice through your normal procurement / automation workflow.
- **Certificate renewal and rotation.** Replace the files at
  `HTTPS_KEY_PATH` / `HTTPS_CERT_PATH` before the existing certificate
  expires, then restart the Node.js process so the new material is loaded.
- **Restrictive filesystem permissions on the private key.** See
  [Recommended File Permissions](#recommended-file-permissions) below.
- **Distribution to all instances.** If you run multiple replicas, ensure
  every instance has access to the same (or appropriately-scoped)
  certificate material.

---

## Recommended File Permissions

Restrict the private key so that only the user running the Node.js process
can read it:

```bash
chmod 0600 certs/server.key
chmod 0644 certs/server.crt
```

- `chmod 0600` — owner read+write only; nothing for group or world. Apply
  this to the **private key**. (`0400` — owner read-only — is also
  acceptable.)
- `chmod 0644` — owner read+write, group/world read. Apply this to the
  **certificate**, which is public information.

The private key **MUST NOT** be world-readable. The certificate (`server.crt`)
is the public half of the key pair and may be more permissive.

In production, ensure the ownership of the key file matches the user that
runs the Node.js process (use `chown` as appropriate for your deployment).

---

## Gitignore Reminder

The repository's [`.gitignore`](../.gitignore) excludes the following patterns
inside this directory:

| Pattern          | Excludes                                                |
|------------------|---------------------------------------------------------|
| `certs/*.key`    | TLS private keys                                        |
| `certs/*.crt`    | TLS certificates                                        |
| `certs/*.pem`    | Generic PEM-format material (combined key+cert, chains) |
| `certs/*.csr`    | Certificate signing requests (defensive)                |
| `certs/*.p12`    | PKCS#12 archives (defensive)                            |
| `certs/*.pfx`    | Windows-style certificate archives (defensive)          |

Only this `README.md` is committed.

**NEVER force-commit a private key with `git add -f`** — doing so leaks the
key into git history, and rewriting history is the only remediation (in
addition to compromising the key itself).

If a private key is ever accidentally committed:

1. **Treat the key as compromised immediately.** Assume it is known to
   anyone with read access to the repository (or to any mirror, fork, or
   backup).
2. **Generate a new key and certificate**, then rotate to them on every
   deployed instance.
3. **Revoke the compromised certificate** through your CA's revocation
   process (e.g., publish to the CA's CRL / OCSP responder).
4. **Consider scrubbing the key from git history.** Tools such as
   `git filter-repo` or `BFG Repo-Cleaner` can rewrite history, but
   coordinate with all collaborators because every clone must be reset.
   History rewriting is **out of scope for this README**.

---

## Out of Scope

This certificate-provisioning workflow intentionally does **NOT** cover:

- **Automated certificate management.** No Let's Encrypt / ACME client (such
  as `certbot` or `acme.sh`) is integrated. Operators run their own
  automation if desired.
- **Vault / KMS / secret-store integration.** No HashiCorp Vault, AWS KMS,
  GCP KMS, Azure Key Vault, or equivalent integration is provided. Keys
  live on the local filesystem at the paths configured by `HTTPS_KEY_PATH`
  / `HTTPS_CERT_PATH`.
- **Certificate rotation tooling.** Rotation is performed manually by
  replacing the on-disk files and restarting the process.
- **PKCS#12 (`.p12` / `.pfx`) archive support.** Only PEM-encoded `.key`
  and `.crt` files are supported. Convert P12 archives to PEM with
  `openssl pkcs12` before pointing the env vars at them.
- **SNI (multi-certificate per listener) support.** The HTTPS listener
  binds a single certificate. Hosting multiple hostnames behind a single
  listener requires a reverse proxy in front (e.g., Nginx, Caddy) and is
  out of scope.
- **Mutual TLS (mTLS) / client certificate verification.** Only standard
  server-side TLS is provided. Client certificates are not requested or
  validated.

See [`../SECURITY.md`](../SECURITY.md) for the full security-architecture
out-of-scope list.

---

## See Also

- [`../README.md`](../README.md) — Project overview, run commands, and the
  environment-variable reference.
- [`../SECURITY.md`](../SECURITY.md) — Full security architecture
  documentation (security headers, CORS, rate limiting, validation, HTTPS).
- [`../.env.example`](../.env.example) — Environment-variable template, with
  documented defaults for `HTTPS_ENABLED`, `HTTPS_HOST`, `HTTPS_PORT`,
  `HTTPS_KEY_PATH`, and `HTTPS_CERT_PATH`.
- [`../.gitignore`](../.gitignore) — Patterns that protect TLS material
  (and other secrets) from being committed.
