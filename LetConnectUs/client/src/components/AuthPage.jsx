import { useState, useEffect, useRef } from "react";
import { Eye, EyeOff, MessageCircle, Moon, Sun } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { EmailRequestForm, ResetPasswordForm } from "./RecoveryForms.jsx";

export default function AuthPage({ theme = "light", onToggleTheme }) {
    const { authLoading, authError, checkSession, login, register, verifyEmail } = useAuth();
    const [mode, setMode] = useState("login");
    const [identifier, setIdentifier] = useState("");
    const [password, setPassword] = useState("");
    const [showLoginPassword, setShowLoginPassword] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState("");

    const [username, setUsername] = useState("");
    const [displayName, setDisplayName] = useState("");
    const [email, setEmail] = useState("");
    const [registerPassword, setRegisterPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showRegisterPassword, setShowRegisterPassword] = useState(false);
    const [registerError, setRegisterError] = useState("");
    const [registerSuccess, setRegisterSuccess] = useState("");
    const [registering, setRegistering] = useState(false);
    const [registeredEmail, setRegisteredEmail] = useState("");

    const [verificationStatus, setVerificationStatus] = useState("loading");
    const [verificationMessage, setVerificationMessage] = useState("");
    const verificationPromise = useRef(null);

    async function handleRegister(event) {
        event.preventDefault();
        setRegisterError("");
        setRegisterSuccess("");
        if (registerPassword !== confirmPassword) {
            setRegisterError("Passwords do not match.");
            return;
        }
        if (registerPassword.length < 12) {
            setRegisterError("Password must be at least 12 characters.");
            return;
        }
        setRegistering(true);
        try {
            const response = await register({
                username,
                displayName,
                email,
                password: registerPassword,
            });
            setRegisterSuccess(
                response.message ||
                "Registration submitted. Please check your email for verification instructions."
            );
            setRegisteredEmail(email);
            setUsername("");
            setDisplayName("");
            setEmail("");
            setRegisterPassword("");
            setConfirmPassword("");
        } catch (error) {
            setRegisterError(error.message || "Registration failed.");
        } finally {
            setRegistering(false);
        }
    }

    async function handleLogin(event) {
        event.preventDefault();
        setFormError("");
        setSubmitting(true);
        try {
            await login({ identifier, password });
        } catch (error) {
            setFormError(error.message || "Unable to log in.");
        } finally {
            setSubmitting(false);
        }
    }

    useEffect(() => {
        const currentUrl = new URL(window.location.href);
        if (currentUrl.pathname !== "/verify-email") {
            return;
        }
        const token = currentUrl.searchParams.get("token");
        if (!token) {
            setVerificationStatus("error");
            setVerificationMessage("Verification token is missing.");
            return;
        }
        if (!verificationPromise.current) {
            verificationPromise.current = verifyEmail(token);
        }
        let active = true;
        verificationPromise.current
            .then((response) => {
                if (!active) return;
                setVerificationStatus("success");
                setVerificationMessage(
                    response.message || "Your email has been verified successfully."
                );
            })
            .catch((error) => {
                if (!active) return;
                setVerificationStatus("error");
                setVerificationMessage(error.message || "Email verification failed.");
            });
        return () => {
            active = false;
        };
    }, [verifyEmail]);

    const themeToggle = onToggleTheme ? (
        <button
            type="button"
            className="icon-button auth-theme-toggle"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
        >
            {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
        </button>
    ) : null;

    if (window.location.pathname === "/verify-email") {
        return (
            <main className="auth-page">
                {themeToggle}
                <section className="auth-card">
                    <div className="auth-brand">
                        <div className="auth-logo">
                            <MessageCircle size={26} />
                        </div>
                        <h1>LetConnectUs</h1>
                    </div>
                    {verificationStatus === "loading" && (
                        <p className="empty-search">Verifying your email address...</p>
                    )}
                    {verificationStatus === "success" && (
                        <div className="auth-form">
                            <h2>Email verified!</h2>
                            <p>{verificationMessage}</p>
                            <button
                                type="button"
                                className="auth-submit-btn"
                                onClick={() => {
                                    window.history.replaceState({}, "", "/");
                                    window.location.reload();
                                }}
                            >
                                Continue to login
                            </button>
                        </div>
                    )}
                    {verificationStatus === "error" && (
                        <div className="auth-form">
                            <h2>Verification failed</h2>
                            <p className="auth-error">{verificationMessage}</p>
                            <button
                                type="button"
                                className="auth-submit-btn"
                                onClick={() => {
                                    window.history.replaceState({}, "", "/");
                                    window.location.reload();
                                }}
                            >
                                Back to login
                            </button>
                        </div>
                    )}
                </section>
            </main>
        );
    }

    if (window.location.pathname === "/reset-password") {
        return (
            <main className="auth-page">
                {themeToggle}
                <section className="auth-card">
                    <div className="auth-brand">
                        <div className="auth-logo">
                            <MessageCircle size={26} />
                        </div>
                        <h1>LetConnectUs</h1>
                    </div>
                    <ResetPasswordForm />
                </section>
            </main>
        );
    }

    if (authLoading) {
        return <p className="empty-search">Checking your session...</p>;
    }

    if (authError) {
        return (
            <div className="auth-error-screen">
                <h2>Unable to connect</h2>
                <p>We couldn't verify your session. Please try again.</p>
                <button type="button" className="welcome-cta" onClick={checkSession}>
                    Retry
                </button>
            </div>
        );
    }

    const passwordValid = registerPassword.length >= 12;

    return (
        <main className="auth-page">
            {themeToggle}
            <section className="auth-card">
                <div className="auth-brand">
                    <div className="auth-logo">
                        <MessageCircle size={26} />
                    </div>
                    <h1>LetConnectUs</h1>
                    <p>Stay connected. Keep conversations flowing.</p>
                </div>

                <div className="auth-tabs">
                    <button
                        type="button"
                        className={mode === "login" ? "active" : ""}
                        onClick={() => {
                            setMode("login");
                            setFormError("");
                        }}
                    >
                        Log in
                    </button>
                    <button
                        type="button"
                        className={mode === "register" ? "active" : ""}
                        onClick={() => {
                            setMode("register");
                            setRegisterError("");
                        }}
                    >
                        Create account
                    </button>
                </div>

                {mode === "forgot" || mode === "resend" ? (
                    <EmailRequestForm key={mode} type={mode} onBack={() => setMode("login")} />
                ) : mode === "login" ? (
                    <div className="auth-form">
                        <h2>Welcome back</h2>
                        <p>Log in to continue to your conversations.</p>
                        <form onSubmit={handleLogin}>
                            <label htmlFor="login-identifier">Username or email</label>
                            <input
                                id="login-identifier"
                                type="text"
                                placeholder="you@example.com or username"
                                value={identifier}
                                onChange={(event) => setIdentifier(event.target.value)}
                                autoComplete="username"
                                required
                            />

                            <label htmlFor="login-password">Password</label>
                            <div className="password-field">
                                <input
                                    id="login-password"
                                    type={showLoginPassword ? "text" : "password"}
                                    placeholder="Enter your password"
                                    value={password}
                                    onChange={(event) => setPassword(event.target.value)}
                                    autoComplete="current-password"
                                    required
                                />
                                <button
                                    type="button"
                                    className="password-toggle"
                                    onClick={() => setShowLoginPassword((prev) => !prev)}
                                    aria-label={showLoginPassword ? "Hide password" : "Show password"}
                                >
                                    {showLoginPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                                </button>
                            </div>

                            {formError && (
                                <p className="auth-error" role="alert">
                                    {formError}
                                </p>
                            )}

                            <button type="submit" className="auth-submit-btn" disabled={submitting}>
                                {submitting ? "Logging in..." : "Log in"}
                            </button>
                        </form>
                        <div className="auth-links">
                            <button type="button" className="link-button" onClick={() => setMode("forgot")}>
                                Forgot password?
                            </button>
                            <button type="button" className="link-button" onClick={() => setMode("resend")}>
                                Resend verification email
                            </button>
                        </div>
                    </div>
                ) : registerSuccess ? (
                    <div className="auth-form">
                        <h2>Check your email</h2>
                        <p>
                            Your account has been created successfully. We've sent a
                            verification link to:
                        </p>
                        <p className="auth-success">
                            <strong>{registeredEmail}</strong>
                        </p>
                        <p>
                            Open your inbox and click the verification link to activate your
                            account.
                        </p>
                        <button
                            type="button"
                            className="auth-submit-btn"
                            onClick={() => {
                                setMode("login");
                                setRegisterSuccess("");
                                setRegisteredEmail("");
                            }}
                        >
                            Back to login
                        </button>
                    </div>
                ) : (
                    <div className="auth-form">
                        <h2>Create your account</h2>
                        <p>Join LetConnectUs and start connecting.</p>
                        <form onSubmit={handleRegister}>
                            <label htmlFor="register-username">Username</label>
                            <input
                                id="register-username"
                                type="text"
                                placeholder="letters, numbers, underscores"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                minLength={3}
                                maxLength={24}
                                pattern="[A-Za-z0-9_]+"
                                autoComplete="username"
                                required
                            />

                            <label htmlFor="register-display-name">Display name</label>
                            <input
                                id="register-display-name"
                                type="text"
                                placeholder="How others see you"
                                value={displayName}
                                onChange={(e) => setDisplayName(e.target.value)}
                                maxLength={50}
                                autoComplete="name"
                                required
                            />

                            <label htmlFor="register-email">Email address</label>
                            <input
                                id="register-email"
                                type="email"
                                placeholder="you@example.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                maxLength={254}
                                autoComplete="email"
                                required
                            />

                            <div className="label-row">
                                <label htmlFor="register-password">Password</label>
                                <span className={`password-hint ${passwordValid ? "valid" : ""}`}>
                                    {registerPassword.length}/12+ chars
                                </span>
                            </div>
                            <div className="password-field">
                                <input
                                    id="register-password"
                                    type={showRegisterPassword ? "text" : "password"}
                                    placeholder="At least 12 characters"
                                    value={registerPassword}
                                    onChange={(e) => setRegisterPassword(e.target.value)}
                                    minLength={12}
                                    maxLength={128}
                                    autoComplete="new-password"
                                    required
                                />
                                <button
                                    type="button"
                                    className="password-toggle"
                                    onClick={() => setShowRegisterPassword((prev) => !prev)}
                                    aria-label={showRegisterPassword ? "Hide password" : "Show password"}
                                >
                                    {showRegisterPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                                </button>
                            </div>

                            <label htmlFor="confirm-password">Confirm password</label>
                            <input
                                id="confirm-password"
                                type={showRegisterPassword ? "text" : "password"}
                                placeholder="Re-enter password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                minLength={12}
                                maxLength={128}
                                autoComplete="new-password"
                                required
                            />

                            {registerError && (
                                <p className="auth-error" role="alert">
                                    {registerError}
                                </p>
                            )}

                            <p className="auth-note">
                                Messages and shared files are deleted automatically after 15 days.
                            </p>

                            <button type="submit" className="auth-submit-btn" disabled={registering}>
                                {registering ? "Creating account..." : "Create account"}
                            </button>
                        </form>
                    </div>
                )}
            </section>
        </main>
    );
}