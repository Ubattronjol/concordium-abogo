// Entry point for the locally bundled signing-page SDK (sign/bundle.js).
// Re-exports everything the signing page needs from
// @concordium/wallet-connectors and @concordium/web-sdk, so the page can
// lazy-load ONE self-hosted file instead of a CDN module graph.
// Built by scripts/build-sign-page.mjs with esbuild. Do not edit by hand.
export {
  WalletConnectConnector,
  createWalletConnectModalConfig,
  CONCORDIUM_WALLET_CONNECT_PROJECT_ID,
  TESTNET,
  moduleSchemaFromBase64,
} from "@concordium/wallet-connectors";
export {
  AccountTransactionType,
  CcdAmount,
  ContractAddress,
  ContractName,
  EntrypointName,
  Energy,
  ReceiveName,
  serializeUpdateContractParameters,
  serializeTypeValue,
} from "@concordium/web-sdk";
