function info(...args) {
  if (process.env.NODE_ENV !== 'test') console.log(...args);
}

function warn(...args) {
  if (process.env.NODE_ENV !== 'test') console.warn(...args);
}

module.exports = { info, warn };
