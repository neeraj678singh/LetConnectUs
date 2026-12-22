
import {
    directConversationSchema,
    groupConversationSchema,
    conversationIdSchema,
    paginationSchema,
    addMemberSchema,
    memberRoleSchema,
    transferOwnershipSchema,
    renameConversationSchema,
    markReadSchema,
} from "./messaging.validation.js";

import {
    createDirectConversation,
    createGroupConversation,
    listConversations,
    getConversationMessages,
    markConversationRead,
    renameGroup,
    addGroupMember,
    removeGroupMember,
    setGroupMemberRole,
    transferGroupOwnership,
    leaveGroup,
    deleteGroup,
} from "./messaging.service.js";

import { emitToUser } from "../../sockets/socket.registry.js";
import { broadcastRead, getParticipantIds, notifyConversationUpdated } from "./messaging.events.js";
import { endCallsForConversation, removeFromCalls } from "../../sockets/calls.js";

function parseOrRespond(schema, value, res) {
    const parsed = schema.safeParse(value);

    if (!parsed.success) {
        res.status(400).json({
            success: false,
            code: "VALIDATION_ERROR",
            message: "Invalid request data",
            errors: parsed.error.issues.map((issue) => ({
                path: issue.path,
                message: issue.message,
            })),
        });

        return null;
    }

    return parsed.data;
}

export async function getConversations(req, res, next) {
    try {
        const conversations = await listConversations(req.user.id);

        return res.json({
            success: true,
            data: { conversations },
        });
    } catch (error) {
        return next(error);
    }
}

export async function postDirectConversation(req, res, next) {
    try {
        const body = parseOrRespond(
            directConversationSchema,
            req.body,
            res
        );

        if (!body) return;

        // Create or retrieve the permanent direct conversation.
        const conversation = await createDirectConversation(
            req.user.id,
            body.userId
        );

        // Prepare a notification for both participating accounts.
        const notification = {
            conversationId: conversation.id,
            conversationType: "direct",
        };

        // Notify the account creating the conversation.
        emitToUser(
            req.user.id,
            "conversation_updated",
            notification
        );

        // Notify the other participant.
        emitToUser(
            body.userId,
            "conversation_updated",
            notification
        );

        return res.status(conversation.existing ? 200 : 201).json({
            success: true,
            data: { conversation },
        });

    } catch (error) {
        return next(error);
    }
}

export async function postGroupConversation(req, res, next) {
    try {
        const body = parseOrRespond(
            groupConversationSchema,
            req.body,
            res
        );

        if (!body) return;

        const conversation = await createGroupConversation(
            req.user.id,
            body
        );

        const notification = {
            conversationId: conversation.id,
            conversationType: "group",
        };
        emitToUser(req.user.id, "conversation_updated", notification);
        for (const memberId of body.memberIds) {
            emitToUser(memberId, "conversation_updated", notification);
        }

        return res.status(201).json({
            success: true,
            data: { conversation },
        });

    } catch (error) {
        return next(error);
    }
}

export async function getMessages(req, res, next) {
    try {
        const conversationId = parseOrRespond(
            conversationIdSchema,
            req.params.conversationId,
            res
        );

        if (!conversationId) return;

        const query = parseOrRespond(
            paginationSchema,
            req.query,
            res
        );

        if (!query) return;

        const messages = await getConversationMessages(
            req.user.id,
            conversationId,
            query
        );

        return res.json({
            success: true,
            data: { messages },
        });

    } catch (error) {
        return next(error);
    }
}

export async function postRead(req, res, next) {
    try {
        const conversationId = parseOrRespond(
            conversationIdSchema,
            req.params.conversationId,
            res
        );

        const body = parseOrRespond(
            markReadSchema,
            req.body,
            res
        );

        if (!conversationId || !body) return;

        const result = await markConversationRead(
            req.user.id,
            conversationId,
            body.messageId
        );
        await broadcastRead(result);

        return res.json({
            success: true,
            data: result,
        });

    } catch (error) {
        return next(error);
    }
}

