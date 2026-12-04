
// SMART CAFE - PUBLIC REGISTRATION DISABLED
// Only authorized staff and administrators can access the system.
// Accounts are created through a trusted administrative process.

import { Link } from "react-router-dom";

import "./AuthPages.css";

export default function RegisterPage() {
  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Aroma Bakery</h1>
        <h2>Registration is unavailable</h2>

        <p>
          Customer account registration is not required.
          Customers can browse the menu and place orders
          without creating an account.
        </p>

        <p>
          Staff and administrators must receive an
          authorized account before signing in.
        </p>

        <Link to="/login" className="login-primary-link">
          Staff & Admin Login
        </Link>

        <p className="login-register">
          <Link to="/">
            Return to Customer Home
          </Link>
        </p>
      </section>
    </main>
  );
}
