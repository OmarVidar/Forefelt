const fs = require('node:fs');
const path = require('node:path');

// Expo Router 57 imports query-string 7 as a namespace. The patched 9.x
// release exports the same parse/stringify API through its default export.
// Adapt those four imports until an SDK upgrade makes this unnecessary.
const routerRoot = path.dirname(require.resolve('expo-router/package.json'));
const router = require(path.join(routerRoot, 'package.json'));
if (router.version !== '57.0.32') {
  throw new Error('Review the query-string compatibility patch for the installed Expo Router version.');
}

const files = [
  'build/fork/getPathFromState.js',
  'build/fork/getPathFromState-forks.js',
  'build/react-navigation/core/getPathFromState.js',
  'build/react-navigation/core/getStateFromPath.js',
];
const original = 'const queryString = __importStar(require("query-string"));';
const replacement = 'const queryString = require("query-string").default;';

for (const relativePath of files) {
  const file = path.join(routerRoot, relativePath);
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes(replacement)) continue;
  if (!source.includes(original)) {
    throw new Error(`Expo Router query-string import changed: ${relativePath}`);
  }
  fs.writeFileSync(file, source.replace(original, replacement));
}
