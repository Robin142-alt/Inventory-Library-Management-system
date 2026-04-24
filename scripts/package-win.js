const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

if (process.platform !== 'win32') {
    console.error('This packaging script is intended for Windows.');
    process.exit(1);
}

const projectRoot = path.resolve(__dirname, '..');
const stageRoot = path.join(os.tmpdir(), 'stclares-inventory-package');
const stageOutput = path.join(stageRoot, 'release');
const finalOutput = path.join(projectRoot, 'release');

function normalize(relativePath) {
    return relativePath.split(path.sep).join('/');
}

function shouldCopy(sourcePath) {
    const relativePath = path.relative(projectRoot, sourcePath);
    if (!relativePath) return true;

    const normalizedPath = normalize(relativePath);
    if (normalizedPath === '.git' || normalizedPath.startsWith('.git/')) return false;
    if (normalizedPath === 'dist' || normalizedPath.startsWith('dist/')) return false;
    if (normalizedPath === 'release' || normalizedPath.startsWith('release/')) return false;
    if (normalizedPath === 'server/database.sqlite') return false;
    if (normalizedPath === 'server/backups' || normalizedPath.startsWith('server/backups/')) return false;

    return true;
}

function run(command, args, cwd) {
    const result = spawnSync(command, args, {
        cwd,
        stdio: 'inherit',
        shell: false
    });

    if (result.error) {
        throw result.error;
    }

    if (typeof result.status === 'number' && result.status !== 0) {
        throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}`);
    }
}

console.log('Preparing clean Windows packaging workspace...');
fs.rmSync(stageRoot, { recursive: true, force: true });
fs.mkdirSync(stageRoot, { recursive: true });
fs.cpSync(projectRoot, stageRoot, {
    recursive: true,
    force: true,
    filter: shouldCopy
});

console.log(`Stage directory ready at ${stageRoot}`);
run(process.execPath, [path.join(stageRoot, 'node_modules', 'typescript', 'bin', 'tsc'), '-b'], stageRoot);
run(process.execPath, [path.join(stageRoot, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], stageRoot);
run(process.execPath, [path.join(stageRoot, 'node_modules', 'electron-builder', 'cli.js'), '--win', 'nsis', 'portable'], stageRoot);

if (!fs.existsSync(stageOutput)) {
    throw new Error(`Expected release output at ${stageOutput}`);
}

console.log('Copying packaged artifacts back to the project release folder...');
fs.rmSync(finalOutput, { recursive: true, force: true });
fs.mkdirSync(finalOutput, { recursive: true });
fs.cpSync(stageOutput, finalOutput, { recursive: true, force: true });

console.log(`Windows package ready in ${finalOutput}`);
