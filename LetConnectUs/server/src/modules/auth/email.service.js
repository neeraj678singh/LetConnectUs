import env from "../../config/env.js";

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

// Accepts "you@example.com" or "LetConnectUs <you@example.com>".
function parseSender(value = "") {
    const match = value.match(/^(.*)<(.+)>$/);
    return match
        ? { name: match[1].trim() || "LetConnectUs", email: match[2].trim() }
        : { name: "LetConnectUs", email: value.trim() };
}

async function sendEmail({ to, subject, path, token, heading, text, action }) {
    if (env.nodeEnv === "test") return { sent: true, reason: "test" }; // never email from tests
    if (!env.brevoApiKey || !env.emailFrom) {
        throw new Error("BREVO_API_KEY or EMAIL_FROM is not set");
    }

    const link = new URL(path, env.frontendOrigin);
    link.searchParams.set("token", token);

    const response = await fetch(BREVO_URL, {
        method: "POST",
        headers: {
            "api-key": env.brevoApiKey,
            "content-type": "application/json",
            accept: "application/json",
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
            sender: parseSender(env.emailFrom),
            to: [{ email: to }],
            subject,
            htmlContent: `
                <div>
                    <h2>${heading}</h2>
                    <p>${text}</p>
                    <p><a href="${link.toString()}">${action}</a></p>
                    <p>This link expires in 30 minutes.</p>
                </div>
            `,
        }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        console.error("Brevo rejected the email:", response.status, data.code, data.message);
        throw new Error("Could not send the email");
    }

    return { sent: true, reason: "brevo", messageId: data.messageId ?? null };
}

export function sendVerificationEmail({ email, token }) {
    return sendEmail({
        to: email,
        token,
        path: "/verify-email",
        subject: "Verify your LetConnectUs account",
        heading: "Welcome to LetConnectUs",
        text: "Verify your email address to activate your account.",
        action: "Verify email address",
    });
}

export function sendPasswordResetEmail({ email, token }) {
    return sendEmail({
        to: email,
        token,
        path: "/reset-password",
        subject: "Reset your LetConnectUs password",
        heading: "Password reset",
        text: "Choose a new password. If you did not ask for this, ignore this email.",
        action: "Reset password",
    });
}
