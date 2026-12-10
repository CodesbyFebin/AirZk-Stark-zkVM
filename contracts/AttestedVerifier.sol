// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {SP1Verifier} from "./verifiers/v6.1.0/SP1VerifierGroth16.sol";

interface IAirZkSealVerifier {
    function VERIFIER_HASH() external view returns (bytes32);
    function verifyProof(bytes32 programVKey, bytes calldata publicValues, bytes calldata proofBytes) external view;
}

/// @notice AirZk claim registry for canonically ordered claim batches.
/// @dev The constructor pins the SP1 v6.1.0 Groth16 runtime and verifier hash.
/// The program verification key and verifier address are immutable.
contract AttestedVerifier {
    uint256 public constant MAX_BATCH = 128;
    bytes32 public constant DOMAIN = keccak256("AirZk/AttestedVerifier/v1");
    bytes32 public constant GROTH16_VERIFIER_HASH =
        0x4388a21c687fdd5f218d7e3d13190cac4c5355818d3605fd5fb811df468ee696;
    uint256 public constant SEAL_BYTES = 356;

    IAirZkSealVerifier public immutable verifier;
    bytes32 public immutable programVKey;
    mapping(bytes32 claim => bool verified) public attested;

    error InvalidVerifier();
    error InvalidBatch();
    error InvalidProof();

    event BatchAttested(bytes32 indexed batchDigest, uint256 count);
    event ClaimAttested(bytes32 indexed claim, bytes32 indexed batchDigest);

    constructor(IAirZkSealVerifier verifier_, bytes32 programVKey_) {
        if (
            address(verifier_).codehash != keccak256(type(SP1Verifier).runtimeCode) || programVKey_ == bytes32(0)
                || verifier_.VERIFIER_HASH() != GROTH16_VERIFIER_HASH
        ) revert InvalidVerifier();
        verifier = verifier_;
        programVKey = programVKey_;
    }

    function attest(bytes32[] calldata claims, bytes calldata proof) external {
        uint256 count = claims.length;
        if (count == 0 || count > MAX_BATCH) revert InvalidBatch();
        for (uint256 i; i < count; ++i) {
            if (claims[i] == bytes32(0) || (i != 0 && claims[i - 1] >= claims[i])) revert InvalidBatch();
        }
        if (proof.length != SEAL_BYTES || bytes4(proof[:4]) != bytes4(GROTH16_VERIFIER_HASH)) {
            revert InvalidProof();
        }
        bytes32 digest = keccak256(abi.encode(DOMAIN, block.chainid, address(this), claims));
        // Keep the verifier interface view so Solidity uses a static call.
        verifier.verifyProof(programVKey, abi.encodePacked(digest), proof);
        for (uint256 i; i < count; ++i) {
            if (!attested[claims[i]]) {
                attested[claims[i]] = true;
                emit ClaimAttested(claims[i], digest);
            }
        }
        emit BatchAttested(digest, count);
    }
}
