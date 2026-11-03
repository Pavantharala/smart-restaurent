


import { useState, type FormEvent } from "react";
import { Plus, Armchair } from "lucide-react";
import { useTable } from "../../context/TableContext";
import "./AddTableForm.css";

export default function AddTableForm() {
  const { addTable } = useTable();

  const [tableNumber, setTableNumber] = useState("");
  const [capacity, setCapacity] = useState("2");
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error" | "">("");

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const number = Number(tableNumber);
    const seats = Number(capacity);

    if (!Number.isInteger(number) || number < 1) {
      setMessage("Enter a valid table number.");
      setMessageType("error");
      return;
    }

    if (!Number.isInteger(seats) || seats < 1) {
      setMessage("Enter a valid seating capacity.");
      setMessageType("error");
      return;
    }

    const success = addTable(number, seats);

    if (!success) {
      setMessage(
        "Unable to add this table. The table number or generated ID may already exist.",
      );
      setMessageType("error");
      return;
    }

    setMessage(`Table ${number} added successfully!`);
    setMessageType("success");

    setTableNumber("");
    setCapacity("2");
  };

  return (
    <section className="add-table-card">
      <div className="add-table-header">
        <div className="add-table-icon">
          <Armchair size={22} />
        </div>

        <div>
          <h2>Add New Table</h2>
          <p>Create a table for your cafe.</p>
        </div>
      </div>

      <form className="add-table-form" onSubmit={handleSubmit}>
        <div className="add-table-fields">
          <div className="add-table-field">
            <label htmlFor="new-table-number">Table Number</label>
            <input
              id="new-table-number"
              type="number"
              min="1"
              step="1"
              value={tableNumber}
              onChange={(event) => setTableNumber(event.target.value)}
              placeholder="Example: 9"
              required
            />
          </div>

          <div className="add-table-field">
            <label htmlFor="new-table-capacity">Seating Capacity</label>
            <input
              id="new-table-capacity"
              type="number"
              min="1"
              step="1"
              value={capacity}
              onChange={(event) => setCapacity(event.target.value)}
              placeholder="Example: 4"
              required
            />
          </div>
        </div>

        <button className="add-table-submit" type="submit">
          <Plus size={18} />
          Add Table
        </button>
      </form>

      {message && (
        <p className={`add-table-message ${messageType}`} role="status">
          {message}
        </p>
      )}

      <p className="add-table-note">
        A unique table ID and QR token will be generated automatically.
      </p>
    </section>
  );
}


