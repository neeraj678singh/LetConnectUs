import { verifyUserEmail } from "./verification.service.js";

export async function verifyEmail(req, res, next) {
    try {
        const result = await verifyUserEmail(req.body);

        return res.status(200).json(result);
    } catch (error) {
        next(error);
    }
}