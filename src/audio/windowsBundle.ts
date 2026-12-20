/**
 * Pure, dependency-free packaging helpers for building the self-contained
 * Windows Offline Direct Installer bundle (ZIP + single-file HTML + .bat setup).
 */

export interface ZipInputEntry {
  name: string;
  data: Uint8Array;
  /** Raw deflate compressed payload (without zlib header). When provided, stored with method 8. */
  compressedData?: Uint8Array;
  modifiedAt?: Date;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Builds a standard PKZIP archive from file entries.
 * Uses DEFLATE (method 8) whenever `compressedData` is supplied, otherwise STORE (method 0).
 */
export function createZipArchive(entries: ZipInputEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBytes = encoder.encode(cleanName);
    const crc = crc32(entry.data);
    const useDeflate = Boolean(entry.compressedData && entry.compressedData.length < entry.data.length);
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? entry.compressedData! : entry.data;
    const { dosTime, dosDate } = toDosTimeDate(entry.modifiedAt ?? new Date(2026, 0, 1, 12, 0, 0));

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed: 2.0
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, entry.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, payload);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + payload.length;
  }

  let centralSize = 0;
  for (const part of centralParts) {
    centralSize += part.length;
  }

  // End of Central Directory (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  archive.set(eocd, cursor);
  return archive;
}

export interface InlineBundleOptions {
  indexHtml: string;
  assets: Record<string, string>;
  icoDataUrl?: string;
  svgDataUrl?: string;
}

