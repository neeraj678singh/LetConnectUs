
export const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:3000/api";

export async function apiRequest(endpoint, options = {}) {
    let response;

    try {
        response = await fetch(`${API_BASE_URL}${endpoint}`, {
            ...options,
            credentials: "include",
            headers: {
                "Content-Type": "application/json",
                ...options.headers,
            },
        });
    } catch (error) {
        const networkError = new Error(
            "Unable to reach the server. Check your connection and try again."
        );

        networkError.code = "NETWORK_ERROR";
        throw networkError;
    }

    let data = null;

    try {
        data = await response.json();
    } catch {
        // The response may have an empty body or non-JSON content.
    }

    if (!response.ok) {
        const apiError = new Error(
            data?.message || `Request failed with status ${response.status}`
        );

        apiError.status = response.status;
        apiError.code = data?.code || "REQUEST_FAILED";

        throw apiError;
    }

    return data;
}
