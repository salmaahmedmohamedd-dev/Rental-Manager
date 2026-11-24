// eslint-disable-next-line no-unused-vars
module.exports = (err, _req, res, _next) => {
  if (err.name === 'MulterError' || /Only PDF/.test(err.message)) return res.status(400).json({ message: err.message });
  // 22P02 = Postgres "invalid text representation" (e.g. a malformed id), 23514 = a CHECK constraint failed
  if (err.code === '22P02' || err.code === '23514') return res.status(400).json({ message: 'Invalid input' });
  console.error(err.code || err.name, err.message);
  res.status(500).json({ message: 'Internal server error' });
};
