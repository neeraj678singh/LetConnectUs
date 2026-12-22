import { z } from "zod";

const uuid = z.string().uuid();

export const directConversationSchema = z.object({
    userId: uuid,
}).strict();

export const groupConversationSchema = z.object({
    name: z.string().trim().min(1).max(100),
    memberIds: z.array(uuid).min(1).max(100),
}).strict();

export const messageSchema = z.object({
    conversationId: uuid,
    clientMessageId: uuid,
    content: z.string().trim().min(1).max(10000),
}).strict();

export const conversationIdSchema = uuid;

export const paginationSchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    beforeId: uuid.optional(), // load messages older than this one
});

export const addMemberSchema = z.object({ userId: uuid }).strict();
export const memberRoleSchema = z.object({
    role: z.enum(["admin", "member"]),
}).strict();
export const transferOwnershipSchema = z.object({ userId: uuid }).strict();
export const renameConversationSchema = z.object({
    name: z.string().trim().min(1).max(100),
}).strict();
export const markReadSchema = z.object({
    messageId: uuid,
}).strict();
