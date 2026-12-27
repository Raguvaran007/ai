import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const requireGoogleServices = process.argv.includes('--require-google-services');
const getHexFlag = (flag) => {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1]
    ? process.argv[idx + 1].replace(/[^a-fA-F0-9]/g, '').toLowerCase()
    : '';
};
const apkSha1Arg = getHexFlag('--apk-sha1');
const apkSha256Arg = getHexFlag('--apk-sha256');
const keystoreSha1Arg = getHexFlag('--keystore-sha1');
const keystoreSha256Arg = getHexFlag('--keystore-sha256');

const errors = [];
const warnings = [];

function readText(relPath) {
  const full = path.join(root, relPath);
  if (!fs.existsSync(full)) {
    errors.push(`Missing required file: ${relPath}`);
    return null;
  }
  return fs.readFileSync(full, 'utf8');
}

function readJson(relPath) {
  const text = readText(relPath);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (err) {
    errors.push(`Invalid JSON in ${relPath}: ${err.message}`);
    return null;
  }
}

function assert(cond, msg) {
  if (!cond) errors.push(msg);
}

// 1. Capacitor configuration
const capCfg = readJson('capacitor.config.json');
const expectedAppId = 'com.vektor.ai';
if (capCfg) {
  assert(capCfg.appId === expectedAppId, `capacitor.config.json appId must be "${expectedAppId}" (got "${capCfg.appId}")`);
  assert(capCfg.webDir === 'dist', `capacitor.config.json webDir must be "dist" (got "${capCfg.webDir}")`);
  assert(capCfg.server?.androidScheme === 'https', 'capacitor.config.json server.androidScheme must be "https"');
  assert(capCfg.server?.cleartext === false, 'capacitor.config.json server.cleartext must be false');
  assert(capCfg.android?.allowMixedContent === false, 'capacitor.config.json android.allowMixedContent must be false');
  const fbAuthPlugin = capCfg.plugins?.FirebaseAuthentication;
  assert(fbAuthPlugin?.skipNativeAuth === true, 'capacitor.config.json plugins.FirebaseAuthentication.skipNativeAuth must be true');
  assert(
    Array.isArray(fbAuthPlugin?.providers) && fbAuthPlugin.providers.includes('google.com'),
    'capacitor.config.json plugins.FirebaseAuthentication.providers must include "google.com"'
  );
}

// 2. Public Firebase client config
const fbCfg = readJson('firebase-applet-config.json');
if (fbCfg) {
  for (const key of ['projectId', 'authDomain', 'apiKey', 'appId', 'oAuthClientId']) {
    assert(typeof fbCfg[key] === 'string' && fbCfg[key].trim().length > 0, `firebase-applet-config.json missing non-empty "${key}"`);
  }
}

// 3. Android strings.xml
const stringsXml = readText('android/app/src/main/res/values/strings.xml');
if (stringsXml) {
  assert(
    stringsXml.includes(`<string name="package_name">${expectedAppId}</string>`),
    `android/app/src/main/res/values/strings.xml package_name must be "${expectedAppId}"`
  );
  assert(
    stringsXml.includes(`<string name="custom_url_scheme">${expectedAppId}</string>`),
    `android/app/src/main/res/values/strings.xml custom_url_scheme must be "${expectedAppId}"`
  );
}

// 4. AndroidManifest.xml hardening
const manifest = readText('android/app/src/main/AndroidManifest.xml');
if (manifest) {
  assert(manifest.includes('android:usesCleartextTraffic="false"'), 'AndroidManifest.xml must keep usesCleartextTraffic="false"');
  assert(manifest.includes('android:allowBackup="false"'), 'AndroidManifest.xml must keep allowBackup="false"');
  assert(manifest.includes('android:scheme="@string/custom_url_scheme"'), 'AndroidManifest.xml missing custom_url_scheme deep link');
}

// 5. Gradle versions & variables
const varsGradle = readText('android/variables.gradle');
if (varsGradle) {
  assert(/compileSdkVersion\s*=\s*35\b/.test(varsGradle), 'android/variables.gradle compileSdkVersion must be 35');
  assert(/targetSdkVersion\s*=\s*35\b/.test(varsGradle), 'android/variables.gradle targetSdkVersion must be 35');
  const minMatch = varsGradle.match(/minSdkVersion\s*=\s*(\d+)/);
  assert(minMatch && Number(minMatch[1]) >= 23, 'android/variables.gradle minSdkVersion must be >= 23');
  assert(/rgcfaIncludeGoogle\s*=\s*true\b/.test(varsGradle), 'android/variables.gradle must set rgcfaIncludeGoogle = true');
}

