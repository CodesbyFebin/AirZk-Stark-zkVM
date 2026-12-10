use std::{
    ffi::OsString,
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::Command,
};

use anyhow::{Context, Result, bail, ensure};
use clap::ValueEnum;

#[derive(Clone, Copy, Debug, ValueEnum)]
pub enum Backend {
    Native,
    MiniEvm,
    Cairo,
    CairoVm,
    Stwo,
    Jolt,
    Airbender,
    Kakarot,
    Airllm,
}

#[derive(Clone, Copy, Debug, ValueEnum)]
pub enum Tool {
    CairoCompiler,
    CairoRunner,
    CairoVm,
    Stwo,
    StwoRecursive,
    Jolt,
    JoltProof,
    Airbender,
    KakarotBuild,
    Kakarot,
    EthstarkProve,
    EthstarkVerify,
    Airllm,
}

pub fn resolve(input: &Path, backend: Option<Backend>, proving: bool) -> Result<Backend> {
    if let Some(backend) = backend {
        return Ok(backend);
    }
    let extension = input
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let backend = match extension.as_str() {
        "zkasm" => Backend::Native,
        "mevm" => Backend::MiniEvm,
        "cairo" => Backend::Cairo,
        "json" if proving => Backend::Stwo,
        "json" => Backend::CairoVm,
        "elf" => Backend::Jolt,
        "bin" => Backend::Airbender,
        "evm" | "hex" => Backend::Kakarot,
        "safetensors" => Backend::Airllm,
        "" if input.is_dir() => Backend::Airllm,
        _ => bail!(
            "cannot determine input format for {}; specify --backend",
            input.display()
        ),
    };
    Ok(backend)
}

fn absolute_output(path: &Path) -> Result<PathBuf> {
    if path.is_absolute() {
        Ok(path.to_path_buf())
    } else {
        Ok(std::env::current_dir()?.join(path))
    }
}

fn verify_riscv_elf(path: &Path) -> Result<()> {
    let mut header = [0; 20];
    fs::File::open(path)?
        .read_exact(&mut header)
        .context("incomplete ELF header")?;
    ensure!(
        &header[..4] == b"\x7fELF" && header[5] == 1 && header[18..20] == [243, 0],
        "expected a little-endian RISC-V ELF"
    );
    Ok(())
}

pub fn run(backend: Backend, input: &Path, tail: &[OsString]) -> Result<()> {
    let input = input
        .canonicalize()
        .with_context(|| format!("cannot open {}", input.display()))?;
    let arg = input.into_os_string();
    let (tool, mut args) = match backend {
        Backend::Cairo => (Tool::CairoRunner, vec!["--single-file".into(), arg]),
        Backend::CairoVm => (Tool::CairoVm, vec![arg]),
        Backend::Stwo => bail!("use prove for the STWO Cairo backend"),
        Backend::Jolt => {
            verify_riscv_elf(Path::new(&arg))?;
            (Tool::Jolt, vec![arg])
        }
        Backend::Airbender => (Tool::Airbender, vec!["run".into(), "--bin".into(), arg]),
        Backend::Kakarot => (Tool::Kakarot, vec![arg]),
        Backend::Airllm => (Tool::Airllm, vec![arg]),
        Backend::Native | Backend::MiniEvm => unreachable!("the requested VM runs in process"),
    };
    args.extend_from_slice(tail);
    if matches!(backend, Backend::Airllm) {
        let mut child = tool_command(tool)?
            .args(&args)
            .stdout(std::process::Stdio::piped())
            .spawn()?;
        let mut output = Vec::new();
        child
            .stdout
            .take()
            .context("missing inference stdout")?
            .take(crate::MAX_JSON as u64 + 1)
            .read_to_end(&mut output)?;
        if output.len() > crate::MAX_JSON {
            let _ = child.kill();
            let _ = child.wait();
            bail!("inference transcript exceeds size limit");
        }
        ensure!(child.wait()?.success(), "AirLLM inference failed");
        // argparse's help text remains available through the standard routed command.
        if tail.iter().any(|arg| arg == "--help" || arg == "-h") {
            print!("{}", String::from_utf8(output)?);
            return Ok(());
        }
        let transcript: airzk_core::inference::Transcript = serde_json::from_slice(&output)?;
        return crate::print_json(&transcript.seal()?);
    }
    execute(tool, &args)
}

pub fn prove(backend: Backend, input: &Path, output: &Path, tail: &[OsString]) -> Result<()> {
    let input = input
        .canonicalize()
        .with_context(|| format!("cannot open {}", input.display()))?;
    let output = absolute_output(output)?;
    ensure!(
        !output.exists(),
        "output already exists: {}",
        output.display()
    );
    ensure!(
        output.parent().is_some_and(Path::is_dir),
        "output parent directory must exist"
    );
    let (tool, mut args) = match backend {
        Backend::Stwo | Backend::CairoVm => (
            Tool::Stwo,
            vec![
                "--program".into(),
                input.into_os_string(),
                "--proof_path".into(),
                output.clone().into_os_string(),
                "--verify".into(),
            ],
        ),
        Backend::Jolt => {
            verify_riscv_elf(&input)?;
            (
                Tool::JoltProof,
                vec![
                    "prove".into(),
                    input.into_os_string(),
                    output.clone().into_os_string(),
                ],
            )
        }
        Backend::Airbender => (
            Tool::Airbender,
            vec![
                "prove".into(),
                "--bin".into(),
                input.into_os_string(),
                "--output-dir".into(),
                output.parent().unwrap().into(),
                "--output-file".into(),
                output
                    .file_name()
                    .context("missing output filename")?
                    .into(),
            ],
        ),
        Backend::Cairo => {
            bail!("STWO requires a compiled proof-mode Cairo program; use the compiled JSON input")
        }
        Backend::Airllm | Backend::Kakarot => {
            bail!("this adapter currently supports execution without a proof")
        }
        Backend::Native | Backend::MiniEvm => unreachable!("the requested VM proves in process"),
    };
    args.extend_from_slice(tail);
    execute(tool, &args)?;
    ensure!(
        output
            .metadata()
            .is_ok_and(|meta| meta.is_file() && meta.len() != 0),
        "{tool:?} did not write a proof to {}",
        output.display()
    );
    Ok(())
}

