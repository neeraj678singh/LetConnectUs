
import { registerSchema } from "./auth.validation.js";
import { hashPassword } from "./password.service.js";
import {
    generateVerificationToken,
    hashToken,
} from "./token.service.js";
import { createPendingUser } from "./auth.repository.js";
import { sendVerificationEmail } from "./email.service.js";
import { AuthError } from "./auth.errors.js";

const VERIFICATION_TOKEN_LIFETIME_MS = 30 * 60 * 1000;

export async function registerUser(input) {
    // 1. Validate and normalize request data.
    const validation = registerSchema.safeParse(input);

    if (!validation.success) {
        throw new AuthError(
            "Invalid registration details",
            400,
            "VALIDATION_ERROR"
        );
    }

    const { username, displayName, email, password } =
        validation.data;

    // 2. Hash the password.
    const passwordHash = await hashPassword(password);

    // 3. Generate a verification token.
    const verificationToken = generateVerificationToken();
    const verificationTokenHash = hashToken(verificationToken);

    const tokenExpiresAt = new Date(
        Date.now() + VERIFICATION_TOKEN_LIFETIME_MS
    );

    // 4. Persist user, email and token atomically.
    let account;

    try {
        account = await createPendingUser({
            username,
            displayName,
            passwordHash,
            email,
            verificationTokenHash,
            tokenExpiresAt,
        });
    } catch (error) {
        // PostgreSQL unique-constraint violation.
        if (error.code === "23505") {
            throw new AuthError(
                "Username or email is unavailable",
                409,
                "REGISTRATION_CONFLICT"
            );
        }

        throw error;
    }

    // 5. Attempt email delivery after the transaction commits.
    let emailDelivery = "unavailable";

    try {
        const delivery = await sendVerificationEmail({
            email: account.userEmail.email,
            token: verificationToken,
        });

        if (delivery.sent) {
            emailDelivery = "sent";
        }
    } catch (error) {
        // Account remains pending. A resend workflow will handle retries.
        console.error("Verification email delivery failed:", error.message);
    }

    // 6. Return safe account information only.
    return {
        success: true,
        message: "Registration completed. Email verification is pending.",
        emailDelivery,
    };
}
