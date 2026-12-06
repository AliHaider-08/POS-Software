# Devzone POS 1.5.5

Backup & Restore now has **Use Google Drive folder** with instructions for Google Drive for desktop, the client's account and a private POS Backups folder inside mirrored My Drive. Selecting it creates the first verified backup and records the destination type. The preference survives restarts. Manual, scheduled and closing backups keep using that folder without prompting again. Choosing an ordinary local/external folder resets the destination type while retaining previous files.

This is a sync-folder integration, not a direct Google Drive API connection. Google credentials are not stored in POS. The application verifies local backup files but cannot confirm Google account connectivity or cloud-upload completion. The interface explicitly explains that Drive for desktop must sync the files and that its upload status must be checked separately. The active database remains in its existing local location.

Cancelling folder selection preserves the current settings. Invalid selections and disconnected destinations do not silently replace the working destination. The Google Drive configuration operation is restricted to administrators.

Database version remains 15. Existing store records are preserved. Installer: `release/Devzone POS Setup 1.5.5.exe` (unsigned).

Verification: production build, 14 backup tests, five desktop backup scenarios, and package-content/SQLite/PDF/barcode checks passed. Tests use synthetic local sync folders; no actual Google account login or upload was performed.
