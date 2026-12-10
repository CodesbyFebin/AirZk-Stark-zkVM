//! AirZk MCP stdio tools for deterministic program proofs.

use std::io::{self, BufRead, Write};

use anyhow::{Context, Result, ensure};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::api::{self, ProveRequest, VerifyRequest};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProveArgs {
    program: String,
    steps: usize,
    preferred_backend: Option<String>,
    trace: Option<String>,
}

fn tools() -> Value {
    json!({"tools":[
        {"name":"prove", "description":"Generate and verify an AirZk .zkasm STARK and return its receipt.",
         "inputSchema":{"type":"object","required":["program","steps"],"additionalProperties":false,
            "properties":{
                "program":{"type":"string","description":"Base64 encoded UTF-8 .zkasm"},
                "steps":{"type":"integer","minimum":1,"maximum":airzk_core::native::MAX_STEPS},
                "preferred_backend":{"type":"string","enum":["winterfell"]},
                "trace":{"type":"string","description":"Optional base64 encoded JSON trace array"}
            }}},
        {"name":"verify", "description":"Verify an AirZk STARK against the expected program and public inputs.",
         "inputSchema":{"type":"object","required":["source","expected","receipt"],"additionalProperties":false,
            "properties":{"source":{"type":"string"},"expected":{"type":"object"},"receipt":{"type":"object"}}}},
        {"name":"backends", "description":"List proof backends enabled in this host.",
         "inputSchema":{"type":"object","additionalProperties":false}}
    ]})
}

fn call(name: &str, arguments: Value) -> Result<Value> {
    match name {
        "backends" => Ok(api::backends()),
        "prove" => {
            let args: ProveArgs = serde_json::from_value(arguments)?;
            ensure!(
                args.program.len() <= airzk_core::native::MAX_SOURCE_BYTES.div_ceil(3) * 4,
                "source exceeds size limit"
            );
            let source = String::from_utf8(STANDARD.decode(args.program)?)?;
            let trace = args
                .trace
                .map(|encoded| -> Result<Value> {
                    Ok(serde_json::from_slice(&STANDARD.decode(encoded)?)?)
                })
                .transpose()?;
            Ok(serde_json::to_value(api::prove(ProveRequest {
                source,
                steps: args.steps,
                preferred_backend: args.preferred_backend,
                trace,
            })?)?)
        }
        "verify" => {
            api::verify(serde_json::from_value::<VerifyRequest>(arguments)?)?;
            Ok(json!({"verified": true}))
        }
        _ => anyhow::bail!("unknown tool {name}"),
    }
}

fn dispatch(request: Value) -> Option<Value> {
    let id = request.get("id").cloned();
    let failure = |code, message| {
        json!({
            "jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}
        })
    };
    if request["jsonrpc"] != "2.0"
        || !request["method"].is_string()
        || id
            .as_ref()
            .is_some_and(|id| !(id.is_number() || id.is_string()))
    {
        return Some(failure(-32600, "invalid request"));
    }
    let response_id = id.as_ref()?;
    let result = match request["method"].as_str()? {
        "initialize" => {
            let version = request["params"]["protocolVersion"]
                .as_str()
                .filter(|version| {
                    matches!(
                        *version,
                        "2024-11-05" | "2025-03-26" | "2025-06-18" | "2025-11-25"
                    )
                })
                .unwrap_or("2025-11-25");
            json!({"protocolVersion":version,"capabilities":{"tools":{}},
                "serverInfo":{"name":"AirZk","version":env!("CARGO_PKG_VERSION")}})
        }
        "ping" => json!({}),
        "tools/list" => tools(),
        "tools/call" => {
            let params = &request["params"];
            let Some(name) = params["name"].as_str() else {
                return Some(failure(-32602, "tool name is required"));
            };
            match call(
                name,
                params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| json!({})),
            ) {
                Ok(data) => json!({"content":[{"type":"text","text":data.to_string()}]}),
                Err(error) => {
                    json!({"isError":true,"content":[{"type":"text","text":format!("{error:#}")}]})
                }
            }
        }
        _ => return Some(failure(-32601, "method not found")),
    };
    Some(json!({"jsonrpc":"2.0","id":response_id,"result":result}))
}

pub fn serve() -> Result<()> {
    use io::Read as _;
    const MAX_MESSAGE: u64 = 4 * 1024 * 1024;
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut bytes = Vec::new();
    loop {
        bytes.clear();
        let len = (&mut input)
            .take(MAX_MESSAGE + 1)
            .read_until(b'\n', &mut bytes)
            .context("read MCP message")?;
        if len == 0 {
            return Ok(());
        }
        ensure!(len as u64 <= MAX_MESSAGE, "MCP message exceeds size limit");
        let response = match serde_json::from_slice::<Value>(&bytes) {
            Ok(request) => dispatch(request),
            Err(_) => Some(
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"parse error"}}),
            ),
        };
        if let Some(response) = response {
            writeln!(output, "{response}")?;
            output.flush()?;
        }
    }
}
