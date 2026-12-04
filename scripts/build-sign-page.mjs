// Build the WalletConnect signing page for the Agent #1740 hash fix.
// 1. Reads the verified payload (docs/hash-fix-payload.json) and the on-chain
//    module schema (docs/cis8004-module-schema.b64).
// 2. Verifies BOTH serializations byte-identical in Node against the payload
//    (build FAILS on any mismatch).
// 3. Bundles the SDK locally with esbuild -> sign/bundle.js (one self-hosted
//    file; the page loads NO module graph from any CDN).
// 4. Verifies the built bundle in Node (import + both serializations +
//    required exports) — build FAILS on any mismatch.
// 5. Injects constants into sign/index.html.template -> sign/index.html.
// The page itself does only a light consistency check at load time (no SDK);
// the SDK is lazy-loaded when Connect is first tapped.
// Usage: node scripts/build-sign-page.mjs   (run from repo root)
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const envelope = JSON.parse(readFileSync("docs/hash-fix-payload.json", "utf8"));
const payload = JSON.parse(envelope.result.content[0].text);
if (envelope.result.isError) throw new Error("payload file is an error envelope");
if (payload.network !== "testnet") throw new Error("payload is not testnet");

const parameterJson = payload.parameter_json;
const parameterHex = payload.parameter_hex;
const sender = payload.sender;
const energy = payload.suggested_energy;
const agentUri = parameterJson.agent_uri.Some[0];
const hashBytes = parameterJson.metadata_hash.Some[0];
if (!Array.isArray(hashBytes) || hashBytes.length !== 32) {
  throw new Error("metadata_hash is not 32 bytes");
}
const hashHex = hashBytes.map((b) => b.toString(16).padStart(2, "0")).join("");
// Cross-check: parameter_hex must end with the metadata hash.
if (!parameterHex.endsWith(hashHex)) {
  throw new Error("parameter_hex does not end with metadata_hash");
}
// Cross-check: token_id is the 8-byte little-endian u64 of 1740
// ("cc06000000000000"); the 0x08 prefix is added by serialization.
const tokenIdHex = parameterJson.token_id;
const tokenIdNum = Number(
  Buffer.from(tokenIdHex, "hex").readBigUInt64LE(0)
);
if (tokenIdNum !== 1740) throw new Error("token_id is not 1740: " + tokenIdNum);

const moduleSchemaB64 = readFileSync("docs/cis8004-module-schema.b64", "utf8").trim();
const paramSchemaB64 = readFileSync(
  "docs/cis8004-setAgentURI-param-schema.b64",
  "utf8"
).trim();

const hexOf = (serialized) =>
  Buffer.from(new Uint8Array(serialized.buffer)).toString("hex");

// ---- Step 2: build-time serialization verification (local web-sdk) ----
const sdk = await import("@concordium/web-sdk");
const moduleBuf = Buffer.from(moduleSchemaB64, "base64");
const paramBuf = Buffer.from(paramSchemaB64, "base64");
const s1 = sdk.serializeUpdateContractParameters(
  sdk.ContractName.fromString("CIS-8004"),
  sdk.EntrypointName.fromString("setAgentURI"),
  parameterJson,
  moduleBuf
);
const s2 = sdk.serializeTypeValue(parameterJson, paramBuf);
if (hexOf(s1) !== parameterHex || hexOf(s2) !== parameterHex) {
  throw new Error("build-time serialization mismatch with payload parameter_hex");
}
console.log("build-time serialization verified: both serializations byte-identical");

// ---- Step 3: bundle the SDK locally (one self-hosted file, no CDN) ----
await build({
  entryPoints: ["scripts/sign-bundle-entry.mjs"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2020",
  minify: true,
  outfile: "sign/bundle.js",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
});
console.log("sign/bundle.js written:", statSync("sign/bundle.js").size, "bytes");

// ---- Step 4: verify the built bundle in Node ----
const bundle = await import(pathToFileURL("sign/bundle.js").href);
const REQUIRED_EXPORTS = [
  "WalletConnectConnector",
  "createWalletConnectModalConfig",
  "CONCORDIUM_WALLET_CONNECT_PROJECT_ID",
  "TESTNET",
  "moduleSchemaFromBase64",
  "AccountTransactionType",
  "CcdAmount",
  "ContractAddress",
  "ContractName",
  "EntrypointName",
  "Energy",
  "ReceiveName",
  "serializeUpdateContractParameters",
  "serializeTypeValue",
];
for (const name of REQUIRED_EXPORTS) {
  if (typeof bundle[name] === "undefined") {
    throw new Error("bundle missing export: " + name);
  }
}
const b1 = bundle.serializeUpdateContractParameters(
  bundle.ContractName.fromString("CIS-8004"),
  bundle.EntrypointName.fromString("setAgentURI"),
  parameterJson,
  moduleBuf
);
const b2 = bundle.serializeTypeValue(parameterJson, paramBuf);
if (hexOf(b1) !== parameterHex || hexOf(b2) !== parameterHex) {
  throw new Error("bundle serialization mismatch with payload parameter_hex");
}
console.log("bundle verified: all exports present, both serializations byte-identical");

// ---- Step 5: inject the template ----
let html = readFileSync("sign/index.html.template", "utf8");
const replacements = {
  __EXPECTED_SENDER__: sender,
  __EXPECTED_HEX__: parameterHex,
  __PARAMETER_JSON__: JSON.stringify(parameterJson),
  __MODULE_SCHEMA_B64__: moduleSchemaB64,
  __AGENT_URI__: agentUri,
  __METADATA_HASH_HEX__: hashHex,
  __ENERGY__: String(energy),
};
for (const [token, value] of Object.entries(replacements)) {
  if (!html.includes(token)) throw new Error("template missing token: " + token);
  html = html.split(token).join(value);
}
if (/__[A-Z_]+__/.test(html)) {
  throw new Error("unreplaced placeholder remains in output");
}
// Sanity: the injected constants must be present verbatim.
for (const needle of [sender, parameterHex, hashHex, agentUri]) {
  if (!html.includes(needle)) throw new Error("output missing: " + needle.slice(0, 20));
}
// Sanity: the injected PARAMETER_JSON parses back to the payload object.
const injected = html.match(/const PARAMETER_JSON = (\{.*?\});/s);
if (!injected) throw new Error("could not find injected PARAMETER_JSON");
if (JSON.stringify(JSON.parse(injected[1])) !== JSON.stringify(parameterJson)) {
  throw new Error("injected PARAMETER_JSON differs from payload");
}
// Sanity: no CDN references anywhere in the final page.
if (/esm\.sh|jsdelivr|unpkg|cdn\.jsdelivr/i.test(html)) {
  throw new Error("output still references a CDN");
}
if (/importmap/i.test(html)) {
  throw new Error("output still contains an importmap");
}

writeFileSync("sign/index.html", html);
console.log("sign/index.html written:", html.length, "bytes");
console.log("  sender:", sender);
console.log("  agent_uri:", agentUri);
console.log("  metadata_hash:", hashHex);
console.log("  parameter_hex:", parameterHex.slice(0, 24) + "…" + parameterHex.slice(-16));
console.log("  energy:", energy, "| token_id:", tokenIdNum);