function normalizeAssetKey(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/^\.\//, '')
    .replace(/^\//, '');
}

function escapeInlineScript(js: string): string {
  // Neutralize closing script tags inside JS strings/templates while preserving valid JS syntax.
  return js.replace(/<\/script>/gi, '\\x3C/script>');
}

function escapeInlineStyle(css: string): string {
  return css.replace(/<\/style>/gi, '\\3C/style>');
}

/**
 * Converts a built Vite HTML entry + JS/CSS asset map into a single
 * self-contained HTML file that runs 100% offline over `file:///`.
 */
export function inlineViteBundleToHtml({
  indexHtml,
  assets,
  icoDataUrl,
  svgDataUrl,
}: InlineBundleOptions): string {
  const normalizedAssets = new Map<string, string>();
  for (const [k, v] of Object.entries(assets)) {
    normalizedAssets.set(normalizeAssetKey(k), v);
  }

  let html = indexHtml;

  // 1. Remove remote Google Fonts / manifest links so offline startup has 0 network waits/errors
  html = html.replace(
    /<link[^>]+href=["']https?:\/\/fonts\.(?:googleapis|gstatic)\.com[^"']*["'][^>]*>\s*/gi,
    '',
  );
  html = html.replace(/<link[^>]+rel=["']manifest["'][^>]*>\s*/gi, '');

  // 2. Replace root-relative icon links with embedded data URLs when provided
  if (icoDataUrl) {
    html = html.replace(
      /(<link[^>]+href=["'])(?:\.\/|\/)?favicon\.ico(["'][^>]*>)/gi,
      `$1${icoDataUrl}$2`,
    );
  }
  if (svgDataUrl) {
    html = html.replace(
      /(<link[^>]+href=["'])(?:\.\/|\/)?icon\.svg(["'][^>]*>)/gi,
      `$1${svgDataUrl}$2`,
    );
  }
  html = html.replace(/<link[^>]+href=["'](?:\.\/|\/)?apple-touch-icon\.png["'][^>]*>\s*/gi, '');

  // 3. Remove modulepreload links (modules will be inlined directly)
  html = html.replace(/<link[^>]+rel=["']modulepreload["'][^>]*>\s*/gi, '');

  // 4. Inline stylesheet <link> tags
  html = html.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi,
    (fullTag, href: string) => {
      const css = normalizedAssets.get(normalizeAssetKey(href));
      if (css === undefined) return fullTag;
      return `<style>${escapeInlineStyle(css)}</style>`;
    },
  );
  html = html.replace(
    /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["'][^>]*>/gi,
    (fullTag, href: string) => {
      const css = normalizedAssets.get(normalizeAssetKey(href));
      if (css === undefined) return fullTag;
      return `<style>${escapeInlineStyle(css)}</style>`;
    },
  );

  // 5. Inline <script type="module" ... src="..."></script>
  html = html.replace(
    /<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)><\/script>/gi,
    (fullTag, before: string, src: string, after: string) => {
      const js = normalizedAssets.get(normalizeAssetKey(src));
      if (js === undefined) return fullTag;
      const attrs = `${before} ${after}`.replace(/\s+/g, ' ').trim();
      const hasModule = /\btype=["']module["']/i.test(attrs);
      const openTag = hasModule ? '<script type="module">' : '<script>';
      return `${openTag}\n${escapeInlineScript(js)}\n</script>`;
    },
  );

  return html;
}

export const WINDOWS_BUNDLE_FILENAME = 'Dharmi-Edits-Windows-Offline-Installer.zip';
export const WINDOWS_EXE_FILENAME = 'Dharmi-Audio-Editor-Setup.exe';
export const WINDOWS_OFFLINE_HTML_FILENAME = 'Dharmi-Audio-Editor.html';

export const WINDOWS_UPDATER_PS1 = `# Dharmi Audio Editor - Local Offline Launcher & Internet Flash Updater
param(
  [string]$InstallDir = $PSScriptRoot,
  [switch]$NoLaunch,
  [switch]$StopOnly
)

$ErrorActionPreference = 'Continue'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor 3072
} catch {
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
}
try {
  [Net.ServicePointManager]::Expect100Continue = $false
} catch {}

$HtmlPath = Join-Path $InstallDir 'Dharmi-Audio-Editor.html'
$IcoPath = Join-Path $InstallDir 'dharmi-audio-editor.ico'
$PortFile = Join-Path $InstallDir 'updater.port'
$ProfileDir = Join-Path $InstallDir 'Profile'

if ($StopOnly) {
  if (Test-Path $PortFile) {
    try {
      $existingPort = [int]((Get-Content -Path $PortFile -Raw).Trim())
      if ($existingPort -ge 1024 -and $existingPort -le 65535) {
        Invoke-RestMethod -Uri "http://127.0.0.1:$existingPort/api/local/shutdown" -TimeoutSec 2 -ErrorAction SilentlyContinue | Out-Null
      }
    } catch {}
  }
  exit 0
}

if (-not (Test-Path $ProfileDir)) { New-Item -ItemType Directory -Path $ProfileDir -Force | Out-Null }

function Find-DesktopBrowser {
  $pf86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
  $candidates = @(
    (Join-Path $pf86 'Microsoft\\Edge\\Application\\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\\Edge\\Application\\msedge.exe'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\\Edge\\Application\\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Google\\Chrome\\Application\\chrome.exe'),
    (Join-Path $pf86 'Google\\Chrome\\Application\\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\\Chrome\\Application\\chrome.exe')
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path $c)) { return $c }
  }
  foreach ($key in @(
    'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe',
    'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe'
  )) {
    try {
      $val = (Get-ItemProperty -Path $key -ErrorAction Stop).'(default)'
      if ($val -and (Test-Path $val)) { return $val }
    } catch {}
  }
  return $null
}

function Launch-AppWindow([int]$Port) {
  $url = "http://127.0.0.1:$Port/"
  $browser = Find-DesktopBrowser
  if ($browser) {
    try {
      Start-Process -FilePath $browser -ArgumentList @("--app=$url", "--user-data-dir=$ProfileDir")
      return
    } catch {}
  }
  Start-Process -FilePath $url
}

# Reuse existing updater server if already running on this machine
if (Test-Path $PortFile) {
  try {
    $existingPort = [int]((Get-Content -Path $PortFile -Raw).Trim())
    if ($existingPort -ge 1024 -and $existingPort -le 65535) {
      $ping = Invoke-RestMethod -Uri "http://127.0.0.1:$existingPort/api/local/ping" -TimeoutSec 1 -ErrorAction Stop
      if ($ping.ok -eq $true -and $ping.supportsDirectFlash -eq $true) {
        if (-not $NoLaunch) { Launch-AppWindow -Port $existingPort }
        exit 0
      }
    }
  } catch {}
}

$listener = $null
$boundPort = 0
foreach ($candidatePort in 41937..41947) {
  $l = New-Object System.Net.HttpListener
  $l.Prefixes.Add("http://127.0.0.1:$candidatePort/")
  try {
    $l.Start()
    $listener = $l
    $boundPort = $candidatePort
    break
  } catch {
    try { $l.Close() } catch {}
  }
}

if (-not $listener) {
  # Fallback directly to local file if all loopback ports are occupied
  $browser = Find-DesktopBrowser
  if ($browser) {
    $uri = ([System.Uri]$HtmlPath).AbsoluteUri
    Start-Process -FilePath $browser -ArgumentList @("--app=$uri", "--user-data-dir=$ProfileDir")
  } else {
    Start-Process -FilePath $HtmlPath
  }
  exit 0
}

Set-Content -Path $PortFile -Value ([string]$boundPort) -Encoding Ascii -NoNewline

if (-not $NoLaunch) {
  Launch-AppWindow -Port $boundPort
}

$TrustedReleaseHost = 'ais-pre-spmtbs2q7xrc7wfgoa6bsq-723763973874.asia-east1.run.app'
$MaxBundleBytes = 15 * 1024 * 1024

function Set-LocalApiHeaders($ctx) {
  $ctx.Response.Headers.Set('Cache-Control', 'no-store')
  $ctx.Response.Headers.Set('X-Content-Type-Options', 'nosniff')
  $ctx.Response.Headers.Set('Access-Control-Allow-Origin', "http://127.0.0.1:$boundPort")
  $ctx.Response.Headers.Set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  $ctx.Response.Headers.Set('Access-Control-Allow-Headers', 'Content-Type')
  $ctx.Response.Headers.Set('Vary', 'Origin')
}

function Test-IsSameOriginRequest($ctx) {
  $origin = $ctx.Request.Headers['Origin']
  if ([string]::IsNullOrWhiteSpace($origin)) {
    # Allow direct same-machine CLI/NSIS loopback calls without an Origin header on safe endpoints
    return $true
  }
  return ($origin -eq "http://127.0.0.1:$boundPort")
}

function Write-JsonResponse($ctx, [int]$StatusCode, $Obj) {
  $ctx.Response.StatusCode = $StatusCode
  $ctx.Response.ContentType = 'application/json; charset=utf-8'
  Set-LocalApiHeaders $ctx
  $json = $Obj | ConvertTo-Json -Depth 6 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $ctx.Response.ContentLength64 = $bytes.Length
  $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $ctx.Response.OutputStream.Close()
}

function Test-AllowedRemoteUrl([string]$Url) {
  if ([string]::IsNullOrWhiteSpace($Url)) { return $false }
  try {
    $parsed = [System.Uri]$Url
    if (-not $parsed.IsAbsoluteUri) { return $false }
    if ($parsed.Scheme -ne 'https') { return $false }
    if (-not [string]::IsNullOrEmpty($parsed.UserInfo)) { return $false }
    return ($parsed.Host -ieq $TrustedReleaseHost)
  } catch {
    return $false
  }
}

function Get-BytesSha256Hex([byte[]]$Data) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $hashBytes = $sha.ComputeHash($Data)
    return ([System.BitConverter]::ToString($hashBytes)).Replace('-', '').ToLowerInvariant()
  } finally {
    $sha.Dispose()
  }
}

function Strip-Utf8Bom([string]$Text) {
  if ([string]::IsNullOrEmpty($Text)) { return '' }
  return $Text.TrimStart([char]0xFEFF)
}

function Test-InternetOnline {
  $probes = @(
    'https://www.msftconnecttest.com/connecttest.txt',
    'https://www.google.com/generate_204',
    'https://cloudflare.com/cdn-cgi/trace'
  )
  foreach ($probe in $probes) {
    try {
      $r = [System.Net.HttpWebRequest]::Create($probe)
      $r.Method = 'HEAD'
      $r.Timeout = 3500
      $r.ReadWriteTimeout = 3500
      $r.AllowAutoRedirect = $false
      $r.UserAgent = 'DharmiAudioEditor-Updater/2.0'
      $resp = [System.Net.HttpWebResponse]$r.GetResponse()
      $resp.Close()
      return $true
    } catch [System.Net.WebException] {
      if ($_.Exception.Response) {
        try { $_.Exception.Response.Close() } catch {}
        return $true
      }
    } catch {}
  }
  return $false
}

$lastActivity = Get-Date
$shouldRun = $true

while ($shouldRun -and $listener.IsListening) {
  try {
    $ctxTask = $listener.GetContextAsync()
    while (-not $ctxTask.Wait(1000)) {
      if (((Get-Date) - $lastActivity).TotalMinutes -ge 120) {
        $shouldRun = $false
        break
      }
    }
    if (-not $shouldRun) { break }

    $ctx = $ctxTask.Result
    $lastActivity = Get-Date
    $req = $ctx.Request
    $path = $req.Url.AbsolutePath

    if ($req.HttpMethod -eq 'OPTIONS') {
      if (-not (Test-IsSameOriginRequest $ctx)) {
        $ctx.Response.StatusCode = 403
        $ctx.Response.ContentLength64 = 0
        $ctx.Response.OutputStream.Close()
        continue
      }
      Set-LocalApiHeaders $ctx
      $ctx.Response.StatusCode = 204
      $ctx.Response.ContentLength64 = 0
      $ctx.Response.OutputStream.Close()
      continue
    }

    if ($path.StartsWith('/api/local/') -and (-not (Test-IsSameOriginRequest $ctx))) {
      Write-JsonResponse $ctx 403 @{ ok = $false; error = 'Blocked cross-origin local updater request' }
      continue
    }

    if ($path -eq '/' -or $path -eq '/index.html' -or $path -eq '/Dharmi-Audio-Editor.html') {
      if (Test-Path $HtmlPath) {
        $bytes = [System.IO.File]::ReadAllBytes($HtmlPath)
        $ctx.Response.StatusCode = 200
        $ctx.Response.ContentType = 'text/html; charset=utf-8'
        $ctx.Response.Headers.Set('Cache-Control', 'no-store')
        $ctx.Response.Headers.Set('X-Content-Type-Options', 'nosniff')
        $ctx.Response.ContentLength64 = $bytes.Length
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        $ctx.Response.OutputStream.Close()
      } else {
        Write-JsonResponse $ctx 404 @{ ok = $false; error = 'Offline HTML missing' }
      }
      continue
    }

    if ($path -eq '/favicon.ico') {
      if (Test-Path $IcoPath) {
        $bytes = [System.IO.File]::ReadAllBytes($IcoPath)
        $ctx.Response.StatusCode = 200
        $ctx.Response.ContentType = 'image/x-icon'
        $ctx.Response.ContentLength64 = $bytes.Length
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        $ctx.Response.OutputStream.Close()
      } else {
        $ctx.Response.StatusCode = 404
        $ctx.Response.OutputStream.Close()
      }
      continue
    }

    if ($path -eq '/api/local/ping') {
      Write-JsonResponse $ctx 200 @{
        ok = $true
        mode = 'windows-offline-updater'
        updaterVersion = '2.1.1'
        securityChecks = @('origin-lock', 'https-allowlist', 'redirect-check', 'sha256')
        supportsDirectFlash = $true
        port = $boundPort
      }
      continue
    }

    if ($path -eq '/api/local/check-internet') {
      $isOnline = Test-InternetOnline
      Write-JsonResponse $ctx 200 @{
        ok = $true
        online = $isOnline
      }
      continue
    }

    if ($path -eq '/api/local/shutdown') {
      Write-JsonResponse $ctx 200 @{ ok = $true }
      $shouldRun = $false
      break
    }

    if ($path -eq '/api/local/check-update') {
      $targetUrl = $req.QueryString['url']
      if (-not (Test-AllowedRemoteUrl $targetUrl)) {
        Write-JsonResponse $ctx 400 @{ ok = $false; online = $false; reason = 'Invalid update URL' }
        continue
      }

      $sep = if ($targetUrl.Contains('?')) { '&' } else { '?' }
      $probeUrl = "$targetUrl$sep" + "t=$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"

      try {
        $webReq = [System.Net.HttpWebRequest]::Create($probeUrl)
        $webReq.Method = 'GET'
        $webReq.Timeout = 7000
        $webReq.ReadWriteTimeout = 7000
        $webReq.UserAgent = 'DharmiAudioEditor-Updater/2.1.1'
        $webReq.AllowAutoRedirect = $true
        $resp = [System.Net.HttpWebResponse]$webReq.GetResponse()
        $finalUri = $resp.ResponseUri.AbsoluteUri
        if (-not (Test-AllowedRemoteUrl $finalUri)) {
          $resp.Close()
          if ($finalUri -match '__cookie_check|accounts\\.google\\.com') {
            Write-JsonResponse $ctx 200 @{
              ok = $false
              online = $true
              statusCode = 401
              authRequired = $true
              reason = 'Admin portal requires sign-in or publishing before updates can download automatically.'
            }
          } else {
            Write-JsonResponse $ctx 200 @{
              ok = $false
              online = $true
              statusCode = 403
              reason = 'Security check blocked an untrusted update redirect.'
            }
          }
          continue
        }
        $sr = New-Object System.IO.StreamReader($resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
        $rawBody = Strip-Utf8Bom ($sr.ReadToEnd())
        $sr.Close()
        $resp.Close()

        try {
          $parsed = $rawBody | ConvertFrom-Json
          Write-JsonResponse $ctx 200 @{
            ok = $true
            online = $true
            statusCode = 200
            manifest = $parsed
          }
        } catch {
          Write-JsonResponse $ctx 200 @{
            ok = $false
            online = $true
            statusCode = 422
            reason = 'Update server did not return a valid version JSON manifest.'
          }
        }
      } catch [System.Net.WebException] {
        $wex = $_.Exception
        if ($wex.Response) {
          $httpResp = [System.Net.HttpWebResponse]$wex.Response
          $code = [int]$httpResp.StatusCode
          $httpResp.Close()
          Write-JsonResponse $ctx 200 @{
            ok = $false
            online = $true
            statusCode = $code
            reason = "Server returned HTTP $code"
          }
        } else {
          $stillOnline = Test-InternetOnline
          Write-JsonResponse $ctx 200 @{
            ok = $false
            online = $stillOnline
            statusCode = 0
            reason = $wex.Message
          }
        }
      } catch {
        $stillOnline = Test-InternetOnline
        Write-JsonResponse $ctx 200 @{
          ok = $false
          online = $stillOnline
          statusCode = 0
          reason = $_.Exception.Message
        }
      }
      continue
    }

    if ($path -eq '/api/local/flash-update' -and $req.HttpMethod -eq 'POST') {
      if ($req.Headers['Origin'] -and $req.Headers['Origin'] -ne "http://127.0.0.1:$boundPort") {
        Write-JsonResponse $ctx 403 @{ ok = $false; error = 'Blocked cross-origin flash request' }
        continue
      }
      $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
      $bodyText = Strip-Utf8Bom ($reader.ReadToEnd())
      $reader.Close()
      try {
        $payload = $bodyText | ConvertFrom-Json
      } catch {
        Write-JsonResponse $ctx 400 @{ ok = $false; error = 'Invalid flash request payload' }
        continue
      }

      $htmlUrl = [string]$payload.htmlUrl
      $expectedVersion = ([string]$payload.expectedVersion).Trim()
      $expectedSha256 = ([string]$payload.expectedSha256).Trim().ToLowerInvariant()
      if (-not (Test-AllowedRemoteUrl $htmlUrl)) {
        Write-JsonResponse $ctx 400 @{ ok = $false; error = 'Security check blocked an untrusted update package URL.' }
        continue
      }
      if ($expectedSha256 -and ($expectedSha256 -notmatch '^[a-f0-9]{64}$')) {
        Write-JsonResponse $ctx 400 @{ ok = $false; error = 'Invalid SHA-256 checksum format.' }
        continue
      }

      $sep = if ($htmlUrl.Contains('?')) { '&' } else { '?' }
      $downloadUrl = "$htmlUrl$sep" + "t=$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"
      $stagingPath = "$HtmlPath.staging"
      $backupPath = "$HtmlPath.bak"

      try {
        $dlReq = [System.Net.HttpWebRequest]::Create($downloadUrl)
        $dlReq.Method = 'GET'
        $dlReq.Timeout = 30000
        $dlReq.ReadWriteTimeout = 30000
        $dlReq.AllowAutoRedirect = $true
        $dlReq.UserAgent = 'DharmiAudioEditor-Updater/2.1.1'
        $dlResp = [System.Net.HttpWebResponse]$dlReq.GetResponse()
        $finalDlUri = $dlResp.ResponseUri.AbsoluteUri
        if (-not (Test-AllowedRemoteUrl $finalDlUri)) {
          $dlResp.Close()
          if ($finalDlUri -match '__cookie_check|accounts\\.google\\.com') {
            Write-JsonResponse $ctx 401 @{
              ok = $false
              error = 'Update server requires publishing or sign-in before downloading the new package.'
            }
          } else {
            Write-JsonResponse $ctx 403 @{
              ok = $false
              error = 'Security check blocked an untrusted update download redirect.'
            }
          }
          continue
        }

        $ms = New-Object System.IO.MemoryStream
        $dlStream = $dlResp.GetResponseStream()
        $buffer = New-Object byte[] 65536
        $totalRead = 0
        while (($read = $dlStream.Read($buffer, 0, $buffer.Length)) -gt 0) {
          $totalRead += $read
          if ($totalRead -gt $MaxBundleBytes) {
            $dlStream.Close()
            $dlResp.Close()
            $ms.Close()
            Write-JsonResponse $ctx 413 @{ ok = $false; error = 'Update package exceeded maximum allowed size.' }
            $totalRead = -1
            break
          }
          $ms.Write($buffer, 0, $read)
        }
        if ($totalRead -lt 0) { continue }

        $dlStream.Close()
        $dlResp.Close()
        $bytes = $ms.ToArray()
        $ms.Close()

        $actualSha256 = Get-BytesSha256Hex $bytes
        if ($expectedSha256 -and ($actualSha256 -ne $expectedSha256)) {
          Write-JsonResponse $ctx 422 @{
            ok = $false
            error = 'Security check failed: downloaded package SHA-256 checksum did not match.'
          }
          continue
        }

        $textSample = Strip-Utf8Bom ([System.Text.Encoding]::UTF8.GetString($bytes, 0, [Math]::Min($bytes.Length, 16384)))
        $fullText = Strip-Utf8Bom ([System.Text.Encoding]::UTF8.GetString($bytes))

        if ($bytes.Length -lt 50000 -or ($textSample -notmatch '(?i)<!doctype html|<html') -or ($fullText -notmatch 'Dharmi Audio Editor')) {
          Write-JsonResponse $ctx 422 @{
            ok = $false
            error = 'Downloaded package was not a valid Dharmi Audio Editor offline bundle.'
          }
          continue
        }

        [System.IO.File]::WriteAllBytes($stagingPath, $bytes)
        if (Test-Path $HtmlPath) {
          Copy-Item -Path $HtmlPath -Destination $backupPath -Force
        }
        Move-Item -Path $stagingPath -Destination $HtmlPath -Force

        if ($expectedVersion -match '^\\d+\\.\\d+\\.\\d+$') {
          try {
            $regKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor'
            if (Test-Path $regKey) {
              Set-ItemProperty -Path $regKey -Name 'DisplayVersion' -Value $expectedVersion
            }
          } catch {}
        }

        Write-JsonResponse $ctx 200 @{
          ok = $true
          flashedVersion = $expectedVersion
          bytesWritten = $bytes.Length
          sha256Verified = [bool]$expectedSha256
          sha256 = $actualSha256
        }
      } catch {
        if (Test-Path $stagingPath) { Remove-Item -Path $stagingPath -Force -ErrorAction SilentlyContinue }
        Write-JsonResponse $ctx 500 @{
          ok = $false
          error = $_.Exception.Message
        }
      }
      continue
    }

    Write-JsonResponse $ctx 404 @{ ok = $false; error = 'Not found' }
  } catch {
    Start-Sleep -Milliseconds 150
  }
}

try { $listener.Stop(); $listener.Close() } catch {}
`;

export const WINDOWS_HIDDEN_LAUNCHER_VBS = `' Dharmi Audio Editor - Silent Desktop Launcher
On Error Resume Next
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
psScript = fso.BuildPath(baseDir, "DharmiUpdater.ps1")
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psScript & """ -InstallDir """ & baseDir & """"
shell.Run cmd, 0, False
`;

export interface NsisScriptOptions {
  outFile: string;
  htmlFile: string;
  icoFile: string;
  updaterPs1File?: string;
  launcherVbsFile?: string;
  version?: string;
}

/**
 * Generates an NSIS (.nsi) installer script that compiles into a self-contained
 * Windows GUI Setup (.exe) containing the offline app, local internet flash-updater
 * companion, custom icon, shortcuts, and native Windows uninstaller.
 */
export function generateNsisScript({
  outFile,
  htmlFile,
  icoFile,
  updaterPs1File,
  launcherVbsFile,
  version = '2.1.1.0',
}: NsisScriptOptions): string {
  const esc = (p: string) => p.replace(/\\/g, '/');
  const displayVersion = version.replace(/\.0$/, '');
  const hasUpdaterFiles = Boolean(updaterPs1File && launcherVbsFile);

  return `; Dharmi Audio Editor - Offline Windows Setup (.exe)
Unicode True
ManifestDPIAware true
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "StrFunc.nsh"
!include "LogicLib.nsh"

\${StrRep}

Name "Dharmi Audio Editor"
OutFile "${esc(outFile)}"
InstallDir "$LOCALAPPDATA\\DharmiAudioEditor"
InstallDirRegKey HKCU "Software\\DharmiAudioEditor" "InstallDir"
RequestExecutionLevel user
BrandingText "Dharmi Audio Editor Offline Studio"

VIProductVersion "${version}"
VIAddVersionKey "ProductName" "Dharmi Audio Editor"
VIAddVersionKey "CompanyName" "Dharmi Audio Editor"
VIAddVersionKey "FileDescription" "Dharmi Audio Editor Offline Multi-Track Audio Cutter and Merger Setup"
VIAddVersionKey "FileVersion" "${version}"
VIAddVersionKey "ProductVersion" "${displayVersion}"
VIAddVersionKey "LegalCopyright" "Dharmi Audio Editor"

!define MUI_ICON "${esc(icoFile)}"
!define MUI_UNICON "${esc(icoFile)}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Launch Dharmi Audio Editor now"
!define MUI_FINISHPAGE_RUN_FUNCTION "LaunchApp"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Var BrowserExe
Var AppUri

Function FindDesktopBrowser
  StrCpy $BrowserExe ""
  \${If} \${FileExists} "$PROGRAMFILES\\Microsoft\\Edge\\Application\\msedge.exe"
    StrCpy $BrowserExe "$PROGRAMFILES\\Microsoft\\Edge\\Application\\msedge.exe"
  \${ElseIf} \${FileExists} "$PROGRAMFILES64\\Microsoft\\Edge\\Application\\msedge.exe"
    StrCpy $BrowserExe "$PROGRAMFILES64\\Microsoft\\Edge\\Application\\msedge.exe"
  \${ElseIf} \${FileExists} "$LOCALAPPDATA\\Microsoft\\Edge\\Application\\msedge.exe"
    StrCpy $BrowserExe "$LOCALAPPDATA\\Microsoft\\Edge\\Application\\msedge.exe"
  \${ElseIf} \${FileExists} "$PROGRAMFILES\\Google\\Chrome\\Application\\chrome.exe"
    StrCpy $BrowserExe "$PROGRAMFILES\\Google\\Chrome\\Application\\chrome.exe"
  \${ElseIf} \${FileExists} "$PROGRAMFILES64\\Google\\Chrome\\Application\\chrome.exe"
    StrCpy $BrowserExe "$PROGRAMFILES64\\Google\\Chrome\\Application\\chrome.exe"
  \${ElseIf} \${FileExists} "$LOCALAPPDATA\\Google\\Chrome\\Application\\chrome.exe"
    StrCpy $BrowserExe "$LOCALAPPDATA\\Google\\Chrome\\Application\\chrome.exe"
  \${Else}
    ReadRegStr $R1 HKLM "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe" ""
    \${If} $R1 != ""
    \${AndIf} \${FileExists} "$R1"
      StrCpy $BrowserExe "$R1"
    \${Else}
      ReadRegStr $R1 HKLM "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe" ""
      \${If} $R1 != ""
      \${AndIf} \${FileExists} "$R1"
        StrCpy $BrowserExe "$R1"
      \${EndIf}
    \${EndIf}
  \${EndIf}
FunctionEnd

Function BuildAppUri
  \${StrRep} $R2 "$INSTDIR\\Dharmi-Audio-Editor.html" "\\" "/"
  \${StrRep} $R2 "$R2" " " "%20"
  StrCpy $AppUri "file:///$R2"
FunctionEnd

Function LaunchApp
  \${If} \${FileExists} "$INSTDIR\\Launch-Dharmi.vbs"
    Exec '"$SYSDIR\\wscript.exe" "$INSTDIR\\Launch-Dharmi.vbs"'
  \${Else}
    Call FindDesktopBrowser
    Call BuildAppUri
    \${If} $BrowserExe != ""
      Exec '"$BrowserExe" --app="$AppUri" --user-data-dir="$INSTDIR\\Profile"'
    \${Else}
      ExecShell "open" "$INSTDIR\\Dharmi-Audio-Editor.html"
    \${EndIf}
  \${EndIf}
FunctionEnd

Section "Dharmi Audio Editor" SecMain
  SetOutPath "$INSTDIR"
  CreateDirectory "$INSTDIR\\Profile"

  ; Stop any running local updater so files overwrite cleanly during upgrade
  \${If} \${FileExists} "$INSTDIR\\DharmiUpdater.ps1"
    ExecWait 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\\DharmiUpdater.ps1" -InstallDir "$INSTDIR" -StopOnly'
    Sleep 300
  \${EndIf}

  File "/oname=Dharmi-Audio-Editor.html" "${esc(htmlFile)}"
  File "/oname=dharmi-audio-editor.ico" "${esc(icoFile)}"
${
  hasUpdaterFiles
    ? `  File "/oname=DharmiUpdater.ps1" "${esc(updaterPs1File!)}"
  File "/oname=Launch-Dharmi.vbs" "${esc(launcherVbsFile!)}"`
    : ''
}

  Call FindDesktopBrowser
  Call BuildAppUri

  CreateDirectory "$SMPROGRAMS\\Dharmi Audio Editor"
${
  hasUpdaterFiles
    ? `  CreateShortCut "$DESKTOP\\Dharmi Audio Editor.lnk" "$SYSDIR\\wscript.exe" '"$INSTDIR\\Launch-Dharmi.vbs"' "$INSTDIR\\dharmi-audio-editor.ico" 0
  CreateShortCut "$SMPROGRAMS\\Dharmi Audio Editor\\Dharmi Audio Editor.lnk" "$SYSDIR\\wscript.exe" '"$INSTDIR\\Launch-Dharmi.vbs"' "$INSTDIR\\dharmi-audio-editor.ico" 0`
    : `  \${If} $BrowserExe != ""
    CreateShortCut "$DESKTOP\\Dharmi Audio Editor.lnk" "$BrowserExe" '--app="$AppUri" --user-data-dir="$INSTDIR\\Profile"' "$INSTDIR\\dharmi-audio-editor.ico" 0
    CreateShortCut "$SMPROGRAMS\\Dharmi Audio Editor\\Dharmi Audio Editor.lnk" "$BrowserExe" '--app="$AppUri" --user-data-dir="$INSTDIR\\Profile"' "$INSTDIR\\dharmi-audio-editor.ico" 0
  \${Else}
    CreateShortCut "$DESKTOP\\Dharmi Audio Editor.lnk" "$INSTDIR\\Dharmi-Audio-Editor.html" "" "$INSTDIR\\dharmi-audio-editor.ico" 0
    CreateShortCut "$SMPROGRAMS\\Dharmi Audio Editor\\Dharmi Audio Editor.lnk" "$INSTDIR\\Dharmi-Audio-Editor.html" "" "$INSTDIR\\dharmi-audio-editor.ico" 0
  \${EndIf}`
}

  WriteUninstaller "$INSTDIR\\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\\Dharmi Audio Editor\\Uninstall Dharmi Audio Editor.lnk" "$INSTDIR\\Uninstall.exe" "" "$INSTDIR\\Uninstall.exe" 0

  WriteRegStr HKCU "Software\\DharmiAudioEditor" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor" "DisplayName" "Dharmi Audio Editor"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor" "DisplayVersion" "${displayVersion}"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor" "Publisher" "Dharmi Audio Editor"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor" "DisplayIcon" "$INSTDIR\\dharmi-audio-editor.ico"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor" "UninstallString" '"$INSTDIR\\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor" "NoModify" 1
  WriteRegDWORD HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor" "NoRepair" 1
SectionEnd

Section "Uninstall"
  \${If} \${FileExists} "$INSTDIR\\DharmiUpdater.ps1"
    ExecWait 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\\DharmiUpdater.ps1" -InstallDir "$INSTDIR" -StopOnly'
    Sleep 300
  \${EndIf}

  Delete "$DESKTOP\\Dharmi Audio Editor.lnk"
  Delete "$SMPROGRAMS\\Dharmi Audio Editor\\Dharmi Audio Editor.lnk"
  Delete "$SMPROGRAMS\\Dharmi Audio Editor\\Uninstall Dharmi Audio Editor.lnk"
  RMDir "$SMPROGRAMS\\Dharmi Audio Editor"

  Delete "$INSTDIR\\Dharmi-Audio-Editor.html"
  Delete "$INSTDIR\\Dharmi-Audio-Editor.html.bak"
  Delete "$INSTDIR\\Dharmi-Audio-Editor.html.staging"
  Delete "$INSTDIR\\DharmiUpdater.ps1"
  Delete "$INSTDIR\\Launch-Dharmi.vbs"
  Delete "$INSTDIR\\updater.port"
  Delete "$INSTDIR\\dharmi-audio-editor.ico"
  Delete "$INSTDIR\\Uninstall.exe"
  RMDir /r "$INSTDIR\\Profile"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiAudioEditor"
  DeleteRegKey HKCU "Software\\DharmiAudioEditor"
SectionEnd
`;
}

export function toCrLf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

export const WINDOWS_DIRECT_INSTALL_BAT = toCrLf(`@echo off
setlocal EnableExtensions
title Dharmi Edits - Offline Windows Installer
color 0A

echo ========================================================
echo   Dharmi Edits - Offline Windows Direct Installer
echo ========================================================
echo.

set "SRC_DIR=%~dp0app"
set "HTML_SRC=%SRC_DIR%\\Dharmi-Edits.html"
set "ICO_SRC=%SRC_DIR%\\dharmi-edits.ico"
set "UNINST_SRC=%~dp0Uninstall-Dharmi-Edits.bat"

if not exist "%HTML_SRC%" (
  color 0C
  echo [!] Required offline app files were not found next to this installer.
  echo.
  echo If you opened this file directly inside the ZIP preview:
  echo   1. Right-click "Dharmi-Edits-Windows-Offline-Installer.zip"
  echo   2. Click "Extract All..."
  echo   3. Open the extracted folder and double-click "Install-Dharmi-Edits.bat"
  echo.
  pause
  exit /b 1
)

set "INSTALL_DIR=%LOCALAPPDATA%\\DharmiEdits"
set "PROFILE_DIR=%INSTALL_DIR%\\Profile"
set "APP_HTML=%INSTALL_DIR%\\Dharmi-Edits.html"
set "APP_ICO=%INSTALL_DIR%\\dharmi-edits.ico"
set "APP_UNINST=%INSTALL_DIR%\\Uninstall-Dharmi-Edits.bat"

echo [1/4] Creating offline application folder...
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
if not exist "%PROFILE_DIR%" mkdir "%PROFILE_DIR%"

echo [2/4] Copying self-contained offline audio editor...
copy /Y "%HTML_SRC%" "%APP_HTML%" >nul
if errorlevel 1 goto err
if exist "%ICO_SRC%" copy /Y "%ICO_SRC%" "%APP_ICO%" >nul
if exist "%UNINST_SRC%" copy /Y "%UNINST_SRC%" "%APP_UNINST%" >nul

echo [3/4] Creating Desktop, Start Menu, and Windows Apps shortcuts...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$q = [char]34;" ^
  "$installDir = $env:INSTALL_DIR;" ^
  "$appHtml = $env:APP_HTML;" ^
  "$appIco = $env:APP_ICO;" ^
  "$profileDir = $env:PROFILE_DIR;" ^
  "$uninst = $env:APP_UNINST;" ^
  "$pf86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)');" ^
  "$appUri = ([System.Uri]$appHtml).AbsoluteUri;" ^
  "$candidates = @(" ^
  "  (Join-Path $pf86 'Microsoft\\Edge\\Application\\msedge.exe')," ^
  "  (Join-Path $env:ProgramFiles 'Microsoft\\Edge\\Application\\msedge.exe')," ^
  "  (Join-Path $env:LOCALAPPDATA 'Microsoft\\Edge\\Application\\msedge.exe')," ^
  "  (Join-Path $env:ProgramFiles 'Google\\Chrome\\Application\\chrome.exe')," ^
  "  (Join-Path $pf86 'Google\\Chrome\\Application\\chrome.exe')," ^
  "  (Join-Path $env:LOCALAPPDATA 'Google\\Chrome\\Application\\chrome.exe')" ^
  ");" ^
  "$browser = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1;" ^
  "$ws = New-Object -ComObject WScript.Shell;" ^
  "$desktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Dharmi Edits.lnk';" ^
  "$startLnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Dharmi Edits.lnk';" ^
  "foreach ($lnkPath in @($desktopLnk, $startLnk)) {" ^
  "  $sc = $ws.CreateShortcut($lnkPath);" ^
  "  if ($browser) {" ^
  "    $sc.TargetPath = $browser;" ^
  "    $sc.Arguments = '--app=' + $q + $appUri + $q + ' --user-data-dir=' + $q + $profileDir + $q;" ^
  "  } else {" ^
  "    $sc.TargetPath = $appHtml;" ^
  "  }" ^
  "  $sc.WorkingDirectory = $installDir;" ^
  "  $sc.Description = 'Dharmi Edits - Offline Multi-Track Audio Cutter and Merger';" ^
  "  if (Test-Path $appIco) { $sc.IconLocation = $appIco + ',0'; }" ^
  "  $sc.Save();" ^
  "}" ^
  "$regPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiEdits';" ^
  "New-Item -Path $regPath -Force | Out-Null;" ^
  "Set-ItemProperty -Path $regPath -Name 'DisplayName' -Value 'Dharmi Edits';" ^
  "Set-ItemProperty -Path $regPath -Name 'DisplayVersion' -Value '1.0.0';" ^
  "Set-ItemProperty -Path $regPath -Name 'Publisher' -Value 'Dharmi Edits';" ^
  "Set-ItemProperty -Path $regPath -Name 'InstallLocation' -Value $installDir;" ^
  "if (Test-Path $appIco) { Set-ItemProperty -Path $regPath -Name 'DisplayIcon' -Value $appIco; }" ^
  "if (Test-Path $uninst) { Set-ItemProperty -Path $regPath -Name 'UninstallString' -Value ('cmd.exe /c ' + $q + $uninst + $q); }" ^
  "Set-ItemProperty -Path $regPath -Name 'NoModify' -Value 1 -Type DWord;" ^
  "Set-ItemProperty -Path $regPath -Name 'NoRepair' -Value 1 -Type DWord;" ^
  "if ($browser) { Start-Process -FilePath $browser -ArgumentList @('--app=' + $appUri, '--user-data-dir=' + $profileDir) } else { Start-Process -FilePath $appHtml }"

if errorlevel 1 goto err

echo [4/4] Done!
echo.
echo ========================================================
echo   Dharmi Edits is installed for 100%% offline use!
echo   - Desktop shortcut:    Dharmi Edits
echo   - Start Menu shortcut: Dharmi Edits
echo   - Install location:    %INSTALL_DIR%
echo ========================================================
echo.
timeout /t 3 >nul
exit /b 0

:err
color 0C
echo.
echo Installation failed. Please check the message above.
pause
exit /b 1
`);

export const WINDOWS_DIRECT_UNINSTALL_BAT = toCrLf(`@echo off
setlocal EnableExtensions
title Uninstall Dharmi Edits

echo Removing Dharmi Edits shortcuts and offline app files...
set "INSTALL_DIR=%LOCALAPPDATA%\\DharmiEdits"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$desktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Dharmi Edits.lnk';" ^
  "$startLnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Dharmi Edits.lnk';" ^
  "if (Test-Path $desktopLnk) { Remove-Item -Force $desktopLnk }" ^
  "if (Test-Path $startLnk) { Remove-Item -Force $startLnk }" ^
  "$regPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DharmiEdits';" ^
  "if (Test-Path $regPath) { Remove-Item -Recurse -Force $regPath }"

if exist "%INSTALL_DIR%" rmdir /S /Q "%INSTALL_DIR%"
echo Dharmi Edits has been uninstalled.
pause
exit /b 0
`);

export const WINDOWS_BUNDLE_README_TXT = toCrLf(`Dharmi Edits - Offline Windows Direct Installer
================================================

How to install (100% offline, no Node.js or internet needed):
1. Right-click this .zip file and choose "Extract All...".
2. Open the extracted folder and double-click "Install-Dharmi-Edits.bat".
3. Dharmi Edits will open in a dedicated desktop window and create Desktop &
   Start Menu shortcuts for offline MP3/WAV cutting, FX editing, and merging.

To uninstall later:
- Use Windows Settings -> Apps -> Installed Apps -> Dharmi Edits, OR
- Run Uninstall-Dharmi-Edits.bat.
`);
