# Security policy

Forefelt is currently in pre-release development. Security reports are welcome for the current source and the latest published Android preview.

## Report a vulnerability

Use GitHub's private vulnerability reporting feature on the repository's Security tab when available. If private reporting is unavailable, contact the repository owner privately through GitHub. Include the affected version, a minimal reproduction, and the potential impact. Do not include production secrets, login links, personal information, or other users' data in a public issue.

## Deployment boundaries

- Keep backend service-role keys, AI provider credentials and session-signing secrets in the backend's secret store. Only public client configuration belongs in `EXPO_PUBLIC_*` variables.
- Configure Supabase authentication, row-level security, Storage policies and private Realtime authorization for the deployment. Review migrations before applying them to a live project.
- Use separate test and production environments. Keep signing keys and diagnostic exports outside the repository.
- The Android developer preview uses a debug signing certificate. A production distribution needs a dedicated protected release key and a security and device verification pass.

The release SHA-256 checksum is published with the APK. It identifies the supplied artifact but does not establish that the application is free of vulnerabilities.
