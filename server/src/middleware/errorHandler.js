
function errorHandler(err, req, res, next) {
  const expected = Number.isInteger(err.statusCode) && err.statusCode < 500;
  if (expected) {
    // Normal rejections (wrong password, no access...): one line, no stack trace.
    if (process.env.NODE_ENV !== "test") console.warn(`${req.method} ${req.originalUrl} -> ${err.statusCode} ${err.code || ""}`);
  } else {
    console.error("Request error:", { message: err.message, stack: err.stack, path: req.originalUrl, method: req.method });
  }

  // Use an explicitly provided application status code.
  const statusCode =
    Number.isInteger(err.statusCode) &&
      err.statusCode >= 400 &&
      err.statusCode <= 599
      ? err.statusCode
      : 500;

  // Never expose internal error details for unexpected failures.
  const isExpectedError = statusCode < 500;

  return res.status(statusCode).json({
    success: false,

    code: isExpectedError
      ? err.code || "REQUEST_ERROR"
      : "INTERNAL_SERVER_ERROR",

    message: isExpectedError
      ? err.message
      : "An unexpected server error occurred",
  });
}

export default errorHandler;

