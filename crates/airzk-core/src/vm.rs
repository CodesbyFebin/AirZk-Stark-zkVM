//! AirZk's Goldilocks register machine and public instruction schedule.

use anyhow::{Context, Result, bail, ensure};
use serde::Serialize;
use winterfell::math::{FieldElement, StarkField, fields::f64::BaseElement as Felt};

pub const MAX_STEPS: usize = 16_384;
pub const MAX_SOURCE_BYTES: usize = 1024 * 1024;
pub const REGISTERS: usize = 3;
pub const TERMS: usize = 10;
pub const INITIAL: [Felt; REGISTERS] = [Felt::ZERO, Felt::ONE, Felt::ZERO];
pub const PRODUCTS: [(usize, usize); 6] = [(0, 0), (0, 1), (0, 2), (1, 1), (1, 2), (2, 2)];

type Registers = [Felt; REGISTERS];
pub type Polynomial = [Felt; TERMS];
pub type ScheduleRow = [Polynomial; REGISTERS];

#[derive(Clone, Copy)]
enum Operand {
    Register(usize),
    Constant(Felt),
}

impl Operand {
    fn parse(token: &str) -> Result<Self> {
        if token.starts_with(['r', 'R']) {
            Ok(Self::Register(register(token)?))
        } else {
            Ok(Self::Constant(literal(token)?))
        }
    }

    fn value(self, registers: Registers) -> Felt {
        match self {
            Self::Register(index) => registers[index],
            Self::Constant(value) => value,
        }
    }
}

fn register(token: &str) -> Result<usize> {
    match token.to_ascii_lowercase().as_str() {
        "r0" => Ok(0),
        "r1" => Ok(1),
        "r2" => Ok(2),
        _ => bail!("unknown register {token}"),
    }
}

fn literal(token: &str) -> Result<Felt> {
    let (negative, unsigned) = token
        .strip_prefix('-')
        .map_or((false, token), |rest| (true, rest));
    let (digits, radix) = unsigned
        .strip_prefix("0x")
        .map_or((unsigned, 10), |s| (s, 16));
    let value = u128::from_str_radix(digits, radix).context("expected an integer literal")?;
    let reduced = Felt::new((value % u128::from(Felt::MODULUS)) as u64);
    Ok(if negative { -reduced } else { reduced })
}

#[derive(Clone, Copy)]
enum Operation {
    Move,
    Add,
    Sub,
    Mul,
}

#[derive(Clone, Copy)]
enum Instruction {
    Write(Operation, usize, Operand, Operand),
    Jump(usize),
    Nop,
    Halt,
}

impl Instruction {
    fn name(self) -> &'static str {
        match self {
            Self::Write(Operation::Move, ..) => "MOV",
            Self::Write(Operation::Add, ..) => "ADD",
            Self::Write(Operation::Sub, ..) => "SUB",
            Self::Write(Operation::Mul, ..) => "MUL",
            Self::Jump(_) => "JMP",
            Self::Nop => "NOP",
            Self::Halt => "HALT",
        }
    }

    fn parse(tokens: &[&str]) -> Result<Self> {
        let opcode = tokens[0].to_ascii_uppercase();
        match (opcode.as_str(), &tokens[1..]) {
            ("MOV", [dst, value]) => Ok(Self::Write(
                Operation::Move,
                register(dst)?,
                Operand::parse(value)?,
                Operand::Constant(Felt::ZERO),
            )),
            ("ADD" | "SUB" | "MUL", [dst, lhs, rhs]) => {
                let operation = match opcode.as_str() {
                    "ADD" => Operation::Add,
                    "SUB" => Operation::Sub,
                    _ => Operation::Mul,
                };
                Ok(Self::Write(
                    operation,
                    register(dst)?,
                    Operand::parse(lhs)?,
                    Operand::parse(rhs)?,
                ))
            }
            ("JMP", [target]) => Ok(Self::Jump(
                target.parse().context("expected a zero-based JMP index")?,
            )),
            ("NOP", []) => Ok(Self::Nop),
            ("HALT", []) => Ok(Self::Halt),
            _ => bail!("unknown instruction or incorrect operand count for {opcode}"),
        }
    }
}

