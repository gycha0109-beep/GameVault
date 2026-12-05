# TEST_ONLY — 자체 제작 Windows 시험용 게임 생성, 외부 다운로드 없음
$ErrorActionPreference = 'Stop'
if ($env:GAMEVAULT_TEST_ONLY -ne '1') { throw 'Explicit TEST_ONLY flag required' }
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path $csc)) { throw 'Windows .NET Framework C# compiler missing' }
$out = Join-Path $PSScriptRoot '..\.lab-TEST_ONLY\owned-puzzle'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$exe = Join-Path $out 'OwnedPuzzle.TEST_ONLY.exe'
& $csc /nologo /target:winexe /platform:x64 /optimize+ /r:System.Windows.Forms.dll /r:System.Drawing.dll "/out:$exe" (Join-Path $PSScriptRoot 'OwnedPuzzle.TEST_ONLY.cs')
if ($LASTEXITCODE -ne 0) { throw 'Fixture compilation failed' }
[IO.File]::WriteAllText((Join-Path $out 'private-canary.TEST_ONLY.txt'),'GameVault owned synthetic canary; never a customer asset.')
$zip = Join-Path $out '..\OwnedPuzzle.TEST_ONLY.zip'
Compress-Archive -LiteralPath $exe,(Join-Path $out 'private-canary.TEST_ONLY.txt') -DestinationPath $zip -Force
Get-FileHash -Algorithm SHA256 $zip | Select-Object Algorithm,Hash,Path
