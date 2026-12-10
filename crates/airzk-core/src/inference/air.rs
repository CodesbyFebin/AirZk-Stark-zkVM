//! Winterfell constraints for the byte sponge used by Rpo256::hash.
use anyhow::{Result, anyhow, ensure};
use miden_crypto::{Felt as MidenFelt, hash::rpo::Rpo256};
use winterfell::crypto::{DefaultRandomCoin, MerkleTree, hashers::Blake3_256};
use winterfell::math::{FieldElement, StarkField, ToElements, fields::f64::BaseElement as Felt};
use winterfell::{
    AcceptableOptions, Air, AirContext, Assertion, AuxRandElements, CompositionPoly,
    CompositionPolyTrace, ConstraintCompositionCoefficients, DefaultConstraintCommitment,
    DefaultConstraintEvaluator, DefaultTraceLde, EvaluationFrame, PartitionOptions, Proof,
    ProofOptions, Prover, StarkDomain, TraceInfo, TracePolyTable, TraceTable,
    TransitionConstraintDegree, matrix::ColMatrix,
};

const WIDTH: usize = Rpo256::STATE_WIDTH;
const RATE: usize = Rpo256::RATE_RANGE.end - Rpo256::RATE_RANGE.start;
const ROUNDS: usize = Rpo256::NUM_ROUNDS;
const CYCLE: usize = ROUNDS + 1;
const BYTES_PER_ELEMENT: usize = 7;
const DIGEST: usize = Rpo256::DIGEST_RANGE.end - Rpo256::DIGEST_RANGE.start;

type Hash = Blake3_256<Felt>;
type Commitment = MerkleTree<Hash>;

#[derive(Clone)]
struct Statement {
    blocks: Vec<[Felt; RATE]>,
    capacity: Felt,
    digest: [Felt; DIGEST],
    byte_count: usize,
}

impl Statement {
    fn new(bytes: &[u8], commitment: &str) -> Result<Self> {
        let digest = crate::hexutil::bytes(commitment, "RPO digest", Some(32))?;
        let mut words = [Felt::ZERO; DIGEST];
        for (word, encoded) in words.iter_mut().zip(digest.chunks_exact(8)) {
            let value = u64::from_le_bytes(encoded.try_into().unwrap());
            ensure!(value < Felt::MODULUS, "noncanonical RPO digest element");
            *word = Felt::new(value);
        }
        // The byte sponge overwrites the rate, and encodes the final byte chunk
        // with a terminator before padding the remainder of the block with zeroes.
        let count = bytes.len().div_ceil(BYTES_PER_ELEMENT);
        let mut blocks = vec![[Felt::ZERO; RATE]; count.div_ceil(RATE)];
        for (i, chunk) in bytes.chunks(BYTES_PER_ELEMENT).enumerate() {
            let mut encoded = [0; 8];
            encoded[..chunk.len()].copy_from_slice(chunk);
            if i + 1 == count {
                encoded[chunk.len()] = 1;
            }
            blocks[i / RATE][i % RATE] = Felt::new(u64::from_le_bytes(encoded));
        }
        Ok(Self {
            blocks,
            capacity: Felt::new((RATE + count % RATE) as u64),
            digest: words,
            byte_count: bytes.len(),
        })
    }

    fn final_row(&self) -> usize {
        self.blocks.len() * CYCLE
    }

    fn trace_len(&self) -> usize {
        (self.final_row() + 1).next_power_of_two()
    }
}

impl ToElements<Felt> for Statement {
    fn to_elements(&self) -> Vec<Felt> {
        let mut elements = vec![Felt::new(self.byte_count as u64)];
        elements.extend(self.digest);
        elements.extend(self.blocks.iter().flatten().copied());
        elements
    }
}

struct TranscriptAir {
    context: AirContext<Felt>,
    statement: Statement,
    mds: [[Felt; WIDTH]; WIDTH],
}

impl Air for TranscriptAir {
    type BaseField = Felt;
    type PublicInputs = Statement;

    fn new(info: TraceInfo, statement: Statement, options: ProofOptions) -> Self {
        let degree = TransitionConstraintDegree::with_cycles(7, vec![CYCLE]);
        let mds = Rpo256::MDS.map(|row| row.map(|x| Felt::new(x.as_int())));
        Self {
            context: AirContext::new(info, vec![degree; WIDTH], WIDTH + DIGEST, options),
            statement,
            mds,
        }
    }

    fn context(&self) -> &AirContext<Felt> {
        &self.context
    }

    fn get_periodic_column_values(&self) -> Vec<Vec<Felt>> {
        let mut values = vec![vec![Felt::ZERO; CYCLE]; 1 + 2 * WIDTH];
        values[0][0] = Felt::ONE;
        for round in 0..ROUNDS {
            for j in 0..WIDTH {
                values[1 + j][round + 1] = Felt::new(Rpo256::ARK1[round][j].as_int());
                values[1 + WIDTH + j][round + 1] = Felt::new(Rpo256::ARK2[round][j].as_int());
            }
        }
        let mut input = vec![vec![Felt::ZERO; self.trace_length()]; RATE];
        for (block, words) in self.statement.blocks.iter().enumerate() {
            for (column, &word) in input.iter_mut().zip(words) {
                column[block * CYCLE] = word;
            }
        }
        values.extend(input);
        values
    }

