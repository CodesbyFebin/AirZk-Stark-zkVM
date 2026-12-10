//! ERC-4337 EntryPoint v0.7 operations and ERC-7677 sponsorship.

use std::time::Duration;

use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

type Object = Map<String, Value>;

const PAYMASTER: [&str; 4] = [
    "paymaster",
    "paymasterData",
    "paymasterVerificationGasLimit",
    "paymasterPostOpGasLimit",
];
const ESTIMATES: [&str; 3] = ["callGasLimit", "verificationGasLimit", "preVerificationGas"];
const FIELDS: [&str; 16] = [
    "sender",
    "nonce",
    "factory",
    "factoryData",
    "callData",
    "callGasLimit",
    "verificationGasLimit",
    "preVerificationGas",
    "maxFeePerGas",
    "maxPriorityFeePerGas",
    "paymaster",
    "paymasterData",
    "paymasterVerificationGasLimit",
    "paymasterPostOpGasLimit",
    "signature",
    "eip7702Auth",
];

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SponsoredOperation {
    pub chain_id: String,
    pub entry_point: String,
    pub user_operation: Object,
}

trait Rpc {
    fn call(&self, method: &str, params: Value) -> Result<Value>;
}

pub struct Endpoint<'a> {
    url: &'a str,
    agent: ureq::Agent,
}

impl<'a> Endpoint<'a> {
    pub fn request(&self, method: &str, params: Value) -> Result<Value> {
        self.call(method, params)
    }

    pub fn new(url: &'a str) -> Result<Self> {
        let uri: ureq::http::Uri = url
            .parse()
            .map_err(|_| anyhow::anyhow!("invalid RPC URL"))?;
        let local = matches!(uri.host(), Some("localhost" | "127.0.0.1" | "[::1]"));
        ensure!(
            uri.authority().is_some()
                && (uri.scheme_str() == Some("https")
                    || (local && uri.scheme_str() == Some("http"))),
            "RPC URL must use HTTPS or local HTTP"
        );
        let config = ureq::Agent::config_builder()
            .max_redirects(0)
            .timeout_global(Some(Duration::from_secs(30)))
            .build();
        Ok(Self {
            url,
            agent: config.into(),
        })
    }
}

impl Rpc for Endpoint<'_> {
    fn call(&self, method: &str, params: Value) -> Result<Value> {
        let mut response = self
            .agent
            .post(self.url)
            .send_json(json!({"jsonrpc":"2.0","id":1,"method":method,"params":params}))
            .map_err(|_| anyhow::anyhow!("{method} transport failed"))?;
        ensure!(
            response.status().is_success(),
            "{method} returned HTTP {}",
            response.status()
        );
        let mut body: Value = response
            .body_mut()
            .with_config()
            .limit(2 * 1024 * 1024)
            .read_json()
            .with_context(|| format!("{method} returned invalid JSON"))?;
        ensure!(
            body["jsonrpc"] == "2.0" && body["id"] == 1,
            "{method} returned an invalid JSON-RPC envelope"
        );
        if let Some(error) = body.get("error") {
            bail!(
                "{method} was rejected by the RPC service (code {})",
                error["code"]
            );
        }
        let object = body
            .as_object_mut()
            .context("RPC response must be an object")?;
        object
            .remove("result")
            .with_context(|| format!("{method} returned no result"))
    }
}

fn text<'a>(operation: &'a Object, key: &str) -> Result<&'a str> {
    operation
        .get(key)
        .and_then(Value::as_str)
        .with_context(|| format!("missing or invalid {key}"))
}

pub use crate::hexutil::bytes;

fn nonzero_address(value: &str, label: &str) -> Result<()> {
    ensure!(
        bytes(value, label, Some(20))?.iter().any(|&byte| byte != 0),
        "{label} must be nonzero"
    );
    Ok(())
}

fn quantity<'a>(value: &'a str, label: &str, digits: usize) -> Result<&'a str> {
    let value = value
        .strip_prefix("0x")
        .with_context(|| format!("{label} needs a 0x prefix"))?;
    ensure!(
        !value.is_empty()
            && value.len() <= digits
            && value.bytes().all(|byte| byte.is_ascii_hexdigit())
            && (value.len() == 1 || !value.starts_with('0')),
        "{label} must be a canonical Ethereum quantity"
    );
    Ok(value)
}

fn chain_id(value: &str) -> Result<&str> {
    let value = quantity(value, "chain ID", 64)?;
    ensure!(value != "0", "chain ID must be nonzero");
    Ok(value)
}

