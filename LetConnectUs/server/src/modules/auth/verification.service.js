
import { verifyEmailSchema } from "./auth.validation.js";
import { hashToken } from "./token.service.js";
import { verifyEmailToken } from "./verification.repository.js";
import { AuthError } from "./auth.errors.js";

export async function verifyUserEmail(input) {
    const validation = verifyEmailSchema.safeParse(input);

    if (!validation.success) {
        throw new AuthError(
            "Invalid or expired verification link",
            400,
            "INVALID_VERIFICATION_TOKEN"
        );
    }

    const tokenHash = hashToken(validation.data.token);

    try {
        await verifyEmailToken(tokenHash);

        return {
            success: true,
            message: "Email verified successfully. Your account is active.",
        };
    } catch (error) {
        if (error.message === "INVALID_VERIFICATION_TOKEN") {
            throw new AuthError(
                "Invalid or expired verification link",
                400,
                "INVALID_VERIFICATION_TOKEN"
            );
        }

        throw error;
    }
}
