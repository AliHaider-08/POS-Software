import { useState } from "react";
import type { Row } from "../../shared/types";
import { Form, Modal, money, qty } from "../lib";

type Line = {
  quantity: number;
  sale_unit?: string;
  packet_size?: number;
  unit_price: number;
  discount: number;
};

export default function PacketSaleDialog({
  product,
  lines,
  onClose,
  onApply,
}: {
  product: Row;
  lines: Line[];
  onClose: () => void;
  onApply: (pieces: number, packets: number) => void;
}) {
  const each = lines.find((line) => line.sale_unit !== "packet");
  const pack = lines.find((line) => line.sale_unit === "packet");
  const [pieces, setPieces] = useState(
    String(each ? each.quantity / 1000 : lines.length ? 0 : 1),
  );
  const [packets, setPackets] = useState(
    String(pack ? pack.quantity / 1000 : 0),
  );
  const count = Number(pieces) + Number(packets) * product.packet_size;
  const valid =
    [Number(pieces), Number(packets)].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) &&
    count > 0 &&
    count * 1000 <= product.sellable_stock;
  const total =
    Number(pieces) * (each?.unit_price ?? product.selling_price) +
    Number(packets) * (pack?.unit_price ?? product.packet_price) -
    (Number(pieces) ? each?.discount || 0 : 0) -
    (Number(packets) ? pack?.discount || 0 : 0);
  return (
    <Modal
      title="Sell individual pieces or packets"
      subtitle={`${product.name}${product.brand ? ` · ${product.brand}` : ""}`}
      onClose={onClose}
    >
      <Form
        submit={lines.length ? "Update bill" : "Add to bill"}
        submitDisabled={!valid}
        onCancel={onClose}
        onSubmit={async () => {
          if (!valid)
            throw new Error(
              "Enter whole pieces or packets within available stock.",
            );
          if (total < 0)
            throw new Error(
              "Reduce the existing line discount before changing this quantity.",
            );
          onApply(Number(pieces) * 1000, Number(packets) * 1000);
        }}
      >
        <div className="modal-body">
          <p>
            Available: <b>{qty(product.sellable_stock)} pieces</b>. One packet
            contains <b>{product.packet_size} pieces</b>.
          </p>
          <div className="form-grid">
            <label className="field">
              <span>
                Individual pieces —{" "}
                {money(each?.unit_price ?? product.selling_price)} each
              </span>
              <input
                aria-label="Individual pieces"
                type="number"
                min="0"
                step="1"
                required
                value={pieces}
                onChange={(e) => setPieces(e.target.value)}
              />
            </label>
            <label className="field">
              <span>
                Packets — {money(pack?.unit_price ?? product.packet_price)} each
              </span>
              <input
                aria-label="Packets"
                type="number"
                min="0"
                step="1"
                required
                value={packets}
                onChange={(e) => setPackets(e.target.value)}
              />
            </label>
          </div>
          <p role="status">
            Stock used: <b>{Number.isFinite(count) ? count : 0} pieces</b> ·
            Total: <b>{valid ? money(total) : "—"}</b>
          </p>
          {!valid && (
            <p className="muted">
              Choose individual pieces, packets, or both. Their combined count
              must fit available stock.
            </p>
          )}
        </div>
      </Form>
    </Modal>
  );
}
