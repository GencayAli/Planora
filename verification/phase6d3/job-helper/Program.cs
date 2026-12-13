#nullable enable
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

internal static class Program
{
    private const uint CreateSuspended = 0x00000004;
    private const uint CreateNoWindow = 0x08000000;
    private const uint KillOnJobClose = 0x00002000;
    private const uint JobMemoryLimit = 0x00000200;
    private const int ExtendedLimitClass = 9;
    private const int ProcessIdListClass = 3;
    private const int CompletionPortClass = 7;
    private const int BasicAccountingClass = 1;
    // Used by Microsoft's hcsshim; not listed in the public QueryInformationJobObject table.
    private const int MemoryUsageClass = 28;
    private const uint ProcessQueryLimitedInformation = 0x1000;
    private const uint ProcessTerminate = 0x0001;
    private static readonly Stopwatch Clock = Stopwatch.StartNew();

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimitInformation
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IoCounters
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimitInformation
    {
        public BasicLimitInformation Basic;
        public IoCounters Io;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct AssociateCompletionPort
    {
        public IntPtr CompletionKey;
        public IntPtr CompletionPort;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicAccountingInformation
    {
        public long TotalUserTime;
        public long TotalKernelTime;
        public long ThisPeriodTotalUserTime;
        public long ThisPeriodTotalKernelTime;
        public uint TotalPageFaultCount;
        public uint TotalProcesses;
        public uint ActiveProcesses;
        public uint TotalTerminatedProcesses;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryUsageInformation
    {
        public ulong JobMemory;
        public ulong PeakJobMemoryUsed;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct StartupInfo
    {
        public uint Size;
        public IntPtr Reserved;
        public IntPtr Desktop;
        public IntPtr Title;
        public uint X;
        public uint Y;
        public uint XSize;
        public uint YSize;
        public uint XCountChars;
        public uint YCountChars;
        public uint FillAttribute;
        public uint Flags;
        public ushort ShowWindow;
        public ushort Reserved2;
        public IntPtr Reserved2Ptr;
        public IntPtr StdInput;
        public IntPtr StdOutput;
        public IntPtr StdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInformation
    {
        public IntPtr Process;
        public IntPtr Thread;
        public uint ProcessId;
        public uint ThreadId;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ProcessEntry
    {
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

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateJobObjectW(IntPtr attributes, string? name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref ExtendedLimitInformation info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref AssociateCompletionPort info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool QueryInformationJobObject(IntPtr job, int infoClass, out ExtendedLimitInformation info, uint length, out uint returnLength);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool QueryInformationJobObject(IntPtr job, int infoClass, out BasicAccountingInformation info, uint length, out uint returnLength);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool QueryInformationJobObject(IntPtr job, int infoClass, out MemoryUsageInformation info, uint length, out uint returnLength);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool QueryInformationJobObject(IntPtr job, int infoClass, IntPtr buffer, uint length, out uint returnLength);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CreateProcessW(string application, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, uint flags, IntPtr environment, string? currentDirectory, ref StartupInfo startup, out ProcessInformation process);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool inJob);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool TerminateProcess(IntPtr process, uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool TerminateJobObject(IntPtr job, uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint desiredAccess, bool inheritHandle, uint processId);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateIoCompletionPort(IntPtr fileHandle, IntPtr existingPort, UIntPtr completionKey, uint concurrentThreads);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetQueuedCompletionStatus(IntPtr port, out uint bytes, out UIntPtr key, out IntPtr overlapped, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint processId);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool Process32FirstW(IntPtr snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool Process32NextW(IntPtr snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);

    private static object At(string kind, object value) => new { kind, utc = DateTime.UtcNow.ToString("O"), monotonicMs = Clock.Elapsed.TotalMilliseconds, value };
    private static void Emit(string kind, object value) => Console.WriteLine(JsonSerializer.Serialize(At(kind, value)));
    private static void Require(bool ok, string action) { if (!ok) throw new InvalidOperationException($"{action} failed: Win32 {Marshal.GetLastWin32Error()}"); }

    private static ExtendedLimitInformation Limits(IntPtr job)
    {
        Require(QueryInformationJobObject(job, ExtendedLimitClass, out ExtendedLimitInformation info, (uint)Marshal.SizeOf<ExtendedLimitInformation>(), out _), "Query extended limits");
        return info;
    }

    private static BasicAccountingInformation Accounting(IntPtr job)
    {
        Require(QueryInformationJobObject(job, BasicAccountingClass, out BasicAccountingInformation info, (uint)Marshal.SizeOf<BasicAccountingInformation>(), out _), "Query accounting");
        return info;
    }

    private static uint[] JobPids(IntPtr job)
    {
        const int capacity = 256;
        int size = 8 + capacity * IntPtr.Size;
        IntPtr buffer = Marshal.AllocHGlobal(size);
        try
        {
            Require(QueryInformationJobObject(job, ProcessIdListClass, buffer, (uint)size, out _), "Query Job PID list");
            int assigned = Marshal.ReadInt32(buffer, 0);
            int listed = Marshal.ReadInt32(buffer, 4);
            if (assigned != listed || listed > capacity) throw new InvalidOperationException($"Incomplete Job PID list: {listed}/{assigned}");
            uint[] ids = new uint[listed];
            for (int i = 0; i < listed; i++) ids[i] = unchecked((uint)Marshal.ReadIntPtr(buffer, 8 + i * IntPtr.Size).ToInt64());
            return ids;
        }
        finally { Marshal.FreeHGlobal(buffer); }
    }

    private static bool? Member(IntPtr job, uint pid)
    {
        IntPtr process = OpenProcess(ProcessQueryLimitedInformation, false, pid);
        if (process == IntPtr.Zero) return null;
        try { return IsProcessInJob(process, job, out bool inJob) ? inJob : null; }
        finally { CloseHandle(process); }
    }

    private static Dictionary<uint, (uint parent, string name)> ProcessMap()
    {
        var result = new Dictionary<uint, (uint, string)>();
        IntPtr snapshot = CreateToolhelp32Snapshot(2, 0);
        if (snapshot == IntPtr.Zero || snapshot == new IntPtr(-1)) throw new InvalidOperationException("Toolhelp process snapshot failed");
        try
        {
            ProcessEntry entry = new() { Size = (uint)Marshal.SizeOf<ProcessEntry>(), ExeFile = "" };
            if (Process32FirstW(snapshot, ref entry))
            {
                do
                {
                    result[entry.ProcessId] = (entry.ParentProcessId, entry.ExeFile);
                    entry.Size = (uint)Marshal.SizeOf<ProcessEntry>();
                } while (Process32NextW(snapshot, ref entry));
            }
        }
        finally { CloseHandle(snapshot); }
        return result;
    }

    private static object Snapshot(IntPtr job, uint rootPid)
    {
        var ids = JobPids(job);
        var jobIds = ids.ToHashSet();
        var os = ProcessMap();
        var descendants = new HashSet<uint> { rootPid };
        bool changed;
        do
        {
            changed = false;
            foreach (var item in os)
                if (descendants.Contains(item.Value.parent) && descendants.Add(item.Key)) changed = true;
        } while (changed);
        // The Job PID list and Toolhelp census are separate instants. A child may exit
        // between them; only a live IsProcessInJob=false establishes an escape.
        var unlistedDescendants = descendants.Where(pid => os.ContainsKey(pid) && !jobIds.Contains(pid))
            .Order().Select(pid => new { pid, inJob = Member(job, pid), parentPid = os[pid].parent, name = os[pid].name }).ToArray();
        var escaped = unlistedDescendants.Where(item => item.inJob == false).Select(item => item.pid).ToArray();
        var listed = ids.Select(pid =>
        {
            long? privateBytes = null, workingSetBytes = null;
            string? createdUtc = null;
            try
            {
                using var process = Process.GetProcessById(checked((int)pid));
                privateBytes = process.PrivateMemorySize64;
                workingSetBytes = process.WorkingSet64;
                createdUtc = process.StartTime.ToUniversalTime().ToString("O");
            }
            catch (Exception error) when (error is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception) { }
            return new { pid, inJob = Member(job, pid), parentPid = os.GetValueOrDefault(pid).parent, name = os.GetValueOrDefault(pid).name, createdUtc, privateBytes, workingSetBytes };
        }).ToArray();
        var limits = Limits(job);
        var accounting = Accounting(job);
        bool memoryAvailable = QueryInformationJobObject(job, MemoryUsageClass, out MemoryUsageInformation memory, (uint)Marshal.SizeOf<MemoryUsageInformation>(), out _);
        return new
        {
            rootPid,
            listed,
            descendants = descendants.Where(os.ContainsKey).Order().ToArray(),
            unlistedDescendants,
            escaped,
            flags = limits.Basic.LimitFlags,
            jobMemoryLimitBytes = limits.JobMemoryLimit.ToUInt64(),
            peakJobMemoryUsedBytes = limits.PeakJobMemoryUsed.ToUInt64(),
            jobCommittedBytes = memoryAvailable ? (ulong?)memory.JobMemory : null,
            memoryUsageClass28Available = memoryAvailable,
            memoryUsageClass28Error = memoryAvailable ? (int?)null : Marshal.GetLastWin32Error(),
            memoryUsagePeakBytes = memoryAvailable ? (ulong?)memory.PeakJobMemoryUsed : null,
            peakProcessMemoryUsedBytes = limits.PeakProcessMemoryUsed.ToUInt64(),
            accounting.TotalProcesses,
            accounting.ActiveProcesses,
            accounting.TotalTerminatedProcesses,
            accounting.TotalPageFaultCount,
        };
    }

    private static string Message(uint code) => code switch
    {
        2 => "end-process-time", 3 => "active-process-limit", 4 => "active-process-zero",
        6 => "new-process", 7 => "exit-process", 8 => "abnormal-exit",
        9 => "process-memory-limit", 10 => "job-memory-limit", 11 => "notification-limit",
        _ => $"other-{code}"
    };

    private static uint[] Descendants(uint rootPid)
    {
        var os = ProcessMap();
        var ids = new HashSet<uint> { rootPid };
        bool changed;
        do
        {
            changed = false;
            foreach (var item in os)
                if (ids.Contains(item.Value.parent) && ids.Add(item.Key)) changed = true;
        } while (changed);
        return ids.Where(os.ContainsKey).Order().ToArray();
    }

    private static int Main(string[] args)
    {
        if ((args.Length != 3 && args.Length != 4) || !File.Exists(args[0]) || !Directory.Exists(args[1]) || !int.TryParse(args[2], out int port) || port < 1024 || port > 65535 || (args.Length == 4 && args[3] != "diagnostic-nojob" && args[3] != "diagnostic-job"))
        {
            Console.Error.WriteLine("Usage: JobProof <Chrome path> <disposable profile> <CDP port> [diagnostic-nojob|diagnostic-job]");
            return 2;
        }
        bool diagnostic = args.Length == 4;
        bool useJob = args.Length == 3 || args[3] == "diagnostic-job";
        string profile = Path.GetFullPath(args[1]);
        string temp = Path.GetFullPath(Path.GetTempPath());
        if (!profile.StartsWith(temp.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !Path.GetFileName(profile).StartsWith("planora-phase6d3-job-", StringComparison.Ordinal))
        {
            Console.Error.WriteLine("Refusing non-disposable profile path");
            return 2;
        }
        IntPtr job = IntPtr.Zero, completionPort = IntPtr.Zero;
        ProcessInformation process = default;
        bool processCreated = false, assigned = false;
        var observedHandles = new Dictionary<uint, IntPtr>();
        try
        {
            if (useJob)
            {
                job = CreateJobObjectW(IntPtr.Zero, null);
                Require(job != IntPtr.Zero, "CreateJobObject");
                var initial = new ExtendedLimitInformation();
                initial.Basic.LimitFlags = KillOnJobClose; // No breakaway flag.
                Require(SetInformationJobObject(job, ExtendedLimitClass, ref initial, (uint)Marshal.SizeOf<ExtendedLimitInformation>()), "Set kill-on-close");
                var queried = Limits(job);
                if ((queried.Basic.LimitFlags & KillOnJobClose) == 0 || (queried.Basic.LimitFlags & (0x800 | 0x1000)) != 0)
                    throw new InvalidOperationException("Kill-on-close or no-breakaway readback failed");
                completionPort = CreateIoCompletionPort(new IntPtr(-1), IntPtr.Zero, UIntPtr.Zero, 1);
                Require(completionPort != IntPtr.Zero, "Create completion port");
                var association = new AssociateCompletionPort { CompletionKey = new IntPtr(0x5036), CompletionPort = completionPort };
                Require(SetInformationJobObject(job, CompletionPortClass, ref association, (uint)Marshal.SizeOf<AssociateCompletionPort>()), "Associate completion port");
            }

            string chrome = Path.GetFullPath(args[0]);
            string command = $"\"{chrome}\" --headless=new --disable-gpu --disable-extensions --no-first-run --enable-logging --log-file=\"{Path.Combine(profile, "chrome.log")}\" --enable-precise-memory-info --remote-debugging-port={port} --user-data-dir=\"{profile}\" about:blank";
            var startup = new StartupInfo { Size = (uint)Marshal.SizeOf<StartupInfo>() };
            Require(CreateProcessW(chrome, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, false, CreateSuspended | CreateNoWindow, IntPtr.Zero, null, ref startup, out process), "CreateProcessW suspended");
            processCreated = true;
            bool? initialAnyJob = IsProcessInJob(process.Process, IntPtr.Zero, out bool alreadyInJob) ? alreadyInJob : null;
            if (useJob)
            {
                Require(AssignProcessToJobObject(job, process.Process), "AssignProcessToJobObject before resume");
                assigned = true;
                if (Member(job, process.ProcessId) != true) throw new InvalidOperationException("Root IsProcessInJob failed");
            }
            Emit("created", new { pid = process.ProcessId, suspended = true, assignedBeforeResume = assigned, initialAnyJob, mode = useJob ? "job" : "nojob", sandboxFlagsPresent = true, flags = useJob ? Limits(job).Basic.LimitFlags : (uint?)null, profile, command });
            if (ResumeThread(process.Thread) == uint.MaxValue) throw new InvalidOperationException($"ResumeThread failed: {Marshal.GetLastWin32Error()}");
            Emit("resumed", new { pid = process.ProcessId });

            Task<string?> input = Console.In.ReadLineAsync();
            long lastSnapshot = 0;
            bool running = true;
            while (running)
            {
                if (Clock.Elapsed > (diagnostic ? TimeSpan.FromSeconds(35) : TimeSpan.FromMinutes(2)))
                    throw new TimeoutException("Disposable Job helper exceeded its two-minute lifetime");
                if (useJob)
                {
                    if (GetQueuedCompletionStatus(completionPort, out uint message, out UIntPtr key, out IntPtr value, 50))
                        Emit("notification", new { code = message, name = Message(message), pid = value.ToInt64(), key = key.ToUInt64() });
                    else if (Marshal.GetLastWin32Error() != 258)
                        Emit("notification-error", new { code = Marshal.GetLastWin32Error() });
                }
                else System.Threading.Thread.Sleep(50);

                if (Clock.ElapsedMilliseconds - lastSnapshot >= 200)
                {
                    if (useJob) Emit("snapshot", Snapshot(job, process.ProcessId));
                    else
                    {
                        var ids = Descendants(process.ProcessId);
                        foreach (var pid in ids.Where(pid => pid != process.ProcessId && !observedHandles.ContainsKey(pid)))
                        {
                            IntPtr handle = OpenProcess(ProcessQueryLimitedInformation | ProcessTerminate, false, pid);
                            if (handle != IntPtr.Zero) observedHandles[pid] = handle;
                        }
                        Emit("snapshot", new { rootPid = process.ProcessId, descendants = ids, observedChildPids = observedHandles.Keys.Order().ToArray() });
                    }
                    lastSnapshot = Clock.ElapsedMilliseconds;
                }
                if (WaitForSingleObject(process.Process, 0) == 0)
                {
                    bool earlyExitKnown = GetExitCodeProcess(process.Process, out uint earlyExitCode);
                    Emit("process-exited", new { pid = process.ProcessId, exitCode = earlyExitKnown ? (uint?)earlyExitCode : null });
                    running = false;
                    continue;
                }
                if (!input.IsCompleted) continue;
                string? line = input.GetAwaiter().GetResult();
                Emit("command", new { value = line });
                input = Console.In.ReadLineAsync();
                if (line == "limit2048" && !diagnostic && useJob)
                {
                    var state = Limits(job);
                    if (state.PeakJobMemoryUsed.ToUInt64() >= 1536UL * 1048576UL)
                        throw new InvalidOperationException("Refusing non-stress limit: current job peak too high");
                    state.Basic.LimitFlags = KillOnJobClose | JobMemoryLimit;
                    state.JobMemoryLimit = new UIntPtr(2048UL * 1048576UL);
                    Require(SetInformationJobObject(job, ExtendedLimitClass, ref state, (uint)Marshal.SizeOf<ExtendedLimitInformation>()), "Set 2048 MiB limit");
                    var readback = Limits(job);
                    if ((readback.Basic.LimitFlags & JobMemoryLimit) == 0 || readback.JobMemoryLimit.ToUInt64() != 2048UL * 1048576UL)
                        throw new InvalidOperationException("2048 MiB limit readback mismatch");
                    Emit("limit-readback", new { bytes = readback.JobMemoryLimit.ToUInt64(), flags = readback.Basic.LimitFlags, peakJobMemoryUsedBytes = readback.PeakJobMemoryUsed.ToUInt64() });
                }
                else if (line == "snapshot" && useJob) Emit("snapshot", Snapshot(job, process.ProcessId));
                else if (line == "stop") running = false;
                else if (line is null) running = false;
            }
            if (useJob)
            {
                Emit("before-stop", Snapshot(job, process.ProcessId));
                Require(TerminateJobObject(job, 0), "Terminate disposable Job");
                Emit("terminated-job", new { pid = process.ProcessId });
            }
            else
            {
                foreach (var item in observedHandles)
                    if (WaitForSingleObject(item.Value, 0) != 0) TerminateProcess(item.Value, 0);
                if (WaitForSingleObject(process.Process, 0) != 0) TerminateProcess(process.Process, 0);
            }
            uint rootWait = WaitForSingleObject(process.Process, 10000);
            bool empty = !useJob;
            for (int attempt = 0; useJob && attempt < 50; attempt++)
            {
                if (JobPids(job).Length == 0) { empty = true; break; }
                System.Threading.Thread.Sleep(100);
            }
            bool exitKnown = GetExitCodeProcess(process.Process, out uint exitCode);
            bool observedChildrenExited = observedHandles.Values.All(handle => WaitForSingleObject(handle, 0) == 0);
            Emit("cleanup", new { rootWait, jobEmpty = empty, remainingPids = useJob ? JobPids(job) : Array.Empty<uint>(), observedChildrenExited, observedChildPids = observedHandles.Keys.Order().ToArray(), exitCode = exitKnown ? (uint?)exitCode : null });
            if (rootWait != 0 || !empty || !observedChildrenExited) throw new InvalidOperationException("Disposable process cleanup did not settle");
            return 0;
        }
        catch (Exception error)
        {
            Emit("fatal", new { error = error.ToString(), assigned, processCreated, pid = process.ProcessId });
            if (!useJob)
                foreach (var handle in observedHandles.Values)
                    if (WaitForSingleObject(handle, 0) != 0) TerminateProcess(handle, 1);
            if (processCreated && !assigned) TerminateProcess(process.Process, 1);
            if (job != IntPtr.Zero && assigned) TerminateJobObject(job, 1);
            return 1;
        }
        finally
        {
            if (process.Thread != IntPtr.Zero) CloseHandle(process.Thread);
            if (process.Process != IntPtr.Zero) CloseHandle(process.Process);
            if (completionPort != IntPtr.Zero) CloseHandle(completionPort);
            if (job != IntPtr.Zero) CloseHandle(job); // KILL_ON_JOB_CLOSE is scoped to this Job.
            foreach (var handle in observedHandles.Values) CloseHandle(handle);
        }
    }
}
