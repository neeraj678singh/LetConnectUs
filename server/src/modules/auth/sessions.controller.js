import { getUserSessions } from "./session.service.js";

export async function getSessions(req, res, next) {
    try {
        const sessions = await getUserSessions(req.user.id);

        return res.status(200).json({
            success: true,
            data: {
                sessions,
            },
        });
    } catch (error) {
        next(error);
    }
}