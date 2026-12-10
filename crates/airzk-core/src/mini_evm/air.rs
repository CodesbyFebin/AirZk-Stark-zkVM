use anyhow::{Result, anyhow, ensure};
use winterfell::crypto::{DefaultRandomCoin, Digest, Hasher, MerkleTree, hashers::Blake3_256};
use winterfell::math::{FieldElement, ToElements, fields::f64::BaseElement as Felt};
use winterfell::{
    AcceptableOptions, Air, AirContext, Assertion, AuxRandElements, CompositionPoly,
    CompositionPolyTrace, ConstraintCompositionCoefficients, DefaultConstraintCommitment,
    DefaultConstraintEvaluator, DefaultTraceLde, EvaluationFrame, PartitionOptions, Proof,
    ProofOptions, Prover, StarkDomain, TraceInfo, TracePolyTable, TraceTable,
    TransitionConstraintDegree, matrix::ColMatrix,
};

use super::{
    LIMBS, OUTPUT, Plan, PublicInputs, STORAGE_START, Update, WORDS, Word, apply, parse_word,
};

const WIDTH: usize = WORDS * LIMBS + 1;
const CLOCK: usize = WIDTH - 1;
const PERIODIC_COLS: usize = WORDS * (LIMBS + WORDS);
const FACTOR: Felt = Felt::new(2);
type Hash = Blake3_256<Felt>;
type Commitment = MerkleTree<Hash>;

#[derive(Clone)]
struct Statement {
    code_hash: [u8; 32],
    rows: Vec<[Update; WORDS]>,
    returned: bool,
    results: Vec<Word>,
}

impl Statement {
    fn new(code: &[u8], rows: &[[Update; WORDS]], public: &PublicInputs) -> Result<Self> {
        let results = public
            .storage
            .iter()
            .map(|word| parse_word(word))
            .chain([public
                .return_data
                .as_deref()
                .map(parse_word)
                .unwrap_or(Ok([0; LIMBS]))])
            .collect::<Result<Vec<_>>>()?;
        Ok(Self {
            code_hash: Hash::hash(code).as_bytes(),
            rows: rows.to_vec(),
            returned: public.return_data.is_some(),
            results,
        })
    }
}

impl ToElements<Felt> for Statement {
    fn to_elements(&self) -> Vec<Felt> {
        let mut elements = vec![
            Felt::new(self.rows.len() as u64),
            Felt::new(u64::from(self.returned)),
        ];
        elements.extend(
            self.code_hash
                .chunks_exact(4)
                .map(|bytes| Felt::new(u64::from(u32::from_le_bytes(bytes.try_into().unwrap())))),
        );
        elements.extend(
            self.results
                .iter()
                .flatten()
                .map(|&limb| Felt::new(u64::from(limb))),
        );
        elements
    }
}

struct EvmAir {
    context: AirContext<Felt>,
    statement: Statement,
}

impl Air for EvmAir {
    type BaseField = Felt;
    type PublicInputs = Statement;

    fn new(info: TraceInfo, statement: Statement, options: ProofOptions) -> Self {
        let mut degrees =
            vec![TransitionConstraintDegree::with_cycles(1, vec![info.length()]); CLOCK];
        degrees.push(TransitionConstraintDegree::new(1));
        let assertions = WIDTH + statement.results.len() * LIMBS;
        Self {
            context: AirContext::new(info, degrees, assertions, options),
            statement,
        }
    }

    fn context(&self) -> &AirContext<Felt> {
        &self.context
    }

    fn get_periodic_column_values(&self) -> Vec<Vec<Felt>> {
        let length = self.trace_length();
        let mut columns = vec![vec![Felt::ZERO; length]; PERIODIC_COLS];
        for (step, row) in self
            .statement
            .rows
            .iter()
            .copied()
            .chain(std::iter::repeat_with(|| std::array::from_fn(Update::Copy)))
            .take(length)
            .enumerate()
        {
            for (slot, update) in row.into_iter().enumerate() {
                let offset = slot * (LIMBS + WORDS);
                match update {
                    Update::Copy(source) => columns[offset + LIMBS + source][step] = Felt::ONE,
                    Update::Immediate(word) => {
                        for (limb, value) in word.into_iter().enumerate() {
                            columns[offset + limb][step] = Felt::new(u64::from(value));
                        }
                    }
                }
            }
        }
        columns
    }

