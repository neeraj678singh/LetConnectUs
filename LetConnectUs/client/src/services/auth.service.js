
import { apiRequest } from "./api.js";

export async function getCsrfToken() {
    return apiRequest("/auth/csrf-token", {
        method: "GET",
    });
}

export async function registerUser(userData, csrfToken) {
    return apiRequest("/auth/register", {
        method: "POST",
        headers: {
            "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(userData),
    });
}

export async function loginUser(credentials, csrfToken) {
    return apiRequest("/auth/login", {
        method: "POST",
        headers: {
            "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(credentials),
    });
}

export async function verifyEmail(token, csrfToken) {
    return apiRequest("/auth/verify-email", {
        method: "POST",
        headers: {
            "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({ token }),
    });
}

export async function logoutUser(csrfToken) {
    return apiRequest("/auth/logout", {
        method: "POST",
        headers: {
            "X-CSRF-Token": csrfToken,
        },
    });
}

export async function getCurrentUser() {
    return apiRequest("/account/me", {
        method: "GET",
    });
}

// Signed-out forms: fetch a CSRF token first, then post.
async function postAnonymous(path, body) {
    const { data } = await getCsrfToken();
    return apiRequest(path, {
        method: "POST",
        headers: { "X-CSRF-Token": data.csrfToken },
        body: JSON.stringify(body),
    });
}

export const requestPasswordReset = (email) => postAnonymous("/auth/forgot-password", { email });
export const resendVerificationEmail = (email) => postAnonymous("/auth/resend-verification", { email });
export const resetPassword = (token, password) => postAnonymous("/auth/reset-password", { token, password });
