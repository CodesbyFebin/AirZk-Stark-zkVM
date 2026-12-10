"""Run the vendored inference engine and emit an input/output token transcript."""

import argparse
import json
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("weights", type=Path)
    parser.add_argument("--prompt-file", required=True, type=Path)
    parser.add_argument("--compression", choices=("4bit", "8bit"))
    parser.add_argument("--max-new-tokens", type=int, default=64, choices=range(1, 513), metavar="1..512")
    parser.add_argument("--context-length", type=int, default=2048)
    args = parser.parse_args()
    weights = args.weights.resolve(strict=True)
    if weights.suffix == ".safetensors":
        weights = weights.parent
    if not (weights / "config.json").is_file():
        parser.error("weights must be a local model directory with config.json and tokenizer files")
    if not (1 <= args.context_length <= 32768):
        parser.error("context length must be between 1 and 32768")
    prompt = args.prompt_file.read_text(encoding="utf-8")

    repo = Path(__file__).resolve().parents[1]
    sys.path.insert(0, str(repo / "vendor/airllm-main/air_llm"))
    from airllm import AutoModel

    options = {"compression": args.compression} if args.compression else {}
    # Upstream libraries may print progress while loading or generating.
    output = sys.stdout
    sys.stdout = sys.stderr
    try:
        model = AutoModel.from_pretrained(str(weights), **options)
        tokens = model.tokenizer(
            [prompt], return_tensors="pt", return_attention_mask=False,
            truncation=True, max_length=args.context_length,
        )["input_ids"]
        generated = model.generate(
            tokens.to(model.device), max_new_tokens=args.max_new_tokens,
            do_sample=False, return_dict_in_generate=True, use_cache=True,
        ).sequences[0].tolist()
        prompt_tokens = tokens[0].tolist()
        new_tokens = generated[len(prompt_tokens):]
        decoded = model.tokenizer.decode(new_tokens, skip_special_tokens=True)
    finally:
        sys.stdout = output
    print(json.dumps({
        "kind": "inference_transcript",
        "model": weights.name,
        "compression": args.compression,
        "inputTokens": prompt_tokens,
        "generatedTokens": new_tokens,
        "text": decoded,
        "proof": None,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