    fn evaluate_transition<E: FieldElement<BaseField = Felt>>(
        &self,
        frame: &EvaluationFrame<E>,
        periodic: &[E],
        result: &mut [E],
    ) {
        let (current, next) = (frame.current(), frame.next());
        let absorb = periodic[0];
        let dot = |row: usize, input: &[E]| {
            self.mds[row]
                .iter()
                .zip(input)
                .fold(E::ZERO, |sum, (&coefficient, &value)| {
                    sum + E::from(coefficient) * value
                })
        };
        let first: [E; WIDTH] = std::array::from_fn(|i| seventh(dot(i, current) + periodic[1 + i]));
        for (i, constraint) in result.iter_mut().enumerate() {
            // Raising the next state to the seventh power enforces the inverse
            // S-box without putting its large exponent in the AIR.
            let round = seventh(next[i]) - dot(i, &first) - periodic[1 + WIDTH + i];
            let absorbed = if Rpo256::RATE_RANGE.contains(&i) {
                periodic[1 + 2 * WIDTH + i - Rpo256::RATE_RANGE.start]
            } else {
                current[i]
            };
            *constraint = (E::ONE - absorb) * round + absorb * (next[i] - absorbed);
        }
    }

    fn get_assertions(&self) -> Vec<Assertion<Felt>> {
        let initial = (0..WIDTH).map(|i| {
            let value = if i == Rpo256::CAPACITY_RANGE.start {
                self.statement.capacity
            } else {
                Felt::ZERO
            };
            Assertion::single(i, 0, value)
        });
        let digest = Rpo256::DIGEST_RANGE
            .zip(self.statement.digest)
            .map(|(i, word)| Assertion::single(i, self.statement.final_row(), word));
        initial.chain(digest).collect()
    }
}

fn seventh<E: FieldElement>(x: E) -> E {
    let square = x.square();
    square.square() * square * x
}

struct RpoProver {
    options: ProofOptions,
    statement: Statement,
}

impl Prover for RpoProver {
    type BaseField = Felt;
    type Air = TranscriptAir;
    type Trace = TraceTable<Felt>;
    type HashFn = Hash;
    type VC = Commitment;
    type RandomCoin = DefaultRandomCoin<Hash>;
    type TraceLde<E: FieldElement<BaseField = Felt>> = DefaultTraceLde<E, Hash, Commitment>;
    type ConstraintCommitment<E: FieldElement<BaseField = Felt>> =
        DefaultConstraintCommitment<E, Hash, Commitment>;
    type ConstraintEvaluator<'a, E: FieldElement<BaseField = Felt>> =
        DefaultConstraintEvaluator<'a, TranscriptAir, E>;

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
        air: &'a TranscriptAir,
        aux: Option<AuxRandElements<E>>,
        coefficients: ConstraintCompositionCoefficients<E>,
    ) -> Self::ConstraintEvaluator<'a, E> {
        DefaultConstraintEvaluator::new(air, aux, coefficients)
    }
}

pub(super) fn prove(input: &[u8], digest: &str) -> Result<Vec<u8>> {
    let statement = Statement::new(input, digest)?;
    let mut trace = TraceTable::new(WIDTH, statement.trace_len());
    let mut state = [MidenFelt::new(0); WIDTH];
    state[Rpo256::CAPACITY_RANGE.start] = MidenFelt::new(statement.capacity.as_int());
    let empty = [Felt::ZERO; RATE];
    for step in 0..statement.trace_len() {
        for (column, word) in state.iter().enumerate() {
            trace.set(column, step, Felt::new(word.as_int()));
        }
        let phase = step % CYCLE;
        if phase == 0 {
            let words = statement.blocks.get(step / CYCLE).unwrap_or(&empty);
            for (cell, word) in state[Rpo256::RATE_RANGE].iter_mut().zip(words) {
                *cell = MidenFelt::new(word.as_int());
            }
        } else {
            Rpo256::apply_round(&mut state, phase - 1);
        }
    }
    let prover = RpoProver {
        options: crate::stark::proof_options(),
        statement,
    };
    Ok(prover
        .prove(trace)
        .map_err(|e| anyhow!("RPO proving failed: {e}"))?
        .to_bytes())
}

pub(super) fn verify(input: &[u8], digest: &str, bytes: &[u8]) -> Result<()> {
    let statement = Statement::new(input, digest)?;
    let proof = Proof::from_bytes(bytes).map_err(|e| anyhow!("invalid RPO proof: {e}"))?;
    let info = proof.trace_info();
    ensure!(
        info.width() == WIDTH
            && info.length() == statement.trace_len()
            && !info.is_multi_segment()
            && info.meta().is_empty(),
        "invalid RPO trace layout"
    );
    winterfell::verify::<TranscriptAir, Hash, DefaultRandomCoin<Hash>, Commitment>(
        proof,
        statement,
        &AcceptableOptions::OptionSet(vec![crate::stark::proof_options()]),
    )
    .map_err(|e| anyhow!("RPO proof verification failed: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn byte_sponge_matches_reference_padding_at_rate_boundaries() {
        for count in [7, 55, 56, 57, 112] {
            let input: Vec<u8> = (0..count).collect();
            let digest = format!("0x{}", hex::encode(Rpo256::hash(&input).as_bytes()));
            let proof = prove(&input, &digest).unwrap();
            verify(&input, &digest, &proof).unwrap();
        }
    }
}