    fn evaluate_transition<E: FieldElement<BaseField = Felt>>(
        &self,
        frame: &EvaluationFrame<E>,
        periodic: &[E],
        result: &mut [E],
    ) {
        let (current, next) = (frame.current(), frame.next());
        for slot in 0..WORDS {
            let offset = slot * (LIMBS + WORDS);
            for limb in 0..LIMBS {
                let mut value = periodic[offset + limb];
                for source in 0..WORDS {
                    value += periodic[offset + LIMBS + source] * current[source * LIMBS + limb];
                }
                result[slot * LIMBS + limb] = next[slot * LIMBS + limb] - value;
            }
        }
        result[CLOCK] = next[CLOCK] - current[CLOCK] * E::from(FACTOR);
    }

    fn get_assertions(&self) -> Vec<Assertion<Felt>> {
        let mut assertions: Vec<_> = (0..CLOCK)
            .map(|column| Assertion::single(column, 0, Felt::ZERO))
            .collect();
        assertions.push(Assertion::single(CLOCK, 0, Felt::ONE));
        let last = self.trace_length() - 1;
        for (slot, word) in (STORAGE_START..=OUTPUT).zip(&self.statement.results) {
            for (limb, &value) in word.iter().enumerate() {
                assertions.push(Assertion::single(
                    slot * LIMBS + limb,
                    last,
                    Felt::new(u64::from(value)),
                ));
            }
        }
        assertions
    }
}

struct EvmProver {
    options: ProofOptions,
    statement: Statement,
}

impl Prover for EvmProver {
    type BaseField = Felt;
    type Air = EvmAir;
    type Trace = TraceTable<Felt>;
    type HashFn = Hash;
    type VC = Commitment;
    type RandomCoin = DefaultRandomCoin<Hash>;
    type TraceLde<E: FieldElement<BaseField = Felt>> = DefaultTraceLde<E, Hash, Commitment>;
    type ConstraintCommitment<E: FieldElement<BaseField = Felt>> =
        DefaultConstraintCommitment<E, Hash, Commitment>;
    type ConstraintEvaluator<'a, E: FieldElement<BaseField = Felt>> =
        DefaultConstraintEvaluator<'a, EvmAir, E>;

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
        air: &'a EvmAir,
        aux: Option<AuxRandElements<E>>,
        coefficients: ConstraintCompositionCoefficients<E>,
    ) -> Self::ConstraintEvaluator<'a, E> {
        DefaultConstraintEvaluator::new(air, aux, coefficients)
    }
}

fn trace_length(steps: usize) -> usize {
    (steps + 1).next_power_of_two().max(8)
}

pub(super) fn prove(code: &[u8], plan: &Plan) -> Result<Vec<u8>> {
    let length = trace_length(plan.rows.len());
    let mut trace = TraceTable::new(WIDTH, length);
    let mut words = [[0; LIMBS]; WORDS];
    let mut clock = Felt::ONE;
    for step in 0..length {
        for (column, value) in words.iter().flatten().enumerate() {
            trace.set(column, step, Felt::new(u64::from(*value)));
        }
        trace.set(CLOCK, step, clock);
        clock *= FACTOR;
        if let Some(updates) = plan.rows.get(step) {
            words = apply(words, updates);
        }
    }
    let prover = EvmProver {
        options: crate::stark::proof_options(),
        statement: Statement::new(code, &plan.rows, &plan.output)?,
    };
    Ok(prover
        .prove(trace)
        .map_err(|error| anyhow!("mini-EVM proving failed: {error}"))?
        .to_bytes())
}

pub(super) fn verify(
    code: &[u8],
    rows: &[[Update; WORDS]],
    public: &PublicInputs,
    bytes: &[u8],
) -> Result<()> {
    let proof =
        Proof::from_bytes(bytes).map_err(|error| anyhow!("invalid mini-EVM proof: {error}"))?;
    let info = proof.trace_info();
    ensure!(
        info.length() == trace_length(rows.len())
            && info.width() == WIDTH
            && !info.is_multi_segment()
            && info.meta().is_empty(),
        "invalid mini-EVM trace layout"
    );
    winterfell::verify::<EvmAir, Hash, DefaultRandomCoin<Hash>, Commitment>(
        proof,
        Statement::new(code, rows, public)?,
        &AcceptableOptions::OptionSet(vec![crate::stark::proof_options()]),
    )
    .map_err(|error| anyhow!("mini-EVM verification failed: {error}"))
}
