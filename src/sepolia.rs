//! Check a wrapped batch against the deployment and against canonical receipt logs.

use airzk_core::{
    attestation,
    ethereum::{self, Endpoint, SponsoredOperation},
    settlement::WrappedBatch,
};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};

pub const CHAIN: &str = "0xaa36a7";
pub const ENTRY_POINT: &str = "0x0000000071727de22e5e9d8baf0edac6f37da032";

fn same(value: &Value, expected: &str) -> bool {
    value
        .as_str()
        .is_some_and(|value| value.eq_ignore_ascii_case(expected))
}

fn hex(data: &[u8]) -> String {
    use std::fmt::Write as _;
    data.iter().fold("0x".to_owned(), |mut encoded, byte| {
        write!(encoded, "{byte:02x}").unwrap();
        encoded
    })
}

fn chain(rpc: &Endpoint<'_>, expected: &str) -> Result<()> {
    ensure!(
        same(&rpc.request("eth_chainId", json!([]))?, expected),
        "settlement RPC returned a different chain ID"
    );
    Ok(())
}

fn call(rpc: &Endpoint<'_>, registry: &str, calldata: &str, block: &Value) -> Result<Value> {
    rpc.request(
        "eth_call",
        json!([{"to": registry, "data": calldata}, block]),
    )
}

pub fn preflight(
    rpc: &Endpoint<'_>,
    expected_chain: &str,
    batch: &WrappedBatch,
) -> Result<Vec<u8>> {
    let encoded = batch.validate(expected_chain)?;
    chain(rpc, expected_chain)?;
    let code = rpc.request("eth_getCode", json!([batch.registry, "latest"]))?;
    ensure!(
        code.as_str().is_some_and(|value| value.len() > 2),
        "attestation registry is not deployed"
    );
    let key = hex(&attestation::hash(b"programVKey()")[..4]);
    ensure!(
        same(
            &call(rpc, &batch.registry, &key, &json!("latest"))?,
            &batch.program_vkey
        ),
        "registry pins a different AirZk program verification key"
    );
    ensure!(
        call(rpc, &batch.registry, &hex(&encoded), &json!("latest"))? == "0x",
        "unexpected result from attestation preflight"
    );
    Ok(encoded)
}

fn quantity(value: &Value) -> Result<u64> {
    let value = value
        .as_str()
        .and_then(|value| value.strip_prefix("0x"))
        .context("missing RPC quantity")?;
    Ok(u64::from_str_radix(value, 16)?)
}

