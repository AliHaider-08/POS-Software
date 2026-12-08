import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Field, Form, Section, perform } from "../lib";

export default function BackupProtection({
  encrypted,
  retention,
}: {
  encrypted: boolean;
  retention: number;
}) {
  const [mode, setMode] = useState("keep");
  const [revision, setRevision] = useState(0);
  return (
    <Section
      title="Backup protection"
      icon={<ShieldCheck aria-hidden="true" />}
      subtitle={
        encrypted
          ? "Future backups are encrypted (.posbak)."
          : "Future backups are unencrypted SQLite snapshots (.db)."
      }
    >
      <div className="settings-block">
        <p className="muted">
          Encryption protects backup files. The active database remains local
          and unencrypted. Save your backup passphrase securely outside this
          computer; it is required to restore and cannot be recovered by
          support. Older encrypted backups keep their original passphrase.
        </p>
        <Form
          key={revision}
          submit="Save backup protection"
          onSubmit={async (f) => {
            await perform(
              "backup.protection.save",
              {
                mode,
                retention: Number(f.get("retention")),
                administrator_password: f.get("administrator_password"),
                passphrase: f.get("passphrase") || "",
                confirm_passphrase: f.get("confirm_passphrase") || "",
              },
              "Backup protection saved. Applies to future backups.",
            );
            setMode("keep");
            setRevision((r) => r + 1);
          }}
        >
          <label className="field">
            <span>Future backup format</span>
            <select
              aria-label="Future backup format"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="keep">Keep current format</option>
              <option value="enable">Encrypt future backups</option>
              <option value="off">Use unencrypted backups</option>
            </select>
          </label>
          {mode === "enable" && (
            <>
              <Field
                label="New backup passphrase"
                name="passphrase"
                type="password"
                required
                help="At least 16 characters. Save it securely before continuing."
              />
              <Field
                label="Confirm backup passphrase"
                name="confirm_passphrase"
                type="password"
                required
              />
            </>
          )}
          <Field label="Versions to keep" name="retention" value={retention}>
            <option value="0">Keep all backups</option>
            <option value="30">Keep latest 30</option>
            <option value="90">Keep latest 90</option>
            <option value="365">Keep latest 365</option>
          </Field>
          <p className="muted">
            After a new verified backup, the selected limit removes older copies
            tracked by this installation in each configured backup folder.
            Existing untracked backups are preserved. Keep all is the default.
          </p>
          <Field
            label="Administrator login password"
            name="administrator_password"
            type="password"
            required
          />
        </Form>
      </div>
    </Section>
  );
}
