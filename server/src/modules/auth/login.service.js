import { loginSchema } from "./auth.validation.js";
import { findUserForLogin } from "./login.repository.js";
import { verifyPassword } from "./password.service.js";
import { AuthError } from "./auth.errors.js";
import { createSession } from "./session.service.js";

export async function loginUser(input) {
    const validation = loginSchema.safeParse(input);

    if (!validation.success) {
        throw new AuthError(
            "Invalid login input",
            400,
            "VALIDATION_ERROR"
        );
    }

    const { identifier, password } = validation.data;

    const user = await findUserForLogin(identifier);

    if (!user || user.status !== "active") {
        throw new AuthError(
            "Invalid username/email or password",
            401,
            "INVALID_CREDENTIALS"
        );
    }

    const passwordIsValid = await verifyPassword(
        user.password_hash,
        password
    );

    if (!passwordIsValid) {
        throw new AuthError(
            "Invalid username/email or password",
            401,
            "INVALID_CREDENTIALS"
        );
    }

    const session = await createSession(user.id);

    return {
        user: {
            id: user.id,
            username: user.username,
            displayName: user.display_name,
        },
        session,
    };
}