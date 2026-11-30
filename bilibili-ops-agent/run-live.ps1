param(
  [ValidateSet('Smoke', 'Full', 'Chat')]
  [string]$Mode = 'Smoke',
  [string]$Endpoint = $env:CM_AI_CHAT_URL,
  [string]$Model = $env:CM_AI_MODEL
)

$ErrorActionPreference = 'Stop'
if (-not $Endpoint) { $Endpoint = Read-Host '输入完整 HTTPS Chat Completions 地址' }
if (-not $Model) { $Model = 'qwen-flash' }
$uri = [uri]$Endpoint
if (-not $uri.IsAbsoluteUri -or $uri.Scheme -cne 'https' -or $uri.UserInfo) {
  throw '地址需为不含凭据的 HTTPS 地址。'
}

$previous = @{}
foreach ($name in 'CM_AI_CHAT_URL', 'CM_AI_MODEL', 'CM_AI_API_KEY') {
  $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
$ptr = [IntPtr]::Zero
$secureKey = $null
try {
  $env:CM_AI_CHAT_URL = $Endpoint
  $env:CM_AI_MODEL = $Model
  if (-not $env:CM_AI_API_KEY) {
    $secureKey = Read-Host '输入模型 API Key（隐藏输入）' -AsSecureString
    if (-not $secureKey.Length) { throw '未输入 API Key。' }
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
    $env:CM_AI_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  }

  switch ($Mode) {
    'Smoke' { & node (Join-Path $PSScriptRoot 'src/evaluate.mjs') --live --smoke }
    'Full'  { & node (Join-Path $PSScriptRoot 'src/evaluate.mjs') --live }
    'Chat'  { & node (Join-Path $PSScriptRoot 'src/cli.mjs') --chat }
  }
  if ($LASTEXITCODE -ne 0) {
    throw '真实模型联调有失败项。请查看终端和本项目 reports 目录。'
  }
} finally {
  if ($ptr -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  }
  if ($secureKey) { $secureKey.Dispose() }
  foreach ($name in $previous.Keys) {
    [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process')
  }
}
