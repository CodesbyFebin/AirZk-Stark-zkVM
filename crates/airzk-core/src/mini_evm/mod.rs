//! Bounded EVM data-movement profile with a linear AIR over eight 32-bit limbs per word.
//! Initial memory and storage are zero. The only CALL target is the identity precompile.

mod air;

use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};

const LIMBS: usize = 8;
const STACK: usize = 8;
const MEMORY: usize = 4;
const STORAGE: usize = 4;
const MEMORY_START: usize = STACK;
const STORAGE_START: usize = MEMORY_START + MEMORY;
const OUTPUT: usize = STORAGE_START + STORAGE;
const WORDS: usize = OUTPUT + 1;
const MAX_STEPS: usize = 128;
const MAX_CODE: usize = MAX_STEPS * 33;
const MAX_PROOF_BYTES: usize = 1024 * 1024;
const SCHEME: &str = "airzk-mini-evm-v1";

type Word = [u32; LIMBS];

#[derive(Clone, Copy)]
enum Update {
    Copy(usize),
    Immediate(Word),
}

struct Plan {
    rows: Vec<[Update; WORDS]>,
    output: PublicInputs,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PublicInputs {
    pub steps: usize,
    pub return_data: Option<String>,
    pub storage: [String; STORAGE],
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Receipt {
    pub scheme: String,
    pub proof_bytes: String,
    pub public_inputs: PublicInputs,
}

pub fn parse_hex(source: &str) -> Result<Vec<u8>> {
    let source = source.trim();
    let source = source.strip_prefix("0x").unwrap_or(source);
    ensure!(
        !source.is_empty() && source.len() <= MAX_CODE * 2,
        "invalid mini-EVM bytecode length"
    );
    hex::decode(source).context("expected hex mini-EVM bytecode")
}

pub fn run(code: &[u8]) -> Result<PublicInputs> {
    Ok(plan(code)?.output)
}

pub fn prove(code: &[u8]) -> Result<Receipt> {
    let plan = plan(code)?;
    let proof = air::prove(code, &plan)?;
    Ok(Receipt {
        scheme: SCHEME.into(),
        proof_bytes: hex::encode(proof),
        public_inputs: plan.output,
    })
}

pub fn verify(code: &[u8], receipt: &Receipt, expected: &PublicInputs) -> Result<()> {
    ensure!(
        receipt.scheme == SCHEME,
        "unsupported mini-EVM proof scheme"
    );
    ensure!(
        receipt.public_inputs == *expected,
        "receipt public inputs differ from expected statement"
    );
    ensure!(
        receipt.proof_bytes.len() <= MAX_PROOF_BYTES * 2,
        "mini-EVM proof exceeds size limit"
    );
    let plan = plan(code)?;
    ensure!(
        plan.output.steps == expected.steps
            && plan.output.return_data.is_some() == expected.return_data.is_some(),
        "step count or termination differs from the profile execution"
    );
    air::verify(
        code,
        &plan.rows,
        expected,
        &hex::decode(&receipt.proof_bytes)?,
    )
}

fn plan(code: &[u8]) -> Result<Plan> {
    ensure!(
        !code.is_empty() && code.len() <= MAX_CODE,
        "invalid mini-EVM bytecode length"
    );
    let mut words = [[0; LIMBS]; WORDS];
    let mut height: usize = 0;
    let mut pc = 0;
    let mut rows = Vec::new();
    let mut returned = false;
    while pc < code.len() {
        ensure!(rows.len() < MAX_STEPS, "mini-EVM step limit exceeded");
        let opcode_pc = pc;
        let opcode = code[pc];
        pc += 1;
        let mut updates = std::array::from_fn(Update::Copy);
        let mut stop = false;
        match opcode {
            0x00 => stop = true,
            0x5f..=0x7f => {
                let bytes = usize::from(opcode - 0x5f);
                ensure!(pc + bytes <= code.len(), "truncated PUSH at pc {opcode_pc}");
                ensure!(height < STACK, "mini-EVM stack overflow");
                let mut padded = [0; 32];
                padded[32 - bytes..].copy_from_slice(&code[pc..pc + bytes]);
                updates[height] = Update::Immediate(from_bytes(padded));
                pc += bytes;
                height += 1;
            }
            0x50 => {
                height = height.checked_sub(1).context("mini-EVM stack underflow")?;
            }
            0x51 | 0x54 => {
                let top = height.checked_sub(1).context("mini-EVM stack underflow")?;
                let slot = if opcode == 0x51 {
                    memory(words[top])?
                } else {
                    storage(words[top])?
                };
                updates[top] = Update::Copy(slot);
            }
            0x52 | 0x55 => {
                height = height.checked_sub(2).context("mini-EVM stack underflow")?;
                let index = words[height + 1];
                let slot = if opcode == 0x52 {
                    memory(index)?
                } else {
                    storage(index)?
                };
                updates[slot] = Update::Copy(height);
            }
            0xf1 => {
                height = height
                    .checked_sub(7)
                    .context("mini-EVM CALL stack underflow")?;
                let args = &words[height..height + 7];
                let [out_len, out_offset, in_len, in_offset, value, target, gas]: &[Word; 7] =
                    args.try_into().unwrap();
                ensure!(
                    small(*target)? == 4 && small(*value)? == 0 && small(*gas)? >= 18,
                    "mini-EVM CALL requires the zero-value identity precompile with at least 18 requested gas"
                );
                ensure!(
                    small(*in_len)? == 32 && small(*out_len)? == 32,
                    "mini-EVM CALL requires one input and one output word"
                );
                updates[memory(*out_offset)?] = Update::Copy(memory(*in_offset)?);
                updates[height] = Update::Immediate(from_u32(1));
                height += 1;
            }
            0xf3 => {
                height = height
                    .checked_sub(2)
                    .context("mini-EVM RETURN stack underflow")?;
                ensure!(
                    small(words[height])? == 32,
                    "mini-EVM RETURN requires one word"
                );
                updates[OUTPUT] = Update::Copy(memory(words[height + 1])?);
                returned = true;
                stop = true;
            }
            _ => bail!("opcode 0x{opcode:02x} at pc {opcode_pc} is outside the mini-EVM profile"),
        }
        words = apply(words, &updates);
        rows.push(updates);
        if stop {
            break;
        }
    }
    Ok(Plan {
        output: PublicInputs {
            steps: rows.len(),
            return_data: returned.then(|| display(words[OUTPUT])),
            storage: std::array::from_fn(|i| display(words[STORAGE_START + i])),
        },
        rows,
    })
}

fn apply(words: [Word; WORDS], updates: &[Update; WORDS]) -> [Word; WORDS] {
    updates.map(|update| match update {
        Update::Copy(source) => words[source],
        Update::Immediate(value) => value,
    })
}

fn from_u32(value: u32) -> Word {
    let mut word = [0; LIMBS];
    word[LIMBS - 1] = value;
    word
}

fn small(word: Word) -> Result<u32> {
    ensure!(
        word[..LIMBS - 1].iter().all(|&limb| limb == 0),
        "value exceeds mini-EVM index range"
    );
    Ok(word[LIMBS - 1])
}

fn memory(word: Word) -> Result<usize> {
    let offset = small(word)? as usize;
    ensure!(
        offset.is_multiple_of(32) && offset / 32 < MEMORY,
        "mini-EVM memory offset must be 32-byte aligned and below {}",
        MEMORY * 32
    );
    Ok(MEMORY_START + offset / 32)
}

fn storage(word: Word) -> Result<usize> {
    let slot = small(word)? as usize;
    ensure!(
        slot < STORAGE,
        "mini-EVM storage slot must be below {STORAGE}"
    );
    Ok(STORAGE_START + slot)
}

fn from_bytes(bytes: [u8; 32]) -> Word {
    std::array::from_fn(|i| u32::from_be_bytes(bytes[4 * i..4 * i + 4].try_into().unwrap()))
}

fn parse_word(word: &str) -> Result<Word> {
    let bytes = crate::hexutil::bytes(word, "mini-EVM word", Some(32))?;
    Ok(from_bytes(bytes.try_into().unwrap()))
}

fn display(word: Word) -> String {
    let bytes: Vec<_> = word.into_iter().flat_map(u32::to_be_bytes).collect();
    format!("0x{}", hex::encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn call_store_and_return_proof_rejects_tampering() {
        let word = "cafe004200000000112233445566778899aabbccddeeff00000bad00000000ff";
        // SSTORE(0, word), SLOAD(0), MSTORE(0), CALL identity(0, 32, 32, 32), RETURN(32, 32).
        let code = parse_hex(&format!(
            "7f{word}6000556000546000526020602060206000600060046012f15060206020f3"
        ))
        .unwrap();
        let receipt = prove(&code).unwrap();
        let expected = receipt.public_inputs.clone();
        assert_eq!(expected.return_data, Some(format!("0x{word}")));
        assert_eq!(expected.return_data.as_ref(), Some(&expected.storage[0]));
        verify(&code, &receipt, &expected).unwrap();

        let mut changed_code = code.clone();
        changed_code[1] ^= 1;
        assert!(verify(&changed_code, &receipt, &expected).is_err());

        let mut wrong = expected.clone();
        wrong.storage[0] = display([0; LIMBS]);
        let mut receipt = receipt;
        receipt.public_inputs = wrong.clone();
        assert!(verify(&code, &receipt, &wrong).is_err());
        let mut wrong = expected.clone();
        wrong.return_data = Some(display([0; LIMBS]));
        receipt.public_inputs = wrong.clone();
        assert!(verify(&code, &receipt, &wrong).is_err());
        receipt.public_inputs = expected.clone();
        let mut tampered = hex::decode(receipt.proof_bytes).unwrap();
        let midpoint = tampered.len() / 2;
        tampered[midpoint] ^= 0x10;
        receipt.proof_bytes = hex::encode(tampered);
        assert!(verify(&code, &receipt, &expected).is_err());
    }

    #[test]
    fn unsupported_calls_and_truncated_immediates_fail_closed() {
        assert!(run(&[0x7f, 1]).is_err());
        let unsupported_call = parse_hex("6020602060206000600060056012f1").unwrap();
        assert!(run(&unsupported_call).is_err());
        assert!(run(&[0x50]).is_err());
        assert!(run(&[0x60, 1, 0x60, 1, 0x52]).is_err());
    }
}