export async function patchGroupName(req, res, next) {
    try {
        const id = parseOrRespond(
            conversationIdSchema,
            req.params.conversationId,
            res
        );

        const body = parseOrRespond(
            renameConversationSchema,
            req.body,
            res
        );

        if (!id || !body) return;

        const result = await renameGroup(
            req.user.id,
            id,
            body.name
        );

        await notifyConversationUpdated(id);

        return res.json({
            success: true,
            data: { conversation: result },
        });

    } catch (error) {
        return next(error);
    }
}

export async function postGroupMember(req, res, next) {
    try {
        const id = parseOrRespond(
            conversationIdSchema,
            req.params.conversationId,
            res
        );

        const body = parseOrRespond(
            addMemberSchema,
            req.body,
            res
        );

        if (!id || !body) return;

        const result = await addGroupMember(
            req.user.id,
            id,
            body.userId
        );

        await notifyConversationUpdated(id);

        return res.status(201).json({
            success: true,
            data: result,
        });

    } catch (error) {
        return next(error);
    }
}

export async function deleteGroupMember(req, res, next) {
    try {
        const id = parseOrRespond(
            conversationIdSchema,
            req.params.conversationId,
            res
        );

        const targetId = parseOrRespond(
            conversationIdSchema,
            req.params.userId,
            res
        );

        if (!id || !targetId) return;

        const result = await removeGroupMember(
            req.user.id,
            id,
            targetId
        );

        removeFromCalls(targetId, id);
        await notifyConversationUpdated(id, [targetId]);

        return res.json({
            success: true,
            data: result,
        });

    } catch (error) {
        return next(error);
    }
}

export async function patchGroupMemberRole(req, res, next) {
    try {
        const id = parseOrRespond(
            conversationIdSchema,
            req.params.conversationId,
            res
        );

        const targetId = parseOrRespond(
            conversationIdSchema,
            req.params.userId,
            res
        );

        const body = parseOrRespond(
            memberRoleSchema,
            req.body,
            res
        );

        if (!id || !targetId || !body) return;

        const result = await setGroupMemberRole(
            req.user.id,
            id,
            targetId,
            body.role
        );

        await notifyConversationUpdated(id);

        return res.json({
            success: true,
            data: result,
        });

    } catch (error) {
        return next(error);
    }
}

export async function postTransferOwnership(req, res, next) {
    try {
        const id = parseOrRespond(
            conversationIdSchema,
            req.params.conversationId,
            res
        );

        const body = parseOrRespond(
            transferOwnershipSchema,
            req.body,
            res
        );

        if (!id || !body) return;

        const result = await transferGroupOwnership(
            req.user.id,
            id,
            body.userId
        );

        await notifyConversationUpdated(id);

        return res.json({
            success: true,
            data: result,
        });

    } catch (error) {
        return next(error);
    }
}

export async function postLeaveGroup(req, res, next) {
    try {
        const id = parseOrRespond(
            conversationIdSchema,
            req.params.conversationId,
            res
        );

        if (!id) return;

        const result = await leaveGroup(req.user.id, id);

        removeFromCalls(req.user.id, id);
        await notifyConversationUpdated(id, [req.user.id]);

        return res.json({
            success: true,
            data: result,
        });

    } catch (error) {
        return next(error);
    }
}

export async function deleteGroupConversation(req, res, next) {
    try {
        const id = parseOrRespond(
            conversationIdSchema,
            req.params.conversationId,
            res
        );

        if (!id) return;

        const memberIds = await getParticipantIds(id);
        const result = await deleteGroup(req.user.id, id);
        endCallsForConversation(id);
        for (const memberId of memberIds) {
            emitToUser(memberId, "conversation_updated", { conversationId: id });
        }

        return res.json({
            success: true,
            data: result,
        });

    } catch (error) {
        return next(error);
    }
}
