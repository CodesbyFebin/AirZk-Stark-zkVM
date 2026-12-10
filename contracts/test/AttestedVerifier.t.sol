// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import "../AttestedVerifier.sol";
import {SP1Verifier} from "../verifiers/v6.1.0/SP1VerifierGroth16.sol";

/// @dev A verifier which advertises the correct hash but accepts arbitrary input.
contract PermissiveVerifier is IAirZkSealVerifier {
    function VERIFIER_HASH() external pure returns (bytes32) {
        return 0x4388a21c687fdd5f218d7e3d13190cac4c5355818d3605fd5fb811df468ee696;
    }

    function verifyProof(bytes32, bytes calldata, bytes calldata) external pure {}
}

contract AttestedVerifierTest {
    bytes32 private constant KEY = bytes32(uint256(7));

    function testRealVerifierRejectsInvalidSeal() external {
        AttestedVerifier registry = new AttestedVerifier(IAirZkSealVerifier(address(new SP1Verifier())), KEY);
        bytes32[] memory claims = new bytes32[](1);
        claims[0] = bytes32(uint256(1));
        bytes memory seal = abi.encodePacked(
            hex"4388a21c",
            uint256(0),
            bytes32(0x002f850ee998974d6cc00e50cd0814b098c05bfade466d28573240d057f25352),
            new bytes(288)
        );
        (bool accepted,) = address(registry).call(abi.encodeCall(AttestedVerifier.attest, (claims, seal)));
        require(!accepted && !registry.attested(claims[0]), "invalid Groth16 proof accepted");
    }

    function testRejectsUnsortedAndDuplicateClaimsBeforeProofVerification() external {
        AttestedVerifier registry = new AttestedVerifier(IAirZkSealVerifier(address(new SP1Verifier())), KEY);
        bytes32[] memory claims = new bytes32[](2);
        claims[0] = bytes32(uint256(2));
        claims[1] = bytes32(uint256(1));
        (bool accepted, bytes memory failure) =
            address(registry).call(abi.encodeCall(AttestedVerifier.attest, (claims, bytes(""))));
        require(!accepted && bytes4(failure) == AttestedVerifier.InvalidBatch.selector, "unsorted claims");
        claims[1] = claims[0];
        (accepted, failure) = address(registry).call(abi.encodeCall(AttestedVerifier.attest, (claims, bytes(""))));
        require(!accepted && bytes4(failure) == AttestedVerifier.InvalidBatch.selector, "duplicate claims");
    }

    function testRejectsImpersonatedVerifier() external {
        try new AttestedVerifier(new PermissiveVerifier(), KEY) {
            revert("permissive verifier accepted");
        } catch (bytes memory failure) {
            require(bytes4(failure) == AttestedVerifier.InvalidVerifier.selector, "wrong error");
        }
    }
}
