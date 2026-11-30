# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |

## Security Architecture Notes

BentoEnv manages local binaries, OS ports, Windows `hosts` entries, and SQL connections on localhost:
- **Downloads**: Binary downloads require HTTPS (except local loopback test servers) and validate `SHA256`, `MD5`, or `Content-Length`, followed by archive entry path traversal inspection (`tar -tf`) prior to extraction.
- **Process Execution**: External tools (`mysqld`, `mariadbd`, `postgres`, `php-cgi`, `nginx`, `httpd`, `sc.exe`, `taskkill.exe`) are invoked with argument arrays (`execFile` / `spawn`) and strict input validation.
- **Privilege Elevation**: UAC elevation is requested only on explicit user actions (taking over a privileged Windows service port or updating Windows `hosts` entries).
- **Local Secrets**: Stored database passwords and Gemini API keys are encrypted locally using `AES-256-GCM`.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities (such as command injection, path traversal/Zip-Slip, Electron IPC privilege escalation, or credential exposure).

Instead, report vulnerabilities privately via **GitHub Security Advisories** ("Report a vulnerability" in the repository's **Security** tab) with:
- A clear description of the affected package/file and trust boundary
- Step-by-step reproduction instructions
- Expected vs actual impact

Reports are acknowledged as quickly as possible, and confirmed issues will be patched cleanly with credit if desired.
