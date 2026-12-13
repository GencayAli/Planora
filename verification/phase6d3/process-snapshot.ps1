param([Parameter(Mandatory = $true)][int]$RootPid)

# Verification-only, read-only PID/parent census. Memory counters are queried only
# for descendants of the disposable Chrome root, never for other Chrome sessions.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PlanoraProcessSnapshot {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct Entry {
    public uint Size;
    public uint Usage;
    public uint ProcessId;
    public IntPtr DefaultHeapId;
    public uint ModuleId;
    public uint Threads;
    public uint ParentProcessId;
    public int BasePriority;
    public uint Flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string ExeFile;
  }
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint processId);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool Process32FirstW(IntPtr snapshot, ref Entry entry);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool Process32NextW(IntPtr snapshot, ref Entry entry);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
}
'@

$handle = [PlanoraProcessSnapshot]::CreateToolhelp32Snapshot(2, 0)
if ($handle -eq [IntPtr]::Zero -or $handle.ToInt64() -eq -1) {
  throw 'Cannot obtain process parent snapshot'
}
$all = @()
try {
  $entry = New-Object PlanoraProcessSnapshot+Entry
  $entry.Size = [Runtime.InteropServices.Marshal]::SizeOf($entry)
  if ([PlanoraProcessSnapshot]::Process32FirstW($handle, [ref]$entry)) {
    do {
      $all += [pscustomobject]@{
        id = [int]$entry.ProcessId
        parentId = [int]$entry.ParentProcessId
        name = $entry.ExeFile
      }
      $entry.Size = [Runtime.InteropServices.Marshal]::SizeOf($entry)
    } while ([PlanoraProcessSnapshot]::Process32NextW($handle, [ref]$entry))
  }
} finally {
  [void][PlanoraProcessSnapshot]::CloseHandle($handle)
}

$descendants = @($RootPid)
$selected = @()
do {
  $before = $descendants.Count
  foreach ($row in $all) {
    if (($row.id -eq $RootPid -or $descendants -contains $row.parentId) -and
        $descendants -notcontains $row.id) {
      $descendants += $row.id
    }
  }
} while ($descendants.Count -gt $before)

foreach ($row in $all) {
  if ($descendants -notcontains $row.id) { continue }
  $process = Get-Process -Id $row.id -ErrorAction SilentlyContinue
  if (-not $process) { continue }
  $selected += [pscustomobject]@{
    id = $row.id
    parentId = $row.parentId
    name = $row.name
    privateBytes = [long]$process.PrivateMemorySize64
    workingSetBytes = [long]$process.WorkingSet64
  }
}
ConvertTo-Json -InputObject @($selected) -Compress -Depth 3
