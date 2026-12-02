// .NET Framework console launcher. Compilation is preparation, not installation.
// No bypass of resource gate; no service/task creation, restart loop or secret CLI args.
using System;
using System.IO;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class WorkerLauncher {
    const uint CREATE_SUSPENDED=4, CREATE_NO_WINDOW=0x08000000, UNICODE_ENV=0x400, WAIT_FAILED=0xffffffff;
    const uint ACTIVE_PROCESS=8, PROCESS_MEMORY=0x100, KILL_ON_CLOSE=0x2000;
    [StructLayout(LayoutKind.Sequential)] struct BasicLimit {
        public long ProcessTime,JobTime; public uint Flags; public UIntPtr MinWorkingSet,MaxWorkingSet;
        public uint ActiveProcesses; public UIntPtr Affinity; public uint Priority,Scheduling;
    }
    [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong ReadOps,WriteOps,OtherOps,ReadBytes,WriteBytes,OtherBytes; }
    [StructLayout(LayoutKind.Sequential)] struct ExtendedLimit {
        public BasicLimit Basic; public IoCounters Io; public UIntPtr ProcessMemory,JobMemory,PeakProcessMemory,PeakJobMemory;
    }
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct Startup {
        public uint Size; public string Reserved,Desktop,Title; public uint X,Y,XSize,YSize,XChars,YChars,Fill,Flags;
        public ushort Show,ReservedBytes; public IntPtr ReservedPointer,Input,Output,Error;
    }
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr Process,Thread; public uint ProcessId,ThreadId; }
    [StructLayout(LayoutKind.Sequential)] struct MemoryStatus {
        public uint Length,Load; public ulong TotalPhysical,AvailablePhysical,TotalPage,AvailablePage,TotalVirtual,AvailableVirtual,Extended;
    }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attrs,string name);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int cls,IntPtr data,uint size);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref Startup startup,out ProcessInfo process);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint code);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint timeout);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process,out uint code);

    static bool MemoryPass() {
        MemoryStatus m=new MemoryStatus();m.Length=(uint)Marshal.SizeOf(typeof(MemoryStatus));
        return GlobalMemoryStatusEx(ref m) && m.AvailablePhysical>=256UL*1024*1024 && m.AvailablePage>=256UL*1024*1024;
    }
    static string CheckedPath(string input,bool directory) {
        string path=Path.GetFullPath(input);
        if(path.IndexOf('"')>=0 || (directory?!Directory.Exists(path):!File.Exists(path))) throw new Exception();
        string current=path;
        while(!String.IsNullOrEmpty(current)){
            if((File.GetAttributes(current)&FileAttributes.ReparsePoint)!=0)throw new Exception();
            current=Path.GetDirectoryName(current);
        }
        return path;
    }
    static IntPtr ChildEnvironment() {
        string[] names={"SystemRoot","WINDIR","PATH","TEMP","TMP","USERPROFILE","APPDATA","LOCALAPPDATA","COMSPEC","SSL_CERT_FILE",
            "APP_ENV","MEOW_PRODUCTION_READ_ENABLED","MEOW_PRODUCTION_CHAT_KEY","MEOW_PRODUCTION_READ_KEY","MEOW_PRODUCTION_CHAT_URL",
            "VYNX_PRODUCTION_READ_ORIGIN","VYNX_PRODUCTION_APP_ROOT","MEOW_PRODUCTION_FACTORY_FILE","MEOW_PRODUCTION_DB_CONFIG_FILE"};
        Array.Sort(names,StringComparer.OrdinalIgnoreCase);StringBuilder block=new StringBuilder();
        foreach(string name in names){string value=Environment.GetEnvironmentVariable(name);if(value!=null)block.Append(name).Append('=').Append(value).Append('\0');}
        block.Append('\0');return Marshal.StringToHGlobalUni(block.ToString());
    }
    static int Main(string[] args) {
        if(args.Length==1 && args[0]=="--self-test") {
            if(Marshal.SizeOf(typeof(ExtendedLimit))!=(IntPtr.Size==8?144:112))return 1;
            Console.WriteLine("PASS struct layout/constants; no worker, Job Object, network or resource gate executed.");return 0;
        }
        IntPtr job=IntPtr.Zero; ProcessInfo process=new ProcessInfo(); bool assigned=false;
        Mutex mutex=null;bool owns=false;
        try {
            if(args.Length!=4 || (args[0]!="admin"&&args[0]!="callback") || Environment.GetEnvironmentVariable("APP_ENV")!="production"
                || Environment.GetEnvironmentVariable("MEOW_PRODUCTION_READ_ENABLED")!="1")throw new Exception();
            string php=CheckedPath(args[1],false),root=CheckedPath(args[2],true),entry=CheckedPath(args[3],true);
            if(entry.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new Exception();
            if(!String.Equals(Path.GetFileName(php),"php.exe",StringComparison.OrdinalIgnoreCase))throw new Exception();
            string router=CheckedPath(Path.Combine(entry,args[0]+"-router.php"),false);
            string logs=CheckedPath(Path.Combine(entry,"logs"),true);
            string appEnvironment=Environment.GetEnvironmentVariable("VYNX_PRODUCTION_APP_ROOT");
            if(appEnvironment==null || !String.Equals(Path.GetFullPath(appEnvironment),root,StringComparison.OrdinalIgnoreCase))throw new Exception();
            bool created;mutex=new Mutex(true,"Global\\VynxProductionRead-"+args[0],out created);owns=created;if(!created)throw new Exception();
            // Gate immediately, then require all 300 consecutive one-second samples.
            if(!MemoryPass())throw new Exception();
            for(int i=0;i<300;i++){Thread.Sleep(1000);if(!MemoryPass())throw new Exception();}
            int port=args[0]=="admin"?18081:18082;
            foreach(var listener in IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners())if(listener.Port==port)throw new Exception();
            job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)throw new Exception();
            ExtendedLimit limit=new ExtendedLimit();limit.Basic.Flags=ACTIVE_PROCESS|PROCESS_MEMORY|KILL_ON_CLOSE;limit.Basic.ActiveProcesses=1;
            limit.ProcessMemory=new UIntPtr((uint)((args[0]=="admin"?96:64)*1024*1024));
            int size=Marshal.SizeOf(typeof(ExtendedLimit));IntPtr pointer=Marshal.AllocHGlobal(size);
            try{Marshal.StructureToPtr(limit,pointer,false);if(!SetInformationJobObject(job,9,pointer,(uint)size))throw new Exception();}
            finally{Marshal.FreeHGlobal(pointer);}
            string command="\""+php+"\" -d display_errors=0 -d log_errors=1 -d error_log=\""+Path.Combine(logs,args[0]+".log")+"\" -d file_uploads=0 -d post_max_size=64K -d max_execution_time=55 -d memory_limit="
                +(args[0]=="admin"?"64M":"32M")+" -S 127.0.0.1:"+port+" -t \""+root+"\" \""+router+"\"";
            Startup startup=new Startup();startup.Size=(uint)Marshal.SizeOf(typeof(Startup));
            IntPtr childEnvironment=ChildEnvironment();
            try{if(!CreateProcess(php,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,false,CREATE_SUSPENDED|CREATE_NO_WINDOW|UNICODE_ENV,childEnvironment,root,ref startup,out process))throw new Exception();}
            finally{Marshal.FreeHGlobal(childEnvironment);}
            // The process is suspended until the OS memory/process limits are attached.
            if(!AssignProcessToJobObject(job,process.Process))throw new Exception();assigned=true;
            if(ResumeThread(process.Thread)==WAIT_FAILED)throw new Exception();
            if(WaitForSingleObject(process.Process,0xffffffff)==WAIT_FAILED)throw new Exception();
            uint exit;if(!GetExitCodeProcess(process.Process,out exit))return 1;return exit==0?0:1;
        } catch {Console.Error.WriteLine("STOP production worker preflight/resource/path/Job Object gate failed. No retry or service changes.");return 1;}
        finally {
            if(process.Process!=IntPtr.Zero&&!assigned)TerminateProcess(process.Process,1);
            if(job!=IntPtr.Zero)CloseHandle(job); // KILL_ON_CLOSE applies only to this owned child.
            if(process.Thread!=IntPtr.Zero)CloseHandle(process.Thread);
            if(process.Process!=IntPtr.Zero)CloseHandle(process.Process);
            if(mutex!=null){if(owns)mutex.ReleaseMutex();mutex.Dispose();}
        }
    }
}
