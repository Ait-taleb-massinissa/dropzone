/**
 * DropZone license code generator (Ed25519).
 *
 * Usage:
 *   node scripts/generate-code.js                  # lifetime code
 *   node scripts/generate-code.js 30               # 30-day code
 *   node scripts/generate-code.js 30 --key <b64>   # with custom secret key
 *   node scripts/generate-code.js --gen-key        # generate a new keypair
 *
 * The private key must be provided via --key, env DZ_PRIVATE_KEY, or
 * falls back to the dev key below.
 */
const path = require('path');
const crypto = require('crypto');
const nacl = require('tweetnacl');
const { generateCode } = require(path.join(__dirname, '..', 'license'));

// Dev private key (base64). For real distribution, generate a fresh keypair
// and keep the private key secret. The matching public key must be embedded
// in license.js.
const DEV_PRIVATE_KEY = 'U/CYUH7bHesxpbc7HRld3mr7HakqdK2gFQ9oyrRpSOAvNiW4QXGmi5RQXjBYO9N3mlPbivsP2kPxqXaIeMKQqQ==';

function parseArgs() {
  const args = process.argv.slice(2);
  const result = { days: undefined, key: null, genKey: false };

  for (let i = 0; i < args.length; i++) {
    if (/^\d+$/.test(args[i])) {
      result.days = parseInt(args[i], 10);
    } else if (args[i] === '--key' && args[i + 1]) {
      result.key = args[i + 1];
      i++;
    } else if (args[i] === '--gen-key') {
      result.genKey = true;
    }
  }
  return result;
}

function main() {
  const { days, key, genKey } = parseArgs();

  if (genKey) {
    const kp = nacl.sign.keyPair();
    console.log('Public key (base64):', Buffer.from(kp.publicKey).toString('base64'));
    console.log('Secret key (base64):', Buffer.from(kp.secretKey).toString('base64'));
    console.log('\nPaste the PUBLIC key into license.js as PUBLIC_KEY_B64.');
    console.log('Use --key <secret> when generating codes.');
    return;
  }

  const privateKey = key || process.env.DZ_PRIVATE_KEY || DEV_PRIVATE_KEY;

  let expiresAt = 0;
  if (days !== undefined && days > 0) {
    expiresAt = Math.floor(Date.now() / 1000) + days * 86400;
  }

  const code = generateCode(expiresAt, privateKey);
  console.log(code);

  // Verify & display result
  const { verifyCode } = require(path.join(__dirname, '..', 'license'));
  const r = verifyCode(code);
  if (r.valid) {
    console.log(r.type === 'lifetime' ? 'Valid: Lifetime (never expires)' : `Valid until: ${new Date(r.expiresAt * 1000).toISOString().replace('T', ' ').slice(0, 19)} (${days || '?'} days)`);
  } else {
    console.log('Verification failed:', r.reason);
  }
}

main();
