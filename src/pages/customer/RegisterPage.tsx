// SMART CAFE - REGISTRATION PLACEHOLDER
// Firebase registration is paused temporarily.

import { Link } from "react-router-dom";

export default function RegisterPage() {
  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Smart Cafe</h1>
        <h2>Registration temporarily unavailable</h2>

        <p>
          Account registration is paused while authentication
          is being rebuilt.
        </p>

        <Link to="/login">Continue to Local Development Login</Link>
      </section>
    </main>
  );
}