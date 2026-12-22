export class MessagingError extends Error {
    constructor(message, statusCode = 400, code = "MESSAGING_ERROR") {
        super(message);
        this.name = "MessagingError";
        this.statusCode = statusCode;
        this.code = code;
    }
}

export function notFound(message = "Conversation not found") {
    return new MessagingError(message, 404, "NOT_FOUND");
}

export function forbidden(message = "You do not have permission to perform this action") {
    return new MessagingError(message, 403, "FORBIDDEN");
}
