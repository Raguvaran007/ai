import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

function read(relPath) {
  return fs.readFileSync(relPath, 'utf8');
}

test('validate-android-config.mjs passes cleanly on repository configuration', () => {
  const out = execFileSync('node', ['scripts/validate-android-config.mjs'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.match(out, /Android configuration validation PASSED/);
});

test('package.json pins exact Capacitor 7 versions and Firebase 11.x compatible with @capacitor-firebase/authentication', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  const authPluginPkg = JSON.parse(
    read('node_modules/@capacitor-firebase/authentication/package.json')
  );

  assert.equal(authPluginPkg.peerDependencies.firebase, '^11.2.0');
  assert.match(pkg.dependencies.firebase, /^11\.([2-9]|\d{2,})\.\d+$/);
  assert.equal(
    pkg.dependencies['@capacitor-firebase/authentication'],
    lock.packages[''].dependencies['@capacitor-firebase/authentication']
  );
  assert.equal(
    pkg.dependencies.firebase,
    lock.packages[''].dependencies.firebase
  );
  assert.match(pkg.dependencies['@capacitor/core'], /^7\.\d+\.\d+$/);
  assert.match(pkg.dependencies['@capacitor/android'], /^7\.\d+\.\d+$/);

  let missingMeta = 0;
  for (const [p, entry] of Object.entries(lock.packages || {})) {
    if (!p || !entry || entry.link || entry.inBundle) continue;
    if (!entry.resolved || !entry.integrity) missingMeta += 1;
  }
  assert.equal(missingMeta, 0, `Expected 0 non-bundled lockfile entries missing resolved/integrity, got ${missingMeta}`);
  assert.ok(lock.packages['node_modules/@tailwindcss/oxide-darwin-arm64']);
  assert.ok(lock.packages['node_modules/lightningcss-linux-x64-gnu']);
  assert.ok(lock.packages['node_modules/@rolldown/binding-linux-x64-gnu']);
});

test('src/lib/firebase.ts uses native Google Sign-In on Android and preserves Web/PWA auth', () => {
  const src = read('src/lib/firebase.ts');

  assert.match(src, /FirebaseAuthentication\.signInWithGoogle\(\{\s*useCredentialManager:\s*true/);
  assert.match(src, /useCredentialManager:\s*false/);
  assert.match(src, /signInWithCredential\(auth,\s*firebaseCred\)/);
  assert.match(src, /FirebaseAuthentication\.signOut\(\)/);
  assert.match(src, /googleSignInInFlight/);
  assert.match(src, /signInWithPopup\(auth,\s*googleAuthProvider\)/);
  assert.match(src, /signInWithRedirect\(auth,\s*googleAuthProvider\)/);
  // Regression check: must never reopen the blank /auth/mobile browser flow
  assert.doesNotMatch(src, /Browser\.open\([^)]*\/auth\/mobile/);
});

test('mapAuthError maps native cancellation, SHA-1/DEVELOPER_ERROR, missing credentials, and network errors', () => {
  const src = read('src/lib/firebase.ts');

  assert.match(src, /case 'auth\/network-request-failed':/);
  assert.match(src, /case 'auth\/session-expired':/);
  assert.match(src, /code = 'auth\/native-cancelled'/);
  assert.match(src, /code = 'auth\/android-config-error'/);
  assert.match(src, /DEVELOPER_ERROR/);
  assert.match(src, /code = 'auth\/no-native-credential'/);
  assert.match(src, /code = 'auth\/missing-google-services'/);
  assert.match(src, /28444/);
  assert.match(src, /context === 'google'/);
});

test('AuthView offers Retry Google Sign-In recovery on native Android errors', () => {
  const src = read('src/components/AuthView.tsx');
  assert.match(src, /Retry Google Sign-In/);
});

test('.github/workflows/android-apk.yml runs Node 24-native actions, strict npm ci, validation, tests, and gates release publishing', () => {
  const yml = read('.github/workflows/android-apk.yml');

  // Strict dependency installation
  assert.doesNotMatch(yml, /--legacy-peer-deps/);
  assert.doesNotMatch(yml, /npm\s+ci[^\n]*--force/);
  assert.match(yml, /^\s*run:\s*npm ci\s*$/m);

  // Runtime & toolchain pins
  assert.match(yml, /node-version:\s*'24'/);
  assert.match(yml, /java-version:\s*'21'/);
  assert.match(yml, /ANDROID_COMPILE_SDK:\s*'35'/);
  assert.match(yml, /platforms;android-\$\{ANDROID_COMPILE_SDK\}/);

  // Node 24-native actions (no deprecated Node 20 actions or warning suppression)
  assert.match(yml, /actions\/checkout@v([5-9]|\d{2,})/);
  assert.match(yml, /actions\/setup-node@v([5-9]|\d{2,})/);
  assert.match(yml, /actions\/setup-java@v([5-9]|\d{2,})/);
  assert.match(yml, /actions\/cache@v([5-9]|\d{2,})/);
  assert.match(yml, /actions\/upload-artifact@v([6-9]|\d{2,})/);
  assert.match(yml, /softprops\/action-gh-release@v([3-9]|\d{2,})/);
  assert.doesNotMatch(yml, /actions\/(checkout|setup-node|setup-java|cache|upload-artifact)@v[1-4]\b/);
  assert.doesNotMatch(yml, /actions\/upload-artifact@v5\b/);
  assert.doesNotMatch(yml, /android-actions\/setup-android@v[1-3]\b/);
  assert.doesNotMatch(yml, /softprops\/action-gh-release@v[1-2]\b/);
  assert.doesNotMatch(yml, /ACTIONS_ALLOW_USE_UNSECURE_NODE_VERSION/);
  assert.doesNotMatch(yml, /FORCE_JAVASCRIPT_ACTIONS_TO_NODE24/);

  // Required gates & fail-closed release safety (no ephemeral signing on published builds)
  assert.match(yml, /npm run validate:android/);
  assert.match(yml, /npm run test:auth/);
  assert.match(yml, /npm run lint/);
  assert.match(yml, /npm run build/);
  assert.match(yml, /npx cap sync android/);
  assert.match(yml, /\.\/gradlew assembleRelease bundleRelease/);
  assert.match(yml, /ANDROID_KEYSTORE_BASE64/);
  assert.match(yml, /ANDROID_KEYSTORE_PASSWORD/);
  assert.match(yml, /KEY_ALIAS/);
  assert.match(yml, /KEY_PASSWORD/);
  assert.match(yml, /GOOGLE_SERVICES_JSON_BASE64/);
  assert.doesNotMatch(yml, /ephemeral-debug/);
  assert.match(yml, /--require-google-services/);
  assert.match(yml, /--apk-sha1/);
  assert.match(yml, /--apk-sha256/);
  assert.match(yml, /--keystore-sha1/);
  assert.match(yml, /--keystore-sha256/);
  assert.match(yml, /apksigner/);
  assert.match(yml, /if:\s*success\(\) &&/);
  assert.match(yml, /make_latest:\s*'true'/);
});

test('android/app/build.gradle applies persistent keystore to both release and debug when configured', () => {
  const gradle = read('android/app/build.gradle');
  assert.match(gradle, /signingConfigs\s*\{\s*persistent/);
  assert.match(gradle, /release\s*\{[\s\S]*?signingConfig\s+signingConfigs\.persistent/);
  assert.match(gradle, /debug\s*\{[\s\S]*?signingConfig\s+signingConfigs\.persistent/);
  assert.match(gradle, /google-services\.json project_id/);
});

test('server.ts allows Capacitor https://localhost origin without wildcard CORS', () => {
  const src = read('server.ts');
  assert.match(src, /'https:\/\/localhost'/);
  assert.doesNotMatch(src, /Access-Control-Allow-Origin['"]?\s*,\s*['"]\*['"]/);
  assert.match(src, /\/api\/distribution/);
  assert.match(src, /\/api\/download\/android/);
});
