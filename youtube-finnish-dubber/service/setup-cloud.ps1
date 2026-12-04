$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
if (-not (Test-Path ".venv\Scripts\python.exe")) {
    throw "Run .\setup.ps1 first to create the Python environment."
}
& ".\.venv\Scripts\python.exe" -m pip install -r requirements-cloud.txt
if ($LASTEXITCODE -ne 0) { throw "Cloud SDK installation failed." }
Write-Host "Optional cloud SDKs installed. Add credentials to a local .env file and restart the service."
