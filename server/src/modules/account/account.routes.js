import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";

const router = Router();

router.get("/me", requireAuth, (req, res) => {
    return res.status(200).json({
        success: true,
        data: {
            user: req.user,
            session: req.session,
        },
    });
});

export default router;