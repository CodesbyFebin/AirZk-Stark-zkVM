//! STARK over the VM's three register columns and public instruction schedule.

use anyhow::{Result, anyhow, ensure};
use winterfell::crypto::{DefaultRandomCoin, Digest, Hasher, MerkleTree, hashers::Blake3_256};
use winterfell::math::{FieldElement, ToElements, fields::f64::BaseElement as Felt};
use winterfell::{
    AcceptableOptions, Air, AirContext, Assertion, AuxRandElements, BatchingMethod,
    CompositionPoly, CompositionPolyTrace, ConstraintCompositionCoefficients,
    DefaultConstraintCommitment, DefaultConstraintEvaluator, DefaultTraceLde, EvaluationFrame,
    FieldExtension, PartitionOptions, Proof, ProofOptions, Prover, StarkDomain, Trace, TraceInfo,
    TracePolyTable, TraceTable, TransitionConstraintDegree, matrix::ColMatrix,
};

use crate::vm::{self, Execution, INITIAL, PRODUCTS, Program, REGISTERS, ScheduleRow, TERMS};

pub const MAX_PROOF_BYTES: usize = 1024 * 1024;
const TRACE_WIDTH: usize = REGISTERS + 1;
const CLOCK_MULTIPLIER: Felt = Felt::new(2);
type Hash = Blake3_256<Felt>;
type Commitment = MerkleTree<Hash>;

#[derive(Clone)]
struct Statement {
    program: [u8; 32],
    steps: usize,
    output: [Felt; REGISTERS],
    schedule: Vec<ScheduleRow>,
}

impl ToElements<Felt> for Statement {
    fn to_elements(&self) -> Vec<Felt> {
        let mut elements: Vec<_> = self
            .program
            .chunks_exact(4)
            .map(|word| Felt::new(u32::from_le_bytes(word.try_into().unwrap()).into()))
            .collect();
        elements.push(Felt::new(self.steps as u64));
        elements.extend(self.output);
        elements
    }
}

struct RegisterAir {
    context: AirContext<Felt>,
    statement: Statement,
}

impl Air for RegisterAir {
    type BaseField = Felt;
    type PublicInputs = Statement;

    fn new(info: TraceInfo, statement: Statement, options: ProofOptions) -> Self {
        let degree = TransitionConstraintDegree::with_cycles(2, vec![info.length()]);
        let mut degrees = vec![degree; REGISTERS];
        degrees.push(TransitionConstraintDegree::new(1));
        Self {
            context: AirContext::new(info, degrees, 2 * REGISTERS + 1, options),
            statement,
        }
    }

    fn context(&self) -> &AirContext<Felt> {
        &self.context
    }

    fn get_periodic_column_values(&self) -> Vec<Vec<Felt>> {
        let mut columns = vec![vec![Felt::ZERO; self.trace_length()]; REGISTERS * TERMS];
        for (step, row) in self.statement.schedule.iter().enumerate() {
            for (column, &coefficient) in columns.iter_mut().zip(row.iter().flatten()) {
                column[step] = coefficient;
            }
        }
        columns
    }

    fn get_assertions(&self) -> Vec<Assertion<Felt>> {
        let last = self.trace_length() - 1;
        (0..REGISTERS)
            .flat_map(|i| {
                [
                    Assertion::single(i, 0, INITIAL[i]),
                    Assertion::single(i, last, self.statement.output[i]),
                ]
            })
            .chain([Assertion::single(REGISTERS, 0, Felt::ONE)])
            .collect()
    }

    fn evaluate_transition<E: FieldElement<BaseField = Felt>>(
        &self,
        frame: &EvaluationFrame<E>,
        coefficients: &[E],
        result: &mut [E],
    ) {
        let current = frame.current();
        let next = frame.next();
        let mut terms = [E::ONE; TERMS];
        terms[1..4].copy_from_slice(&current[..REGISTERS]);
        for (term, &(lhs, rhs)) in terms[4..].iter_mut().zip(&PRODUCTS) {
            *term = current[lhs] * current[rhs];
        }
        for (i, polynomial) in coefficients.chunks_exact(TERMS).enumerate() {
            let change = polynomial
                .iter()
                .zip(terms)
                .fold(E::ZERO, |sum, (&coefficient, term)| {
                    sum + coefficient * term
                });
            result[i] = next[i] - current[i] - change;
        }
        result[REGISTERS] = next[REGISTERS] - E::from(CLOCK_MULTIPLIER) * current[REGISTERS];
    }
}

struct RegisterProver {
    options: ProofOptions,
    statement: Statement,
}

impl Prover for RegisterProver {
    type BaseField = Felt;
    type Air = RegisterAir;
    type Trace = TraceTable<Felt>;
    type HashFn = Hash;
    type VC = Commitment;
    type RandomCoin = DefaultRandomCoin<Hash>;
    type TraceLde<E: FieldElement<BaseField = Felt>> = DefaultTraceLde<E, Hash, Commitment>;
    type ConstraintCommitment<E: FieldElement<BaseField = Felt>> =
        DefaultConstraintCommitment<E, Hash, Commitment>;
    type ConstraintEvaluator<'a, E: FieldElement<BaseField = Felt>> =
        DefaultConstraintEvaluator<'a, RegisterAir, E>;

    fn get_pub_inputs(&self, _: &Self::Trace) -> Statement {
        self.statement.clone()
    }

    fn options(&self) -> &ProofOptions {
        &self.options
    }