pub struct Program(Vec<Instruction>);

#[derive(Serialize)]
pub struct TraceRow {
    step: usize,
    pc: usize,
    op: &'static str,
    registers: [String; REGISTERS],
}

pub struct Execution {
    pub(crate) states: Vec<Registers>,
    pub(crate) schedule: Vec<ScheduleRow>,
    pub rows: Vec<TraceRow>,
    pub halted: bool,
}

pub fn parse(source: &str) -> Result<Program> {
    ensure!(
        source.len() <= MAX_SOURCE_BYTES,
        "program source is too large"
    );
    let mut program = Vec::new();
    for (line, text) in source.lines().enumerate() {
        let text = text.split("//").next().unwrap_or_default();
        let tokens: Vec<_> = text
            .split(|ch: char| ch.is_ascii_whitespace() || ch == ',')
            .filter(|token| !token.is_empty())
            .collect();
        if !tokens.is_empty() {
            let instruction =
                Instruction::parse(&tokens).with_context(|| format!("line {}", line + 1))?;
            program.push(instruction);
        }
    }
    ensure!(!program.is_empty(), "expected at least one instruction");
    for (index, instruction) in program.iter().enumerate() {
        if let Instruction::Jump(target) = instruction {
            ensure!(
                *target < program.len(),
                "JMP at instruction {index} targets {target}, outside the program"
            );
        }
    }
    Ok(Program(program))
}

/// Follow the public instruction path. Falling off the end wraps to instruction zero.
/// HALT freezes the registers for the remaining trace rows.
fn instruction_path(
    program: &Program,
    steps: usize,
) -> impl Iterator<Item = (usize, Instruction)> + '_ {
    let mut pc = 0;
    let mut halted = false;
    (0..steps).map_while(move |_| {
        if halted {
            return None;
        }
        let instruction = program.0[pc];
        let step = (pc, instruction);
        match instruction {
            Instruction::Jump(target) => pc = target,
            Instruction::Halt => halted = true,
            _ => pc = (pc + 1) % program.0.len(),
        }
        Some(step)
    })
}

pub fn execute(program: &Program, steps: usize) -> Result<Execution> {
    validate_steps(steps)?;
    let mut rows = Vec::new();
    let mut registers = INITIAL;
    let mut states = vec![registers];
    let mut schedule = Vec::new();
    let mut halted = false;
    for (pc, instruction) in instruction_path(program, steps) {
        if let Instruction::Write(operation, dst, lhs, rhs) = instruction {
            let lhs = lhs.value(registers);
            let rhs = rhs.value(registers);
            registers[dst] = match operation {
                Operation::Move => lhs,
                Operation::Add => lhs + rhs,
                Operation::Sub => lhs - rhs,
                Operation::Mul => lhs * rhs,
            };
        }
        halted = matches!(instruction, Instruction::Halt);
        rows.push(TraceRow {
            step: rows.len(),
            pc,
            op: instruction.name(),
            registers: display(registers),
        });
        states.push(registers);
        schedule.push(transition(instruction));
    }
    Ok(Execution {
        states,
        schedule,
        rows,
        halted,
    })
}

pub fn public_schedule(program: &Program, steps: usize) -> Vec<ScheduleRow> {
    instruction_path(program, steps)
        .map(|(_, instruction)| transition(instruction))
        .collect()
}

