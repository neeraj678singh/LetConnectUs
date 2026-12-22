
export class AuthError extends Error {
    constructor(message, statusCode, code) {
        super(message);

        this.name = "AuthError";
        this.statusCode = statusCode;
        this.code = code;
    }
}