fn validate(operation: &Object, sponsored: bool) -> Result<()> {
    for key in operation.keys() {
        ensure!(
            FIELDS.contains(&key.as_str()) && key != "eip7702Auth",
            "unsupported v0.7 field {key}"
        );
    }
    nonzero_address(text(operation, "sender")?, "sender")?;
    for key in ["nonce", "maxFeePerGas", "maxPriorityFeePerGas"] {
        quantity(
            text(operation, key)?,
            key,
            if key == "nonce" { 64 } else { 32 },
        )?;
    }
    for (key, digits) in [
        ("callGasLimit", 32),
        ("verificationGasLimit", 32),
        ("preVerificationGas", 64),
    ] {
        if sponsored || operation.contains_key(key) {
            quantity(text(operation, key)?, key, digits)?;
        }
    }
    bytes(text(operation, "callData")?, "callData", None)?;
    if operation.contains_key("factory") || operation.contains_key("factoryData") {
        nonzero_address(text(operation, "factory")?, "factory")?;
        bytes(text(operation, "factoryData")?, "factoryData", None)?;
    }
    ensure!(
        !bytes(text(operation, "signature")?, "signature", None)?.is_empty(),
        "provide a nonempty account signature or estimation stub"
    );
    if sponsored {
        nonzero_address(text(operation, "paymaster")?, "paymaster")?;
        bytes(text(operation, "paymasterData")?, "paymasterData", None)?;
        for key in &PAYMASTER[2..] {
            quantity(text(operation, key)?, key, 32)?;
        }
    }
    Ok(())
}

fn check_bundler(bundler: &impl Rpc, chain: &str, entry: &str) -> Result<()> {
    let expected = chain_id(chain)?;
    nonzero_address(entry, "EntryPoint")?;
    let reported = bundler.call("eth_chainId", json!([]))?;
    ensure!(
        expected.eq_ignore_ascii_case(chain_id(
            reported
                .as_str()
                .context("bundler returned an invalid chain ID")?
        )?),
        "bundler chain ID differs from requested chain"
    );
    let entries = bundler.call("eth_supportedEntryPoints", json!([]))?;
    ensure!(
        entries
            .as_array()
            .context("bundler returned an invalid EntryPoint list")?
            .iter()
            .any(|value| value
                .as_str()
                .is_some_and(|address| address.eq_ignore_ascii_case(entry))),
        "bundler does not list the requested EntryPoint"
    );
    Ok(())
}

fn merge_fields(operation: &mut Object, result: &Object, fields: &[&str]) {
    for &key in fields {
        if let Some(value) = result.get(key) {
            operation.insert(key.to_string(), value.clone());
        }
    }
}

fn prepare(
    bundler: &impl Rpc,
    paymaster: &impl Rpc,
    chain: String,
    entry: String,
    mut operation: Object,
    context: Object,
) -> Result<SponsoredOperation> {
    validate(&operation, false)?;
    ensure!(
        !PAYMASTER.iter().any(|key| operation.contains_key(*key)),
        "prepare expects an unsponsored operation"
    );
    check_bundler(bundler, &chain, &entry)?;
    let stub = paymaster.call(
        "pm_getPaymasterStubData",
        paymaster_params(&operation, &entry, &chain, &context),
    )?;
    let stub = stub.as_object().context("invalid paymaster stub")?;
    check_calldata(&operation, stub)?;
    nonzero_address(text(stub, "paymaster")?, "stub paymaster")?;
    bytes(text(stub, "paymasterData")?, "stub paymasterData", None)?;
    quantity(
        text(stub, "paymasterPostOpGasLimit")?,
        "stub post-op gas",
        32,
    )?;
    merge_fields(&mut operation, stub, &PAYMASTER);

    let estimates = bundler.call("eth_estimateUserOperationGas", json!([operation, entry]))?;
    let estimates = estimates.as_object().context("invalid gas estimates")?;
    check_calldata(&operation, estimates)?;
    for key in ESTIMATES {
        text(estimates, key)?;
    }
    merge_fields(&mut operation, estimates, &ESTIMATES);
    if !operation.contains_key("paymasterVerificationGasLimit") {
        merge_fields(
            &mut operation,
            estimates,
            &["paymasterVerificationGasLimit"],
        );
    }

    if stub.get("isFinal").and_then(Value::as_bool) != Some(true) {
        let result = paymaster.call(
            "pm_getPaymasterData",
            paymaster_params(&operation, &entry, &chain, &context),
        )?;
        let result = result.as_object().context("invalid final paymaster data")?;
        check_calldata(&operation, result)?;
        let final_paymaster = text(result, "paymaster")?;
        ensure!(
            final_paymaster.eq_ignore_ascii_case(text(stub, "paymaster")?),
            "paymaster changed after estimation"
        );
        text(result, "paymasterData")?;
        merge_fields(&mut operation, result, &PAYMASTER);
    }
    validate(&operation, true)?;
    operation.remove("signature");
    Ok(SponsoredOperation {
        chain_id: chain,
        entry_point: entry,
        user_operation: operation,
    })
}

fn check_calldata(operation: &Object, response: &Object) -> Result<()> {
    if response.contains_key("callData") {
        ensure!(
            text(response, "callData")?.eq_ignore_ascii_case(text(operation, "callData")?),
            "sponsorship response changes operation calldata"
        );
    }
    Ok(())
}

fn paymaster_params(operation: &Object, entry: &str, chain: &str, context: &Object) -> Value {
    let mut unsigned = operation.clone();
    unsigned.remove("signature");
    json!([unsigned, entry, chain, context])
}

