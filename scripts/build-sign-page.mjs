// Build the WalletConnect signing page for the Agent #1740 hash fix.
// Reads the verified payload (docs/hash-fix-payload.json) and the on-chain
// module schema (docs/cis8004-module-schema.b64), injects them into
// sign/index.html.template, and writes sign/index.html.
// The page itself re-verifies the parameter hex byte-for-byte at load time.
// Usage: node scripts/build-sign-page.mjs
import { readFileSync, writeFileSync } from "node:fs";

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

let html = readFileSync("sign/index.html.template", "utf8");
const replacements = {
  __EXPECTED_SENDER__: sender,
  __EXPECTED_HEX__: parameterHex,
  __PARAMETER_JSON__: JSON.stringify(parameterJson),
  __MODULE_SCHEMA_B64__: moduleSchemaB64,
  __PARAM_SCHEMA_B64__: paramSchemaB64,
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

writeFileSync("sign/index.html", html);
console.log("sign/index.html written:", html.length, "bytes");
console.log("  sender:", sender);
console.log("  agent_uri:", agentUri);
console.log("  metadata_hash:", hashHex);
console.log("  parameter_hex:", parameterHex.slice(0, 24) + "…" + parameterHex.slice(-16));
console.log("  energy:", energy, "| token_id:", tokenIdNum);
