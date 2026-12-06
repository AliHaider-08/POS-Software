# Devzone POS 1.5.3

Configured stores now ask before normal window closing or application quit:

- **Back up & close** creates and verifies a new snapshot in the configured folder before exiting. If no folder is configured, a folder picker opens and the first verified copy is created there.
- **Cancel**, including cancelling the folder picker, keeps the application open.
- **Close without backup** explicitly exits without creating a snapshot.

The backup action is selected by default; Escape cancels closing. Missing drives, invalid destinations or verification failures show an error and keep the application open. The reminder also works while signed out. Unconfigured first-run stores can close without a reminder because there are no user records yet.

The prompt and backup run through the existing operation queue. Database shutdown happens only at final application exit, after the user decision and any backup have completed. Backups contain saved records; unfinished forms are not included. Force termination, power loss and operating-system shutdown cannot guarantee an interactive backup opportunity. Automatic backups remain necessary.

Verification: production build and TypeScript checks; three desktop backup scenarios covering cancellation, failed destinations, successful verified exit, signed-out quit, disconnected drives, explicit skip and the existing automatic-backup flow; two shutdown scenarios against the packaged application; packaged SQLite/PDF/barcode and package-content checks.

Installer: `release/Devzone POS Setup 1.5.3.exe`. Existing store records and database version 15 are preserved. The installer remains unsigned.
