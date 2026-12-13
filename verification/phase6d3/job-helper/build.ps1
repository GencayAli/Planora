$ErrorActionPreference = 'Stop'

# Offline build: installed SDK/reference assemblies only. Never read NuGet configuration.
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path
$output = Join-Path $root '.tooling\phase6d3-job'
$sdkRoot = 'C:\Program Files\dotnet\sdk'
$refRoot = 'C:\Program Files\dotnet\packs\Microsoft.NETCore.App.Ref'
$sdk = Get-ChildItem -LiteralPath $sdkRoot -Directory |
  Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
$reference = Get-ChildItem -LiteralPath $refRoot -Directory |
  Where-Object { $_.Name -like '8.*' } |
  Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
if (-not $sdk -or -not $reference) { throw 'Installed SDK or .NET 8 reference pack unavailable' }
$compiler = Join-Path $sdk.FullName 'Roslyn\bincore\csc.dll'
$assemblies = Join-Path $reference.FullName 'ref\net8.0'
if (-not (Test-Path -LiteralPath $compiler) -or -not (Test-Path -LiteralPath $assemblies)) {
  throw 'Offline compiler or reference assemblies unavailable'
}
New-Item -ItemType Directory -Force -Path $output | Out-Null
$binary = Join-Path $output 'JobProof.dll'
$response = Join-Path $output 'JobProof.rsp'
$source = Join-Path $PSScriptRoot 'Program.cs'
$options = @('/nostdlib+', '/target:exe', '/langversion:latest', "/out:`"$binary`"")
$options += Get-ChildItem -LiteralPath $assemblies -Filter '*.dll' -File | ForEach-Object { "/reference:`"$($_.FullName)`"" }
$options += "`"$source`""
Set-Content -LiteralPath $response -Value $options -Encoding UTF8
& dotnet exec $compiler '/noconfig' "@$response"
if ($LASTEXITCODE -ne 0) { throw "Offline C# compile failed: $LASTEXITCODE" }
$runtime = '{"runtimeOptions":{"tfm":"net8.0","framework":{"name":"Microsoft.NETCore.App","version":"8.0.0"}}}'
Set-Content -LiteralPath (Join-Path $output 'JobProof.runtimeconfig.json') -Value $runtime -Encoding ASCII
Write-Output $binary
