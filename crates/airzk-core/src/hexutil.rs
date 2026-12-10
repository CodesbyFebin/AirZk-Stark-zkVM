use anyhow::{Context, Result, ensure};

pub fn bytes(value: &str, label: &str, length: Option<usize>) -> Result<Vec<u8>> {
    let value = value
        .strip_prefix("0x")
        .with_context(|| format!("{label} needs a 0x prefix"))?;
    let decoded = hex::decode(value).with_context(|| format!("{label} must be even-length hex"))?;
    if let Some(length) = length {
        ensure!(decoded.len() == length, "{label} must be {length} bytes");
    }
    Ok(decoded)
}
