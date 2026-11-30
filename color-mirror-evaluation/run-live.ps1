param(
  [string]$CaseId = 'F01',
  [string]$Endpoint,
  [string]$Model
)
$ErrorActionPreference = 'Stop'
if (-not $Endpoint) { $Endpoint = Read-Host '输入完整 HTTPS Chat Completions 地址' }
if (-not $Model) { $Model = Read-Host '输入该账号可调用的模型名' }
$caseArguments = foreach ($id in $CaseId.Split(',')) {
  '--case'
  $id.Trim()
}
Write-Host "使用 $Model 评测用例 $CaseId"
$secureKey = Read-Host '输入 API 密钥（隐藏输入）' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
$previous = @{}
foreach ($name in 'CM_AI_CHAT_URL', 'CM_AI_MODEL', 'CM_AI_API_KEY') {
  $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
try {
  $env:CM_AI_CHAT_URL = $endpoint
  $env:CM_AI_MODEL = $model
  $env:CM_AI_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  & node (Join-Path $PSScriptRoot 'src/run-evaluation.mjs') --live @caseArguments
  if ($LASTEXITCODE -ne 0) { throw '联调未成功，查看终端状态与 reports 目录。' }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  foreach ($name in $previous.Keys) {
    if ($null -eq $previous[$name]) {
      Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
    } else {
      [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process')
    }
  }
}
