# LIFE-RPG — audit snapshot

This is a temporary, sanitized source snapshot prepared for an independent technical audit.

- Source branch: `app/bootstrap`
- Source commit: `20aa1aafbf787a96379afa00e21d3227de3da715`
- Snapshot purpose: review architecture, application code, migrations, tests, game rules, and frontend behavior.
- This repository is public and may be copied by third parties. Do not add credentials, personal data, production data, or deployment secrets.
- This snapshot intentionally excludes the original repository's Git history, CI workflows, environment files, deployment configuration, and internal project-status notes. Its own commit history only records creation of this sanitized snapshot.
- It is not a production deployment and does not establish that the system is production-ready.

## Audit priorities

1. Security and authentication/session handling.
2. Transactional correctness and idempotency of XP ledger operations.
3. Mission lifecycle, recurrence, timezone boundaries, and expiry.
4. Database constraints, migrations, and data integrity.
5. API authorization and validation.
6. Frontend/backend contract consistency.
7. Test coverage, race conditions, and failure recovery.
8. PWA behavior and offline limitations.

Please distinguish confirmed defects from risks, missing evidence, and design trade-offs. Cite exact file paths and line numbers for findings.