const rootGradle = readText('android/build.gradle');
if (rootGradle) {
  assert(
    rootGradle.includes("com.android.tools.build:gradle:8.7.2"),
    'android/build.gradle must pin com.android.tools.build:gradle:8.7.2'
  );
  assert(
    rootGradle.includes("com.google.gms:google-services:4.4.2"),
    'android/build.gradle must include com.google.gms:google-services:4.4.2'
  );
}

const wrapperProps = readText('android/gradle/wrapper/gradle-wrapper.properties');
if (wrapperProps) {
  assert(wrapperProps.includes('gradle-8.11.1-all.zip'), 'gradle-wrapper.properties must pin gradle-8.11.1-all.zip');
}

const appGradle = readText('android/app/build.gradle');
if (appGradle) {
  assert(appGradle.includes('JavaVersion.VERSION_21'), 'android/app/build.gradle must target JavaVersion.VERSION_21');
  assert(!/^\s*import\s+groovy\.json\.JsonSlurper/m.test(appGradle), 'android/app/build.gradle must not have a late import of JsonSlurper');
  assert(appGradle.includes("apply plugin: 'com.google.gms.google-services'"), 'android/app/build.gradle must apply com.google.gms.google-services when google-services.json exists');
  assert(
    appGradle.includes('signingConfigs.persistent') &&
      /debug\s*\{[\s\S]*?signingConfig\s+signingConfigs\.persistent/.test(appGradle) &&
      /release\s*\{[\s\S]*?signingConfig\s+signingConfigs\.persistent/.test(appGradle),
    'android/app/build.gradle must apply signingConfigs.persistent to both release and debug builds when keystore env vars are present'
  );
}

// 6. Capacitor generated plugin links
const capBuildGradle = readText('android/app/capacitor.build.gradle');
if (capBuildGradle) {
  assert(
    capBuildGradle.includes(':capacitor-firebase-authentication'),
    'android/app/capacitor.build.gradle is missing :capacitor-firebase-authentication (run npx cap sync android)'
  );
}

const capSettingsGradle = readText('android/capacitor.settings.gradle');
if (capSettingsGradle) {
  assert(
    capSettingsGradle.includes(':capacitor-firebase-authentication'),
    'android/capacitor.settings.gradle is missing :capacitor-firebase-authentication (run npx cap sync android)'
  );
}

// 7. package.json & package-lock.json strict synchronization
const pkg = readJson('package.json');
const lock = readJson('package-lock.json');
if (pkg && lock) {
  const lockRoot = lock.packages?.[''];
  assert(Boolean(lockRoot), 'package-lock.json missing root packages[""] entry');
  if (lockRoot) {
    for (const section of ['dependencies', 'devDependencies']) {
      const deps = pkg[section] || {};
      const lockDeps = lockRoot[section] || {};
      for (const [name, spec] of Object.entries(deps)) {
        if (!(name in lockDeps)) {
          errors.push(`package-lock.json missing ${section}."${name}" (expected "${spec}")`);
        } else if (lockDeps[name] !== spec) {
          errors.push(`package-lock.json mismatch for ${section}."${name}": lock="${lockDeps[name]}" package.json="${spec}"`);
        }
      }
    }
  }

  // Verify package-lock.json has resolved/integrity metadata and cross-platform optional bindings
  // (prevents npm 11 strict `npm ci` EUSAGE failures on Node 24 runners)
  const lockPkgs = lock.packages || {};
  let missingIntegrityCount = 0;
  for (const [pkgPath, entry] of Object.entries(lockPkgs)) {
    if (!pkgPath || !entry || entry.link || entry.inBundle) continue;
    if (!entry.resolved || !entry.integrity) {
      missingIntegrityCount += 1;
    }
  }
  assert(
    missingIntegrityCount === 0,
    `package-lock.json has ${missingIntegrityCount} non-bundled package(s) missing resolved/integrity metadata (regenerate lockfile with npm@11)`
  );
  for (const requiredOptionalPrefix of [
    'node_modules/@tailwindcss/oxide-linux-x64-gnu',
    'node_modules/@tailwindcss/oxide-darwin-arm64',
    'node_modules/lightningcss-linux-x64-gnu',
    'node_modules/@rolldown/binding-linux-x64-gnu',
  ]) {
    assert(
      Boolean(lockPkgs[requiredOptionalPrefix]),
      `package-lock.json missing cross-platform optional binding "${requiredOptionalPrefix}" (breaks npm 11 strict ci)`
    );
  }

  // Verify firebase version matches @capacitor-firebase/authentication peer requirement
  const capFbAuthPkgPath = path.join(root, 'node_modules/@capacitor-firebase/authentication/package.json');
  if (fs.existsSync(capFbAuthPkgPath)) {
    const capFbAuthPkg = JSON.parse(fs.readFileSync(capFbAuthPkgPath, 'utf8'));
    const peerRange = capFbAuthPkg.peerDependencies?.firebase;
    const fbSpec = pkg.dependencies?.firebase || '';
    const fbClean = fbSpec.replace(/^[^0-9]*/, '');
    if (peerRange === '^11.2.0') {
      const [maj, min] = fbClean.split('.').map(Number);
      assert(
        maj === 11 && min >= 2,
        `firebase version "${fbSpec}" does not satisfy @capacitor-firebase/authentication peerDependencies.firebase ("${peerRange}")`
      );
    }
  }
}

// 8. Secret leak guard on Android & CI files
const secretPatterns = [
  /GEMINI_API_KEY\s*[:=]\s*["']?[A-Za-z0-9_-]{12,}/,
  /OPENAI_API_KEY\s*[:=]\s*["']?sk-[A-Za-z0-9_-]+/,
  /HF_TOKEN\s*[:=]\s*["']?hf_[A-Za-z0-9_-]+/,
  /CLOUDFLARE_API_TOKEN\s*[:=]\s*["']?[A-Za-z0-9_-]{20,}/,
  /BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY/,
  /DATABASE_URL\s*[:=]\s*["']?postgres/i,
];
for (const file of [
  'capacitor.config.json',
  'android/app/build.gradle',
  'android/app/src/main/res/values/strings.xml',
  '.github/workflows/android-apk.yml',
]) {
  const text = readText(file);
  if (!text) continue;
  for (const re of secretPatterns) {
    assert(!re.test(text), `Potential secret pattern (${re}) found in ${file}`);
  }
}

// 8b. GitHub Actions Node 24 & deprecation guard
const workflowText = readText('.github/workflows/android-apk.yml');
if (workflowText) {
  assert(
    !/actions\/(checkout|setup-node|setup-java|cache|upload-artifact)@v[1-4]\b/.test(workflowText),
    '.github/workflows/android-apk.yml references deprecated Node 20 GitHub Actions (v1-v4)'
  );
  assert(
    !/actions\/upload-artifact@v5\b/.test(workflowText),
    '.github/workflows/android-apk.yml must use actions/upload-artifact@v6 or newer for native Node 24 runtime'
  );
  assert(
    !/android-actions\/setup-android@v[1-3]\b/.test(workflowText),
    '.github/workflows/android-apk.yml must not use deprecated Node 20 android-actions/setup-android@v3'
  );
  assert(
    !/softprops\/action-gh-release@v[1-2]\b/.test(workflowText),
    '.github/workflows/android-apk.yml must use softprops/action-gh-release@v3 or newer for native Node 24 runtime'
  );
  assert(
    !/ACTIONS_ALLOW_USE_UNSECURE_NODE_VERSION|FORCE_JAVASCRIPT_ACTIONS_TO_NODE24/.test(workflowText),
    '.github/workflows/android-apk.yml must not suppress Node 20 deprecation warnings via env flags'
  );
  assert(
    workflowText.includes('--apk-sha1') &&
      workflowText.includes('--apk-sha256') &&
      workflowText.includes('--keystore-sha1') &&
      workflowText.includes('--keystore-sha256') &&
      workflowText.includes('ANDROID_KEYSTORE_BASE64') &&
      workflowText.includes('ANDROID_KEYSTORE_PASSWORD') &&
      workflowText.includes('KEY_ALIAS') &&
      workflowText.includes('KEY_PASSWORD') &&
      workflowText.includes('GOOGLE_SERVICES_JSON_BASE64'),
    '.github/workflows/android-apk.yml must verify all 5 required secrets and cross-check APK SHA-1/SHA-256 against keystore and google-services.json'
  );
  assert(
    !/ephemeral-debug/.test(workflowText),
    '.github/workflows/android-apk.yml must not publish ephemeral-debug signed APKs'
  );
}

// 9. Optional google-services.json validation
const gServicesPath = path.join(root, 'android/app/google-services.json');
if (fs.existsSync(gServicesPath)) {
  const gs = readJson('android/app/google-services.json');
  if (gs && fbCfg) {
    assert(
      gs.project_info?.project_id === fbCfg.projectId,
      `google-services.json project_id ("${gs.project_info?.project_id}") must match firebase-applet-config.json ("${fbCfg.projectId}")`
    );
    const clients = Array.isArray(gs.client) ? gs.client : [];
    const matchingClient = clients.find(
      (c) => c?.client_info?.android_client_info?.package_name === expectedAppId
    );
    assert(
      Boolean(matchingClient),
      `google-services.json does not contain an Android client for package "${expectedAppId}"`
    );
    if (matchingClient) {
      const oauthClients = Array.isArray(matchingClient.oauth_client) ? matchingClient.oauth_client : [];
      const webClients = oauthClients.filter((o) => o?.client_type === 3 && typeof o.client_id === 'string');
      if (webClients.length === 0) {
        const msg =
          'google-services.json has no OAuth web client (client_type 3). Enable Google Sign-In in Firebase Console and re-download.';
        if (requireGoogleServices) errors.push(msg);
        else warnings.push(msg);
      } else if (fbCfg.oAuthClientId && !webClients.some((o) => o.client_id === fbCfg.oAuthClientId)) {
        const msg =
          `google-services.json web OAuth client_id does not match firebase-applet-config.json oAuthClientId ("${fbCfg.oAuthClientId}").`;
        if (requireGoogleServices) errors.push(msg);
        else warnings.push(msg);
      }
      const androidOauthClients = oauthClients.filter((o) => o?.client_type === 1);
      if (androidOauthClients.length === 0) {
        const msg =
          'google-services.json has no Android OAuth client (client_type 1). Register your persistent APK SHA-1 and SHA-256 fingerprints in Firebase Console and re-download.';
        if (requireGoogleServices || apkSha1Arg) errors.push(msg);
        else warnings.push(msg);
      } else if (apkSha1Arg) {
        const registeredHashes = androidOauthClients
          .map((o) => String(o?.android_info?.certificate_hash || '').replace(/[^a-fA-F0-9]/g, '').toLowerCase())
          .filter(Boolean);
        assert(
          registeredHashes.includes(apkSha1Arg),
          `APK signing SHA-1 (${apkSha1Arg.toUpperCase()}) is NOT registered in google-services.json Android OAuth clients (${registeredHashes.map((h) => h.toUpperCase()).join(', ') || 'none'}). Add it in Firebase Console (${fbCfg.projectId}) and update GOOGLE_SERVICES_JSON_BASE64.`
        );
      }
    }
    if (apkSha1Arg && keystoreSha1Arg) {
      assert(
        apkSha1Arg === keystoreSha1Arg,
        `Final APK SHA-1 (${apkSha1Arg.toUpperCase()}) does not match persistent keystore SHA-1 (${keystoreSha1Arg.toUpperCase()}).`
      );
    }
    if (apkSha256Arg && keystoreSha256Arg) {
      assert(
        apkSha256Arg === keystoreSha256Arg,
        `Final APK SHA-256 (${apkSha256Arg.toUpperCase()}) does not match persistent keystore SHA-256 (${keystoreSha256Arg.toUpperCase()}).`
      );
    }
  }
} else {
  const msg =
    'android/app/google-services.json is not present. Download it from Firebase Console (package com.vektor.ai with SHA-1 & SHA-256 fingerprints) or provide GOOGLE_SERVICES_JSON_BASE64 in GitHub Secrets for production native Google Sign-In.';
  if (requireGoogleServices) {
    errors.push(msg);
  } else {
    warnings.push(msg);
  }
}

for (const w of warnings) {
  console.warn(`WARN: ${w}`);
}

if (errors.length > 0) {
  console.error('Android configuration validation FAILED:');
  for (const e of errors) {
    console.error(`  - ${e}`);
  }
  process.exit(1);
}

console.log(
  `Android configuration validation PASSED (${warnings.length} warning${warnings.length === 1 ? '' : 's'}).`
);
