const { execFileSync } = require('child_process');
const path = require('path');
const AdmZip = require('adm-zip');

const root = path.join(__dirname, '..');

test('npm run zip builds lambda.zip with the code and production node_modules only', () => {
  execFileSync(process.execPath, ['scripts/zip.js'], { cwd: root, stdio: 'pipe' });
  const entries = new AdmZip(path.join(root, 'lambda.zip')).getEntries().map((e) => e.entryName);

  for (const needed of ['lambda.js', 'app.js', 'workers/rentWorker.js', 'workers/reportsWorker.js', 'node_modules/express/package.json', 'node_modules/pdfkit/package.json']) {
    expect(entries).toContain(needed);
  }
  const forbidden = entries.filter((name) => /(^|\/)\.env$|^tests\/|^\.pgdata|^\.uploads|^events\/|node_modules\/(@electric-sql|jest|supertest)\//.test(name));
  expect(forbidden).toEqual([]);
}, 180000);