pub fn verify(backend: Backend, input: &Path, proof: &Path, tail: &[OsString]) -> Result<()> {
    let input = input.canonicalize()?;
    let proof = proof.canonicalize()?;
    let (tool, mut args) = match backend {
        Backend::Jolt => {
            verify_riscv_elf(&input)?;
            (
                Tool::JoltProof,
                vec![
                    "verify".into(),
                    input.into_os_string(),
                    proof.into_os_string(),
                ],
            )
        }
        Backend::Airbender => (
            Tool::Airbender,
            vec![
                "verify".into(),
                "--bin".into(),
                input.into_os_string(),
                "--proof".into(),
                proof.into_os_string(),
            ],
        ),
        _ => bail!("standalone verification is unavailable for this backend"),
    };
    args.extend_from_slice(tail);
    execute(tool, &args)
}

pub fn compile_cairo0(input: &Path, output: &Path) -> Result<()> {
    let compiler =
        std::env::var_os("AIRZK_CAIRO0_COMPILER").unwrap_or_else(|| "cairo-compile".into());
    let status = Command::new(compiler)
        .arg(input)
        .args(["--proof_mode", "--output"])
        .arg(output)
        .status()
        .context(
            "could not start the Cairo 0 compiler; set AIRZK_CAIRO0_COMPILER to its executable",
        )?;
    ensure!(status.success(), "Cairo 0 compiler exited with {status}");
    Ok(())
}

pub fn source_root() -> PathBuf {
    std::env::var_os("AIRZK_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")))
}

fn tool_command(tool: Tool) -> Result<Command> {
    let root = source_root();
    let vendor = root.join("vendor");
    let (directory, executable, prefix): (&str, &str, &[&str]) = match tool {
        Tool::CairoCompiler => (
            "cairo-main",
            "cargo",
            &[
                "run",
                "--locked",
                "--release",
                "--bin",
                "cairo-compile",
                "--",
            ],
        ),
        Tool::CairoRunner => (
            "cairo-main",
            "cargo",
            &["run", "--locked", "--release", "--bin", "cairo-run", "--"],
        ),
        Tool::CairoVm => (
            "cairo-vm-main",
            "cargo",
            &["run", "--locked", "--bin", "cairo-vm-cli", "--"],
        ),
        Tool::Stwo => (
            "proving-main",
            "cargo",
            &[
                "run",
                "--locked",
                "--release",
                "--bin",
                "stwo-run-and-prove",
                "--",
            ],
        ),
        Tool::StwoRecursive => (
            "proving-main",
            "cargo",
            &[
                "run",
                "--locked",
                "--release",
                "--bin",
                "stwo_run_and_prove_recursive_tree",
                "--",
            ],
        ),
        Tool::Jolt => (
            "jolt-main",
            "cargo",
            &["run", "--locked", "--release", "--bin", "jolt-emu", "--"],
        ),
        Tool::JoltProof => (
            "jolt-main",
            "cargo",
            &[
                "run",
                "--locked",
                "--release",
                "-p",
                "jolt-sdk",
                "--features",
                "host",
                "--example",
                "airzk_elf",
                "--",
            ],
        ),
        Tool::Airbender => (
            "zksync-airbender-main",
            "cargo",
            &[
                "run",
                "--locked",
                "--release",
                "-p",
                "cli",
                "--bin",
                "cli",
                "--",
            ],
        ),
        Tool::KakarotBuild => ("kakarot-main", "make", &["build"]),
        Tool::Kakarot => (
            "kakarot-main",
            "uv",
            &["run", "--locked", "python", "airzk_adapter/runner.py"],
        ),
        Tool::EthstarkProve => (
            "ethSTARK-master",
            "./build/Release/src/starkware/main/rescue/rescue_prover",
            &[],
        ),
        Tool::EthstarkVerify => (
            "ethSTARK-master",
            "./build/Release/src/starkware/main/rescue/rescue_verifier",
            &[],
        ),
        Tool::Airllm => ("airllm-main", "python3", &["../../integrations/airllm.py"]),
    };
    let directory = vendor.join(directory);
    ensure!(
        directory.is_dir(),
        "upstream source directory is missing: {}",
        directory.display()
    );
    let mut command = Command::new(executable);
    command.current_dir(directory).args(prefix);
    Ok(command)
}

pub fn execute(tool: Tool, arguments: &[OsString]) -> Result<()> {
    let status = tool_command(tool)?
        .args(arguments)
        .status()
        .with_context(|| format!("could not start {tool:?}"))?;
    ensure!(status.success(), "{tool:?} exited with {status}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn routes_by_artifact_and_explicit_override() {
        let get = |path, backend, proving| resolve(Path::new(path), backend, proving).unwrap();
        assert!(matches!(get("guest.elf", None, false), Backend::Jolt));
        assert!(matches!(get("vm.json", None, true), Backend::Stwo));
        assert!(matches!(get("vm.json", None, false), Backend::CairoVm));
        assert!(matches!(
            get("custom.bin", Some(Backend::Kakarot), false),
            Backend::Kakarot
        ));
    }
}
