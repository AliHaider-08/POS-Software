# Devzone POS 1.5.4

**Back up now** and **Back up & close** start a verified backup immediately without any additional confirmation or folder-selection dialog. The existing configured backup destination is retained. If no destination exists, the app automatically uses `%APPDATA%/SaleemSuperStore/backups`, creates the first verified copy, and saves that folder for future backups. Back up now is available before choosing a folder.

**Choose backup folder** remains an optional setting for external-drive backups. A missing configured drive still produces an error and keeps the application open on close; it is not silently replaced with a local copy. The original closing reminder, Cancel and Close without backup are retained. Local backups on the same computer do not protect against failure or loss of that computer.

The production build and four desktop scenarios passed, covering one-click manual backup, one-click first closing backup, saved records in verified snapshots, cancellation, a disconnected configured drive, signed-out closing and the existing automatic-backup flow. Database version remains 15; existing store records are preserved. Installer: `release/Devzone POS Setup 1.5.4.exe` (unsigned).

The three direct-backup/closing scenarios also passed against the packaged application. Package-content identity, SQLite, PDF and barcode checks passed.
