$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
if (-not (Test-Path ".venv\Scripts\python.exe")) {
    throw "Run .\setup.ps1 before starting the companion."
}
if (Test-Path ".env") {
    Get-Content ".env" | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            [Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), "Process")
        }
    }
}
$env:LOCAL_ASR_MODEL = if ($env:LOCAL_ASR_MODEL) { $env:LOCAL_ASR_MODEL } else { "models/faster-whisper-base" }
$env:LOCAL_TRANSLATION_MODEL = if ($env:LOCAL_TRANSLATION_MODEL) { $env:LOCAL_TRANSLATION_MODEL } else { "models/nllb-200-distilled-600M" }
& ".\.venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8765 --no-access-log
