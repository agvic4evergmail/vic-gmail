const { execFileSync } = require('child_process');
const path = require('path');

/**
 * Re-sign macOS .app bundle with a valid ad-hoc signature (-)
 * Required on Apple Silicon (M1/M2/M3/M4) so macOS does not reject the app
 * with "is damaged and can't be opened" when built without a paid Developer ID cert.
 */
exports.default = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') {
    return;
  }

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(context.appOutDir, `${appName}.app`);

  console.log(`[afterSign] Applying clean ad-hoc signature to ${appPath}...`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], {
    stdio: 'inherit'
  });
  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], {
    stdio: 'inherit'
  });
  console.log('[afterSign] Ad-hoc signature verified OK!');
};
