
import { registerUser } from "./auth.service.js";

export async function register(req, res, next) {
    try {
        const result = await registerUser(req.body);

        return res.status(201).json(result);
    } catch (error) {
        next(error);
    }
}
