class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function validationError(details) {
  return new AppError(400, 'VALIDATION_ERROR', 'Some fields are invalid.', details);
}

function notFound(code, message) {
  return new AppError(404, code, message);
}

function forbidden(message = 'You do not have access to this.') {
  return new AppError(403, 'FORBIDDEN', message);
}

module.exports = { AppError, validationError, notFound, forbidden };
