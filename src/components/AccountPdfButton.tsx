import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { api, useApp } from "../lib";

export default function AccountPdfButton({
  kind,
  id,
  className = "btn",
  label = "Save full khata PDF",
}: {
  kind: "customer" | "supplier";
  id: number;
  className?: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      title="Save the complete account, all bills, payments and outstanding balance as a PDF"
      onClick={async () => {
        if (busy) return;
        setBusy(true);
        try {
          const filename = await api<string | null>("party.export", {
            kind,
            id,
          });
          if (filename)
            useApp.getState().notify(`Full khata PDF saved: ${filename}`);
        } catch (error) {
          useApp
            .getState()
            .notify(
              error instanceof Error
                ? error.message
                : "Unable to save the khata PDF.",
              true,
            );
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
      {busy ? "Saving PDF…" : label}
    </button>
  );
}