pub fn confirm(
    rpc: &Endpoint<'_>,
    bundler: &Endpoint<'_>,
    hash: &str,
    batch: &WrappedBatch,
    prepared: &SponsoredOperation,
) -> Result<Value> {
    batch.validate(&prepared.chain_id)?;
    chain(rpc, &prepared.chain_id)?;
    ensure!(
        prepared.user_operation["callData"] == batch.calldata,
        "operation calldata differs from batch"
    );
    let sender = prepared.user_operation["sender"]
        .as_str()
        .context("missing sender")?;
    let paymaster = prepared.user_operation["paymaster"]
        .as_str()
        .context("missing paymaster")?;
    let reply = ethereum::receipt(bundler, hash)?;
    if reply.is_null() {
        return Ok(Value::Null);
    }
    ensure!(
        same(&reply["userOpHash"], hash) && reply["success"] == true,
        "bundler did not report a successful matching operation"
    );
    let tx = reply["receipt"]["transactionHash"]
        .as_str()
        .context("missing transaction hash")?;
    confirm_transaction(
        rpc,
        batch,
        &IncludedOperation {
            transaction: tx.into(),
            hash: hash.into(),
            sender: sender.into(),
            paymaster: paymaster.into(),
            entry_point: prepared.entry_point.clone(),
        },
    )
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IncludedOperation {
    pub transaction: String,
    pub hash: String,
    pub sender: String,
    pub paymaster: String,
    pub entry_point: String,
}

pub fn mee_call(rpc: &Endpoint<'_>, batch: &WrappedBatch) -> Result<Value> {
    let encoded = preflight(rpc, CHAIN, batch)?;
    Ok(json!({
        "chain_id": 11155111,
        "registry": batch.registry,
        "batch_digest": batch.digest,
        "calldata": hex(&encoded),
    }))
}

pub fn confirm_mee(
    rpc: &Endpoint<'_>,
    batch: &WrappedBatch,
    operation: &IncludedOperation,
) -> Result<Value> {
    batch.validate(CHAIN)?;
    chain(rpc, CHAIN)?;
    ensure!(
        operation.entry_point.eq_ignore_ascii_case(ENTRY_POINT),
        "expected Sepolia EntryPoint v0.7"
    );
    ensure!(
        ethereum::bytes(&operation.paymaster, "paymaster", Some(20))?
            .iter()
            .any(|&b| b != 0),
        "operation has no paymaster"
    );
    confirm_transaction(rpc, batch, operation)
}

fn confirm_transaction(
    rpc: &Endpoint<'_>,
    batch: &WrappedBatch,
    operation: &IncludedOperation,
) -> Result<Value> {
    let IncludedOperation {
        transaction: tx,
        hash,
        sender,
        paymaster,
        entry_point,
    } = operation;
    ethereum::bytes(hash, "user operation hash", Some(32))?;
    let topic_address = |address: &str| -> Result<String> {
        let mut word = vec![0; 12];
        word.extend(ethereum::bytes(address, "event address", Some(20))?);
        Ok(hex(&word))
    };
    let sender_topic = topic_address(sender)?;
    let paymaster_topic = topic_address(paymaster)?;
    ethereum::bytes(tx, "transaction hash", Some(32))?;
    let receipt = rpc.request("eth_getTransactionReceipt", json!([tx]))?;
    if receipt.is_null() {
        return Ok(Value::Null);
    }
    ensure!(
        same(&receipt["transactionHash"], tx) && receipt["status"] == "0x1",
        "chain did not report a successful matching transaction"
    );
    let logs = receipt["logs"]
        .as_array()
        .context("missing transaction logs")?;
    let user_op_topic = hex(&attestation::hash(
        b"UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)",
    ));
    let batch_topic = hex(&attestation::hash(b"BatchAttested(bytes32,uint256)"));
    let mut candidate = false;

    // Receipt logs arrive in execution order. Each EntryPoint event terminates its UserOperation.
    for log in logs {
        if same(&log["address"], &batch.registry)
            && same(&log["topics"][0], &batch_topic)
            && same(&log["topics"][1], &batch.digest)
        {
            let count = log["data"].as_str().context("missing batch count")?;
            let word = ethereum::bytes(count, "batch count", Some(32))?;
            candidate |=
                word[..31].iter().all(|&b| b == 0) && usize::from(word[31]) == batch.claims.len();
        }
        if same(&log["address"], entry_point) && same(&log["topics"][0], &user_op_topic) {
            if same(&log["topics"][1], hash) {
                ensure!(
                    candidate,
                    "matching batch event missing in the sponsored operation"
                );
                ensure!(
                    same(&log["topics"][2], &sender_topic)
                        && same(&log["topics"][3], &paymaster_topic),
                    "operation sender or paymaster differs"
                );
                let data = ethereum::bytes(
                    log["data"]
                        .as_str()
                        .context("missing operation event data")?,
                    "operation event",
                    Some(128),
                )?;
                ensure!(
                    data[32..63].iter().all(|&b| b == 0) && data[63] == 1,
                    "operation reverted on-chain"
                );
                ensure!(
                    data[64..96].iter().any(|&b| b != 0) && data[96..].iter().any(|&b| b != 0),
                    "operation reports no gas paid"
                );
                let block_number = quantity(&receipt["blockNumber"])?;
                let claim_selector = &attestation::hash(b"attested(bytes32)")[..4];
                for claim in &batch.claims {
                    let mut query = claim_selector.to_vec();
                    query.extend(ethereum::bytes(claim, "claim ID", Some(32))?);
                    let value = call(rpc, &batch.registry, &hex(&query), &receipt["blockNumber"])?;
                    ensure!(
                        value == format!("0x{}1", "0".repeat(63)),
                        "claim missing from registry state at inclusion"
                    );
                }
                return Ok(json!({
                    "verified_on_chain": true,
                    "transaction_hash": tx,
                    "user_operation_hash": hash,
                    "block_number": block_number,
                    "batch_digest": batch.digest,
                    "paymaster": paymaster,
                    "actual_gas_cost": hex(&data[64..96]),
                    "actual_gas_used": hex(&data[96..]),
                }));
            }
            candidate = false;
        }
    }
    anyhow::bail!("matching UserOperation event missing from EntryPoint logs")
}
