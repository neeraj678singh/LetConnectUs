import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import {
    getConversations,
    postDirectConversation,
    postGroupConversation,
    getMessages,
    postRead,
    patchGroupName,
    postGroupMember,
    deleteGroupMember,
    patchGroupMemberRole,
    postTransferOwnership,
    postLeaveGroup,
    deleteGroupConversation,
} from "./messaging.controller.js";
import { getAttachment, postAttachment } from "../media/media.controller.js";
import { uploadLimiter } from "../../middleware/rate-limit.js";

const router = Router();
router.use(requireAuth);

router.get("/", getConversations);
router.post("/direct", postDirectConversation);
router.post("/groups", postGroupConversation);
router.get("/:conversationId/messages", getMessages);
router.post("/:conversationId/read", postRead);
router.post("/:conversationId/attachments", uploadLimiter, postAttachment);
router.get("/:conversationId/messages/:messageId/attachment", getAttachment);
router.patch("/:conversationId", patchGroupName);
router.post("/:conversationId/members", postGroupMember);
router.delete("/:conversationId/members/:userId", deleteGroupMember);
router.patch("/:conversationId/members/:userId/role", patchGroupMemberRole);
router.post("/:conversationId/transfer-ownership", postTransferOwnership);
router.post("/:conversationId/leave", postLeaveGroup);
router.delete("/:conversationId", deleteGroupConversation);

export default router;