fn transition(instruction: Instruction) -> ScheduleRow {
    let mut row = [[Felt::ZERO; TERMS]; REGISTERS];
    if let Instruction::Write(operation, dst, lhs, rhs) = instruction {
        let coefficients = &mut row[dst];
        coefficients[1 + dst] -= Felt::ONE;
        let mut add_operand = |operand, multiplier| match operand {
            Operand::Register(index) => coefficients[1 + index] += multiplier,
            Operand::Constant(value) => coefficients[0] += value * multiplier,
        };
        match operation {
            Operation::Move => add_operand(lhs, Felt::ONE),
            Operation::Add | Operation::Sub => {
                add_operand(lhs, Felt::ONE);
                add_operand(
                    rhs,
                    if matches!(operation, Operation::Add) {
                        Felt::ONE
                    } else {
                        -Felt::ONE
                    },
                );
            }
            Operation::Mul => match (lhs, rhs) {
                (Operand::Register(a), Operand::Register(b)) => {
                    let pair = (a.min(b), a.max(b));
                    let term = PRODUCTS
                        .iter()
                        .position(|&indices| indices == pair)
                        .expect("register product");
                    coefficients[4 + term] += Felt::ONE;
                }
                (Operand::Constant(value), other) | (other, Operand::Constant(value)) => {
                    add_operand(other, value);
                }
            },
        }
    }
    row
}

pub fn validate_steps(steps: usize) -> Result<()> {
    ensure!(
        (1..=MAX_STEPS).contains(&steps),
        "steps must be between 1 and {MAX_STEPS}"
    );
    Ok(())
}

pub fn display(registers: Registers) -> [String; REGISTERS] {
    registers.map(|value| value.as_int().to_string())
}

pub fn parse_output(values: &[String; REGISTERS]) -> Result<Registers> {
    let mut registers = [Felt::ZERO; REGISTERS];
    for (index, value) in values.iter().enumerate() {
        let parsed: u64 = value
            .parse()
            .with_context(|| format!("invalid public output r{index}"))?;
        ensure!(
            parsed < Felt::MODULUS && parsed.to_string() == *value,
            "r{index} must be a canonical Goldilocks decimal"
        );
        registers[index] = Felt::new(parsed);
    }
    Ok(registers)
}

/// Emit a Cairo 0 proof-mode program with the same bounded, public instruction path.
/// Each source operand is already a canonical Goldilocks element.
pub fn cairo_source(program: &Program, steps: usize) -> Result<String> {
    use std::fmt::Write as _;

    validate_steps(steps)?;
    // This STWO snapshot uses the bootloader builtin ABI for public memory.
    let mut source = format!(
        "%builtins output pedersen range_check ecdsa bitwise ec_op keccak poseidon range_check96 add_mod mul_mod\n\nfrom starkware.cairo.common.math import unsigned_div_rem\nfrom starkware.cairo.common.serialize import serialize_word\n\nconst P = {};\n\nfunc main{{output_ptr: felt*, pedersen_ptr: felt*, range_check_ptr, ecdsa_ptr: felt*, bitwise_ptr: felt*, ec_op_ptr: felt*, keccak_ptr: felt*, poseidon_ptr: felt*, range_check96_ptr: felt*, add_mod_ptr: felt*, mul_mod_ptr: felt*}}() {{\n    let r0 = 0;\n    let r1 = 1;\n    let r2 = 0;\n",
        Felt::MODULUS
    );
    let operand = |operand| match operand {
        Operand::Register(index) => format!("r{index}"),
        Operand::Constant(value) => value.as_int().to_string(),
    };
    for (_, instruction) in instruction_path(program, steps) {
        if let Instruction::Write(operation, target, lhs, rhs) = instruction {
            let lhs = operand(lhs);
            let rhs = operand(rhs);
            let expression = match operation {
                Operation::Move => {
                    writeln!(source, "    let r{target} = {lhs};")?;
                    continue;
                }
                Operation::Add => format!("{lhs} + {rhs}"),
                Operation::Sub => format!("{lhs} + P - {rhs}"),
                Operation::Mul => format!("{lhs} * {rhs}"),
            };
            // The maximum intermediate is (P-1)^2. Cairo's range-check builtin bounds the
            // quotient to 128 bits, so quotient*P and the dividend fit below the Cairo modulus.
            writeln!(
                source,
                "    let (_, r{target}) = unsigned_div_rem({expression}, P);"
            )?;
        }
    }
    source.push_str("    serialize_word(r0);\n    serialize_word(r1);\n    serialize_word(r2);\n    return ();\n}\n");
    Ok(source)
}
