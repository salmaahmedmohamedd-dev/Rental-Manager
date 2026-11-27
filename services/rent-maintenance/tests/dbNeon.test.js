test('every Neon query is sent with parsers: dates as YYYY-MM-DD text, numeric and bigint as numbers', async () => {
  const calls = [];
  jest.doMock('@neondatabase/serverless', () => {
    const actual = jest.requireActual('@neondatabase/serverless');
    return {
      ...actual,
      neon: () => ({ query: async (text, params, options) => { calls.push({ text, params, options }); return []; } })
    };
  });
  process.env.DATABASE_URL = 'postgresql://user:pass@example.neon.tech/db';
  try {
    let db;
    jest.isolateModules(() => { db = require('../lib/db'); });
    await db.query('select 1', []);
    const options = calls[0].options;
    expect(options && options.types).toBeDefined();
    const parse = (oid, text) => options.types.getTypeParser(oid, 'text')(text);
    expect(parse(1082, '2026-10-01')).toBe('2026-10-01');
    expect(parse(1700, '5000.00')).toBe(5000);
    expect(parse(20, '6')).toBe(6);
    expect(parse(25, 'hello')).toBe('hello');
  } finally {
    delete process.env.DATABASE_URL;
    jest.dontMock('@neondatabase/serverless');
  }
});
