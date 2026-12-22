import { generateCsrfToken } from "../../middleware/csrf.middleware.js";

export function getCsrfToken(req, res) {
    const csrfToken = generateCsrfToken(req, res);

    return res.status(200).json({
        success: true,
        data: {
            csrfToken,
        },
    });
}