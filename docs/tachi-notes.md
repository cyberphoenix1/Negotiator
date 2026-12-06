# Tachi Signet Integration Notes

Confirmed directly from `@tachibtc/tachi-sdk-ts@0.3.0` (`README.md`, `dist/evm.d.ts`, `dist/types.d.ts`) and live RPC probes against `https://rpc-signet.tachibtc.com`.

## 1. Confirmed Network & RPC Details
- **Network**: `tachi-signet-1` (confirmed via `GET https://rpc-signet.tachibtc.com/tachi_status`, block height `2107997`, `validators: 1` via `GET /health`).
- **EVM Chain ID**: `1413695561` (`0x54434849`, `EVM_CHAIN_ID = 1413695561n` in `dist/evm.d.ts`).
- **RPC Base URL**: `https://rpc-signet.tachibtc.com`
- **WebSocket Indexer**: `wss://rpc-signet.tachibtc.com/tachi_ws`
- **Explorer**: `https://signet.tachibtcscan.com`
- **Faucet**: `https://faucet.tachibtc.com/signet` (requires GitHub/X sign-in)

## 2. Confirmed Daemon Protocol & EVM Methods
- All Tachi daemon routes are namespaced under `tachi_*` except `GET /health` and the Bitcoin JSON-RPC proxy at `POST /`. Standard Ethereum JSON-RPC (`eth_chainId`, `eth_getCode`, etc.) is **not** served on `POST /` (returns `"method not permitted"`).
- **Read calls**: `client.evmCall({ from, to, data, gas })` (`POST /tachi_evmCall`) returns `{ status, gas_used, return_data, logs, error }`.
- **Bytecode check**: `client.getEvmCode(address)` (`GET /tachi_evmCode`) returns `{ address, code }` (`"0x"` if empty).
- **Receipt check**: `client.getEvmReceipt(txHash)` (`GET /tachi_evmReceipt`) returns `{ status: 0 | 1, gas_used, contract_address, return_data, logs, error }`.
- **Nonce**: `client.getEvmNonce(pubKey)` (`GET /tachi_nonce`) returns the signing nonce (`nonce`, not `next_nonce`).
- **VTXO inputs**: `client.getAddressVtxos(addressOrPubKey)` (`GET /tachi_addressVtxos`) returns spendable VTXOs (`amount` in sats, `spent`, `locked`).

## 3. Confirmed Transaction Signing, Gas & Value Model
- **Signing**: EVM transactions (`TxDeploy` = type `8`, `TxCall` = type `9`) are built with `buildDeployTx` / `buildCallTx`, signed with **BIP-340 Schnorr** (`@noble/curves/secp256k1`: `schnorr.sign(sigHash, privateKey)` via `signEVMTx`), and broadcast via `client.sendEvmTx(signed)` (`POST /tachi_txBroadcastSync`).
- **Sender EVM Address**: `evmAddressFromPubKey(pubKey)` derives the `0x...` `msg.sender` address from the 32-byte x-only public key.
- **Gas Paid via VTXOs**: Gas is paid in signet sats from spent input VTXOs (`maxGasFeeSats(tx)`), with unused gas returned in a refund VTXO (`refundVtxoId(signed)`). `gasPrice` is in millisats per gas (`MIN_GAS_PRICE = 1n`, `GAS_PRICE_UNIT = 1000n`).
- **Hard Caps**:
  - `MAX_GAS_PER_EVM_CALL = 1_000_000n` (1M gas per transaction) — contracts must be compact and loop-free.
  - `MAX_EVM_INIT_CODE_SIZE = 49152` bytes (EIP-3860).
- **No Native BTC in Contracts**: Confirmed in SDK README: *"No native BTC in contracts yet. Every balance reads zero, and any call or deploy that sends value fails. Tokens like ERC-20 keep their balances in contract storage, so they work fine."* Therefore `MockUSD` (an ERC-20 test token) is used for escrow value.

## 4. Could Not Confirm Without Live Funded Keys (Pending Part 2)
- Exact confirmation latency on `tachi-signet-1` for `getEvmReceipt` polling after `sendEvmTx`, and explorer URL path format (`signet.tachibtcscan.com/tx/<hash>` vs `/address/<addr>`), which will be verified during Part 2 deployment & Part 4 live runs.
