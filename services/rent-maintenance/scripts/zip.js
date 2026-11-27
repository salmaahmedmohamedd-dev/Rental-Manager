const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const archiver = require('archiver');

const root = path.join(__dirname, '..');
const INCLUDE = [
  'app.js', 'server.js', 'lambda.js', 'package.json', 'package-lock.json',
  'lib', 'middleware', 'routes', 'controllers', 'models', 'jobs', 'workers'
];

async function main() {
  const build = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-lambda-'));
  try {
    for (const item of INCLUDE) {
      fs.cpSync(path.join(root, item), path.join(build, item), { recursive: true });
    }
    console.log('Installing production dependencies...');
    execSync('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', { cwd: build, stdio: 'inherit' });

    const zipPath = path.join(root, 'lambda.zip');
    await new Promise((resolve, reject) => {
      const output = fs.createWriteStream(zipPath);
      const archive = archiver('zip', { zlib: { level: 9 } });
      output.on('close', resolve);
      archive.on('error', reject);
      archive.pipe(output);
      archive.directory(build, false);
      archive.finalize();
    });
    const sizeMb = (fs.statSync(zipPath).size / 1024 / 1024).toFixed(1);
    console.log(`Created lambda.zip (${sizeMb} MB)`);
  } finally {
    fs.rmSync(build, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('zip failed:', error.message);
  process.exit(1);
});
