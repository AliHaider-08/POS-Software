import { useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import { api, Form, Section, State, useApp, useData } from "../lib";

export type FinanceAccess = { token: string; expiresAt: number };

export function PrivacyPasswordForm({
  onUnlocked,
  onSaved,
  onCancel,
  configured = false,
}: {
  onUnlocked?: (access: FinanceAccess) => void;
  onSaved?: () => void;
  onCancel?: () => void;
  configured?: boolean;
}) {
  const [reset, setReset] = useState(0);
  return (
    <Form
      key={reset}
      submit={configured ? "Change privacy password" : "Set privacy password"}
      onCancel={onCancel}
      onSubmit={async (form) => {
        const password = String(form.get("privacy_password"));
        if (password !== form.get("confirm_password"))
          throw new Error("Privacy passwords do not match.");
        await api("finance.password.set", {
          administrator_password: form.get("administrator_password"),
          privacy_password: password,
        });
        if (onUnlocked)
          onUnlocked(await api<FinanceAccess>("finance.unlock", { password }));
        else {
          setReset((value) => value + 1);
          useApp.getState().notify("Privacy password saved.");
          onSaved?.();
          useApp.getState().refresh();
        }
      }}
    >
      <div className="privacy-password-fields">
        <p className="privacy-instruction">
          Confirm your administrator password, then choose a separate password
          for profit and balances.
        </p>
        <label className="field">
          <span>Administrator password</span>
          <input
            name="administrator_password"
            aria-label="Administrator password"
            type="password"
            autoComplete="current-password"
            maxLength={200}
            required
          />
        </label>
        <label className="field">
          <span>
            {configured ? "New privacy password" : "Privacy password"}
          </span>
          <input
            name="privacy_password"
            aria-label="Privacy password"
            type="password"
            autoComplete="new-password"
            minLength={10}
            maxLength={200}
            required
          />
          <small>
            Use at least 10 characters. This password protects your financial
            figures.
          </small>
        </label>
        <label className="field">
          <span>Confirm privacy password</span>
          <input
            name="confirm_password"
            aria-label="Confirm privacy password"
            type="password"
            autoComplete="new-password"
            minLength={10}
            maxLength={200}
            required
          />
        </label>
      </div>
    </Form>
  );
}

export function PrivacyPasswordSettings() {
  const { data, error, loading } = useData<{ configured: boolean }>(
    "finance.status",
  );
  return (
    <Section
      title="Financial privacy password"
      subtitle="Keep profit and balance figures private, even while the dashboard is open."
    >
      <State loading={loading} error={error}>
        {data && (
          <>
            <div className="privacy-settings-note">
              <ShieldCheck size={21} />
              <div>
                <b>
                  {data.configured
                    ? "A separate privacy password is set"
                    : "Set your financial privacy password"}
                </b>
                <p>
                  The private panel locks when closed, when you leave the
                  window, or after five minutes.
                </p>
              </div>
            </div>
            <div className="narrow">
              <PrivacyPasswordForm configured={data.configured} />
            </div>
            <p className="privacy-recovery-note">
              <KeyRound size={15} />
              Forgot the privacy password? Set a new one here using your
              administrator password.
            </p>
          </>
        )}
      </State>
    </Section>
  );
}