    fn new_trace_lde<E: FieldElement<BaseField = Felt>>(
        &self,
        info: &TraceInfo,
        main: &ColMatrix<Felt>,
        domain: &StarkDomain<Felt>,
        partitions: PartitionOptions,
    ) -> (Self::TraceLde<E>, TracePolyTable<E>) {
        DefaultTraceLde::new(info, main, domain, partitions)
    }

    fn build_constraint_commitment<E: FieldElement<BaseField = Felt>>(
        &self,
        trace: CompositionPolyTrace<E>,
        columns: usize,
        domain: &StarkDomain<Felt>,
        partitions: PartitionOptions,
    ) -> (Self::ConstraintCommitment<E>, CompositionPoly<E>) {
        DefaultConstraintCommitment::new(trace, columns, domain, partitions)
    }

    fn new_evaluator<'a, E: FieldElement<BaseField = Felt>>(
        &self,
        air: &'a RegisterAir,
        aux: Option<AuxRandElements<E>>,
        coefficients: ConstraintCompositionCoefficients<E>,
    ) -> Self::ConstraintEvaluator<'a, E> {
        DefaultConstraintEvaluator::new(air, aux, coefficients)
    }
}

pub(crate) fn proof_options() -> ProofOptions {
    ProofOptions::new(
        40,
        16,
        0,
        FieldExtension::Cubic,
        4,
        31,
        BatchingMethod::Linear,
        BatchingMethod::Linear,
    )
}

fn trace_length(steps: usize) -> usize {
    (steps + 1).next_power_of_two().max(8)
}

pub fn prove(source: &str, steps: usize, execution: &Execution) -> Result<Vec<u8>> {
    let output = *execution.states.last().expect("initial state");
    let mut trace = TraceTable::new(TRACE_WIDTH, trace_length(steps));
    // Winterfell's DEEP composer requires at least one full-degree column.
    let mut clock = Felt::ONE;
    for step in 0..trace.length() {
        let registers = execution.states.get(step).copied().unwrap_or(output);
        for (column, value) in registers.into_iter().enumerate() {
            trace.set(column, step, value);
        }
        trace.set(REGISTERS, step, clock);
        clock *= CLOCK_MULTIPLIER;
    }
    let statement = Statement {
        program: Hash::hash(source.as_bytes()).as_bytes(),
        steps,
        output,
        schedule: execution.schedule.clone(),
    };
    let prover = RegisterProver {
        options: proof_options(),
        statement,
    };
    Ok(prover
        .prove(trace)
        .map_err(|error| anyhow!("STARK prover: {error}"))?
        .to_bytes())
}

pub fn verify(
    source: &str,
    program: &Program,
    steps: usize,
    output: &[String; REGISTERS],
    bytes: &[u8],
) -> Result<()> {
    vm::validate_steps(steps)?;
    ensure!(bytes.len() <= MAX_PROOF_BYTES, "proof exceeds size limit");
    let proof =
        Proof::from_bytes(bytes).map_err(|error| anyhow!("invalid proof encoding: {error}"))?;
    let info = proof.trace_info();
    ensure!(
        info.length() == trace_length(steps)
            && info.width() == TRACE_WIDTH
            && !info.is_multi_segment()
            && info.meta().is_empty(),
        "proof trace has the wrong layout"
    );
    let statement = Statement {
        program: Hash::hash(source.as_bytes()).as_bytes(),
        steps,
        output: vm::parse_output(output)?,
        schedule: vm::public_schedule(program, steps),
    };
    let policy = AcceptableOptions::OptionSet(vec![proof_options()]);
    winterfell::verify::<RegisterAir, Hash, DefaultRandomCoin<Hash>, Commitment>(
        proof, statement, &policy,
    )
    .map_err(|error| anyhow!("STARK verification failed: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_program_steps_output_and_proof_are_bound() {
        let source =
            "MOV r0, -1\nADD r1, r0, 2\nMUL r2, r0, r1\nSUB r0, r1, 2\nJMP 6\nMOV r0, 9\nNOP\nHALT";
        let program = vm::parse(source).unwrap();
        let execution = vm::execute(&program, 15).unwrap();
        let output = vm::display(*execution.states.last().unwrap());
        assert_eq!(
            output,
            ["18446744069414584320", "1", "18446744069414584320"]
        );
        assert!(execution.halted);
        let proof = prove(source, 15, &execution).unwrap();
        verify(source, &program, 15, &output, &proof).unwrap();
        assert!(verify(source, &program, 14, &output, &proof).is_err());
        let changed_source = source.replace("MOV r0, 9", "MOV r0, 8");
        assert!(
            verify(
                &changed_source,
                &vm::parse(&changed_source).unwrap(),
                15,
                &output,
                &proof
            )
            .is_err()
        );
        let mut wrong_output = output.clone();
        wrong_output[0] = "4".into();
        assert!(verify(source, &program, 15, &wrong_output, &proof).is_err());
        let mut changed_proof = proof;
        let midpoint = changed_proof.len() / 2;
        changed_proof[midpoint] ^= 1;
        assert!(verify(source, &program, 15, &output, &changed_proof).is_err());
    }

    #[test]
    fn constant_trace_and_loop_prove() {
        for (source, steps) in [("HALT", 1), ("ADD r0, r0, 1\nJMP 0", 25)] {
            let program = vm::parse(source).unwrap();
            let execution = vm::execute(&program, steps).unwrap();
            let output = vm::display(*execution.states.last().unwrap());
            let proof = prove(source, steps, &execution).unwrap();
            verify(source, &program, steps, &output, &proof).unwrap();
        }
    }
}
