import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Form, Modal, State, perform, useData } from "../lib";

type Entity = "product" | "purchase" | "customer" | "supplier";
type Preview = {
  label: string;
  details: string[];
  blockers: string[];
  fingerprint: string;
  can_delete: boolean;
};

export default function DeleteRecordDialog({
  entity,
  id,
  onClose,
  onDeleted,
}: {
  entity: Entity;
  id: number;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { data, loading, error } = useData<Preview>("delete.preview", {
    entity,
    id,
  });
  const [confirmation, setConfirmation] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  return (
    <Modal
      title={`Delete ${entity === "purchase" ? "purchase invoice" : entity}`}
      subtitle={data?.label}
      onClose={onClose}
    >
      <Form
        submit={
          <>
            <Trash2 size={16} /> Delete permanently
          </>
        }
        submitDisabled={
          loading || !!error || !data?.can_delete || confirmation !== "DELETE"
        }
        onCancel={onClose}
        onSubmit={async () => {
          if (!data?.can_delete || confirmation !== "DELETE") return;
          await perform(
            `${entity}.delete`,
            {
              id,
              request_id: requestId,
              expected_fingerprint: data.fingerprint,
              confirmation,
            },
            `${entity === "purchase" ? "Purchase invoice" : entity[0].toUpperCase() + entity.slice(1)} permanently deleted`,
          );
          onDeleted?.();
          onClose();
        }}
      >
        <div className="modal-body">
          <State loading={loading} error={error}>
            {data && (
              <>
                <p className="danger-text">
                  <b>
                    This permanently removes the selected record from the
                    database. This cannot be undone.
                  </b>
                </p>
                <ul>
                  {data.details.map((detail) => (
                    <li key={detail}>{detail}</li>
                  ))}
                </ul>
                {data.blockers.length > 0 ? (
                  <div className="error-box" role="alert">
                    <div>
                      {data.blockers.map((reason) => (
                        <p key={reason}>{reason}</p>
                      ))}
                    </div>
                  </div>
                ) : (
                  <label className="field">
                    <span>Type DELETE to confirm</span>
                    <input
                      aria-label="Type DELETE to confirm"
                      value={confirmation}
                      onChange={(event) => setConfirmation(event.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </label>
                )}
              </>
            )}
          </State>
        </div>
      </Form>
    </Modal>
  );
}
