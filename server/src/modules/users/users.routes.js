import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import { searchUsersController } from "./users.controller.js";
import { searchLimiter } from "../../middleware/rate-limit.js";

const router = Router();

router.use(requireAuth);
router.get("/search", searchLimiter, searchUsersController);

export default router;