pub fn sponsor(
    bundler: &Endpoint<'_>,
    paymaster: &Endpoint<'_>,
    chain: String,
    entry: String,
    operation: Object,
    context: Object,
) -> Result<SponsoredOperation> {
    prepare(bundler, paymaster, chain, entry, operation, context)
}

fn send(bundler: &impl Rpc, mut prepared: SponsoredOperation, signature: &str) -> Result<Value> {
    ensure!(
        !prepared.user_operation.contains_key("signature"),
        "prepared operation must be unsigned"
    );
    prepared
        .user_operation
        .insert("signature".into(), Value::String(signature.to_string()));
    validate(&prepared.user_operation, true)?;
    check_bundler(bundler, &prepared.chain_id, &prepared.entry_point)?;
    let hash = bundler.call(
        "eth_sendUserOperation",
        json!([prepared.user_operation, prepared.entry_point]),
    )?;
    let hash_bytes = bytes(
        hash.as_str()
            .context("bundler returned an invalid operation hash")?,
        "operation hash",
        Some(32),
    )?;
    ensure!(
        hash_bytes.iter().any(|&byte| byte != 0),
        "bundler returned a zero operation hash"
    );
    Ok(hash)
}

pub fn submit(
    bundler: &Endpoint<'_>,
    prepared: SponsoredOperation,
    signature: &str,
) -> Result<Value> {
    send(bundler, prepared, signature)
}

pub fn receipt(bundler: &Endpoint<'_>, hash: &str) -> Result<Value> {
    bytes(hash, "operation hash", Some(32))?;
    bundler.call("eth_getUserOperationReceipt", json!([hash]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    const ENTRY: &str = "0x0000000000000000000000000000000000000001";
    const PAY: &str = "0x0000000000000000000000000000000000000002";
    const HASH: &str = "0xff00000000000000000000000000000000000000000000000000000000000000";

    struct Fake {
        expected: RefCell<Vec<(&'static str, Value)>>,
        calls: RefCell<Vec<Value>>,
    }

    impl Fake {
        fn new(expected: Vec<(&'static str, Value)>) -> Self {
            Self {
                expected: RefCell::new(expected),
                calls: RefCell::new(vec![]),
            }
        }
    }

    impl Rpc for Fake {
        fn call(&self, method: &str, params: Value) -> Result<Value> {
            let (expected, response) = self.expected.borrow_mut().remove(0);
            assert_eq!(method, expected);
            self.calls.borrow_mut().push(params);
            Ok(response)
        }
    }

    #[test]
    fn paymaster_fields_are_whitelisted_and_signing_is_last() {
        let bundler = Fake::new(vec![
            ("eth_chainId", json!("0xaa36a7")),
            ("eth_supportedEntryPoints", json!([ENTRY])),
            (
                "eth_estimateUserOperationGas",
                json!({
                    "callGasLimit":"0x100", "verificationGasLimit":"0x200", "preVerificationGas":"0x300",
                    "paymasterVerificationGasLimit":"0x400", "paymasterPostOpGasLimit":"0xff",
                    "callData":"0x1234"
                }),
            ),
            ("eth_chainId", json!("0xaa36a7")),
            ("eth_supportedEntryPoints", json!([ENTRY])),
            ("eth_sendUserOperation", json!(HASH)),
        ]);
        let paymaster = Fake::new(vec![
            (
                "pm_getPaymasterStubData",
                json!({"paymaster":PAY,"paymasterData":"0x00","paymasterPostOpGasLimit":"0x500"}),
            ),
            (
                "pm_getPaymasterData",
                json!({"paymaster":PAY,"paymasterData":"0xaaff","sender":PAY}),
            ),
        ]);
        let operation = json!({"sender":ENTRY,"callData":"0x1234","nonce":"0x0",
            "maxFeePerGas":"0x10","maxPriorityFeePerGas":"0x1","signature":"0xff"});
        let prepared = prepare(
            &bundler,
            &paymaster,
            "0xaa36a7".into(),
            ENTRY.into(),
            operation.as_object().unwrap().clone(),
            Object::new(),
        )
        .unwrap();
        assert!(!prepared.user_operation.contains_key("signature"));
        assert_eq!(prepared.user_operation["sender"], ENTRY);
        assert_eq!(prepared.user_operation["callData"], "0x1234");
        assert_eq!(prepared.user_operation["paymasterPostOpGasLimit"], "0x500");
        assert_eq!(bundler.calls.borrow()[2][0]["signature"], "0xff");
        assert!(paymaster.calls.borrow()[1][0].get("signature").is_none());
        assert_eq!(send(&bundler, prepared, "0x1234").unwrap(), HASH);
        assert_eq!(bundler.calls.borrow()[5][0]["signature"], "0x1234");
    }
    #[test]
    fn changed_calldata_is_rejected() {
        let input = json!({"callData":"0x1234"});
        let changed = json!({"callData":"0x1235"});
        assert!(check_calldata(input.as_object().unwrap(), changed.as_object().unwrap()).is_err());
        assert!(check_calldata(input.as_object().unwrap(), &Object::new()).is_ok());
    }
}
