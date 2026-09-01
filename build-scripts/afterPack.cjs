/**
 * Ad-hoc signs the macOS bundle when no real certificate is configured.
 *
 * Apple Silicon refuses to load a bundle whose signature does not validate, and
 * Gatekeeper reports that as "'Downloadi' is damaged and can't be opened" rather
 * than the usual unidentified-developer prompt. A packed-but-unsigned bundle is
 * exactly that case: the stock Electron binary carries a linker-signed ad-hoc
 * signature whose seal no longer matches once electron-builder has swapped in our
 * app, so the app is dead on arrival on any other Mac.
 *
 * electron-builder 24 can only sign with a real keychain identity (macPackager
 * `sign()` resolves a qualifier through findIdentity, with no ad-hoc path), so the
 * fallback has to happen here. An ad-hoc signature is not a substitute for a
 * Developer ID: the app still needs its quarantine flag cleared on the target Mac.
 * It only turns "damaged" into a bypassable Gatekeeper warning.
 *
 * Skipped entirely when a certificate is configured — electron-builder signs the
 * bundle itself immediately after this hook returns.
 */
const { execFileSync } = require('node:child_process')
const path = require('node:path')

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  if (process.env.CSC_LINK) return
  if (process.env.CSC_IDENTITY_AUTO_DISCOVERY !== 'false') return

  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  // --deep is discouraged for real distribution builds, but it is the only way to
  // re-seal the nested Electron frameworks in one pass, and an ad-hoc signature
  // carries no identity to get wrong.
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
  console.log(`  • ad-hoc signed ${path.basename(app)} — no certificate configured, Gatekeeper will still warn`)
}
