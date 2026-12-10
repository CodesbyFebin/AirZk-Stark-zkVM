"""Regression tests for the staged calldata and stricter receipt checks."""
import copy
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("settle", Path(__file__).resolve().parents[1] / "sepolia-run/settle.py")
settle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(settle)


class SettlementTests(unittest.TestCase):
    def setUp(self):
        batch, _, _ = settle.preflight_inputs()
        self.claim, = batch["claims"]
        self.digest = batch["digest"]
        self.receipt = {"status": "0x1", "logs": [
            {"address": settle.REGISTRY.lower(), "topics": [settle.CLAIM_EVENT, self.claim, self.digest], "data": "0x"},
            {"address": settle.REGISTRY, "topics": [settle.BATCH_EVENT, self.digest], "data": "0x" + settle.word(1).hex()},
        ]}

    def test_staged_calldata(self):
        _, calldata, _ = settle.preflight_inputs()
        self.assertEqual(len(bytes.fromhex(calldata[2:])), 548)

    def test_exact_receipt(self):
        self.assertEqual(settle.verify_events(self.receipt, self.claim, self.digest)["claim"], self.receipt["logs"][:1])

    def test_receipt_rejects_wrong_registry_topic_count_or_status(self):
        for field, value, index in [
            ("address", "0x" + "11" * 20, 0),
            ("topics", [settle.CLAIM_EVENT, self.digest, self.claim], 0),
            ("topics", [settle.BATCH_EVENT + "00", self.digest], 1),
            ("data", "0x" + settle.word(2).hex(), 1),
        ]:
            with self.subTest(field=field, index=index):
                candidate = copy.deepcopy(self.receipt)
                candidate["logs"][index][field] = value
                with self.assertRaises(ValueError):
                    settle.verify_events(candidate, self.claim, self.digest)
        self.receipt["status"] = "0x0"
        with self.assertRaises(ValueError):
            settle.verify_events(self.receipt, self.claim, self.digest)


if __name__ == "__main__":
    unittest.main()
