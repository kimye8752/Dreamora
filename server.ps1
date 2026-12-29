$ErrorActionPreference = "Stop"

$port = 8000
$apiKey = $env:GEMINI_API_KEY
$model = if ($env:GEMINI_MODEL) { $env:GEMINI_MODEL } else { "gemini-3.8-flash" }
$allowedOrigin = "http://127.0.0.1:$port"
$projectRoot = $PSScriptRoot

function Send-Response {
  param(
    [System.Net.HttpListenerContext]$Context,
    [int]$StatusCode,
    [string]$ContentType,
    [byte[]]$Body
  )

  $Context.Response.StatusCode = $StatusCode
  $Context.Response.ContentType = $ContentType
  $Context.Response.ContentLength64 = $Body.Length
  $Context.Response.Headers["Cache-Control"] = "no-store"
  $Context.Response.Headers["X-Content-Type-Options"] = "nosniff"
  $Context.Response.Headers["X-Frame-Options"] = "DENY"
  $Context.Response.Headers["Referrer-Policy"] = "no-referrer"
  $Context.Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
  $Context.Response.Headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self' https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://images.unsplash.com; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'"
  if ($Body.Length -gt 0) {
    $Context.Response.OutputStream.Write($Body, 0, $Body.Length)
  }
  $Context.Response.Close()
}

function Send-JsonResponse {
  param(
    [System.Net.HttpListenerContext]$Context,
    [int]$StatusCode,
    [object]$Payload
  )

  $json = ConvertTo-Json -InputObject $Payload -Depth 10 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  Send-Response -Context $Context -StatusCode $StatusCode -ContentType "application/json; charset=utf-8" -Body $bytes
}

