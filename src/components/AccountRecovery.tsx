import { useState } from "react";
import {
  api,
  Field,
  Form,
  Modal,
  Section,
  useData,
  useApp,
  perform,
} from "../lib";

export function RecoverySettings() {
  const { data } = useData("recovery.status");
  const [code, setCode] = useState("");
  const [revision, setRevision] = useState(0);
  return (
    <Section
      title="Owner account recovery"
      subtitle="Create a single-use recovery code for your own administrator account."
    >
      <div className="settings-block">
        <p className="muted">
          Keep this code offline in a secure place. Anyone with it can reset
          your login password. Generating a new code invalidates the previous
          code.
        </p>
        <p>
          {data?.configured
            ? "An unused recovery code is available for this account."
            : "No unused recovery code is configured."}
        </p>
        <Form
          key={revision}
          submit="Generate recovery code"
          onSubmit={async (f) => {
            const result = await perform(
              "recovery.generate",
              { administrator_password: f.get("administrator_password") },
              "New recovery code generated. Save it securely now.",
            );
            setCode(result.code);
            setRevision((r) => r + 1);
          }}
        >
          <Field
            label="Administrator login password"
            name="administrator_password"
            type="password"
            required
          />
        </Form>
        {code && (
          <div className="info-banner">
            <p>
              Save this new recovery code now. It is displayed only in this
              view.
            </p>
            <textarea
              aria-label="New owner recovery code"
              readOnly
              rows={3}
              value={code}
              onFocus={(e) => e.target.select()}
            />
          </div>
        )}
      </div>
    </Section>
  );
}

export default function AccountRecovery({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Recover owner account" onClose={onClose}>
      <div className="modal-body">
        <p>
          Use the unused recovery code generated earlier in Settings. Recovery
          changes the owner's login password and preserves store records. If no
          code was saved, contact authorized support; there is no universal
          recovery password.
        </p>
        <Form
          submit="Recover account"
          onCancel={onClose}
          onSubmit={async (f) => {
            await api("account.recover", {
              username: f.get("username"),
              code: f.get("code"),
              password: f.get("password"),
              confirm_password: f.get("confirm_password"),
            });
            useApp.getState().setUser(null);
            useApp
              .getState()
              .notify(
                "Password updated. Sign in and generate a new recovery code.",
              );
            onClose();
          }}
        >
          <Field label="Owner username" name="username" required />
          <Field
            label="Owner recovery code"
            name="code"
            type="password"
            required
          />
          <Field
            label="New login password"
            name="password"
            type="password"
            required
          />
          <Field
            label="Confirm new password"
            name="confirm_password"
            type="password"
            required
          />
        </Form>
      </div>
    </Modal>
  );
}
