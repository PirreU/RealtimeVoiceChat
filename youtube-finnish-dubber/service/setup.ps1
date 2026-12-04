$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw "Python 3.11 is required. Install 64-bit Python 3.11 and retry."
}

python -c "import sys; assert sys.version_info[:2] == (3, 11), f'Python 3.11 required, got {sys.version.split()[0]}'"
if (-not (Test-Path ".venv\Scripts\python.exe")) {
    python -m venv .venv
}
$py = Join-Path $root ".venv\Scripts\python.exe"
& $py -m pip install --upgrade pip
& $py -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw "Python dependency installation failed." }

$env:HF_HUB_DISABLE_SYMLINKS_WARNING = "1"
& $py -c "from huggingface_hub import snapshot_download; snapshot_download('Systran/faster-whisper-base', local_dir='models/faster-whisper-base'); snapshot_download('facebook/nllb-200-distilled-600M', local_dir='models/nllb-200-distilled-600M')"
if ($LASTEXITCODE -ne 0) { throw "Model download failed. Check internet access and model terms, then rerun setup.ps1." }
Write-Host "Local model setup complete. Review README.md for the NLLB non-commercial license and Finnish Windows voice setup."