function Handle-Request {
  param(
    [System.Net.HttpListenerContext]$Context,
    [string]$ApiKey,
    [string]$Model,
    [string]$Origin,
    [string]$Root
  )

  $request = $Context.Request
  $path = $request.Url.AbsolutePath

  if ($request.Headers["Host"] -ne "127.0.0.1:$port") {
    Send-JsonResponse -Context $Context -StatusCode 403 -Payload @{ error = "Request host is not allowed." }
    return
  }

  if ($request.HttpMethod -eq "GET") {
    $staticFiles = @{
      "/" = @{ Name = "index.html"; Type = "text/html; charset=utf-8" }
      "/index.html" = @{ Name = "index.html"; Type = "text/html; charset=utf-8" }
      "/styles.css" = @{ Name = "styles.css"; Type = "text/css; charset=utf-8" }
      "/script.js" = @{ Name = "script.js"; Type = "text/javascript; charset=utf-8" }
    }
    if (-not $staticFiles.ContainsKey($path)) {
      Send-JsonResponse -Context $Context -StatusCode 404 -Payload @{ error = "Not found." }
      return
    }

    $file = $staticFiles[$path]
    $filePath = Join-Path $Root $file.Name
    $bytes = [System.IO.File]::ReadAllBytes($filePath)
    Send-Response -Context $Context -StatusCode 200 -ContentType $file.Type -Body $bytes
    return
  }

  if ($request.HttpMethod -ne "POST" -or $path -ne "/api/generate-story") {
    Send-JsonResponse -Context $Context -StatusCode 404 -Payload @{ error = "Not found." }
    return
  }

  if ($request.Headers["Origin"] -ne $Origin) {
    Send-JsonResponse -Context $Context -StatusCode 403 -Payload @{ error = "Request origin is not allowed." }
    return
  }

  if ($request.ContentType -notmatch "^application/json(?:\s*;|$)") {
    Send-JsonResponse -Context $Context -StatusCode 415 -Payload @{ error = "Send a JSON request." }
    return
  }

  if ($request.ContentLength64 -le 0 -or $request.ContentLength64 -gt 32768) {
    Send-JsonResponse -Context $Context -StatusCode 413 -Payload @{ error = "The movie notes are too large." }
    return
  }

  $reader = New-Object System.IO.StreamReader($request.InputStream, $request.ContentEncoding)
  try {
    $requestBody = $reader.ReadToEnd()
  } finally {
    $reader.Dispose()
  }

  try {
    $payload = ConvertFrom-Json -InputObject $requestBody -ErrorAction Stop
  } catch {
    Send-JsonResponse -Context $Context -StatusCode 400 -Payload @{ error = "The request was not valid JSON." }
    return
  }

  if ($null -eq $payload -or $payload.prompt -isnot [string] -or $payload.brainstorm -isnot [string] -or $payload.structure -isnot [string]) {
    Send-JsonResponse -Context $Context -StatusCode 400 -Payload @{ error = "Add a movie prompt, notes, and structure." }
    return
  }

  $prompt = $payload.prompt.Trim()
  $brainstorm = $payload.brainstorm.Trim()
  if ($prompt.Length -gt 8000 -or $brainstorm.Length -gt 8000) {
    Send-JsonResponse -Context $Context -StatusCode 413 -Payload @{ error = "Keep the movie prompt and notes under 8,000 characters each." }
    return
  }
  if (-not $prompt -and -not $brainstorm) {
    Send-JsonResponse -Context $Context -StatusCode 400 -Payload @{ error = "Add your movie idea or prompt before generating a draft." }
    return
  }

  if ($payload.structure -notin @("three-act", "five-act")) {
    Send-JsonResponse -Context $Context -StatusCode 400 -Payload @{ error = "Choose a supported story structure." }
    return
  }
  if (-not $ApiKey) {
    Send-JsonResponse -Context $Context -StatusCode 503 -Payload @{ error = "Gemini API key is missing. Set GEMINI_API_KEY before starting the server." }
    return
  }

  $structureName = if ($payload.structure -eq "five-act") { "five-act" } else { "three-act" }
  $systemInstruction = "Write a completely original movie story draft in prose, not a screenplay. Give it a working title and a coherent beginning, middle, and ending. Use the requested story structure and the user's ideas. Write in the same language as the user's prompt or notes. Do not imitate a living author or copy or continue an existing book, film, or story."
  $inputText = @"
Movie prompt:
$prompt

Brainstorm notes:
$brainstorm

Preferred structure: $structureName

Create a polished, self-contained story draft that the writer can revise.
"@
  $apiRequest = @{
    model = $Model
    system_instruction = $systemInstruction
    input = $inputText
    generation_config = @{
      max_output_tokens = 4096
      thinking_level = "low"
    }
    store = $false
  }
  $apiJson = ConvertTo-Json -InputObject $apiRequest -Depth 10 -Compress
  $apiBytes = [System.Text.Encoding]::UTF8.GetBytes($apiJson)
  [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12

  try {
    $geminiResponse = Invoke-RestMethod `
      -Uri "https://generativelanguage.googleapis.com/v1beta/interactions" `
      -Method Post `
      -Headers @{ "x-goog-api-key" = $ApiKey } `
      -ContentType "application/json; charset=utf-8" `
      -Body $apiBytes `
      -TimeoutSec 120 `
      -ErrorAction Stop
  } catch {
    $upstreamStatus = 0
    if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
      $upstreamStatus = [int]$_.Exception.Response.StatusCode
    }
    Write-Host "Gemini request failed (HTTP $upstreamStatus)."
    if ($upstreamStatus -eq 401 -or $upstreamStatus -eq 403) {
      Send-JsonResponse -Context $Context -StatusCode 502 -Payload @{ error = "Gemini API key is invalid or does not have access." }
    } elseif ($upstreamStatus -eq 429) {
      Send-JsonResponse -Context $Context -StatusCode 502 -Payload @{ error = "Gemini quota reached. Check your Google AI Studio usage limits." }
    } else {
      Send-JsonResponse -Context $Context -StatusCode 502 -Payload @{ error = "Gemini could not generate a story. Check your API key and quota." }
    }
    return
  }

  $story = [string]$geminiResponse.output_text
  if (-not $story -and $geminiResponse.interaction) {
    $story = [string]$geminiResponse.interaction.output_text
  }
  if (-not $story -and $geminiResponse.output) {
    $textParts = @()
    foreach ($part in @($geminiResponse.output)) {
      if ($part.type -eq "text" -and $part.text) {
        $textParts += [string]$part.text
      }
    }
    $story = $textParts -join "`n"
  }
  if (-not $story -and $geminiResponse.steps) {
    $textParts = @()
    foreach ($step in @($geminiResponse.steps)) {
      foreach ($part in @($step.content)) {
        if ($part.type -eq "text" -and $part.text) {
          $textParts += [string]$part.text
        }
      }
    }
    $story = $textParts -join "`n"
  }
  if (-not $story -and $geminiResponse.interaction -and $geminiResponse.interaction.steps) {
    $textParts = @()
    foreach ($step in @($geminiResponse.interaction.steps)) {
      foreach ($part in @($step.content)) {
        if ($part.type -eq "text" -and $part.text) {
          $textParts += [string]$part.text
        }
      }
    }
    $story = $textParts -join "`n"
  }
  if (-not $story.Trim()) {
    Write-Host "Gemini returned no story text."
    Send-JsonResponse -Context $Context -StatusCode 502 -Payload @{ error = "Gemini could not generate a story. Check your API key and quota." }
    return
  }

  Send-JsonResponse -Context $Context -StatusCode 200 -Payload @{ story = $story.Trim() }
}

$listener = New-Object System.Net.HttpListener
$prefix = "http://127.0.0.1:$port/"
$listener.Prefixes.Add($prefix)

try {
  $listener.Start()
} catch {
  Write-Error "Could not start the local server at $prefix. Check whether the port is already in use."
  exit 1
}

Write-Host "Dreamora is running at $prefix"
Write-Host "Press Ctrl+C to stop the server."

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    try {
      Handle-Request -Context $context -ApiKey $apiKey -Model $model -Origin $allowedOrigin -Root $projectRoot
    } catch {
      Write-Host "Request failed: $($_.Exception.GetType().Name)"
      try {
        Send-JsonResponse -Context $context -StatusCode 500 -Payload @{ error = "The local server could not process this request." }
      } catch {
        Write-Host "Could not send an error response."
      }
    }
  }
} finally {
  if ($listener.IsListening) {
    $listener.Stop()
  }
  $listener.Close()
}
