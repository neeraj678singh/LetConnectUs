import express from "express";
const router = express.Router();

router.get("/", (req, res) => {
  res.json({
    status: "success",
    message: "Connect-Us backend is running!",
  });
});

export default router;