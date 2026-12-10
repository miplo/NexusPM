# Code Signing Policy — NexusPM

Free code signing on Windows is requested / provided by [SignPath.io](https://signpath.io/), using a code signing certificate issued by the **[SignPath Foundation](https://signpath.org/)** *(application in progress for official Open Source signing)*.

---

## 1. Scope — What Is Signed

Only official release artifacts built automatically from the public source repository [`https://github.com/miplo/NexusPM`](https://github.com/miplo/NexusPM) are eligible for code signing:

- **Windows NSIS Setup Installer**: `NexusPM_<version>_x64-setup.exe`
- **Windows Offline Updater**: `NexusPM_<version>_x64-update.exe`
- **Windows Application Executable**: `nexuspm.exe`

Unofficial, third-party, or locally compiled binaries are **never** signed with the project's production certificate.

---

## 2. Build & Release Integrity

1. **100 % Open Source & Public Builds**: NexusPM is distributed free of charge under the **GNU Affero General Public License v3.0 (AGPL-3.0)** ([LICENSE](LICENSE)), with no proprietary components.
2. **GitHub-Hosted CI/CD**: Every official release is built exclusively on GitHub-hosted runners (`windows-latest`) via [`.github/workflows/ci-windows.yml`](.github/workflows/ci-windows.yml), with public build logs and full commit provenance.
3. **Manual Approval & HSM Key Protection**: Each production signing request requires explicit approval from a designated approver. Private code signing keys are managed exclusively by SignPath within hardware security modules (HSM) and are never accessible to maintainers.
4. **Auto-Updater Verification (Minisign)**: In addition to Authenticode signing, all official in-app updates distributed via GitHub Releases are verified cryptographically with Minisign (`latest.json` + `.sig`).

---

## 3. Team Roles & Security

All team members holding repository or signing privileges enforce **Two-Factor Authentication (2FA / MFA)** on both GitHub and SignPath:

- **Maintainers / Committers / Reviewers**: `@miplo` (SYNíR Studio — [synir.studio@gmail.com](mailto:synir.studio@gmail.com))
- **Signing Approvers**: `@miplo` (SYNíR Studio)

All external pull requests and dependency updates are reviewed before merging into `main`.

---

## 4. Privacy Policy

**NexusPM will not transfer any personal information, workspace data, or telemetry to other networked systems unless specifically requested or configured by the user or the person installing or operating it.**

- In **Local Mode**, all data remains strictly offline inside an AES-256-GCM encrypted vault (`nexuspm.nxdb`), with the master key stored in Windows Credential Manager.
- In **Online Mode**, NexusPM connects directly over TLS to the PostgreSQL server explicitly configured by the user or their IT administrator.
- The built-in auto-updater performs read-only HTTPS checks against GitHub Releases (`latest.json`) and transmits no user or project data.

For full details, see [PRIVACY.md](PRIVACY.md). For how SignPath handles CI build metadata, refer to the [SignPath Privacy Policy](https://signpath.io/privacy-policy).

---

## 5. Verifying Downloaded Releases

### SHA-256 Checksum (PowerShell)
You can verify the integrity of any downloaded release installer against the SHA-256 digest published on the [GitHub Releases](https://github.com/miplo/NexusPM/releases) page:

```powershell
Get-FileHash .\NexusPM_2.1.4_x64-setup.exe -Algorithm SHA256
```

### Digital Signature (Windows)
Once SignPath Foundation signing is active on a release:
1. Right-click the downloaded `.exe` file and select **Properties**.
2. Open the **Digital Signatures** tab.
3. Verify that **SignPath Foundation** is listed as the signer and that the signature is valid.
