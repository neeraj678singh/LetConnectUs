import * as recovery from "./recovery.service.js";

const handle = (work) => async (req, res, next) => {
    try {
        return res.status(200).json(await work(req.body));
    } catch (error) {
        return next(error);
    }
};

export const resendVerification = handle(recovery.resendVerification);
export const forgotPassword = handle(recovery.forgotPassword);
export const resetPassword = handle(recovery.resetPassword);
