'use strict';
/**
 * license.js - a paid app's licence for one car, tied to its VIN (Cluster Themes Pro, Dec 7 2026).
 *
 * A licence is an ECDSA P-256 / SHA-256 signature over "<product>:<VIN>", made with the seller's private key (kept
 * off the repo: tools/make_license.js, or the private repo's "Issue a license" workflow). The app's licenses.js
 * maps key(product, VIN) - a hash, so the file doesn't list VINs - to that signature (base64 DER), and its app.json
 * config.license.publicKey holds the public key that checks it. Node 8 (the car's 8.16.2) has ECDSA but not Ed25519.
 *
 *   const license = require('./license');
 *   license.check({ product, publicKey }, vin, table)   -> true when the table holds a good signature for this VIN
 *   license.key(product, vin)                           -> the table key for a VIN
 *   license.sign(product, vin, privateKeyPem)           -> the signature (base64), for the tools
 */
const crypto = require('crypto');

const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;

function clean(vin) { return String(vin || '').trim().toUpperCase(); }
function message(product, vin) { return String(product) + ':' + clean(vin); }

/** The licences table key for a VIN: the first 24 hex digits of SHA-256("<product>:<VIN>"). */
function key(product, vin) {
    return crypto.createHash('sha256').update(message(product, vin)).digest('hex').slice(0, 24);
}

/** Whether `table` (key -> base64 signature) licenses this VIN for cfg.product, checked with cfg.publicKey (PEM). */
function check(cfg, vin, table) {
    try {
        if (!cfg || !cfg.product || !cfg.publicKey || !VIN.test(clean(vin)) || !table) return false;
        const sig = table[key(cfg.product, vin)];
        if (typeof sig !== 'string' || !sig) return false;
        const v = crypto.createVerify('SHA256');
        v.update(message(cfg.product, vin));
        return v.verify(cfg.publicKey, Buffer.from(sig, 'base64'));
    } catch (e) {
        return false;
    }
}

/** A licence signature for a VIN (the seller's tools; never on the car). */
function sign(product, vin, privateKeyPem) {
    if (!VIN.test(clean(vin))) throw new Error('not a VIN: ' + vin);
    const s = crypto.createSign('SHA256');
    s.update(message(product, vin));
    return s.sign(privateKeyPem).toString('base64');
}

module.exports = { check, key, sign, clean, VIN };
