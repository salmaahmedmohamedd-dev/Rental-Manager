function logger(req, res, next) {
  if (process.env.NODE_ENV !== 'test') {
    console.log(`${req.method} ${req.originalUrl.split('?')[0]}`);
  }
  next();
}

module.exports = logger;
