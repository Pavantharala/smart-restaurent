
/*
=========================================================
SMART CAFE - CUSTOMER REGISTRATION PAGE
=========================================================

PURPOSE:
1. Register a new user with email and password.
2. Create the account through Firebase Authentication.
3. Validate the password confirmation.
4. Keep new accounts as customers by default.

SECURITY:
Users cannot select their own staff or admin role.
*/

import { useState, type FormEvent } from "react";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { Link, useNavigate } from "react-router-dom";

import { auth } from "../../firebase";

export default function RegisterPage() {
  // Store the form values.
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Track registration status and errors.
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const navigate = useNavigate();

  async function handleRegister(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    setError("");

    // Check that both passwords match.
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    // Firebase requires a password of at least six characters
    // by default. Stronger password policies can be configured.
    if (password.length < 6) {
      setError("Password must contain at least 6 characters.");
      return;
    }

    setLoading(true);

    try {
      // Create the account in Firebase Authentication.
      // This does not grant staff or admin permissions.
      await createUserWithEmailAndPassword(
        auth,
        email.trim(),
        password,
      );

      // Temporary destination until route protection is added.
      navigate("/");
    } catch (err: unknown) {
      const code =
        typeof err === "object" &&
        err !== null &&
        "code" in err
          ? String(err.code)
          : "";

      if (code === "auth/email-already-in-use") {
        setError("This email is already registered. Please sign in.");
      } else if (code === "auth/invalid-email") {
        setError("Please enter a valid email address.");
      } else if (code === "auth/weak-password") {
        setError("Choose a stronger password.");
      } else if (code === "auth/network-request-failed") {
        setError("Network error. Check your internet connection.");
      } else {
        setError("Registration failed. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Smart Cafe</h1>
        <h2>Create Account</h2>

        <p>Register to get started.</p>

        <form onSubmit={handleRegister}>
          <div className="form-group">
            <label htmlFor="register-email">Email Address</label>

            <input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="Enter your email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="register-password">Password</label>

            <input
              id="register-password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 6 characters"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={6}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="confirm-password">
              Confirm Password
            </label>

            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              placeholder="Enter your password again"
              value={confirmPassword}
              onChange={(event) =>
                setConfirmPassword(event.target.value)
              }
              minLength={6}
              required
            />
          </div>

          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" disabled={loading}>
            {loading ? "Creating Account..." : "Create Account"}
          </button>
        </form>

        <p className="login-register">
          Already have an account?{" "}
          <Link to="/login">Sign In</Link>
        </p>
      </section>
    </main>
  );
}
